/**
 * ============================================================================
 * [PART P03 · Electron Main Process Entry & Local Media Server]  electron/main.ts
 * ----------------------------------------------------------------------------
 * 职责（v2.0 已瘦身）：
 *   1. 管理应用生命周期、单实例锁、无边框圆角透明窗口与 WebView 会话安全；
 *   2. 启动只读本地 HTTP Range 媒体服务（仅监听 127.0.0.1），支持大体积视频拖动与
 *      PDF 浏览；白名单包含 data/roots、data/mistakes、data/plugins 与 assets；
 *   3. 拦截 WebView 导航（仅允许 http/https）并保持 target="_blank" 原地打开；
 *   4. 调用 registerAllIpcHandlers(ctx) 注册全部 IPC 通道并托管插件/外部文件/DSH Bridge
 *      的监听与清理（具体实现见 electron/ipc/registerHandlers.ts）。
 * 改造指南：
 *   - 增加支持的本地媒体格式：修改 MEDIA_MIME_MAP。
 *   - 新增 IPC 能力：修改 electron/ipc/registerHandlers.ts 与 electron/preload.ts。
 * ============================================================================
 */

import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { app, BrowserWindow, screen, session } from 'electron';
import { DATA_DIR, ensureDataDirs, MISTAKES_DIR, NOTE_IMAGES_DIR, PLUGINS_DIR } from './store';
import { registerAllIpcHandlers, type StudioRuntime } from './ipc/registerHandlers';

// Isolate Chromium userData cleanly inside local data/profile
try {
  const localProfileDir = path.join(DATA_DIR, 'electron-profile');
  fs.mkdirSync(localProfileDir, { recursive: true });
  app.setPath('userData', localProfileDir);
} catch {
  // ignore
}

// 允许内嵌 B 站 / 课程 <webview> 在站内跳转后正常有声播放，避免被 Chromium 强制静音或暂停
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// 禁用 guest <webview> 会触发 Chromium bad_message 123 杀进程的 Document PiP，让 B 站平滑回退到标准 video.requestPictureInPicture()
app.commandLine.appendSwitch('disable-blink-features', 'DocumentPictureInPictureAPI');

const PROJECT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(PROJECT_DIR, 'assets');

let mainWindow: BrowserWindow | null = null;
let mediaServer: http.Server | null = null;
let mediaOrigin = '';
let runtime: StudioRuntime | null = null;

/**
 * Windows 无边框透明窗口下 Electron 原生 isFullScreen() 恒返回 false，且退出 HTML 全屏时
 * 不会自动恢复窗口尺寸；这里用单一幂等状态机统一维护全屏态与退出前窗口坐标。
 */
let seamlessFullScreen = false;
let lastNormalBounds: Electron.Rectangle | null = null;
let wasMaximizedBeforeFs = false;
const attachedWebviewGuests = new Set<Electron.WebContents>();

function emitCurrentWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('study:window-state', {
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: seamlessFullScreen,
  });
}

function capturePreFullscreenWindowMetrics(win: BrowserWindow): void {
  if (seamlessFullScreen || win.isDestroyed()) return;
  wasMaximizedBeforeFs = win.isMaximized();
  if (!wasMaximizedBeforeFs) {
    try {
      const b = win.getNormalBounds();
      if (b.width >= 600 && b.height >= 400) {
        lastNormalBounds = { ...b };
      }
    } catch {
      // ignore
    }
  }
}

