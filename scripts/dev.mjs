import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * [PART · Dev Launcher]
 * 先用 esbuild 编译 Electron 主进程与预加载脚本，再并发拉起 Vite 热更新服务与 Electron 客户端。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function run(cmd, args, opts = {}) {
  return spawn(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...opts,
  });
}

const buildProc = run('node', ['scripts/build-electron.mjs']);
buildProc.on('exit', (code) => {
  if (code !== 0) process.exit(code ?? 1);
  const viteProc = run('npx', ['vite']);
  setTimeout(() => {
    const electronProc = run('npx', ['electron', '.'], {
      env: { ...process.env, STUDY_DEV_URL: 'http://127.0.0.1:51790' },
    });
    electronProc.on('exit', () => {
      viteProc.kill();
      process.exit(0);
    });
  }, 1500);
});
