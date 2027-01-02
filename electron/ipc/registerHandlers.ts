/**
 * ============================================================================
 * [PART P25 · IPC Handler Registration]  electron/ipc/registerHandlers.ts
 * ----------------------------------------------------------------------------
 * 职责：集中管理主进程运行态（config / catalog / schedule / progress / mistakes /
 *       aiMessages / customBoards / userPlugins），并按域注册全部 StudyApi IPC 通道：
 *       registerCoreHandlers / registerImporterHandlers /
 *       registerPluginHandlers / registerDshBridgeHandlers。
 * 约束：
 *   - 通道名与 src/types/ipc.ts、electron/preload.ts 严格一一对应；
 *   - 不再存在网盘资源相关状态与通道；
 *   - addVideoNote 持久化 source / webUrl / lessonTitle 可选字段。
 * ============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  shell,
  type BrowserWindow,
  type NativeImage,
  type OpenDialogOptions,
  type OpenDialogReturnValue,
  type SaveDialogOptions,
  type SaveDialogReturnValue,
} from 'electron';
import type {
  ActiveStudyContextState,
  AiChatMessage,
  AiMemoryData,
  AskAiPayload,
  BiliCoursePreview,
  BiliScheduleImportOptions,
  CaptureSourceItem,
  CatalogData,
  CustomBoardCard,
  CustomBoardsData,
  DshBridgeConfig,
  FileImportSummary,
  MistakeItem,
  NotesWorkspaceData,
  ProgressData,
  ScheduleData,
  ScheduleMutationAction,
  StudioBootstrap,
  StudioConfig,
  StudioConfigPatch,
  TaskImportCommitOptions,
  UserPluginRecord,
  VideoNote,
} from '../../src/types/studio';
import { resolveBiliCourse, buildScheduleFromBiliCourse } from '../bilibili';
import {
  computeScheduleSummary,
  createEmptySchedule,
  createSampleSchedule,
  generateSchedule,
  mutateSchedulePlan,
  parseAndNormalizeAiSchedule,
  stripLegacySampleVideoFromCatalog,
  toggleBlockDone as applyToggleBlockDone,
  buildScheduleFromTaskDraft,
  toggleLowEnergyDay as applyToggleLowEnergyDay,
} from '../scheduler';
import { scanStudyCatalog } from '../scanner';
import {
  clearUndoSchedule,
  createEmptyCatalog,
  DATA_DIR,
  ensureDataDirs,
  loadAiMessages,
  loadAiMemory,
  loadCatalog,
  loadConfig,
  loadCustomBoards,
  loadMistakes,
  loadNotesWorkspace,
  loadProgress,
  loadSchedule,
  loadUndoSchedule,
  PLUGINS_DIR,
  removeMistakeImageFile,
  saveAiMessages,
  saveAiMemory,
  saveCatalog,
  saveConfig,
  saveCustomBoards,
  saveMistakeImageBuffer,
  saveMistakeImageDataUrl,
  saveMistakes,
  saveNoteImageDataUrl,
  saveNotesWorkspace,
  saveProgress,
  saveSchedule,
  watchExternalData,
} from '../store';
import { DshBridgeManager, installDshSkill, uninstallDshSkill } from '../services/dshBridge';
import { importFilesIntoStudio, type FileImporterDeps } from '../services/fileImporter';
import {
  deleteUserPlugin,
  installAiHtmlPlugin,
  sanitizePluginId,
  scaffoldUserPlugin,
  scanUserPlugins,
  watchUserPlugins,
} from '../services/pluginLoader';

/** 主进程注入给 IPC 注册器的窗口与路径上下文 */
export interface RegisterHandlersContext {
  projectDir: string;
  assetsDir: string;
  getMainWindow(): BrowserWindow | null;
  getMediaOrigin(): string;
  isFullScreen?: () => boolean;
  setFullScreen?: (enable: boolean) => void;
}

/** registerAllIpcHandlers 返回的运行态句柄（供 main.ts 生命周期管理） */
export interface StudioRuntime {
  getMediaRoots(): string[];
  getConfig(): StudioConfig;
  dispose(): void;
}

export interface VideoNoteMeta {
  source?: 'local' | 'bilibili';
  webUrl?: string;
  lessonTitle?: string;
}

export type MistakeDraft = Omit<
  MistakeItem,
  'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'
> & { imageDataUrl?: string };

/** 各域 handler 共享的作用域（由 registerAllIpcHandlers 构建） */
export interface StudioHandlerScope {
  projectDir: string;
  assetsDir: string;
  getMediaOrigin(): string;
  getMainWindow(): BrowserWindow | null;
  isFullScreen?: () => boolean;
  setFullScreen?: (enable: boolean) => void;
  sendToRenderer(channel: string, payload: unknown): boolean;
  getConfig(): StudioConfig;
  saveConfig(next: StudioConfig): StudioConfig;
  getCatalog(): CatalogData | null;
  setCatalog(catalog: CatalogData): void;
  getSchedule(): ScheduleData | null;
  setSchedule(schedule: ScheduleData, saveUndoSnapshot?: boolean): void;
  getProgress(): ProgressData;
  setProgress(progress: ProgressData): void;
  getMistakes(): MistakeItem[];
  setMistakes(mistakes: MistakeItem[]): void;
  getAiMessages(): AiChatMessage[];
  setAiMessages(messages: AiChatMessage[]): void;
  getAiMemory(): AiMemoryData;
  setAiMemory(data: AiMemoryData): AiMemoryData;
  getCustomBoards(): CustomBoardsData;
  setCustomBoards(boards: CustomBoardsData): void;
  getNotesWorkspace(): NotesWorkspaceData;
  setNotesWorkspace(data: NotesWorkspaceData): void;
  getUserPlugins(): UserPluginRecord[];
  refreshUserPlugins(): UserPluginRecord[];
  ensureCatalogAndSchedule(): Promise<{ catalog: CatalogData; schedule: ScheduleData }>;
  rescanCatalogForRoots(roots: string[]): Promise<CatalogData>;
  applyPlanText(rawText: string): ScheduleData;
  createAndStoreNote(
    videoId: string,
    timestampSec: number,
    text: string,
    meta?: VideoNoteMeta,
  ): VideoNote;
  createAndStoreMistake(item: MistakeDraft): MistakeItem;
  syncNativeTheme(theme: StudioConfig['theme']): void;
  bridge: DshBridgeManager;
}

function todayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00`);
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 兼容 ```study-plan-json / ```json 代码块与纯 JSON 文本 */
function extractPlanJsonText(raw: string): string {
  const text = typeof raw === 'string' ? raw : '';
  const fenced =
    /```study-plan-json\s*([\s\S]*?)```/i.exec(text)?.[1] ??
    /```json\s*([\s\S]*?)```/i.exec(text)?.[1];
  if (fenced && fenced.trim()) return fenced.trim();
  return text.trim();
}

function openDialog(scope: StudioHandlerScope, options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
  const win = scope.getMainWindow();
  if (win && !win.isDestroyed()) return dialog.showOpenDialog(win, options);
  return dialog.showOpenDialog(options);
}

function saveDialog(scope: StudioHandlerScope, options: SaveDialogOptions): Promise<SaveDialogReturnValue> {
  const win = scope.getMainWindow();
  if (win && !win.isDestroyed()) return dialog.showSaveDialog(win, options);
  return dialog.showSaveDialog(options);
}

/** 文件导入器依赖：渲染进程 IPC 与本地 DSH Bridge 共用同一套落盘 / 重扫逻辑 */
function createFileImporterDeps(scope: StudioHandlerScope): FileImporterDeps {
  return {
    getConfig: () => scope.getConfig(),
    applyRoots: async (nextRoots) => {
      const saved = scope.saveConfig({ ...scope.getConfig(), roots: nextRoots });
      return scope.rescanCatalogForRoots(saved.roots);
    },
    applyPlanText: (rawText) => scope.applyPlanText(rawText),
  };
}

/**
 * 初始化运行态、外部文件监听、插件监听、DSH Bridge，并注册全部 IPC 通道。
 * 必须在 app.whenReady() 之后、创建主窗口之前调用。
 */
export async function registerAllIpcHandlers(ctx: RegisterHandlersContext): Promise<StudioRuntime> {
  ensureDataDirs();

  let currentConfig: StudioConfig = loadConfig();
  let currentCatalog: CatalogData | null = loadCatalog();
  let currentSchedule: ScheduleData | null = loadSchedule();
  let currentProgress: ProgressData = loadProgress();
  let currentMistakes: MistakeItem[] = loadMistakes();
  let currentAiMessages: AiChatMessage[] = loadAiMessages();
  let currentAiMemory: AiMemoryData = loadAiMemory();
  let currentCustomBoards: CustomBoardsData = loadCustomBoards();
  let currentNotesWorkspace: NotesWorkspaceData = loadNotesWorkspace();
  let currentUserPlugins: UserPluginRecord[] = scanUserPlugins(ctx.getMediaOrigin());

  const disposers: Array<() => void> = [];
  let disposed = false;

  const sendToRenderer = (channel: string, payload: unknown): boolean => {
    const win = ctx.getMainWindow();
    if (!win || win.isDestroyed()) return false;
    try {
      if (win.webContents.isDestroyed()) return false;
      win.webContents.send(channel, payload);
      return true;
    } catch {
      return false;
    }
  };

  const syncNativeTheme = (theme: StudioConfig['theme']): void => {
    if (theme === 'ink') {
      nativeTheme.themeSource = 'dark';
    } else if (theme === 'paper') {
      nativeTheme.themeSource = 'light';
    } else {
      nativeTheme.themeSource = 'system';
    }
  };
  syncNativeTheme(currentConfig.theme);

  const rescanCatalogForRoots = async (roots: string[]): Promise<CatalogData> => {
    const validRoots = Array.isArray(roots) ? roots.filter((r) => typeof r === 'string' && r.trim()) : [];
    currentCatalog = validRoots.length > 0 ? await scanStudyCatalog(validRoots) : createEmptyCatalog();
    saveCatalog(currentCatalog);
    return currentCatalog;
  };

  const ensureCatalogAndSchedule = async (): Promise<{
    catalog: CatalogData;
    schedule: ScheduleData;
  }> => {
    if (!currentCatalog) {
      if (currentConfig.roots.length > 0) {
        currentCatalog = await scanStudyCatalog(currentConfig.roots);
        saveCatalog(currentCatalog);
      } else {
        currentCatalog = createEmptyCatalog();
      }
    }
    if (!currentSchedule) {
      currentSchedule =
        currentCatalog.units.length > 0
          ? generateSchedule(currentCatalog, currentConfig, null, 'auto')
          : createEmptySchedule(currentConfig);
      saveSchedule(currentSchedule, false);
    }
    return { catalog: currentCatalog, schedule: currentSchedule };
  };

  const applyPlanText = (rawText: string): ScheduleData => {
    const next = parseAndNormalizeAiSchedule(
      extractPlanJsonText(rawText),
      currentConfig,
      currentSchedule,
    );
    currentSchedule = next;
    saveSchedule(currentSchedule, true);
    return currentSchedule;
  };

  const createAndStoreNote = (
    videoId: string,
    timestampSec: number,
    text: string,
    meta?: VideoNoteMeta,
  ): VideoNote => {
    const source = meta?.source === 'local' || meta?.source === 'bilibili' ? meta.source : undefined;
    const webUrl =
      typeof meta?.webUrl === 'string' && meta.webUrl.trim() ? meta.webUrl.trim() : undefined;
    const lessonTitle =
      typeof meta?.lessonTitle === 'string' && meta.lessonTitle.trim()
        ? meta.lessonTitle.trim()
        : undefined;
    const note: VideoNote = {
      id: `note_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      videoId: String(videoId ?? ''),
      timestampSec: Math.max(0, Math.round(Number(timestampSec) || 0)),
      text: String(text ?? '').trim(),
      createdAt: new Date().toISOString(),
      ...(source ? { source } : {}),
      ...(webUrl ? { webUrl } : {}),
      ...(lessonTitle ? { lessonTitle } : {}),
    };
    currentProgress = { ...currentProgress, notes: [note, ...currentProgress.notes] };
    saveProgress(currentProgress);
    return note;
  };

  const createAndStoreMistake = (item: MistakeDraft): MistakeItem => {
    let imageFile = item.imageFile;
    if (!imageFile && item.imageDataUrl) {
      imageFile = saveMistakeImageDataUrl(item.imageDataUrl);
    }
    const today = todayIsoLocal();
    const isFlashcard = item.cardKind === 'flashcard';
    const mistake: MistakeItem = {
      id: `mis_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      createdAt: new Date().toISOString(),
      title: item.title,
      stage: item.stage,
      category: item.category,
      unitLabel: item.unitLabel,
      source: item.source,
      tags: Array.isArray(item.tags) ? item.tags : [],
      note: item.note,
      imageFile,
      reviewCount: 0,
      nextReviewDate: isFlashcard ? today : addDaysIso(today, 1),
      mastered: false,
      ...(item.cardKind ? { cardKind: item.cardKind } : {}),
      ...(typeof item.answer === 'string' ? { answer: item.answer } : {}),
      ...(item.fsrs ? { fsrs: item.fsrs } : {}),
      ...(item.sourceNotePageId ? { sourceNotePageId: item.sourceNotePageId } : {}),
      ...(item.sourceNoteBlockId ? { sourceNoteBlockId: item.sourceNoteBlockId } : {}),
      ...(item.sourceBookId ? { sourceBookId: item.sourceBookId } : {}),
      ...(typeof item.sourcePdfPage === 'number' ? { sourcePdfPage: item.sourcePdfPage } : {}),
      ...(item.sourceVideoId ? { sourceVideoId: item.sourceVideoId } : {}),
      ...(typeof item.sourceVideoSec === 'number' ? { sourceVideoSec: item.sourceVideoSec } : {}),
      ...(item.sourceWebUrl ? { sourceWebUrl: item.sourceWebUrl } : {}),
    };
    currentMistakes = [mistake, ...currentMistakes];
    saveMistakes(currentMistakes);
    return mistake;
  };

  let scope!: StudioHandlerScope;

  const bridge = new DshBridgeManager({
    projectDir: ctx.projectDir,
    getConfig: () => currentConfig,
    getSchedule: () => currentSchedule ?? createEmptySchedule(currentConfig),
    getProgress: () => currentProgress,
    getMistakes: () => currentMistakes,
    getUserPlugins: () => currentUserPlugins,
    addNote: (input) =>
      createAndStoreNote(input.videoId, input.timestampSec, input.text, {
        source: input.source,
        webUrl: input.webUrl,
        lessonTitle: input.lessonTitle,
      }),
    addMistake: (input) =>
      createAndStoreMistake({
        title: input.title,
        stage: input.stage ?? 'foundation',
        category: input.category ?? '其他',
        unitLabel: input.unitLabel ?? 'DSH 助手',
        source: input.source ?? '其他',
        tags: input.tags ?? [],
        note: input.note ?? '',
        ...(input.imageDataUrl ? { imageDataUrl: input.imageDataUrl } : {}),
      }),
    importFiles: (paths) => importFilesIntoStudio(paths, createFileImporterDeps(scope)),
    emitToRenderer: (channel, payload) => sendToRenderer(channel, payload),
  });

  scope = {
    projectDir: ctx.projectDir,
    assetsDir: ctx.assetsDir,
    getMediaOrigin: () => ctx.getMediaOrigin(),
    getMainWindow: () => ctx.getMainWindow(),
    isFullScreen: ctx.isFullScreen,
    setFullScreen: ctx.setFullScreen,
    sendToRenderer,
    getConfig: () => currentConfig,
    saveConfig: (next) => {
      currentConfig = saveConfig(next);
      syncNativeTheme(currentConfig.theme);
      return currentConfig;
    },
    getCatalog: () => currentCatalog,
    setCatalog: (catalog) => {
      currentCatalog = catalog;
      saveCatalog(catalog);
    },
    getSchedule: () => currentSchedule,
    setSchedule: (schedule, saveUndoSnapshot = false) => {
      currentSchedule = schedule;
      saveSchedule(schedule, saveUndoSnapshot);
    },
    getProgress: () => currentProgress,
    setProgress: (progress) => {
      currentProgress = progress;
      saveProgress(progress);
    },
    getMistakes: () => currentMistakes,
    setMistakes: (mistakes) => {
      currentMistakes = mistakes;
      saveMistakes(mistakes);
    },
    getAiMessages: () => currentAiMessages,
    setAiMessages: (messages) => {
      currentAiMessages = messages;
      saveAiMessages(currentAiMessages);
    },
    getAiMemory: () => currentAiMemory,
    setAiMemory: (data) => {
      currentAiMemory = saveAiMemory(data);
      return currentAiMemory;
    },
    getCustomBoards: () => currentCustomBoards,
    setCustomBoards: (boards) => {
      currentCustomBoards = boards;
      saveCustomBoards(currentCustomBoards);
    },
    getNotesWorkspace: () => currentNotesWorkspace,
    setNotesWorkspace: (data) => {
      currentNotesWorkspace = data;
      saveNotesWorkspace(currentNotesWorkspace);
    },
    getUserPlugins: () => currentUserPlugins,
    refreshUserPlugins: () => {
      currentUserPlugins = scanUserPlugins(ctx.getMediaOrigin());
      return currentUserPlugins;
    },
    ensureCatalogAndSchedule,
    rescanCatalogForRoots,
    applyPlanText,
    createAndStoreNote,
    createAndStoreMistake,
    syncNativeTheme,
    bridge,
  };

  // ---- 外部 AI Agent 修改 data/schedule.json 或 data/config.json 时热重载 ----
  try {
    disposers.push(
      watchExternalData(({ schedule, config }) => {
        currentConfig = config;
        syncNativeTheme(currentConfig.theme);
        currentSchedule = {
          ...schedule,
          summary: computeScheduleSummary(schedule.days, config.targetDate),
        };
        sendToRenderer('study:schedule-external-update', {
          schedule: currentSchedule,
          config: currentConfig,
        });
        void bridge.syncWithConfig(currentConfig);
      }),
    );
  } catch {
    // ignore watcher failures
  }

  // ---- 监听用户插件目录变化，350ms 防抖后通知前端热重载 ----
  try {
    disposers.push(
      watchUserPlugins((plugins) => {
        currentUserPlugins = plugins;
        sendToRenderer('study:plugins-changed', plugins);
      }, ctx.getMediaOrigin()),
    );
  } catch {
    // ignore watcher failures
  }

  // ---- 按域注册全部通道 ----
  registerCoreHandlers(scope);
  registerImporterHandlers(scope);
  registerPluginHandlers(scope);
  registerDshBridgeHandlers(scope);

  // ---- DSH Bridge 仅在 enabled && enableLocalBridge 时启动（默认静默）----
  await bridge.syncWithConfig(currentConfig);

  return {
    getMediaRoots: () => [...currentConfig.roots],
    getConfig: () => currentConfig,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const stop of disposers.splice(0).reverse()) {
        try {
          stop();
        } catch {
          // ignore
        }
      }
      try {
        bridge.stop();
      } catch {
        // ignore
      }
    },
  };
}

// ============================================================================
// 核心域：计划 / 进度 / 错题 / 备份 / 窗口 / 剪贴板 / AI 辅助
// ============================================================================

export function registerCoreHandlers(scope: StudioHandlerScope): void {
  let savedClipboardText: string | null = null;

  ipcMain.handle('study:bootstrap', async (): Promise<StudioBootstrap> => {
    const { catalog, schedule } = await scope.ensureCatalogAndSchedule();
    return {
      mediaOrigin: scope.getMediaOrigin(),
      dataDir: DATA_DIR,
      projectDir: scope.projectDir,
      config: scope.getConfig(),
      catalog,
      schedule,
      progress: scope.getProgress(),
      mistakes: scope.getMistakes(),
      aiMessages: scope.getAiMessages(),
      aiMemory: scope.getAiMemory(),
      customBoards: scope.getCustomBoards(),
      notesWorkspace: scope.getNotesWorkspace(),
      userPlugins: scope.refreshUserPlugins(),
      dshStatus: await scope.bridge.getStatus(),
    };
  });

  ipcMain.handle('study:pickStudyFolders', async (): Promise<string[]> => {
    const res = await openDialog(scope, {
      title: '选择你的课程 / 学习资料文件夹（可多选）',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (res.canceled || !res.filePaths.length) return [];
    return res.filePaths;
  });

  ipcMain.handle('study:pickAndImportScheduleFile', async (): Promise<ScheduleData | null> => {
    const res = await openDialog(scope, {
      title: '上传 AI 生成的学习计划文件（支持 .json / .txt / .md）',
      properties: ['openFile'],
      filters: [
        { name: '计划文件 (JSON / Markdown / TXT)', extensions: ['json', 'md', 'txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf8');
    return scope.applyPlanText(raw);
  });

  ipcMain.handle(
    'study:saveCustomBoard',
    async (_event, tabId: string, cards: CustomBoardCard[]): Promise<CustomBoardsData> => {
      const next = {
        ...scope.getCustomBoards(),
        [tabId]: Array.isArray(cards) ? cards : [],
      };
      scope.setCustomBoards(next);
      return scope.getCustomBoards();
    },
  );

  ipcMain.handle('study:loadNotesWorkspace', async (): Promise<NotesWorkspaceData> => {
    return scope.getNotesWorkspace();
  });

  ipcMain.handle(
    'study:saveNotesWorkspace',
    async (_event, data: NotesWorkspaceData): Promise<NotesWorkspaceData> => {
      if (data && typeof data === 'object' && Array.isArray(data.pages)) {
        scope.setNotesWorkspace(data);
      }
      return scope.getNotesWorkspace();
    },
  );

  ipcMain.handle(
    'study:saveNoteImage',
    async (_event, dataUrl: string): Promise<string | null> => {
      if (typeof dataUrl !== 'string' || !dataUrl.trim()) return null;
      return saveNoteImageDataUrl(dataUrl) ?? null;
    },
  );

  ipcMain.handle(
    'study:exportNoteMarkdown',
    async (_event, title: string, markdown: string): Promise<{ savedPath: string } | null> => {
      const safeTitle = (title || 'study-note')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .trim()
        .slice(0, 60) || 'study-note';
      const res = await saveDialog(scope, {
        title: '导出 Notion 笔记为 Markdown',
        defaultPath: `${safeTitle}.md`,
        filters: [
          { name: 'Markdown 文档 (*.md)', extensions: ['md'] },
          { name: '纯文本 (*.txt)', extensions: ['txt'] },
        ],
      });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, typeof markdown === 'string' ? markdown : '', 'utf8');
      return { savedPath: res.filePath };
    },
  );

  ipcMain.handle('study:rescanLibrary', async () => {
    const config = scope.getConfig();
    const catalog = await scope.rescanCatalogForRoots(config.roots);
    const schedule = generateSchedule(catalog, config, scope.getSchedule(), 'auto');
    scope.setSchedule(schedule, true);
    return { catalog, schedule };
  });

  ipcMain.handle('study:loadSampleSchedule', async () => {
    const baseCatalog = scope.getCatalog() ?? createEmptyCatalog();
    const nextCatalog = stripLegacySampleVideoFromCatalog(baseCatalog);
    scope.setCatalog(nextCatalog);
    const nextSchedule = createSampleSchedule(scope.getConfig(), true);
    scope.setSchedule(nextSchedule, true);
    return { catalog: nextCatalog, schedule: nextSchedule };
  });

  ipcMain.handle('study:importScheduleJson', async (_event, rawJson: string) => {
    const next = parseAndNormalizeAiSchedule(rawJson, scope.getConfig(), scope.getSchedule());
    scope.setSchedule(next, true);
    return next;
  });

  ipcMain.handle('study:mutateSchedule', async (_event, action: ScheduleMutationAction) => {
    const { schedule } = await scope.ensureCatalogAndSchedule();
    const next = mutateSchedulePlan(schedule, scope.getConfig(), action);
    scope.setSchedule(next, true);
    return next;
  });

  ipcMain.handle(
    'study:resolveBiliCourse',
    async (_event, urlOrBvid: string): Promise<BiliCoursePreview> => {
      return resolveBiliCourse(urlOrBvid);
    },
  );

  ipcMain.handle(
    'study:importBiliCourseSchedule',
    async (_event, options: BiliScheduleImportOptions): Promise<ScheduleData> => {
      const { schedule } = await scope.ensureCatalogAndSchedule();
      const next = buildScheduleFromBiliCourse(options, scope.getConfig(), schedule);
      scope.setSchedule(next, true);
      return next;
    },
  );

  ipcMain.handle('study:exportBackup', async () => {
    const today = todayIsoLocal();
    const res = await saveDialog(scope, {
      title: '导出 Study Studio 学习档案备份',
      defaultPath: `study-studio-backup-${today}.json`,
      filters: [{ name: 'Study Studio 备份文件 (*.json)', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const { schedule } = await scope.ensureCatalogAndSchedule();
    const config = scope.getConfig();
    const safeConfig: StudioConfig = {
      ...config,
      ai: { ...config.ai, apiKey: '' },
    };
    const bundle = {
      schema: 'study-studio-backup-v1',
      exportedAt: new Date().toISOString(),
      config: safeConfig,
      schedule,
      progress: scope.getProgress(),
      mistakes: scope.getMistakes(),
      customBoards: scope.getCustomBoards(),
      aiMemory: scope.getAiMemory(),
    };
    fs.writeFileSync(res.filePath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
    return { savedPath: res.filePath };
  });

  ipcMain.handle('study:importBackup', async () => {
    const res = await openDialog(scope, {
      title: '选择 Study Studio 学习档案备份文件',
      properties: ['openFile'],
      filters: [{ name: 'Study Studio 备份文件 (*.json)', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf8');
    let parsed: {
      schema?: string;
      config?: Partial<StudioConfig>;
      schedule?: ScheduleData;
      progress?: Partial<ProgressData>;
      mistakes?: MistakeItem[];
      customBoards?: CustomBoardsData;
      aiMemory?: AiMemoryData;
    };
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch (error) {
      throw new Error(`备份文件不是合法 JSON：${errorMessage(error)}`);
    }
    if (!parsed || parsed.schema !== 'study-studio-backup-v1') {
      throw new Error('不是有效的 Study Studio 备份文件（schema 不匹配）');
    }
    if (parsed.config && typeof parsed.config === 'object') {
      const cur = scope.getConfig();
      const pc = parsed.config;
      const nextCfg: StudioConfig = {
        ...cur,
        ...pc,
        ratios: pc.ratios ? { ...cur.ratios, ...pc.ratios } : cur.ratios,
        appearance: pc.appearance ? { ...cur.appearance, ...pc.appearance } : cur.appearance,
        ai: {
          ...cur.ai,
          ...(pc.ai ?? {}),
          apiKey: cur.ai.apiKey,
        },
        plugins: {
          enabledPlugins: { ...cur.plugins.enabledPlugins, ...(pc.plugins?.enabledPlugins ?? {}) },
          pluginSettings: { ...cur.plugins.pluginSettings, ...(pc.plugins?.pluginSettings ?? {}) },
        },
        dshBridge: { ...cur.dshBridge, ...(pc.dshBridge ?? {}) },
      };
      scope.saveConfig(nextCfg);
      await scope.bridge.syncWithConfig(scope.getConfig());
    }
    if (parsed.schedule && Array.isArray(parsed.schedule.days)) {
      const nextSchedule: ScheduleData = {
        ...parsed.schedule,
        summary: computeScheduleSummary(parsed.schedule.days, scope.getConfig().targetDate),
      };
      scope.setSchedule(nextSchedule, true);
    }
    if (parsed.progress && typeof parsed.progress === 'object') {
      scope.setProgress({
        videoPositions: parsed.progress.videoPositions ?? {},
        pdfPages: parsed.progress.pdfPages ?? {},
        notes: Array.isArray(parsed.progress.notes) ? parsed.progress.notes : [],
        dailyFocusSec: parsed.progress.dailyFocusSec ?? {},
      });
    }
    if (Array.isArray(parsed.mistakes)) {
      scope.setMistakes(parsed.mistakes);
    }
    if (parsed.customBoards && typeof parsed.customBoards === 'object') {
      scope.setCustomBoards(parsed.customBoards);
    }
    if (parsed.aiMemory && typeof parsed.aiMemory === 'object') {
      scope.setAiMemory(parsed.aiMemory);
    }
    return {
      restored: true,
      summary: `已恢复 ${scope.getSchedule()?.days.length ?? 0} 天计划、${scope.getMistakes().length} 条复盘`,
    };
  });

  ipcMain.handle(
    'study:updateConfig',
    async (_event, patch: StudioConfigPatch, regenerateSchedule = false) => {
      const prev = scope.getConfig();
      const prevRootsKey = JSON.stringify(prev.roots);
      const prevTargetDate = prev.targetDate;
      const safePatch = patch && typeof patch === 'object' ? patch : {};

      const nextConfig: StudioConfig = {
        ...prev,
        ...safePatch,
        ratios: safePatch.ratios ? { ...prev.ratios, ...safePatch.ratios } : prev.ratios,
        appearance: safePatch.appearance
          ? { ...prev.appearance, ...safePatch.appearance }
          : prev.appearance,
        ai: safePatch.ai ? { ...prev.ai, ...safePatch.ai } : prev.ai,
        plugins: safePatch.plugins
          ? {
              enabledPlugins: {
                ...prev.plugins.enabledPlugins,
                ...(safePatch.plugins.enabledPlugins ?? {}),
              },
              pluginSettings: {
                ...prev.plugins.pluginSettings,
                ...(safePatch.plugins.pluginSettings ?? {}),
              },
            }
          : prev.plugins,
        dshBridge: safePatch.dshBridge
          ? { ...prev.dshBridge, ...safePatch.dshBridge }
          : prev.dshBridge,
        studyPrefs: safePatch.studyPrefs
          ? { ...(prev.studyPrefs ?? {}), ...safePatch.studyPrefs } as StudioConfig['studyPrefs']
          : prev.studyPrefs,
        labs: safePatch.labs
          ? { ...(prev.labs ?? {}), ...safePatch.labs } as StudioConfig['labs']
          : prev.labs,
        sidebarLabels:
          safePatch.sidebarLabels !== undefined
            ? (() => {
                const merged: Record<string, string> = { ...(prev.sidebarLabels ?? {}) };
                for (const [k, v] of Object.entries(safePatch.sidebarLabels)) {
                  const clean = (v || '').trim().slice(0, 20);
                  if (clean) merged[k] = clean;
                  else delete merged[k];
                }
                return Object.keys(merged).length > 0 ? merged : undefined;
              })()
            : prev.sidebarLabels,
        shortcuts:
          safePatch.shortcuts !== undefined
            ? (() => {
                const merged: Record<string, string> = { ...(prev.shortcuts ?? {}) };
                for (const [k, v] of Object.entries(safePatch.shortcuts)) {
                  const clean = (v || '').trim().slice(0, 32);
                  if (clean) merged[k] = clean;
                  else delete merged[k];
                }
                return Object.keys(merged).length > 0 ? merged : undefined;
              })()
            : prev.shortcuts,
      };

      const saved = scope.saveConfig(nextConfig);
      await scope.bridge.syncWithConfig(saved);

      const rootsChanged = JSON.stringify(saved.roots) !== prevRootsKey;
      if (rootsChanged) {
        await scope.rescanCatalogForRoots(saved.roots);
      }

      const ensured = await scope.ensureCatalogAndSchedule();
      let schedule: ScheduleData = ensured.schedule;
      if (regenerateSchedule || rootsChanged || !schedule) {
        schedule = generateSchedule(ensured.catalog, saved, schedule, 'user');
        scope.setSchedule(schedule, true);
      } else if (saved.targetDate !== prevTargetDate) {
        schedule = {
          ...schedule,
          summary: computeScheduleSummary(schedule.days, saved.targetDate),
        };
        scope.setSchedule(schedule, false);
      }

      return { config: saved, schedule };
    },
  );

  ipcMain.handle(
    'study:toggleBlockDone',
    async (_event, date: string, blockId: string, done: boolean, actualMin?: number) => {
      const { schedule } = await scope.ensureCatalogAndSchedule();
      const next = applyToggleBlockDone(
        schedule,
        scope.getConfig().targetDate,
        date,
        blockId,
        done,
        actualMin,
      );
      scope.setSchedule(next, false);
      return next;
    },
  );

  ipcMain.handle('study:toggleLowEnergyDay', async (_event, date: string, enable: boolean) => {
    const { schedule } = await scope.ensureCatalogAndSchedule();
    const next = applyToggleLowEnergyDay(schedule, scope.getConfig(), date, enable);
    scope.setSchedule(next, true);
    return next;
  });

  ipcMain.handle('study:undoSchedule', async () => {
    const prev = loadUndoSchedule();
    if (!prev) return null;
    const next: ScheduleData = {
      ...prev,
      summary: computeScheduleSummary(prev.days, scope.getConfig().targetDate),
    };
    scope.setSchedule(next, false);
    clearUndoSchedule();
    return next;
  });

  ipcMain.handle(
    'study:saveVideoProgress',
    async (_event, videoId: string, currentSec: number, durationSec: number, completed?: boolean) => {
      const progress = scope.getProgress();
      const safeDur = Math.max(0, Math.round(durationSec || 0));
      const safeCur = Math.max(0, Math.round(currentSec || 0));
      const prevDone = Boolean(progress.videoPositions[videoId]?.completed);
      const isDone =
        typeof completed === 'boolean'
          ? completed
          : prevDone || (safeDur > 0 && safeCur / safeDur >= 0.92);

      scope.setProgress({
        ...progress,
        videoPositions: {
          ...progress.videoPositions,
          [videoId]: {
            currentSec: safeCur,
            durationSec: safeDur,
            completed: isDone,
            updatedAt: new Date().toISOString(),
          },
        },
      });
      return scope.getProgress();
    },
  );

  ipcMain.handle('study:savePdfPage', async (_event, bookId: string, page: number) => {
    const progress = scope.getProgress();
    scope.setProgress({
      ...progress,
      pdfPages: {
        ...progress.pdfPages,
        [bookId]: Math.max(1, Math.floor(page || 1)),
      },
    });
    return scope.getProgress();
  });

  ipcMain.handle(
    'study:addVideoNote',
    async (
      _event,
      videoId: string,
      timestampSec: number,
      text: string,
      meta?: VideoNoteMeta,
    ): Promise<VideoNote[]> => {
      scope.createAndStoreNote(videoId, timestampSec, text, meta);
      return scope.getProgress().notes;
    },
  );

  ipcMain.handle('study:deleteVideoNote', async (_event, noteId: string): Promise<VideoNote[]> => {
    const progress = scope.getProgress();
    scope.setProgress({
      ...progress,
      notes: progress.notes.filter((n) => n.id !== noteId),
    });
    return scope.getProgress().notes;
  });

  ipcMain.handle('study:addFocusSeconds', async (_event, date: string, deltaSec: number) => {
    const progress = scope.getProgress();
    const safeDelta = Math.max(0, Math.floor(deltaSec));
    const prevSec = progress.dailyFocusSec[date] ?? 0;
    scope.setProgress({
      ...progress,
      dailyFocusSec: {
        ...progress.dailyFocusSec,
        [date]: prevSec + safeDelta,
      },
    });
    return scope.getProgress();
  });

  ipcMain.handle(
    'study:addMistake',
    async (
      _event,
      item: Omit<MistakeItem, 'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'> & {
        imageDataUrl?: string;
      },
    ): Promise<MistakeItem[]> => {
      scope.createAndStoreMistake(item);
      return scope.getMistakes();
    },
  );

  ipcMain.handle(
    'study:updateMistake',
    async (_event, id: string, patch: Partial<MistakeItem>): Promise<MistakeItem[]> => {
      scope.setMistakes(
        scope.getMistakes().map((m) => (m.id === id ? { ...m, ...patch, id: m.id } : m)),
      );
      return scope.getMistakes();
    },
  );

  ipcMain.handle('study:deleteMistake', async (_event, id: string): Promise<MistakeItem[]> => {
    const target = scope.getMistakes().find((m) => m.id === id);
    if (target?.imageFile) removeMistakeImageFile(target.imageFile);
    scope.setMistakes(scope.getMistakes().filter((m) => m.id !== id));
    return scope.getMistakes();
  });

  ipcMain.handle('study:deleteMistakesBatch', async (_event, ids: string[]): Promise<MistakeItem[]> => {
    const idSet = new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
    if (idSet.size === 0) return scope.getMistakes();
    const all = scope.getMistakes();
    for (const item of all) {
      if (idSet.has(item.id) && item.imageFile) {
        removeMistakeImageFile(item.imageFile);
      }
    }
    scope.setMistakes(all.filter((m) => !idSet.has(m.id)));
    return scope.getMistakes();
  });

  ipcMain.handle('study:saveAiMessages', async (_event, messages: AiChatMessage[]): Promise<void> => {
    scope.setAiMessages(Array.isArray(messages) ? messages.slice(-80) : []);
  });

  ipcMain.handle('study:loadAiMemory', async (): Promise<AiMemoryData> => {
    return scope.getAiMemory();
  });

  ipcMain.handle('study:saveAiMemory', async (_event, data: AiMemoryData): Promise<AiMemoryData> => {
    return scope.setAiMemory(data);
  });

  ipcMain.handle('study:openExternalFile', async (_event, filePath: string): Promise<void> => {
    const target = typeof filePath === 'string' ? filePath.trim() : '';
    if (!target) return;
    // The same bridge is used for local files and web links. Only http(s) URLs
    // may leave the app; other external protocols stay blocked.
    if (/^https?:\/\//i.test(target)) {
      await shell.openExternal(new URL(target).toString());
      return;
    }
    await shell.openPath(path.resolve(target));
  });

  ipcMain.handle('study:openDataFolder', async (): Promise<void> => {
    ensureDataDirs();
    await shell.openPath(DATA_DIR);
  });

  ipcMain.handle('study:prepareAskAi', async (_event, payload: AskAiPayload) => {
    let capturedImage: NativeImage | null = null;
    const mainWindow = scope.getMainWindow();
    if (payload.captureRect && mainWindow && !mainWindow.isDestroyed()) {
      const rect = {
        x: Math.max(0, Math.round(payload.captureRect.x)),
        y: Math.max(0, Math.round(payload.captureRect.y)),
        width: Math.max(1, Math.round(payload.captureRect.width)),
        height: Math.max(1, Math.round(payload.captureRect.height)),
      };
      try {
        const img = await mainWindow.webContents.capturePage(rect);
        if (!img.isEmpty()) capturedImage = img;
      } catch {
        capturedImage = null;
      }
    } else if (payload.imageDataUrl) {
      try {
        const img = nativeImage.createFromDataURL(payload.imageDataUrl);
        if (!img.isEmpty()) capturedImage = img;
      } catch {
        capturedImage = null;
      }
    }

    let copiedImage = false;
    let imageDataUrl: string | undefined = payload.imageDataUrl;
    let savedMistakeId: string | undefined;

    try {
      savedClipboardText = clipboard.readText();
    } catch {
      savedClipboardText = null;
    }

    if (capturedImage) {
      const pngBuf = capturedImage.toPNG();
      imageDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
      clipboard.writeImage(capturedImage);
      copiedImage = true;

      if (payload.saveToMistake) {
        const imageFile = saveMistakeImageBuffer(pngBuf);
        const mistake = scope.createAndStoreMistake({
          ...payload.saveToMistake,
          imageFile,
        });
        savedMistakeId = mistake.id;
      }
    } else if (payload.contextText.trim()) {
      clipboard.writeText(payload.contextText);
    }

    return {
      copiedImage,
      copiedText: !copiedImage && Boolean(payload.contextText.trim()),
      imageDataUrl,
      savedMistakeId,
      contextPreview: payload.contextText.slice(0, 120),
    };
  });

  ipcMain.handle('study:setClipboardText', async (_event, text: string): Promise<void> => {
    clipboard.writeText(typeof text === 'string' ? text : '');
  });

  ipcMain.handle('study:readClipboardText', async (): Promise<string> => {
    try {
      return clipboard.readText() || '';
    } catch {
      return '';
    }
  });

  ipcMain.handle('study:restoreClipboard', async (): Promise<void> => {
    if (savedClipboardText !== null) {
      try {
        clipboard.writeText(savedClipboardText);
      } catch {
        // ignore
      }
      savedClipboardText = null;
    }
  });

  ipcMain.handle('study:listCaptureSources', async (): Promise<CaptureSourceItem[]> => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: 440, height: 260 },
        fetchWindowIcons: true,
      });
      return sources
        .filter((s) => Boolean(s.name && s.name.trim()) && !s.thumbnail.isEmpty())
        .map((s) => {
          const icon = s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : undefined;
          return {
            id: s.id,
            name: s.name.trim(),
            kind: s.id.startsWith('screen:') ? ('screen' as const) : ('window' as const),
            thumbnailDataUrl: s.thumbnail.toDataURL(),
            ...(icon ? { appIconDataUrl: icon } : {}),
          };
        });
    } catch (err) {
      console.warn('[Study Studio] 获取可截取窗口列表失败：', err);
      return [];
    }
  });

  ipcMain.handle(
    'study:captureSourceImage',
    async (_event, sourceId: string): Promise<string | null> => {
      if (typeof sourceId !== 'string' || !sourceId.trim()) return null;
      try {
        const isScreen = sourceId.startsWith('screen:');
        const sources = await desktopCapturer.getSources({
          types: [isScreen ? 'screen' : 'window'],
          thumbnailSize: { width: 2560, height: 1440 },
          fetchWindowIcons: false,
        });
        const matched = sources.find((s) => s.id === sourceId);
        if (!matched || matched.thumbnail.isEmpty()) return null;
        return matched.thumbnail.toDataURL();
      } catch (err) {
        console.warn('[Study Studio] 截取目标窗口高清图失败：', err);
        return null;
      }
    },
  );

  ipcMain.handle(
    'study:windowControl',
    async (
      _event,
      action: 'minimize' | 'maximize' | 'close' | 'toggle-fullscreen' | 'enter-fullscreen' | 'exit-fullscreen' | 'focus-main',
    ) => {
      const win = scope.getMainWindow();
      if (!win || win.isDestroyed()) return;
      if (action === 'minimize') win.minimize();
      else if (action === 'maximize') {
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
      } else if (action === 'enter-fullscreen') {
        if (scope.setFullScreen) scope.setFullScreen(true);
        else win.setFullScreen(true);
      } else if (action === 'toggle-fullscreen') {
        const curFs = scope.isFullScreen
          ? scope.isFullScreen()
          : win.isFullScreen() || win.isSimpleFullScreen();
        if (scope.setFullScreen) scope.setFullScreen(!curFs);
        else win.setFullScreen(!curFs);
      } else if (action === 'exit-fullscreen') {
        if (scope.setFullScreen) scope.setFullScreen(false);
        else if (win.isFullScreen() || win.isSimpleFullScreen()) win.setFullScreen(false);
      } else if (action === 'focus-main') {
        win.webContents.focus();
      } else if (action === 'close') win.close();
    },
  );

  ipcMain.handle('study:getWindowState', async () => {
    const win = scope.getMainWindow();
    const alive = Boolean(win && !win.isDestroyed());
    return {
      isMaximized: Boolean(alive && win!.isMaximized()),
      isFullScreen: scope.isFullScreen
        ? scope.isFullScreen()
        : Boolean(alive && (win!.isFullScreen() || win!.isSimpleFullScreen())),
    };
  });
}

// ============================================================================
// 导入域：任务草稿落盘 / 统一文件导入
// ============================================================================

export function registerImporterHandlers(scope: StudioHandlerScope): void {
  const fileDeps = createFileImporterDeps(scope);

  ipcMain.handle(
    'study:importTaskDraft',
    async (_event, options: TaskImportCommitOptions): Promise<ScheduleData> => {
      const { schedule } = await scope.ensureCatalogAndSchedule();
      const next = buildScheduleFromTaskDraft(options, scope.getConfig(), schedule);
      scope.setSchedule(next, true);
      return next;
    },
  );

  ipcMain.handle(
    'study:importFiles',
    async (_event, filePaths: string[]): Promise<FileImportSummary> => {
      return importFilesIntoStudio(filePaths, fileDeps);
    },
  );

  ipcMain.handle(
    'study:pickAndImportFiles',
    async (_event, filterKind?: 'any' | 'pdf' | 'plan' | 'image'): Promise<FileImportSummary | null> => {
      const kind: 'any' | 'pdf' | 'plan' | 'image' =
        filterKind === 'pdf' || filterKind === 'plan' || filterKind === 'image' ? filterKind : 'any';
      const filterMap: Record<
        'any' | 'pdf' | 'plan' | 'image',
        { title: string; filters: Array<{ name: string; extensions: string[] }> }
      > = {
        any: {
          title: '选择要导入的学习资料（视频 / PDF / 计划文件 / 图片）',
          filters: [
            {
              name: '支持的学习资料 (视频 / PDF / 计划 / 图片)',
              extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'pdf', 'json', 'md', 'txt', 'png', 'jpg', 'jpeg', 'webp'],
            },
            { name: '所有文件', extensions: ['*'] },
          ],
        },
        pdf: {
          title: '选择要导入的 PDF 书籍 / 讲义',
          filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
        },
        plan: {
          title: '选择学习计划文件（支持 .json / .md / .txt）',
          filters: [{ name: '学习计划文件 (JSON / Markdown / TXT)', extensions: ['json', 'md', 'txt'] }],
        },
        image: {
          title: '选择要收进复盘本或问 AI 的错题图片',
          filters: [{ name: '图片 (PNG / JPG / WEBP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        },
      };
      const config = filterMap[kind];
      const res = await openDialog(scope, {
        title: config.title,
        properties: ['openFile', 'multiSelections'],
        filters: config.filters,
      });
      if (res.canceled || !res.filePaths.length) return null;
      return importFilesIntoStudio(res.filePaths, fileDeps);
    },
  );
}

// ============================================================================
// 插件域：用户插件列表 / 打开目录 / 脚手架生成 / 删除
// ============================================================================

export function registerPluginHandlers(scope: StudioHandlerScope): void {
  ipcMain.handle('study:listUserPlugins', async (): Promise<UserPluginRecord[]> => {
    return scope.refreshUserPlugins();
  });

  ipcMain.handle('study:openPluginsFolder', async (): Promise<void> => {
    ensureDataDirs();
    fs.mkdirSync(PLUGINS_DIR, { recursive: true });
    await shell.openPath(PLUGINS_DIR);
  });

  ipcMain.handle(
    'study:scaffoldUserPlugin',
    async (
      _event,
      input: {
        id: string;
        name: string;
        description: string;
        entryType: 'html-widget' | 'web' | 'board';
        webUrl?: string;
      },
    ): Promise<UserPluginRecord> => {
      const record = scaffoldUserPlugin(input, scope.getMediaOrigin());
      scope.refreshUserPlugins();
      return record;
    },
  );

  ipcMain.handle(
    'study:installAiHtmlPlugin',
    async (
      _event,
      input: {
        id: string;
        name: string;
        sidebarTitle?: string;
        description?: string;
        icon?: string;
        html: string;
      },
    ): Promise<UserPluginRecord> => {
      const record = installAiHtmlPlugin(
        {
          ...input,
          icon: input.icon as import('../../src/types/plugin').PluginIconId | undefined,
        },
        scope.getMediaOrigin(),
      );
      const prev = scope.getConfig();
      const nextEnabled = { ...(prev.plugins?.enabledPlugins ?? {}), [record.manifest.id]: true };
      scope.saveConfig({
        ...prev,
        plugins: { ...prev.plugins, enabledPlugins: nextEnabled },
      });
      scope.refreshUserPlugins();
      return record;
    },
  );

  ipcMain.handle('study:deleteUserPlugin', async (_event, pluginId: string): Promise<UserPluginRecord[]> => {
    // sanitizePluginId 仅用于输入合法性提示；deleteUserPlugin 自身还会做严格目录内校验
    const trimmed = typeof pluginId === 'string' ? pluginId.trim() : '';
    if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
      throw new Error('插件 ID 无效');
    }
    try {
      sanitizePluginId(trimmed);
    } catch {
      // 允许删除 manifest.id 与合法目录名不完全一致的既有插件（仍由 loader 做安全校验）
    }
    deleteUserPlugin(trimmed);
    return scope.refreshUserPlugins();
  });
}

// ============================================================================
// DSH Bridge 域：状态 / 配置 / 技能安装卸载 / 上下文同步
// ============================================================================

export function registerDshBridgeHandlers(scope: StudioHandlerScope): void {
  ipcMain.handle('study:getDshStatus', async () => {
    return scope.bridge.getStatus();
  });

  ipcMain.handle(
    'study:updateDshBridge',
    async (_event, patch: Partial<DshBridgeConfig>) => {
      const cur = scope.getConfig();
      const cleanPatch: Partial<DshBridgeConfig> = {};
      if (patch && typeof patch === 'object') {
        if (typeof patch.enabled === 'boolean') cleanPatch.enabled = patch.enabled;
        if (patch.mode === 'auto-detect' || patch.mode === 'manual-url' || patch.mode === 'managed') {
          cleanPatch.mode = patch.mode;
        }
        if (typeof patch.manualUrl === 'string') cleanPatch.manualUrl = patch.manualUrl;
        if (typeof patch.workspacePath === 'string') cleanPatch.workspacePath = patch.workspacePath;
        if (typeof patch.enableLocalBridge === 'boolean') {
          cleanPatch.enableLocalBridge = patch.enableLocalBridge;
        }
        if (typeof patch.bridgePort === 'number' && Number.isFinite(patch.bridgePort)) {
          cleanPatch.bridgePort = Math.round(patch.bridgePort);
        }
        if (typeof patch.autoSyncContext === 'boolean') {
          cleanPatch.autoSyncContext = patch.autoSyncContext;
        }
      }
      const saved = scope.saveConfig({
        ...cur,
        dshBridge: { ...cur.dshBridge, ...cleanPatch },
      });
      await scope.bridge.syncWithConfig(saved);
      return { config: saved, status: await scope.bridge.getStatus() };
    },
  );

  ipcMain.handle('study:installDshSkill', async () => {
    return installDshSkill(scope.projectDir);
  });

  ipcMain.handle('study:uninstallDshSkill', async () => {
    return uninstallDshSkill();
  });

  ipcMain.handle(
    'study:syncActiveContext',
    async (_event, ctx: ActiveStudyContextState): Promise<void> => {
      scope.bridge.syncActiveContext(ctx);
    },
  );
}
