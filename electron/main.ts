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
import { app, BrowserWindow, session } from 'electron';
import { DATA_DIR, ensureDataDirs, MISTAKES_DIR, PLUGINS_DIR } from './store';
import { registerAllIpcHandlers, type StudioRuntime } from './ipc/registerHandlers';

// Isolate Chromium userData cleanly inside local data/profile
try {
  const localProfileDir = path.join(DATA_DIR, 'electron-profile');
  fs.mkdirSync(localProfileDir, { recursive: true });
  app.setPath('userData', localProfileDir);
} catch {
  // ignore
}

const PROJECT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(PROJECT_DIR, 'assets');

let mainWindow: BrowserWindow | null = null;
let mediaServer: http.Server | null = null;
let mediaOrigin = '';
let runtime: StudioRuntime | null = null;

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