function setSeamlessFullScreen(enable: boolean, fromHtmlEvent = false): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;

  if (enable) {
    if (!seamlessFullScreen) {
      capturePreFullscreenWindowMetrics(win);
      seamlessFullScreen = true;
      if (process.platform === 'win32') {
        const ensureCoversMonitor = () => {
          if (!seamlessFullScreen || win.isDestroyed()) return;
          try {
            const display = screen.getDisplayMatching(win.getBounds());
            const cur = win.getBounds();
            if (
              Math.abs(cur.width - display.bounds.width) > 4 ||
              Math.abs(cur.height - display.bounds.height) > 4 ||
              cur.x !== display.bounds.x ||
              cur.y !== display.bounds.y
            ) {
              if (win.isMaximized()) win.unmaximize();
              win.setBounds(display.bounds, false);
            }
          } catch {
            // ignore
          }
        };
        if (fromHtmlEvent) {
          // 让 Chromium 自己先完成 HTML 全屏切换，60ms 后若未铺满再温和补齐
          setTimeout(ensureCoversMonitor, 60);
        } else {
          ensureCoversMonitor();
        }
      } else if (!fromHtmlEvent) {
        win.setFullScreen(true);
      }
    }
    emitCurrentWindowState();
    return;
  }

  // 幂等退出全屏
  const wasFs = seamlessFullScreen;
  seamlessFullScreen = false;

  // 若是按 Esc / 点按钮主动退出，一步同步退出 B 站原生全屏与网页全屏，绝不用再点第二次
  if (!fromHtmlEvent) {
    for (const guest of attachedWebviewGuests) {
      if (!guest.isDestroyed()) {
        void guest
          .executeJavaScript(
            `(() => {
              if (typeof window.__studyBiliExitAllFull === 'function') {
                window.__studyBiliExitAllFull();
              } else {
                if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
                if (document.body && document.body.classList.contains('webscreen-fix')) {
                  const wb = document.querySelector('.bpx-player-ctrl-web');
                  if (wb) wb.click();
                }
              }
            })()`,
            true,
          )
          .catch(() => {});
      }
    }
  }

  if (wasFs) {
    const restoreBounds = () => {
      if (seamlessFullScreen || win.isDestroyed()) return;
      try {
        if (win.isFullScreen()) win.setFullScreen(false);
        if (process.platform === 'win32') {
          if (wasMaximizedBeforeFs) {
            win.maximize();
          } else if (lastNormalBounds) {
            win.setBounds(lastNormalBounds, false);
          }
        }
      } catch {
        // ignore
      }
      emitCurrentWindowState();
    };
    if (fromHtmlEvent) {
      // 等 Chromium 完成内部 leave-html-full-screen 后再把窗口精准还原回全屏前尺寸
      setTimeout(restoreBounds, 40);
    } else {
      restoreBounds();
    }
  }
  emitCurrentWindowState();
}

const MEDIA_MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const WEBVIEW_PARTITIONS = [
  'persist:study-video-web',
  'persist:study-ai',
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
  }

  // Allow renderer (loaded via file:// with Origin: null) to call user-configured
  // local/cloud OpenAI-compatible AI APIs without hitting browser CORS preflight blocks.
  try {
    session.defaultSession.webRequest.onHeadersReceived(
      { urls: ['http://*/*', 'https://*/*'] },
      (details, callback) => {
        const url = details.url || '';
        if (mediaOrigin && url.startsWith(mediaOrigin)) {
          callback({ responseHeaders: details.responseHeaders });
          return;
        }
        const headers = { ...(details.responseHeaders ?? {}) };
        const hasOrigin = Object.keys(headers).some(
          (k) => k.toLowerCase() === 'access-control-allow-origin',
        );
        if (!hasOrigin) {
          headers['Access-Control-Allow-Origin'] = ['*'];
        }
        const hasHeaders = Object.keys(headers).some(
          (k) => k.toLowerCase() === 'access-control-allow-headers',
        );
        if (!hasHeaders) {
          headers['Access-Control-Allow-Headers'] = ['*'];
        }
        const hasMethods = Object.keys(headers).some(
          (k) => k.toLowerCase() === 'access-control-allow-methods',
        );
        if (!hasMethods) {
          headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, OPTIONS'];
        }
        callback({ responseHeaders: headers });
      },
    );
  } catch {
    // ignore if webRequest hook unavailable
  }
}

/**
 * 只读媒体白名单：用户学习资料根目录 + 错题截图 + 用户插件目录（html-widget 本地渲染）
 * + 应用内置演示资源目录。
 */
