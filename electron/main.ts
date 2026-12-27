/**
 * ============================================================================
 * [PART P03 · Electron Main Process & Local Media Server]  electron/main.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 管理应用生命周期、无边框圆角透明窗口、任务栏自定义图标；
 *   2. 启动本地 HTTP Range 媒体服务（仅监听 127.0.0.1），支持大体积 MP4 拖动与 PDF 浏览；
 *   3. 注册全部 study:* IPC 通道（含系统目录选择框、区域截屏、AI 计划 JSON 导入）；
 *   4. 监听外部 AI Agent 修改 data/schedule.json 并实时推送给界面热更新。
 * 改造指南：
 *   - 调整窗口默认尺寸或最小尺寸：修改 createMainWindow() 中的 width/height/minWidth。
 *   - 增加支持的本地媒体格式：修改 MEDIA_MIME_MAP。
 * ============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  session,
  shell,
  type NativeImage,
} from 'electron';
import type {
  AiChatMessage,
  AskAiPayload,
  BiliCoursePreview,
  BiliScheduleImportOptions,
  CatalogData,
  CustomBoardCard,
  CustomBoardsData,
  MistakeItem,
  ProgressData,
  ResourceLinkItem,
  ScheduleData,
  ScheduleMutationAction,
  StudioBootstrap,
  StudioConfig,
  StudioConfigPatch,
  VideoNote,
} from '../src/types/studio';
import { scanStudyCatalog } from './scanner';
import {
  computeScheduleSummary,
  createEmptySchedule,
  createSampleSchedule,
  ensureSampleVideoInCatalog,
  generateSchedule,
  mutateSchedulePlan,
  parseAndNormalizeAiSchedule,
  toggleBlockDone as applyToggleBlockDone,
  toggleLowEnergyDay as applyToggleLowEnergyDay,
} from './scheduler';
import { buildScheduleFromBiliCourse, resolveBiliCourse } from './bilibili';
import {
  clearUndoSchedule,
  createEmptyCatalog,
  DATA_DIR,
  ensureDataDirs,
  loadAiMessages,
  loadCatalog,
  loadConfig,
  loadCustomBoards,
  loadMistakes,
  loadProgress,
  loadResources,
  loadSchedule,
  loadUndoSchedule,
  MISTAKES_DIR,
  removeMistakeImageFile,
  saveAiMessages,
  saveCatalog,
  saveConfig,
  saveCustomBoards,
  saveMistakeImageBuffer,
  saveMistakeImageDataUrl,
  saveMistakes,
  saveProgress,
  saveResources,
  saveSchedule,
  watchExternalData,
} from './store';

// Isolate Chromium userData cleanly inside local data/profile
try {
  const localProfileDir = path.join(DATA_DIR, 'electron-profile');
  fs.mkdirSync(localProfileDir, { recursive: true });
  app.setPath('userData', localProfileDir);
} catch {
  // ignore
}

let mainWindow: BrowserWindow | null = null;
let mediaServer: http.Server | null = null;
let mediaOrigin = '';
let stopExternalWatcher: (() => void) | null = null;

let currentConfig: StudioConfig = loadConfig();
let currentCatalog: CatalogData | null = loadCatalog();
let currentSchedule: ScheduleData | null = loadSchedule();
let currentProgress: ProgressData = loadProgress();
let currentMistakes: MistakeItem[] = loadMistakes();
let currentAiMessages: AiChatMessage[] = loadAiMessages();
let currentCustomBoards: CustomBoardsData = loadCustomBoards();
let currentResources: ResourceLinkItem[] = loadResources();
let savedClipboardText: string | null = null;
const ASSETS_DIR = path.resolve(__dirname, '..', 'assets');

const MEDIA_MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const FIREFOX_LOGIN_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:135.0) Gecko/20100101 Firefox/135.0';

const WEBVIEW_PARTITIONS = [
  'persist:study-video-web',
  'persist:study-ai',
  'persist:study-resources',
  'persist:study-web-tools',
];

const ALLOWED_WEBVIEW_PERMISSIONS = new Set([
  'fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'pointerLock',
]);

function configureWebviewSessionsSecurity(): void {
  for (const part of WEBVIEW_PARTITIONS) {
    const ses = session.fromPartition(part);
    ses.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(ALLOWED_WEBVIEW_PERMISSIONS.has(permission));
    });
    // For Google sign-in endpoints inside the shared video partition, strip Chromium
    // Client Hints and present a clean Firefox Desktop UA so login shares cookies cleanly.
    if (part === 'persist:study-video-web') {
      ses.webRequest.onBeforeSendHeaders(
        {
          urls: [
            'https://accounts.google.com/*',
            'https://accounts.youtube.com/*',
          ],
        },
        (details, callback) => {
          const headers = { ...details.requestHeaders };
          for (const key of Object.keys(headers)) {
            if (key.toLowerCase().startsWith('sec-ch-ua')) {
              delete headers[key];
            }
          }
          headers['User-Agent'] = FIREFOX_LOGIN_UA;
          callback({ requestHeaders: headers });
        },
      );
    }
  }
}

let activeYouTubeLoginWin: BrowserWindow | null = null;

function openYouTubeLoginWindow(startUrl?: string): Promise<{ loggedIn: boolean }> {
  if (activeYouTubeLoginWin && !activeYouTubeLoginWin.isDestroyed()) {
    activeYouTubeLoginWin.focus();
    return Promise.resolve({ loggedIn: false });
  }
  const loginUrl =
    startUrl && /^https:\/\//i.test(startUrl)
      ? startUrl
      : 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F';

  return new Promise((resolve) => {
    let settled = false;
    const finish = (loggedIn: boolean) => {
      if (settled) return;
      settled = true;
      resolve({ loggedIn });
    };

    const loginWin = new BrowserWindow({
      width: 520,
      height: 700,
      title: '登录 YouTube / Google 账号（与放映室共享登录态）',
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      autoHideMenuBar: true,
      webPreferences: {
        partition: 'persist:study-video-web',
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    activeYouTubeLoginWin = loginWin;
    loginWin.webContents.setUserAgent(FIREFOX_LOGIN_UA);

    const checkSignedIn = (url: string) => {
      try {
        const parsed = new URL(url);
        if (
          (parsed.hostname === 'www.youtube.com' || parsed.hostname === 'm.youtube.com') &&
          !parsed.pathname.startsWith('/signin') &&
          !parsed.pathname.startsWith('/ServiceLogin')
        ) {
          finish(true);
          if (!loginWin.isDestroyed()) loginWin.close();
        }
      } catch {
        // ignore
      }
    };

    loginWin.webContents.on('did-navigate', (_e, url) => checkSignedIn(url));
    loginWin.webContents.on('did-redirect-navigation', (_e, url) => checkSignedIn(url));
    loginWin.on('closed', () => {
      if (activeYouTubeLoginWin === loginWin) activeYouTubeLoginWin = null;
      finish(false);
    });

    void loginWin.loadURL(loginUrl, { userAgent: FIREFOX_LOGIN_UA }).catch(() => {
      finish(false);
    });
  });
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

function isPathAllowedForMedia(requestedPath: string): boolean {
  const resolved = path.resolve(requestedPath).toLowerCase();
  const allowedDirs = [...currentConfig.roots, MISTAKES_DIR, ASSETS_DIR];
  return allowedDirs.some((root) => {
    if (!root || !root.trim()) return false;
    const normRoot = path.resolve(root).toLowerCase();
    return resolved === normRoot || resolved.startsWith(`${normRoot}${path.sep}`);
  });
}

function syncNativeTheme(theme: StudioConfig['theme']): void {
  if (theme === 'ink') {
    nativeTheme.themeSource = 'dark';
  } else if (theme === 'paper') {
    nativeTheme.themeSource = 'light';
  } else {
    nativeTheme.themeSource = 'system';
  }
}

function startMediaServer(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'Range');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');

        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        let targetPath: string | null = null;
        if (reqUrl.pathname === '/media') {
          const p = reqUrl.searchParams.get('path');
          if (p && isPathAllowedForMedia(p)) {
            targetPath = path.resolve(p);
          }
        } else if (reqUrl.pathname === '/mistake-image') {
          const file = reqUrl.searchParams.get('file');
          if (file && !file.includes('..') && !file.includes('/') && !file.includes('\\')) {
            targetPath = path.join(MISTAKES_DIR, file);
          }
        }

        if (!targetPath || !fs.existsSync(targetPath)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        const stat = fs.statSync(targetPath);
        if (!stat.isFile()) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        const ext = path.extname(targetPath).toLowerCase();
        const contentType = MEDIA_MIME_MAP[ext] || 'application/octet-stream';
        const totalSize = stat.size;
        const range = req.headers.range;

        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range);
          const start = match && match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match && match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
            res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1),
            'Content-Type': contentType,
          });
          fs.createReadStream(targetPath, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(totalSize),
          'Content-Type': contentType,
        });
        fs.createReadStream(targetPath).pipe(res);
      } catch {
        res.writeHead(500);
        res.end('Internal error');
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      mediaServer = server;
      mediaOrigin = `http://127.0.0.1:${addr.port}`;
      resolve(mediaOrigin);
    });
  });
}

async function ensureCatalogAndSchedule(): Promise<{
  catalog: CatalogData;
  schedule: ScheduleData;
}> {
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
}

function registerIpcHandlers(): void {
  ipcMain.handle('study:bootstrap', async (): Promise<StudioBootstrap> => {
    const { catalog, schedule } = await ensureCatalogAndSchedule();
    return {
      mediaOrigin,
      dataDir: DATA_DIR,
      projectDir: path.resolve(__dirname, '..'),
      config: currentConfig,
      catalog,
      schedule,
      progress: currentProgress,
      mistakes: currentMistakes,
      aiMessages: currentAiMessages,
      customBoards: currentCustomBoards,
      resources: currentResources,
    };
  });

  ipcMain.handle('study:pickStudyFolders', async (): Promise<string[]> => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '选择你的课程 / 学习资料文件夹（可多选）',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (res.canceled || !res.filePaths.length) return [];
    return res.filePaths;
  });

  ipcMain.handle('study:pickAndImportScheduleFile', async (): Promise<ScheduleData | null> => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '上传 AI 生成的学习计划文件（支持 .json / .txt / .md）',
      properties: ['openFile'],
      filters: [
        { name: '计划文件 (JSON / Markdown / TXT)', extensions: ['json', 'md', 'txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf8').trim();
    // Support both pure JSON and Markdown/TXT files containing a ```study-plan-json or ```json block
    const fenced =
      /```study-plan-json\s*([\s\S]*?)```/i.exec(raw)?.[1] ??
      /```json\s*([\s\S]*?)```/i.exec(raw)?.[1] ??
      raw;
    const next = parseAndNormalizeAiSchedule(fenced.trim(), currentConfig, currentSchedule);
    currentSchedule = next;
    saveSchedule(currentSchedule, true);
    return currentSchedule;
  });

  ipcMain.handle(
    'study:saveCustomBoard',
    async (_event, tabId: string, cards: CustomBoardCard[]): Promise<CustomBoardsData> => {
      currentCustomBoards = {
        ...currentCustomBoards,
        [tabId]: Array.isArray(cards) ? cards : [],
      };
      saveCustomBoards(currentCustomBoards);
      return currentCustomBoards;
    },
  );

  ipcMain.handle(
    'study:saveResources',
    async (_event, items: ResourceLinkItem[]): Promise<ResourceLinkItem[]> => {
      currentResources = Array.isArray(items) ? items : [];
      saveResources(currentResources);
      return currentResources;
    },
  );

  ipcMain.handle('study:rescanLibrary', async () => {
    currentCatalog =
      currentConfig.roots.length > 0
        ? await scanStudyCatalog(currentConfig.roots)
        : createEmptyCatalog();
    saveCatalog(currentCatalog);
    currentSchedule = generateSchedule(currentCatalog, currentConfig, currentSchedule, 'auto');
    saveSchedule(currentSchedule, true);
    return { catalog: currentCatalog, schedule: currentSchedule };
  });

  ipcMain.handle('study:loadSampleSchedule', async () => {
    const sampleVideoPath = path.join(ASSETS_DIR, 'sample-lesson.webm');
    const hasSampleVideo = fs.existsSync(sampleVideoPath);
    const baseCatalog = currentCatalog ?? createEmptyCatalog();
    currentCatalog = hasSampleVideo
      ? ensureSampleVideoInCatalog(baseCatalog, sampleVideoPath)
      : baseCatalog;
    saveCatalog(currentCatalog);
    currentSchedule = createSampleSchedule(currentConfig, hasSampleVideo);
    saveSchedule(currentSchedule, true);
    return { catalog: currentCatalog, schedule: currentSchedule };
  });

  ipcMain.handle('study:importScheduleJson', async (_event, rawJson: string) => {
    const next = parseAndNormalizeAiSchedule(rawJson, currentConfig, currentSchedule);
    currentSchedule = next;
    saveSchedule(currentSchedule, true);
    return currentSchedule;
  });

  ipcMain.handle('study:mutateSchedule', async (_event, action: ScheduleMutationAction) => {
    const { schedule } = await ensureCatalogAndSchedule();
    currentSchedule = mutateSchedulePlan(schedule, currentConfig, action);
    saveSchedule(currentSchedule, true);
    return currentSchedule;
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
      const { schedule } = await ensureCatalogAndSchedule();
      currentSchedule = buildScheduleFromBiliCourse(options, currentConfig, schedule);
      saveSchedule(currentSchedule, true);
      return currentSchedule;
    },
  );

  ipcMain.handle('study:openYouTubeLogin', async () => {
    return openYouTubeLoginWindow();
  });

  ipcMain.handle('study:exportBackup', async () => {
    const today = todayIsoLocal();
    const res = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: '导出 Study Studio 学习档案备份',
      defaultPath: `study-studio-backup-${today}.json`,
      filters: [{ name: 'Study Studio 备份文件 (*.json)', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const { schedule } = await ensureCatalogAndSchedule();
    const safeConfig: StudioConfig = {
      ...currentConfig,
      ai: { ...currentConfig.ai, apiKey: '' },
    };
    const bundle = {
      schema: 'study-studio-backup-v1',
      exportedAt: new Date().toISOString(),
      config: safeConfig,
      schedule,
      progress: currentProgress,
      mistakes: currentMistakes,
      customBoards: currentCustomBoards,
      resources: currentResources,
    };
    fs.writeFileSync(res.filePath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
    return { savedPath: res.filePath };
  });

  ipcMain.handle('study:importBackup', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '选择 Study Studio 学习档案备份文件',
      properties: ['openFile'],
      filters: [{ name: 'Study Studio 备份文件 (*.json)', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf8');
    const parsed = JSON.parse(raw) as {
      schema?: string;
      config?: Partial<StudioConfig>;
      schedule?: ScheduleData;
      progress?: ProgressData;
      mistakes?: MistakeItem[];
      customBoards?: CustomBoardsData;
      resources?: ResourceLinkItem[];
    };
    if (parsed.schema !== 'study-studio-backup-v1') {
      throw new Error('不是有效的 Study Studio 备份文件（schema 不匹配）');
    }
    if (parsed.config && typeof parsed.config === 'object') {
      const preservedKey = currentConfig.ai.apiKey;
      const nextCfg: StudioConfig = {
        ...currentConfig,
        ...parsed.config,
        ai: {
          ...currentConfig.ai,
          ...(parsed.config.ai ?? {}),
          apiKey: preservedKey,
        },
      };
      currentConfig = saveConfig(nextCfg);
      syncNativeTheme(currentConfig.theme);
    }
    if (parsed.schedule && Array.isArray(parsed.schedule.days)) {
      currentSchedule = {
        ...parsed.schedule,
        summary: computeScheduleSummary(parsed.schedule.days, currentConfig.targetDate),
      };
      saveSchedule(currentSchedule, true);
    }
    if (parsed.progress && typeof parsed.progress === 'object') {
      currentProgress = {
        videoPositions: parsed.progress.videoPositions ?? {},
        pdfPages: parsed.progress.pdfPages ?? {},
        notes: Array.isArray(parsed.progress.notes) ? parsed.progress.notes : [],
        dailyFocusSec: parsed.progress.dailyFocusSec ?? {},
      };
      saveProgress(currentProgress);
    }
    if (Array.isArray(parsed.mistakes)) {
      currentMistakes = parsed.mistakes;
      saveMistakes(currentMistakes);
    }
    if (parsed.customBoards && typeof parsed.customBoards === 'object') {
      currentCustomBoards = parsed.customBoards;
      saveCustomBoards(currentCustomBoards);
    }
    if (Array.isArray(parsed.resources)) {
      currentResources = parsed.resources;
      saveResources(currentResources);
    }
    return {
      restored: true,
      summary: `已恢复 ${currentSchedule?.days.length ?? 0} 天计划、${currentMistakes.length} 条复盘与 ${currentResources.length} 条网盘资料`,
    };
  });

  ipcMain.handle(
    'study:updateConfig',
    async (_event, patch: StudioConfigPatch, regenerateSchedule = false) => {
      const prevRootsKey = JSON.stringify(currentConfig.roots);
      const prevTargetDate = currentConfig.targetDate;

      currentConfig = saveConfig({
        ...currentConfig,
        ...patch,
        ratios: patch.ratios ? { ...currentConfig.ratios, ...patch.ratios } : currentConfig.ratios,
        appearance: patch.appearance
          ? { ...currentConfig.appearance, ...patch.appearance }
          : currentConfig.appearance,
        ai: patch.ai ? { ...currentConfig.ai, ...patch.ai } : currentConfig.ai,
      });
      syncNativeTheme(currentConfig.theme);

      const rootsChanged = JSON.stringify(currentConfig.roots) !== prevRootsKey;
      if (rootsChanged) {
        currentCatalog =
          currentConfig.roots.length > 0
            ? await scanStudyCatalog(currentConfig.roots)
            : createEmptyCatalog();
        saveCatalog(currentCatalog);
      }

      const { catalog } = await ensureCatalogAndSchedule();

      if (regenerateSchedule || rootsChanged || !currentSchedule) {
        currentSchedule = generateSchedule(catalog, currentConfig, currentSchedule, 'user');
        saveSchedule(currentSchedule, true);
      } else if (currentConfig.targetDate !== prevTargetDate) {
        currentSchedule = {
          ...currentSchedule,
          summary: computeScheduleSummary(currentSchedule.days, currentConfig.targetDate),
        };
        saveSchedule(currentSchedule, false);
      }

      return { config: currentConfig, schedule: currentSchedule };
    },
  );

  ipcMain.handle(
    'study:toggleBlockDone',
    async (_event, date: string, blockId: string, done: boolean, actualMin?: number) => {
      const { schedule } = await ensureCatalogAndSchedule();
      currentSchedule = applyToggleBlockDone(
        schedule,
        currentConfig.targetDate,
        date,
        blockId,
        done,
        actualMin,
      );
      saveSchedule(currentSchedule, false);
      return currentSchedule;
    },
  );

  ipcMain.handle('study:toggleLowEnergyDay', async (_event, date: string, enable: boolean) => {
    const { schedule } = await ensureCatalogAndSchedule();
    currentSchedule = applyToggleLowEnergyDay(schedule, currentConfig, date, enable);
    saveSchedule(currentSchedule, true);
    return currentSchedule;
  });

  ipcMain.handle('study:undoSchedule', async () => {
    const prev = loadUndoSchedule();
    if (!prev) return null;
    currentSchedule = {
      ...prev,
      summary: computeScheduleSummary(prev.days, currentConfig.targetDate),
    };
    saveSchedule(currentSchedule, false);
    clearUndoSchedule();
    return currentSchedule;
  });

  ipcMain.handle(
    'study:saveVideoProgress',
    async (_event, videoId: string, currentSec: number, durationSec: number, completed?: boolean) => {
      const safeDur = Math.max(0, Math.round(durationSec || 0));
      const safeCur = Math.max(0, Math.round(currentSec || 0));
      const prevDone = Boolean(currentProgress.videoPositions[videoId]?.completed);
      const isDone =
        typeof completed === 'boolean'
          ? completed
          : prevDone || (safeDur > 0 && safeCur / safeDur >= 0.92);

      currentProgress = {
        ...currentProgress,
        videoPositions: {
          ...currentProgress.videoPositions,
          [videoId]: {
            currentSec: safeCur,
            durationSec: safeDur,
            completed: isDone,
            updatedAt: new Date().toISOString(),
          },
        },
      };
      saveProgress(currentProgress);
      return currentProgress;
    },
  );

  ipcMain.handle('study:savePdfPage', async (_event, bookId: string, page: number) => {
    currentProgress = {
      ...currentProgress,
      pdfPages: {
        ...currentProgress.pdfPages,
        [bookId]: Math.max(1, Math.floor(page || 1)),
      },
    };
    saveProgress(currentProgress);
    return currentProgress;
  });

  ipcMain.handle(
    'study:addVideoNote',
    async (_event, videoId: string, timestampSec: number, text: string): Promise<VideoNote[]> => {
      const note: VideoNote = {
        id: `note_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        videoId,
        timestampSec: Math.max(0, Math.round(timestampSec)),
        text: text.trim(),
        createdAt: new Date().toISOString(),
      };
      currentProgress = { ...currentProgress, notes: [note, ...currentProgress.notes] };
      saveProgress(currentProgress);
      return currentProgress.notes;
    },
  );

  ipcMain.handle('study:deleteVideoNote', async (_event, noteId: string): Promise<VideoNote[]> => {
    currentProgress = {
      ...currentProgress,
      notes: currentProgress.notes.filter((n) => n.id !== noteId),
    };
    saveProgress(currentProgress);
    return currentProgress.notes;
  });

  ipcMain.handle('study:addFocusSeconds', async (_event, date: string, deltaSec: number) => {
    const safeDelta = Math.max(0, Math.floor(deltaSec));
    const prevSec = currentProgress.dailyFocusSec[date] ?? 0;
    currentProgress = {
      ...currentProgress,
      dailyFocusSec: {
        ...currentProgress.dailyFocusSec,
        [date]: prevSec + safeDelta,
      },
    };
    saveProgress(currentProgress);
    return currentProgress;
  });

  ipcMain.handle(
    'study:addMistake',
    async (
      _event,
      item: Omit<MistakeItem, 'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'> & {
        imageDataUrl?: string;
      },
    ): Promise<MistakeItem[]> => {
      let imageFile = item.imageFile;
      if (!imageFile && item.imageDataUrl) {
        imageFile = saveMistakeImageDataUrl(item.imageDataUrl);
      }
      const today = todayIsoLocal();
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
        nextReviewDate: addDaysIso(today, 2),
        mastered: false,
      };
      currentMistakes = [mistake, ...currentMistakes];
      saveMistakes(currentMistakes);
      return currentMistakes;
    },
  );

  ipcMain.handle(
    'study:updateMistake',
    async (_event, id: string, patch: Partial<MistakeItem>): Promise<MistakeItem[]> => {
      currentMistakes = currentMistakes.map((m) => (m.id === id ? { ...m, ...patch, id: m.id } : m));
      saveMistakes(currentMistakes);
      return currentMistakes;
    },
  );

  ipcMain.handle('study:deleteMistake', async (_event, id: string): Promise<MistakeItem[]> => {
    const target = currentMistakes.find((m) => m.id === id);
    if (target?.imageFile) removeMistakeImageFile(target.imageFile);
    currentMistakes = currentMistakes.filter((m) => m.id !== id);
    saveMistakes(currentMistakes);
    return currentMistakes;
  });

  ipcMain.handle('study:saveAiMessages', async (_event, messages: AiChatMessage[]): Promise<void> => {
    currentAiMessages = Array.isArray(messages) ? messages.slice(-80) : [];
    saveAiMessages(currentAiMessages);
  });

  ipcMain.handle('study:openExternalFile', async (_event, filePath: string): Promise<void> => {
    const target = filePath?.trim();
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
        const today = todayIsoLocal();
        const mistake: MistakeItem = {
          id: `mis_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          createdAt: new Date().toISOString(),
          title: payload.saveToMistake.title,
          stage: payload.saveToMistake.stage,
          category: payload.saveToMistake.category,
          unitLabel: payload.saveToMistake.unitLabel,
          source: payload.saveToMistake.source,
          tags: payload.saveToMistake.tags,
          note: payload.saveToMistake.note,
          imageFile,
          reviewCount: 0,
          nextReviewDate: addDaysIso(today, 2),
          mastered: false,
        };
        currentMistakes = [mistake, ...currentMistakes];
        saveMistakes(currentMistakes);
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

  ipcMain.handle('study:windowControl', async (_event, action: 'minimize' | 'maximize' | 'close') => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });

  ipcMain.handle('study:getWindowState', async () => ({
    isMaximized: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()),
  }));
}

async function createMainWindow(): Promise<void> {
  syncNativeTheme(currentConfig.theme);
  const iconIcoPath = path.resolve(__dirname, '..', 'assets', 'icon.ico');
  const iconPngPath = path.resolve(__dirname, '..', 'assets', 'icon.png');
  const windowIcon = fs.existsSync(iconIcoPath)
    ? iconIcoPath
    : fs.existsSync(iconPngPath)
      ? iconPngPath
      : undefined;

  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: 'Study Studio',
    icon: windowIcon,
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const emitWindowState = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('study:window-state', { isMaximized: win.isMaximized() });
    }
  };
  win.on('maximize', emitWindowState);
  win.on('unmaximize', emitWindowState);

  // Ensure every <webview> allows popups so setWindowOpenHandler can redirect target="_blank" in-place
  win.webContents.on('will-attach-webview', (_event, _webPreferences, params) => {
    (params as Record<string, unknown>).allowpopups = true;
  });

  // Register AFTER Electron's internal guest-view-manager attaches the <webview>,
  // so our setWindowOpenHandler is never overwritten and target="_blank" links load in-place!
  win.webContents.on('did-attach-webview', (_event, guestContents) => {
    try {
      const cleanUa = guestContents
        .getUserAgent()
        .replace(/\s*Electron\/[^\s]+/gi, '')
        .replace(/\s*study-studio\/[^\s]+/gi, '');
      guestContents.setUserAgent(cleanUa);
    } catch {
      // ignore
    }
    const isGoogleLoginUrl = (url: string): boolean => {
      try {
        const parsed = new URL(url);
        return (
          parsed.protocol === 'https:' &&
          (parsed.hostname === 'accounts.google.com' ||
            parsed.hostname === 'accounts.youtube.com' ||
            (parsed.hostname === 'www.youtube.com' && parsed.pathname === '/signin'))
        );
      } catch {
        return false;
      }
    };

    // Only allow http(s) navigation inside webviews; route Google sign-in into our
    // dedicated same-partition login window so cookies are shared back to YouTube!
    guestContents.on('will-navigate', (event, url) => {
      if (!/^https?:\/\//i.test(url)) {
        event.preventDefault();
        return;
      }
      if (isGoogleLoginUrl(url)) {
        event.preventDefault();
        void openYouTubeLoginWindow(url).then(({ loggedIn }) => {
          if (loggedIn && !guestContents.isDestroyed()) {
            guestContents.reload();
          }
        });
      }
    });
    guestContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        if (isGoogleLoginUrl(url)) {
          void openYouTubeLoginWindow(url).then(({ loggedIn }) => {
            if (loggedIn && !guestContents.isDestroyed()) {
              guestContents.reload();
            }
          });
        } else {
          setImmediate(() => {
            if (!guestContents.isDestroyed()) {
              void guestContents.loadURL(url);
            }
          });
        }
      }
      return { action: 'deny' };
    });
  });

  mainWindow = win;
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  const devUrl = process.env.STUDY_DEV_URL;
  if (devUrl && devUrl.trim().length > 0) {
    await win.loadURL(devUrl.trim());
  } else {
    await win.loadFile(path.resolve(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.studystudio.app');
  }

  ensureDataDirs();
  // Re-load config after app.whenReady() so Electron safeStorage can decrypt saved API Key
  currentConfig = loadConfig();
  configureWebviewSessionsSecurity();
  await startMediaServer();
  registerIpcHandlers();

  stopExternalWatcher = watchExternalData(({ schedule, config }) => {
    currentConfig = config;
    syncNativeTheme(currentConfig.theme);
    currentSchedule = {
      ...schedule,
      summary: computeScheduleSummary(schedule.days, config.targetDate),
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('study:schedule-external-update', {
        schedule: currentSchedule,
        config: currentConfig,
      });
    }
  });

  await createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (stopExternalWatcher) {
    stopExternalWatcher();
    stopExternalWatcher = null;
  }
  if (mediaServer) {
    try {
      mediaServer.close();
    } catch {
      // ignore
    }
    mediaServer = null;
  }
});
