/**
 * ============================================================================
 * [PART P11 · Central Studio Data Hook]  src/hooks/useStudioData.ts
 * ----------------------------------------------------------------------------
 * 职责：整个前端的单一数据中枢。封装 window.study.* 的全部 IPC 读写、
 *       主题/外观 CSS 变量同步、乐观更新、以及外部 AI 改写 schedule.json 的热更新监听。
 * 改造指南：所有子视图尽量通过 App.tsx 从这里拿数据与回调函数，不要在子组件里散落直接调用 IPC。
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  AiChatMessage,
  AiMemoryData,
  AskAiPayload,
  BiliScheduleImportOptions,
  CatalogData,
  CustomBoardCard,
  CustomBoardsData,
  CustomTabItem,
  DshBridgeConfig,
  DshBridgeStatus,
  FileImportSummary,
  MistakeItem,
  NotesWorkspaceData,
  ProgressData,
  ScheduleData,
  ScheduleMutationAction,
  StudioConfig,
  StudioConfigPatch,
  StudySceneId,
  TaskImportCommitOptions,
  ThemeMode,
  UserPluginRecord,
} from '../types/studio';
import { applyAppearanceToDocument, DEFAULT_APPEARANCE } from '../lib/appearance';
import { createDefaultAiMemory, normalizeAiMemoryData } from '../lib/aiMemory';
import { getSceneMeta } from '../lib/scenes';
import { pluginRegistry } from '../core/pluginRegistry';

export type ResolvedTheme = 'paper' | 'ink';

export type NewMistakeInput = Omit<
  MistakeItem,
  'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'
> & { imageDataUrl?: string };

export interface AskAiResult {
  copiedImage: boolean;
  copiedText: boolean;
  imageDataUrl?: string;
  savedMistakeId?: string;
  contextPreview: string;
}

export interface StudioDataState {
  loading: boolean;
  mediaOrigin: string;
  dataDir: string;
  projectDir: string;
  config: StudioConfig | null;
  catalog: CatalogData | null;
  schedule: ScheduleData | null;
  progress: ProgressData | null;
  mistakes: MistakeItem[];
  aiMessages: AiChatMessage[];
  aiMemory: AiMemoryData;
  customBoards: CustomBoardsData;
  notesWorkspace: NotesWorkspaceData;
  /** 仅当外部（AI 沉淀 / PDF 记页 / 重载）改写笔记时递增，供编辑器安全合并绝不丢字 */
  notesExternalVersion: number;
  userPlugins: UserPluginRecord[];
  dshStatus: DshBridgeStatus | null;
  resolvedTheme: ResolvedTheme;
  schedulePulseKey: number;
  pickAndAddFolders: () => Promise<CatalogData | null>;
  pickAndImportScheduleFile: () => Promise<boolean>;
  removeFolder: (folderPath: string) => Promise<void>;
  rescan: () => Promise<void>;
  loadSampleSchedule: () => Promise<void>;
  importScheduleJson: (rawJson: string) => Promise<boolean>;
  importBiliCourseSchedule: (options: BiliScheduleImportOptions) => Promise<boolean>;
  importTaskDraft: (options: TaskImportCommitOptions) => Promise<boolean>;
  importFiles: (filePaths: string[]) => Promise<FileImportSummary | null>;
  pickAndImportFiles: (
    filterKind?: 'any' | 'pdf' | 'plan' | 'image',
  ) => Promise<FileImportSummary | null>;
  reloadAll: () => Promise<void>;
  refreshProgressAndMistakes: () => Promise<void>;
  mutateSchedule: (action: ScheduleMutationAction, toastLabel?: string) => Promise<void>;
  updateConfig: (patch: StudioConfigPatch, regenerateSchedule?: boolean) => Promise<void>;
  applyScenePreset: (scene: StudySceneId, includeRecommendedTabs?: boolean) => Promise<void>;
  addCustomTab: (tab: Omit<CustomTabItem, 'id'>) => Promise<CustomTabItem | null>;
  removeCustomTab: (tabId: string) => Promise<void>;
  saveCustomBoard: (tabId: string, cards: CustomBoardCard[]) => Promise<void>;
  saveNotesWorkspace: (data: NotesWorkspaceData, immediate?: boolean) => Promise<void>;
  mutateNotesWorkspace: (
    updater: (prev: NotesWorkspaceData) => NotesWorkspaceData,
  ) => Promise<NotesWorkspaceData>;
  saveNoteImage: (dataUrl: string) => Promise<string | null>;
  exportNoteMarkdown: (title: string, markdown: string) => Promise<string | null>;
  setPluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>;
  reloadUserPlugins: () => Promise<void>;
  deleteUserPlugin: (pluginId: string) => Promise<void>;
  refreshDshStatus: () => Promise<DshBridgeStatus | null>;
  updateDshBridge: (patch: Partial<DshBridgeConfig>) => Promise<void>;
  installDshSkill: () => Promise<{ installed: boolean; skillPath: string; mcpScriptPath: string }>;
  uninstallDshSkill: () => Promise<{ removed: boolean }>;
  toggleBlockDone: (date: string, blockId: string, done: boolean, actualMin?: number) => Promise<void>;
  toggleLowEnergy: (date: string, enable: boolean) => Promise<void>;
  undoSchedule: () => Promise<void>;
  saveVideoProgress: (
    videoId: string,
    currentSec: number,
    durationSec: number,
    completed?: boolean,
  ) => Promise<void>;
  savePdfPage: (bookId: string, page: number) => Promise<void>;
  addVideoNote: (
    videoId: string,
    timestampSec: number,
    text: string,
    meta?: { source?: 'local' | 'bilibili'; webUrl?: string; lessonTitle?: string },
  ) => Promise<void>;
  deleteVideoNote: (noteId: string) => Promise<void>;
  addFocusSeconds: (date: string, deltaSec: number) => Promise<void>;
  addMistake: (item: NewMistakeInput) => Promise<MistakeItem | null>;
  updateMistake: (id: string, patch: Partial<MistakeItem>) => Promise<void>;
  deleteMistake: (id: string) => Promise<void>;
  deleteMistakesBatch: (ids: string[]) => Promise<void>;
  setAndSaveAiMessages: (messages: AiChatMessage[]) => void;
  saveAiMemory: (next: AiMemoryData) => Promise<void>;
  askAi: (payload: AskAiPayload) => Promise<AskAiResult>;
}