function isPathAllowedForMedia(requestedPath: string): boolean {
  const resolved = path.resolve(requestedPath).toLowerCase();
  const allowedDirs = [
    ...(runtime?.getMediaRoots() ?? []),
    MISTAKES_DIR,
    NOTE_IMAGES_DIR,
    PLUGINS_DIR,
    ASSETS_DIR,
  ];
  return allowedDirs.some((root) => {
    if (!root || !root.trim()) return false;
    const normRoot = path.resolve(root).toLowerCase();
    return resolved === normRoot || resolved.startsWith(`${normRoot}${path.sep}`);
  });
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
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405);
          res.end('Method not allowed');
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
        } else if (reqUrl.pathname === '/note-image') {
          const file = reqUrl.searchParams.get('file');
          if (file && !file.includes('..') && !file.includes('/') && !file.includes('\\')) {
            targetPath = path.join(NOTE_IMAGES_DIR, file);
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
        const isHead = req.method === 'HEAD';

        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range);
          const start = match && match[1] ? Number.parseInt(match[1], 10) : 0;
          const end =
            match && match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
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
          if (isHead) {
            res.end();
            return;
          }
          fs.createReadStream(targetPath, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(totalSize),
          'Content-Type': contentType,
        });
        if (isHead) {
          res.end();
          return;
        }
        fs.createReadStream(targetPath).pipe(res);
      } catch {
        try {
          if (!res.headersSent) res.writeHead(500);
          res.end('Internal error');
        } catch {
          // ignore
        }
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

async function createMainWindow(): Promise<void> {
  const iconIcoPath = path.join(ASSETS_DIR, 'icon.ico');
  const iconPngPath = path.join(ASSETS_DIR, 'icon.png');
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

  const emitWindowState = () => emitCurrentWindowState();
  const trackNormalBounds = () => {
    if (seamlessFullScreen || win.isDestroyed() || win.isMaximized()) return;
    try {
      const b = win.getBounds();
      const display = screen.getDisplayMatching(b);
      // 忽略已经等于整块显示器尺寸的瞬态 resize（可能是 Chromium 正在进全屏）
      const looksLikeMonitorFull =
        Math.abs(b.width - display.bounds.width) <= 4 &&
        Math.abs(b.height - display.bounds.height) <= 4;
      if (!looksLikeMonitorFull && b.width >= 600 && b.height >= 400) {
        lastNormalBounds = { ...b };
      }
    } catch {
      // ignore
    }
  };
  win.on('ready-to-show', trackNormalBounds);
  win.on('move', trackNormalBounds);
  win.on('resize', trackNormalBounds);
  win.on('maximize', () => {
    if (!seamlessFullScreen) wasMaximizedBeforeFs = true;
    emitWindowState();
  });
  win.on('unmaximize', () => {
    if (!seamlessFullScreen) {
      wasMaximizedBeforeFs = false;
      trackNormalBounds();
    }
    emitWindowState();
  });
  win.webContents.on('enter-html-full-screen', () => setSeamlessFullScreen(true, true));
  win.webContents.on('leave-html-full-screen', () => setSeamlessFullScreen(false, true));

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
    // Only allow http(s) navigation inside webviews
    guestContents.on('will-navigate', (event, url) => {
      if (!/^https?:\/\//i.test(url)) {
        event.preventDefault();
      }
    });
    guestContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        setImmediate(() => {
          if (!guestContents.isDestroyed()) {
            void guestContents.loadURL(url);
          }
        });
      }
      return { action: 'deny' };
    });
    // B 站等内嵌 <webview> 进入/退出 HTML 全屏时由主进程无缝接管，解决 Windows 透明窗全屏失灵
    attachedWebviewGuests.add(guestContents);
    guestContents.once('destroyed', () => {
      attachedWebviewGuests.delete(guestContents);
    });
    guestContents.on('enter-html-full-screen', () => {
      setSeamlessFullScreen(true, true);
    });
    guestContents.on('leave-html-full-screen', () => {
      setSeamlessFullScreen(false, true);
    });
    // 焦点在 B 站 <webview> 内时，仍把核心学习快捷键透传给 Study Studio 主渲染进程（全屏/网页全屏也能随时截屏、记笔记、问 AI、Esc 一步退出）
    guestContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || win.isDestroyed()) return;
      const key = (input.key || '').toLowerCase();
      const mod = input.control || input.meta;
      if (mod && input.shift && key === 's') {
        event.preventDefault();
        win.webContents.send('study:guest-shortcut', 'capture');
      } else if (mod && !input.shift && !input.alt && key === 'j') {
        event.preventDefault();
        win.webContents.send('study:guest-shortcut', 'toggle-ai');
      } else if (mod && !input.shift && !input.alt && key === 'k') {
        event.preventDefault();
        win.webContents.send('study:guest-shortcut', 'command-palette');
      } else if (input.alt && !mod && key === 'n') {
        event.preventDefault();
        win.webContents.send('study:guest-shortcut', 'toggle-quick-note');
      } else if (key === 'escape' && !mod && !input.alt && !input.shift) {
        if (seamlessFullScreen) {
          event.preventDefault();
          setSeamlessFullScreen(false, false);
        }
        win.webContents.send('study:guest-shortcut', 'escape');
      }
    });
    guestContents.on('render-process-gone', (_ev, details) => {
      if (details.reason === 'clean-exit') return;
      console.warn('[Study Studio] 内嵌网页进程异常，自动重载恢复：', details.reason);
      setTimeout(() => {
        if (!guestContents.isDestroyed()) {
          try {
            guestContents.reload();
          } catch {
            // ignore
          }
        }
      }, 500);
    });
  });

  mainWindow = win;
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  // 极限稳定性兜底：渲染进程意外崩掉时自动尝试温和重载，不留死白屏
  let recoveryAttempts = 0;
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    console.error('[Study Studio] 渲染进程异常退出：', details.reason);
    if (recoveryAttempts < 2 && !win.isDestroyed()) {
      recoveryAttempts += 1;
      setTimeout(() => {
        if (!win.isDestroyed()) {
          win.webContents.reloadIgnoringCache();
        }
      }, 600);
    }
  });

  win.on('unresponsive', () => {
    console.warn('[Study Studio] 主窗口短暂无响应，等待恢复…');
  });

  const devUrl = process.env.STUDY_DEV_URL;
  if (devUrl && devUrl.trim().length > 0) {
    await win.loadURL(devUrl.trim());
  } else {
    await win.loadFile(path.join(PROJECT_DIR, 'dist', 'index.html'));
  }
}

