import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * [PART · Safe Renderer Builder]
 * 自动规避 Windows 中文用户名目录下 TEMP 路径导致 esbuild 删临时文件报 EPERM 的问题，
 * 让所有平台用户直接运行 `npm run build` 都能稳定成功。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const viteBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'vite.cmd' : 'vite',
);

const env = { ...process.env };
const currentTemp = env.TEMP || env.TMP || '';
const needsAsciiTemp = process.platform === 'win32' && /[^\x00-\x7F]/.test(currentTemp);
let tempDir = null;

if (needsAsciiTemp) {
  tempDir = path.join(rootDir, '.tmp-build');
  fs.mkdirSync(tempDir, { recursive: true });
  env.TEMP = tempDir;
  env.TMP = tempDir;
}

try {
  const result = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : viteBin,
    process.platform === 'win32' ? ['/c', viteBin, 'build'] : ['build'],
    {
      cwd: rootDir,
      stdio: 'inherit',
      env,
    },
  );
  if (result.error) {
    console.error('[build-renderer] Failed to launch vite:', result.error);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
} finally {
  if (tempDir) {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}
