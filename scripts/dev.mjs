import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * [PART · Dev Launcher]
 * 1. 编译 Electron 主进程与预加载脚本；
 * 2. 启动 Vite 热更新服务，并主动探测端口就绪后再拉起 Electron（避免慢机白屏）；
 * 3. 自动清除 ELECTRON_RUN_AS_NODE 环境变量，兼容在 VS Code / 各类 IDE 终端直接运行。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const DEV_URL = 'http://127.0.0.1:51790';

function run(cmd, args, opts = {}) {
  return spawn(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...opts,
  });
}

function waitForUrl(url, timeoutMs = 30000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - startedAt >= timeoutMs) {
          reject(new Error(`Vite dev server did not become ready at ${url} within ${timeoutMs}ms`));
          return;
        }
        setTimeout(probe, 250);
      });
      req.setTimeout(1000, () => {
        req.destroy();
      });
    };
    probe();
  });
}

const buildProc = run('node', ['scripts/build-electron.mjs']);
buildProc.on('exit', async (code) => {
  if (code !== 0) process.exit(code ?? 1);

  const viteProc = run('npx', ['vite']);
  try {
    await waitForUrl(DEV_URL);
  } catch (err) {
    console.error('[dev]', err instanceof Error ? err.message : String(err));
    viteProc.kill();
    process.exit(1);
  }

  const electronBinary = require('electron');
  const env = { ...process.env, STUDY_DEV_URL: DEV_URL };
  delete env.ELECTRON_RUN_AS_NODE;

  const electronProc = spawn(String(electronBinary), ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    env,
  });

  electronProc.on('exit', () => {
    viteProc.kill();
    process.exit(0);
  });
});