function resolveThemeMode(mode: ThemeMode, now: Date): ResolvedTheme {
  if (mode === 'paper') return 'paper';
  if (mode === 'ink') return 'ink';
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 7 * 60 && minutes < 20 * 60 + 30 ? 'paper' : 'ink';
}

export function useStudioData(): StudioDataState {
  const [loading, setLoading] = useState(true);
  const [mediaOrigin, setMediaOrigin] = useState('');
  const [dataDir, setDataDir] = useState('');
  const [projectDir, setProjectDir] = useState('');
  const [config, setConfig] = useState<StudioConfig | null>(null);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([]);
  const [aiMemory, setAiMemory] = useState<AiMemoryData>(() => createDefaultAiMemory());
  const [customBoards, setCustomBoards] = useState<CustomBoardsData>({});
  const [notesWorkspace, setNotesWorkspace] = useState<NotesWorkspaceData>({ pages: [] });
  const notesWorkspaceRef = useRef<NotesWorkspaceData>({ pages: [] });
  const [notesExternalVersion, setNotesExternalVersion] = useState(0);
  const [userPlugins, setUserPlugins] = useState<UserPluginRecord[]>([]);
  const [dshStatus, setDshStatus] = useState<DshBridgeStatus | null>(null);
  const [schedulePulseKey, setSchedulePulseKey] = useState(0);
  const [clockTick, setClockTick] = useState(0);
  /** 供外部事件 / 回调同步读取最新的用户插件快照，保证注册表始终与主进程一致 */
  const userPluginsRef = useRef<UserPluginRecord[]>([]);

  const applyUserPlugins = useCallback((records: UserPluginRecord[]) => {
    const list = Array.isArray(records) ? records : [];
    userPluginsRef.current = list;
    setUserPlugins(list);
    pluginRegistry.syncUserPlugins(list);
  }, []);

  const themeMode: ThemeMode = config?.theme ?? 'ink';

  const resolvedTheme = useMemo<ResolvedTheme>(() => {
    void clockTick;
    return resolveThemeMode(themeMode, new Date());
  }, [themeMode, clockTick]);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    applyAppearanceToDocument(resolvedTheme, config?.appearance ?? DEFAULT_APPEARANCE);
  }, [resolvedTheme, config?.appearance]);

  useEffect(() => {
    if (themeMode !== 'auto') return;
    const timer = window.setInterval(() => setClockTick((t) => t + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [themeMode]);

  const undoSchedule = useCallback(async () => {
    try {
      const restored = await window.study.undoSchedule();
      if (restored) {
        setSchedule(restored);
        setSchedulePulseKey((k) => k + 1);
        toast.success('已撤销排期变更');
      }
    } catch (err) {
      toast.error(`撤销失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const undoScheduleRef = useRef(undoSchedule);
  undoScheduleRef.current = undoSchedule;

  useEffect(() => {
    let active = true;
    window.study
      .bootstrap()
      .then((boot) => {
        if (!active) return;
        setMediaOrigin(boot.mediaOrigin);
        setDataDir(boot.dataDir);
        setProjectDir(boot.projectDir ?? '');
        setConfig(boot.config);
        setCatalog(boot.catalog);
        setSchedule(boot.schedule);
        setProgress(boot.progress);
        setMistakes(boot.mistakes);
        setAiMessages(boot.aiMessages ?? []);
        setAiMemory(normalizeAiMemoryData(boot.aiMemory));
        setCustomBoards(boot.customBoards ?? {});
        const bootNotes = boot.notesWorkspace ?? { pages: [] };
        notesWorkspaceRef.current = bootNotes;
        setNotesWorkspace(bootNotes);
        setNotesExternalVersion((v) => v + 1);
        applyUserPlugins(boot.userPlugins ?? []);
        setDshStatus(boot.dshStatus ?? null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        toast.error(`初始化失败：${err instanceof Error ? err.message : String(err)}`);
      });

    const unsubSchedule = window.study.onScheduleExternalUpdate((payload) => {
      if (!active) return;
      setConfig(payload.config);
      pluginRegistry.syncUserPlugins(userPluginsRef.current);
      setSchedule((prev) => {
        const changed = !prev || prev.updatedAt !== payload.schedule.updatedAt;
        if (changed) {
          setSchedulePulseKey((k) => k + 1);
          toast('检测到外部排期更新', {
            action: {
              label: '撤销',
              onClick: () => void undoScheduleRef.current(),
            },
          });
        }
        return payload.schedule;
      });
    });

    let unsubPlugins: (() => void) | undefined;
    try {
      unsubPlugins = window.study.onPluginsChanged((records) => {
        if (!active) return;
        applyUserPlugins(records);
      });
    } catch {
      unsubPlugins = undefined;
    }

    return () => {
      active = false;
      unsubSchedule();
      try {
        unsubPlugins?.();
      } catch {
        // ignore
      }
    };
  }, [applyUserPlugins]);

  const updateConfig = useCallback(
    async (patch: StudioConfigPatch, regenerateSchedule = false) => {
      setConfig((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          ...patch,
          ratios: patch.ratios ? { ...prev.ratios, ...patch.ratios } : prev.ratios,
          appearance: patch.appearance
            ? { ...DEFAULT_APPEARANCE, ...prev.appearance, ...patch.appearance }
            : prev.appearance,
          ai: patch.ai ? { ...prev.ai, ...patch.ai } : prev.ai,
          plugins: patch.plugins
            ? {
                ...prev.plugins,
                ...patch.plugins,
                enabledPlugins: patch.plugins.enabledPlugins
                  ? { ...prev.plugins.enabledPlugins, ...patch.plugins.enabledPlugins }
                  : prev.plugins.enabledPlugins,
                pluginSettings: patch.plugins.pluginSettings
                  ? { ...prev.plugins.pluginSettings, ...patch.plugins.pluginSettings }
                  : prev.plugins.pluginSettings,
              }
            : prev.plugins,
          dshBridge: patch.dshBridge
            ? { ...prev.dshBridge, ...patch.dshBridge }
            : prev.dshBridge,
          studyPrefs: patch.studyPrefs
            ? { ...(prev.studyPrefs ?? {}), ...patch.studyPrefs } as StudioConfig['studyPrefs']
            : prev.studyPrefs,
          labs: patch.labs
            ? { ...(prev.labs ?? {}), ...patch.labs } as StudioConfig['labs']
            : prev.labs,
          sidebarLabels:
            patch.sidebarLabels !== undefined
              ? (() => {
                  const merged: Record<string, string> = { ...(prev.sidebarLabels ?? {}) };
                  for (const [k, v] of Object.entries(patch.sidebarLabels)) {
                    const clean = (v || '').trim().slice(0, 20);
                    if (clean) merged[k] = clean;
                    else delete merged[k];
                  }
                  return Object.keys(merged).length > 0 ? merged : undefined;
                })()
              : prev.sidebarLabels,
          shortcuts:
            patch.shortcuts !== undefined
              ? (() => {
                  const merged: Record<string, string> = { ...(prev.shortcuts ?? {}) };
                  for (const [k, v] of Object.entries(patch.shortcuts)) {
                    const clean = (v || '').trim().slice(0, 32);
                    if (clean) merged[k] = clean;
                    else delete merged[k];
                  }
                  return Object.keys(merged).length > 0 ? merged : undefined;
                })()
              : prev.shortcuts,
        };
      });
      const res = await window.study.updateConfig(patch, regenerateSchedule);
      setConfig(res.config);
      setSchedule(res.schedule);
      if (regenerateSchedule || patch.roots) {
        const boot = await window.study.bootstrap();
        setCatalog(boot.catalog);
        setSchedulePulseKey((k) => k + 1);
      }
    },
    [],
  );

  const pickAndAddFolders = useCallback(async (): Promise<CatalogData | null> => {
    const picked = await window.study.pickStudyFolders();
    if (!picked.length) return null;
    const prevRoots = config?.roots ?? [];
    const merged = Array.from(new Set([...prevRoots, ...picked]));
    const res = await window.study.updateConfig({ roots: merged }, true);
    setConfig(res.config);
    setSchedule(res.schedule);
    const boot = await window.study.bootstrap();
    setCatalog(boot.catalog);
    setSchedulePulseKey((k) => k + 1);
    toast.success(
      `已导入：${boot.catalog.stats.videoCount} 节视频 · ${boot.catalog.stats.bookCount} 份 PDF`,
    );
    return boot.catalog;
  }, [config?.roots]);

  const removeFolder = useCallback(
    async (folderPath: string) => {
      const nextRoots = (config?.roots ?? []).filter((r) => r !== folderPath);
      const res = await window.study.updateConfig({ roots: nextRoots }, true);
      setConfig(res.config);
      setSchedule(res.schedule);
      const boot = await window.study.bootstrap();
      setCatalog(boot.catalog);
      setSchedulePulseKey((k) => k + 1);
    },
    [config?.roots],
  );

  const rescan = useCallback(async () => {
    const res = await window.study.rescanLibrary();
    setCatalog(res.catalog);
    setSchedule(res.schedule);
    setSchedulePulseKey((k) => k + 1);
    toast.success(
      `已重扫：${res.catalog.stats.videoCount} 节视频 · ${res.catalog.stats.bookCount} 份文档`,
    );
  }, []);

  const reloadAll = useCallback(async () => {
    const boot = await window.study.bootstrap();
    setMediaOrigin(boot.mediaOrigin);
    setDataDir(boot.dataDir);
    setProjectDir(boot.projectDir ?? '');
    setConfig(boot.config);
    setCatalog(boot.catalog);
    setSchedule(boot.schedule);
    setProgress(boot.progress);
    setMistakes(boot.mistakes);
    setAiMessages(boot.aiMessages ?? []);
    setAiMemory(normalizeAiMemoryData(boot.aiMemory));
    setCustomBoards(boot.customBoards ?? {});
    const bootNotes = boot.notesWorkspace ?? { pages: [] };
    notesWorkspaceRef.current = bootNotes;
    setNotesWorkspace(bootNotes);
    setNotesExternalVersion((v) => v + 1);
    applyUserPlugins(boot.userPlugins ?? []);
    setDshStatus(boot.dshStatus ?? null);
    setSchedulePulseKey((k) => k + 1);
  }, [applyUserPlugins]);

  /** 轻量刷新进度与错题（供 Bridge / 外部写入后保持列表同步） */
  const refreshProgressAndMistakes = useCallback(async () => {
    const boot = await window.study.bootstrap();
    setProgress(boot.progress);
    setMistakes(boot.mistakes);
  }, []);

  const loadSampleSchedule = useCallback(async () => {
    const res = await window.study.loadSampleSchedule();
    setCatalog(res.catalog);
    setSchedule(res.schedule);
    setSchedulePulseKey((k) => k + 1);
    toast.success('已载入 7 天 B 站示例计划');
  }, []);

  const mutateSchedule = useCallback(
    async (action: ScheduleMutationAction, toastLabel?: string) => {
      const next = await window.study.mutateSchedule(action);
      setSchedule(next);
      setSchedulePulseKey((k) => k + 1);
      toast.success(toastLabel || '任务排期已调整', {
        action: {
          label: '撤销',
          onClick: () => void undoScheduleRef.current(),
        },
      });
    },
    [],
  );

  const importBiliCourseSchedule = useCallback(
    async (options: BiliScheduleImportOptions): Promise<boolean> => {
      try {
        const next = await window.study.importBiliCourseSchedule(options);
        setSchedule(next);
        setSchedulePulseKey((k) => k + 1);
        const tag = options.preview.platform === 'bilibili' ? 'B 站' : '网页';
        toast.success(`已将 ${tag} 课程《${options.preview.title.slice(0, 18)}》同步进「今日」与「计划」`, {
          action: {
            label: '撤销',
            onClick: () => void undoScheduleRef.current(),
          },
        });
        return true;
      } catch (err) {
        toast.error(`课程排期导入失败：${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },
    [],
  );

  const importTaskDraft = useCallback(
    async (options: TaskImportCommitOptions): Promise<boolean> => {
      try {
        const next = await window.study.importTaskDraft(options);
        setSchedule(next);
        setSchedulePulseKey((k) => k + 1);
        const title = options.draft?.courseTitle?.trim() || options.draft?.sourceLabel?.trim() || '导入任务';
        toast.success(`已排入学习计划：《${title.slice(0, 20)}》（共 ${next.days.length} 天）`, {
          action: {
            label: '撤销',
            onClick: () => void undoScheduleRef.current(),
          },
        });
        return true;
      } catch (err) {
        toast.error(`写入排期失败：${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },
    [],
  );

  /** 按文件导入摘要刷新最新配置 / 目录 / 排期（仅刷新真正发生变化的部分） */
  const refreshAfterFileImport = useCallback(
    async (summary: FileImportSummary): Promise<void> => {
      const catalogChanged =
        Boolean(summary.catalogUpdated) || (summary.addedBooks?.length ?? 0) > 0;
      const scheduleChanged = Boolean(summary.scheduleUpdated);
      if (!catalogChanged && !scheduleChanged) return;
      const boot = await window.study.bootstrap();
      setConfig(boot.config);
      if (catalogChanged) setCatalog(boot.catalog);
      if (scheduleChanged) {
        setSchedule(boot.schedule);
        setSchedulePulseKey((k) => k + 1);
      }
      applyUserPlugins(boot.userPlugins ?? []);
      setDshStatus(boot.dshStatus ?? null);
    },
    [applyUserPlugins],
  );

  const importFiles = useCallback(
    async (filePaths: string[]): Promise<FileImportSummary | null> => {
      if (!Array.isArray(filePaths) || filePaths.length === 0) return null;
      const summary = await window.study.importFiles(filePaths);
      await refreshAfterFileImport(summary);
      return summary;
    },
    [refreshAfterFileImport],
  );

  const pickAndImportFiles = useCallback(
    async (
      filterKind?: 'any' | 'pdf' | 'plan' | 'image',
    ): Promise<FileImportSummary | null> => {
      const summary = await window.study.pickAndImportFiles(filterKind);
      if (!summary) return null;
      await refreshAfterFileImport(summary);
      return summary;
    },
    [refreshAfterFileImport],
  );

  const importScheduleJson = useCallback(async (rawJson: string): Promise<boolean> => {
    try {
      const next = await window.study.importScheduleJson(rawJson);
      setSchedule(next);
      setSchedulePulseKey((k) => k + 1);
      toast.success(`已应用 AI 计划（共 ${next.days.length} 天）`, {
        action: {
          label: '撤销',
          onClick: () => void undoScheduleRef.current(),
        },
      });
      return true;
    } catch (err) {
      toast.error(`导入计划失败：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, []);

  const pickAndImportScheduleFile = useCallback(async (): Promise<boolean> => {
    try {
      const next = await window.study.pickAndImportScheduleFile();
      if (!next) return false;
      setSchedule(next);
      setSchedulePulseKey((k) => k + 1);
      toast.success(`已从文件导入学习计划（共 ${next.days.length} 天）`, {
        action: {
          label: '撤销',
          onClick: () => void undoScheduleRef.current(),
        },
      });
      return true;
    } catch (err) {
      toast.error(`导入文件失败：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, []);

  const applyScenePreset = useCallback(
    async (scene: StudySceneId, includeRecommendedTabs = false) => {
      const meta = getSceneMeta(scene);
      const patch: StudioConfigPatch = {
        scene,
        workspaceName: meta.defaultWorkspaceName,
        goalTitle: meta.defaultGoalTitle,
      };
      if (includeRecommendedTabs) {
        const existing = config?.customTabs ?? [];
        const existingTitles = new Set(existing.map((t) => t.title));
        const additions: CustomTabItem[] = meta.recommendedTabs
          .filter((t) => !existingTitles.has(t.title))
          .map((t, idx) => ({
            ...t,
            id: `tab_${scene}_${idx + 1}_${Date.now().toString(36)}`,
          }));
        patch.customTabs = [...existing, ...additions];
      }
      await updateConfig(patch, false);
    },
    [config?.customTabs, updateConfig],
  );

  const addCustomTab = useCallback(
    async (tab: Omit<CustomTabItem, 'id'>): Promise<CustomTabItem | null> => {
      const created: CustomTabItem = {
        ...tab,
        id: `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      };
      const nextTabs = [...(config?.customTabs ?? []), created];
      await updateConfig({ customTabs: nextTabs }, false);
      toast.success(`已添加栏目「${created.title}」`);
      return created;
    },
    [config?.customTabs, updateConfig],
  );

  const removeCustomTab = useCallback(
    async (tabId: string) => {
      const nextTabs = (config?.customTabs ?? []).filter((t) => t.id !== tabId);
      await updateConfig({ customTabs: nextTabs }, false);
    },
    [config?.customTabs, updateConfig],
  );

  const saveCustomBoard = useCallback(async (tabId: string, cards: CustomBoardCard[]) => {
    setCustomBoards((prev) => ({ ...prev, [tabId]: cards }));
    const updated = await window.study.saveCustomBoard(tabId, cards);
    setCustomBoards(updated);
  }, []);

  const notesSaveTimerRef = useRef<number | null>(null);
  const pendingNotesToFlushRef = useRef<NotesWorkspaceData | null>(null);

  // 关窗前强制把尚未落盘的防抖笔记写入磁盘，杜绝最后几百毫秒丢字
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (notesSaveTimerRef.current !== null) {
        window.clearTimeout(notesSaveTimerRef.current);
        notesSaveTimerRef.current = null;
      }
      if (pendingNotesToFlushRef.current) {
        const snapshot = pendingNotesToFlushRef.current;
        pendingNotesToFlushRef.current = null;
        void window.study.saveNotesWorkspace(snapshot);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const saveNotesWorkspace = useCallback(async (data: NotesWorkspaceData, immediate = false) => {
    notesWorkspaceRef.current = data;
    setNotesWorkspace(data);
    if (notesSaveTimerRef.current !== null) {
      window.clearTimeout(notesSaveTimerRef.current);
      notesSaveTimerRef.current = null;
    }
    if (immediate) {
      pendingNotesToFlushRef.current = null;
      try {
        await window.study.saveNotesWorkspace(data);
      } catch (err) {
        console.warn('[useStudioData] 立即保存笔记失败：', err);
      }
      return;
    }
    pendingNotesToFlushRef.current = data;
    notesSaveTimerRef.current = window.setTimeout(() => {
      notesSaveTimerRef.current = null;
      const snapshot = pendingNotesToFlushRef.current ?? data;
      pendingNotesToFlushRef.current = null;
      void window.study.saveNotesWorkspace(snapshot).catch((err) => {
        console.warn('[useStudioData] 保存笔记失败：', err);
      });
    }, 180);
  }, []);

  /** 外部安全合并改写笔记（AI 精简入笔记 / PDF 记页 / 闪卡同步）：始终基于最新快照原子落盘 */
  const mutateNotesWorkspace = useCallback(
    async (updater: (prev: NotesWorkspaceData) => NotesWorkspaceData): Promise<NotesWorkspaceData> => {
      if (notesSaveTimerRef.current !== null) {
        window.clearTimeout(notesSaveTimerRef.current);
        notesSaveTimerRef.current = null;
      }
      const next = updater(notesWorkspaceRef.current);
      notesWorkspaceRef.current = next;
      pendingNotesToFlushRef.current = null;
      setNotesWorkspace(next);
      setNotesExternalVersion((v) => v + 1);
      try {
        await window.study.saveNotesWorkspace(next);
      } catch (err) {
        console.warn('[useStudioData] 外部合并写入笔记失败：', err);
      }
      return next;
    },
    [],
  );

  const saveNoteImage = useCallback(async (dataUrl: string): Promise<string | null> => {
    try {
      return await window.study.saveNoteImage(dataUrl);
    } catch (err) {
      console.warn('[useStudioData] 保存笔记图片失败：', err);
      return null;
    }
  }, []);

  const exportNoteMarkdown = useCallback(async (title: string, markdown: string): Promise<string | null> => {
    try {
      const res = await window.study.exportNoteMarkdown(title, markdown);
      if (res?.savedPath) {
        toast.success(`已导出 Markdown：${res.savedPath}`);
        return res.savedPath;
      }
      return null;
    } catch (err) {
      toast.error(`导出失败：${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }, []);

  /* ----------------------------- 插件与 DSH Bridge ----------------------------- */

  const refreshDshStatus = useCallback(async (): Promise<DshBridgeStatus | null> => {
    try {
      const status = await window.study.getDshStatus();
      setDshStatus(status);
      return status;
    } catch (err) {
      console.warn('[useStudioData] 刷新 DSH 状态失败：', err);
      return null;
    }
  }, []);

  const updateDshBridge = useCallback(async (patch: Partial<DshBridgeConfig>) => {
    const res = await window.study.updateDshBridge(patch);
    setConfig(res.config);
    setDshStatus(res.status);
  }, []);

  const setPluginEnabled = useCallback(
    async (pluginId: string, enabled: boolean) => {
      const prevEnabled = config?.plugins?.enabledPlugins ?? {};
      const nextMap = { ...prevEnabled, [pluginId]: enabled };
      await updateConfig({ plugins: { enabledPlugins: nextMap } }, false);
      if (pluginId === 'dsh-bridge') {
        await updateDshBridge({ enabled });
      }
    },
    [config?.plugins?.enabledPlugins, updateConfig, updateDshBridge],
  );

  const reloadUserPlugins = useCallback(async () => {
    const list = await window.study.listUserPlugins();
    applyUserPlugins(list);
  }, [applyUserPlugins]);

  const deleteUserPlugin = useCallback(
    async (pluginId: string) => {
      const list = await window.study.deleteUserPlugin(pluginId);
      applyUserPlugins(list);
    },
    [applyUserPlugins],
  );

  const installDshSkill = useCallback(async () => {
    const result = await window.study.installDshSkill();
    await refreshDshStatus();
    return result;
  }, [refreshDshStatus]);

  const uninstallDshSkill = useCallback(async () => {
    const result = await window.study.uninstallDshSkill();
    await refreshDshStatus();
    return result;
  }, [refreshDshStatus]);

  const toggleBlockDone = useCallback(
    async (date: string, blockId: string, done: boolean, actualMin?: number) => {
      let previous: ScheduleData | null = null;
      setSchedule((prev) => {
        if (!prev) return prev;
        previous = prev;
        let delta = 0;
        const nextDays = prev.days.map((day) => {
          if (day.date !== date) return day;
          return {
            ...day,
            blocks: day.blocks.map((block) => {
              if (block.id !== blockId) return block;
              if (block.done !== done) delta = done ? 1 : -1;
              return { ...block, done, actualMin: actualMin ?? block.actualMin };
            }),
          };
        });
        return {
          ...prev,
          summary: {
            ...prev.summary,
            completedBlocks: Math.max(0, prev.summary.completedBlocks + delta),
          },
          days: nextDays,
        };
      });

      try {
        const updated = await window.study.toggleBlockDone(date, blockId, done, actualMin);
        setSchedule(updated);
      } catch (err) {
        if (previous) setSchedule(previous);
        toast.error(`更新打卡状态失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [],
  );

  const toggleLowEnergy = useCallback(async (date: string, enable: boolean) => {
    try {
      const updated = await window.study.toggleLowEnergyDay(date, enable);
      setSchedule(updated);
      setSchedulePulseKey((k) => k + 1);
    } catch (err) {
      toast.error(`切换低电量模式失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const saveVideoProgress = useCallback(
    async (videoId: string, currentSec: number, durationSec: number, completed?: boolean) => {
      const updated = await window.study.saveVideoProgress(videoId, currentSec, durationSec, completed);
      setProgress(updated);
    },
    [],
  );

  const savePdfPage = useCallback(async (bookId: string, page: number) => {
    const updated = await window.study.savePdfPage(bookId, page);
    setProgress(updated);
  }, []);

  const addVideoNote = useCallback(
    async (
      videoId: string,
      timestampSec: number,
      text: string,
      meta?: { source?: 'local' | 'bilibili'; webUrl?: string; lessonTitle?: string },
    ) => {
      const notes = await window.study.addVideoNote(videoId, timestampSec, text, meta);
      setProgress((prev) => (prev ? { ...prev, notes } : prev));
    },
    [],
  );

  const deleteVideoNote = useCallback(async (noteId: string) => {
    const notes = await window.study.deleteVideoNote(noteId);
    setProgress((prev) => (prev ? { ...prev, notes } : prev));
  }, []);

  const addFocusSeconds = useCallback(async (date: string, deltaSec: number) => {
    if (deltaSec <= 0) return;
    const updated = await window.study.addFocusSeconds(date, deltaSec);
    setProgress(updated);
  }, []);

  const addMistake = useCallback(async (item: NewMistakeInput): Promise<MistakeItem | null> => {
    const nextList = await window.study.addMistake(item);
    setMistakes(nextList);
    return nextList[0] ?? null;
  }, []);

  const updateMistake = useCallback(async (id: string, patch: Partial<MistakeItem>) => {
    const nextList = await window.study.updateMistake(id, patch);
    setMistakes(nextList);
  }, []);

  const deleteMistake = useCallback(async (id: string) => {
    const nextList = await window.study.deleteMistake(id);
    setMistakes(nextList);
  }, []);

  const deleteMistakesBatch = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const nextList = await window.study.deleteMistakesBatch(ids);
    setMistakes(nextList);
  }, []);

  const setAndSaveAiMessages = useCallback((messages: AiChatMessage[]) => {
    const trimmed = messages.slice(-80);
    setAiMessages(trimmed);
    void window.study.saveAiMessages(trimmed);
  }, []);

  const saveAiMemory = useCallback(async (next: AiMemoryData) => {
    const clean = normalizeAiMemoryData(next);
    setAiMemory(clean);
    try {
      const saved = await window.study.saveAiMemory(clean);
      setAiMemory(normalizeAiMemoryData(saved));
    } catch (err) {
      console.warn('[useStudioData] 保存 AI 伴学记忆失败：', err);
    }
  }, []);

  const askAi = useCallback(async (payload: AskAiPayload): Promise<AskAiResult> => {
    const res = await window.study.prepareAskAi(payload);
    if (res.savedMistakeId) {
      window.study
        .bootstrap()
        .then((boot) => setMistakes(boot.mistakes))
        .catch(() => undefined);
    }
    return res;
  }, []);

  return useMemo(
    () => ({
      loading,
      mediaOrigin,
      dataDir,
      projectDir,
      config,
      catalog,
      schedule,
      progress,
      mistakes,
      aiMessages,
      aiMemory,
      customBoards,
      notesWorkspace,
      notesExternalVersion,
      userPlugins,
      dshStatus,
      resolvedTheme,
      schedulePulseKey,
      pickAndAddFolders,
      pickAndImportScheduleFile,
      removeFolder,
      rescan,
      loadSampleSchedule,
      importScheduleJson,
      importBiliCourseSchedule,
      importTaskDraft,
      importFiles,
      pickAndImportFiles,
      reloadAll,
      refreshProgressAndMistakes,
      mutateSchedule,
      updateConfig,
      applyScenePreset,
      addCustomTab,
      removeCustomTab,
      saveCustomBoard,
      saveNotesWorkspace,
      mutateNotesWorkspace,
      saveNoteImage,
      exportNoteMarkdown,
      setPluginEnabled,
      reloadUserPlugins,
      deleteUserPlugin,
      refreshDshStatus,
      updateDshBridge,
      installDshSkill,
      uninstallDshSkill,
      toggleBlockDone,
      toggleLowEnergy,
      undoSchedule,
      saveVideoProgress,
      savePdfPage,
      addVideoNote,
      deleteVideoNote,
      addFocusSeconds,
      addMistake,
      updateMistake,
      deleteMistake,
      deleteMistakesBatch,
      setAndSaveAiMessages,
      saveAiMemory,
      askAi,
    }),
    [
      loading,
      mediaOrigin,
      dataDir,
      projectDir,
      config,
      catalog,
      schedule,
      progress,
      mistakes,
      aiMessages,
      aiMemory,
      customBoards,
      notesWorkspace,
      notesExternalVersion,
      userPlugins,
      dshStatus,
      resolvedTheme,
      schedulePulseKey,
      pickAndAddFolders,
      pickAndImportScheduleFile,
      removeFolder,
      rescan,
      loadSampleSchedule,
      importScheduleJson,
      importBiliCourseSchedule,
      importTaskDraft,
      importFiles,
      pickAndImportFiles,
      reloadAll,
      refreshProgressAndMistakes,
      mutateSchedule,
      updateConfig,
      applyScenePreset,
      addCustomTab,
      removeCustomTab,
      saveCustomBoard,
      saveNotesWorkspace,
      mutateNotesWorkspace,
      saveNoteImage,
      exportNoteMarkdown,
      setPluginEnabled,
      reloadUserPlugins,
      deleteUserPlugin,
      refreshDshStatus,
      updateDshBridge,
      installDshSkill,
      uninstallDshSkill,
      toggleBlockDone,
      toggleLowEnergy,
      undoSchedule,
      saveVideoProgress,
      savePdfPage,
      addVideoNote,
      deleteVideoNote,
      addFocusSeconds,
      addMistake,
      updateMistake,
      deleteMistake,
      deleteMistakesBatch,
      setAndSaveAiMessages,
      saveAiMemory,
      askAi,
    ],
  );
}
