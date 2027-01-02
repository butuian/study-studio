import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * [PART · Zero-Friction App Starter]
 * 让开源新用户 clone 后只需 `npm install && npm start`：
 *   1. 若尚未构建 dist/ 或 dist-electron/，自动先执行一次生产构建；
 *   2. 自动清除外部终端可能继承的 ELECTRON_RUN_AS_NODE，防止在 IDE 终端内静默闪退。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const rendererEntry = path.join(rootDir, 'dist', 'index.html');
const electronEntry = path.join(rootDir, 'dist-electron', 'main.cjs');

if (!fs.existsSync(rendererEntry) || !fs.existsSync(electronEntry)) {
  console.log('[Study Studio] 检测到首次启动尚未构建，正在自动编译前端与 Electron 主进程...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const build = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : npmCmd,
    process.platform === 'win32' ? ['/c', npmCmd, 'run', 'build'] : ['run', 'build'],
    { cwd: rootDir, stdio: 'inherit' },
  );
  if ((build.status ?? 1) !== 0) {
    process.exit(build.status ?? 1);
  }
}

const electronBinary = require('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const extraArgs = process.argv.slice(2);
const WINDOWS_SANDBOX_EXIT_CODES = new Set([2147483651, -2147483645]); // 0x80000003 STATUS_BREAKPOINT

function launchElectron(args, allowSandboxFallback) {
  const startedAt = Date.now();
  const child = spawn(String(electronBinary), args, {
    cwd: rootDir,
    stdio: 'inherit',
    env,
  });

  child.on('exit', (code) => {
    const exitCode = code ?? 0;
    const elapsedMs = Date.now() - startedAt;
    const alreadyNoSandbox = args.includes('--no-sandbox');

    if (
      allowSandboxFallback &&
      process.platform === 'win32' &&
      !alreadyNoSandbox &&
      elapsedMs < 3500 &&
      WINDOWS_SANDBOX_EXIT_CODES.has(exitCode)
    ) {
      console.log(
        '[Study Studio] 检测到当前 Windows 终端权限导致 Chromium 沙箱初始化失败，自动以兼容模式重新启动…',
      );
      launchElectron(['--no-sandbox', ...args], false);
      return;
    }

    if (exitCode !== 0) {
      console.error(`[Study Studio] 进程异常退出（exit code: ${exitCode}）`);
    }
    process.exit(exitCode);
  });
}

launchElectron(['.', ...extraArgs], true);