// ---------------------------------------------------------------------------
// 单实例锁与生命周期
// ---------------------------------------------------------------------------

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(async () => {
      if (process.platform === 'win32') {
        app.setAppUserModelId('com.studystudio.app');
      }

      ensureDataDirs();
      configureWebviewSessionsSecurity();
      await startMediaServer();

      runtime = await registerAllIpcHandlers({
        projectDir: PROJECT_DIR,
        assetsDir: ASSETS_DIR,
        getMainWindow: () => mainWindow,
        getMediaOrigin: () => mediaOrigin,
        isFullScreen: () =>
          Boolean(
            seamlessFullScreen ||
              (mainWindow &&
                !mainWindow.isDestroyed() &&
                (mainWindow.isFullScreen() || mainWindow.isSimpleFullScreen())),
          ),
        setFullScreen: (enable: boolean) => setSeamlessFullScreen(enable),
      });

      await createMainWindow();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
      });
    })
    .catch((error) => {
      console.error('[Study Studio] 启动失败：', error);
      app.quit();
    });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (runtime) {
      try {
        runtime.dispose();
      } catch {
        // ignore
      }
      runtime = null;
    }
    if (mediaServer) {
      try {
        const srv = mediaServer as http.Server & { closeAllConnections?: () => void };
        srv.close();
        srv.closeAllConnections?.();
      } catch {
        // ignore
      }
      mediaServer = null;
    }
  });
}
