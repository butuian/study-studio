/**
 * ============================================================================
 * [PART P24 · Independent DSH Bridge]  electron/services/dshBridge.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 纯只读探测本机 DeepSeek Harness（DSH）安装，并零配置自动读取
 *      ~/.dsh/study-studio-link.json（DSH 侧栏插件 @local/dsh-study-studio 运行时
 *      写入的握手文件 { dshWebUrl, pid, updatedAt }）得到本机 DSH Web 地址；
 *      同时探测 DSH 侧栏插件是否已安装、暴露本仓库 dsh-plugin 目录；
 *   2. 仅当 config.dshBridge.enabled && enableLocalBridge 时，在 127.0.0.1 启动
 *      带会话随机 Bearer Token 的轻量 HTTP Bridge，并原子写入
 *      data/dsh-bridge-runtime.json 供 MCP Server 发现；
 *   3. 提供 /health（公开）、/api/context、/api/schedule、/api/plugins、
 *      /api/command、/api/notes、/api/mistakes、/api/overview、/api/import
 *      （除 /health 外全部需要 Bearer Token）；
 *   4. 用户主动点击时安装/卸载 DSH 技能文件（~/.dsh/skills/study-studio-assistant）。
 * 铁律：默认 dshBridge.enabled === false 时绝不监听端口、绝不修改 ~/.dsh、绝不抛错。
 * ============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type {
  ActiveStudyContextState,
  BridgeCommand,
  DshBridgeConfig,
  DshBridgeStatus,
  FileImportSummary,
  MistakeItem,
  MistakeSource,
  ProgressData,
  ScheduleData,
  StageId,
  StudioConfig,
  UserPluginRecord,
  VideoNote,
} from '../../src/types/studio';
import { DATA_DIR, PLUGINS_DIR } from '../store';

export const DSH_BRIDGE_RUNTIME_FILE = 'dsh-bridge-runtime.json';
export const DEFAULT_DSH_BRIDGE_PORT = 17862;
export const DSH_SKILL_NAME = 'study-studio-assistant';
export const DSH_MCP_SCRIPT_REL = path.join('scripts', 'study-dsh-mcp.mjs');
/** DSH 侧栏插件运行时写入的自动握手文件（位于 ~/.dsh/） */
export const DSH_LINK_FILE_NAME = 'study-studio-link.json';
/** DSH 侧栏插件包名 */
export const DSH_PLUGIN_PACKAGE_NAME = '@local/dsh-study-studio';
/** 本仓库内 DSH 侧栏插件源码目录名 */
export const DSH_PLUGIN_DIR_NAME = 'dsh-plugin';

export interface DshBridgeRuntimeInfo {
  port: number;
  token: string;
  pid: number;
  projectDir: string;
  dataDir: string;
  updatedAt: string;
}

export interface DshDetectionResult {
  installed: boolean;
  executablePath?: string;
  runningUrl?: string;
}

/** 读取 ~/.dsh/study-studio-link.json 后得到的握手信息 */
export interface DshHandshakeLink {
  dshWebUrl: string;
  pid?: number;
  updatedAt?: string;
}

export interface DshMistakeInput {
  title: string;
  stage?: StageId;
  category?: string;
  unitLabel?: string;
  source?: MistakeSource;
  tags?: string[];
  note?: string;
  imageDataUrl?: string;
}

export interface DshBridgeDeps {
  projectDir: string;
  getConfig(): StudioConfig;
  getSchedule(): ScheduleData;
  getProgress(): ProgressData;
  getMistakes(): MistakeItem[];
  getUserPlugins(): UserPluginRecord[];
  addNote(input: {
    videoId: string;
    timestampSec: number;
    text: string;
    source?: 'local' | 'bilibili';
    webUrl?: string;
    lessonTitle?: string;
  }): VideoNote;
  addMistake(input: DshMistakeInput): MistakeItem;
  /** 通过本地 Bridge 直接导入本地视频 / PDF / 计划文件（由 IPC 层注入） */
  importFiles?(paths: string[]): Promise<FileImportSummary>;
  emitToRenderer(channel: string, payload: unknown): boolean;
}

const VALID_STAGES: StageId[] = ['warmup', 'foundation', 'intensive', 'practice', 'review'];
const VALID_MISTAKE_SOURCES: MistakeSource[] = ['课后练习', '专题刷题', '真题/模拟', '讲义例题', '其他'];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function todayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 握手地址必须是本机回环 HTTP 地址：http://127.0.0.1:<port>[/path] */
function isLoopbackDshWebUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'http:' &&
      parsed.hostname === '127.0.0.1' &&
      /^\d{1,5}$/.test(parsed.port) &&
      Number(parsed.port) >= 1 &&
      Number(parsed.port) <= 65535
    );
  } catch {
    return false;
  }
}

/** 只读判断某个 pid 是否仍存活（不发送任何信号，仅探测） */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

function normalizeBridgePort(port: unknown): number {
  const n = Number(port);
  return Number.isFinite(n) && n >= 1024 && n <= 65535 ? Math.round(n) : DEFAULT_DSH_BRIDGE_PORT;
}

function safeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** 返回 DSH 技能安装目录：~/.dsh/skills/study-studio-assistant（纯路径计算，不创建） */
export function getDshSkillDir(): string {
  return path.join(os.homedir(), '.dsh', 'skills', DSH_SKILL_NAME);
}

/** 自动握手文件路径：~/.dsh/study-studio-link.json（纯路径计算，不创建/不修改） */
export function getDshLinkFilePath(): string {
  return path.join(os.homedir(), '.dsh', DSH_LINK_FILE_NAME);
}

/** DSH profile 中侧栏插件的 package.json 路径（纯只读探测） */
export function getDshPluginManifestPath(): string {
  return path.join(
    os.homedir(),
    '.dsh',
    'profiles',
    'desktop',
    'node_modules',
    '@local',
    'dsh-study-studio',
    'package.json',
  );
}

/** 只读检查技能是否已安装 */
export function isDshSkillInstalled(): boolean {
  try {
    return fs.existsSync(path.join(getDshSkillDir(), 'SKILL.md'));
  } catch {
    return false;
  }
}

/** 只读检查 DSH 侧栏插件 @local/dsh-study-studio 是否已安装到 desktop profile */
export function isDshPluginInstalled(): boolean {
  try {
    return fs.existsSync(getDshPluginManifestPath());
  } catch {
    return false;
  }
}

/** 本仓库 dsh-plugin 目录绝对路径 */
export function getDshPluginDir(projectDir: string): string {
  return path.join(projectDir, DSH_PLUGIN_DIR_NAME);
}

/**
 * 只读读取 DSH 侧栏插件自动写入的握手文件 ~/.dsh/study-studio-link.json。
 * 校验 dshWebUrl 为合法 http://127.0.0.1:<port>；若文件带 pid 且进程已不存在则视为陈旧握手。
 * 不创建、不修改任何文件，绝不抛出错误。
 */
export function readDshHandshakeLink(): DshHandshakeLink | null {
  try {
    const filePath = getDshLinkFilePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const dshWebUrl = typeof obj.dshWebUrl === 'string' ? obj.dshWebUrl.trim() : '';
    if (!dshWebUrl || !isLoopbackDshWebUrl(dshWebUrl)) return null;
    const pid =
      typeof obj.pid === 'number' && Number.isFinite(obj.pid) && obj.pid > 0
        ? Math.round(obj.pid)
        : undefined;
    if (pid !== undefined && !isProcessAlive(pid)) return null;
    const updatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt : undefined;
    return { dshWebUrl, ...(pid !== undefined ? { pid } : {}), ...(updatedAt ? { updatedAt } : {}) };
  } catch {
    return null;
  }
}

function findDshExecutable(env: NodeJS.ProcessEnv): string | undefined {
  const candidates: string[] = [];
  const fromEnv = env.DSH_BIN?.trim();
  if (fromEnv) candidates.push(fromEnv.replace(/^"(.*)"$/, '$1'));

  const localAppData = env.LOCALAPPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Local');
  candidates.push(
    path.join(localAppData, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
  );

  for (const candidate of candidates) {
    try {
      const resolved = path.resolve(candidate);
      const stat = fs.statSync(resolved);
      if (stat.isFile()) return resolved;
    } catch {
      // 继续探测下一个候选路径
    }
  }
  return undefined;
}

/**
 * 纯只读探测本机 DSH：DSH_BIN 环境变量、Windows 常见安装路径，以及可选的 manualUrl 可达性。
 * 不写文件、不启动任何进程、不抛出错误。
 */
export async function detectLocalDsh(
  options: { manualUrl?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<DshDetectionResult> {
  const env = options.env ?? process.env;
  let executablePath: string | undefined;
  try {
    executablePath = findDshExecutable(env);
  } catch {
    executablePath = undefined;
  }

  let runningUrl: string | undefined;
  const manualUrl = typeof options.manualUrl === 'string' ? options.manualUrl.trim() : '';
  if (manualUrl && isHttpUrl(manualUrl)) {
    try {
      const controllerSignal = AbortSignal.timeout(1200);
      const res = await fetch(manualUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controllerSignal,
      });
      if (res) {
        runningUrl = manualUrl;
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
      }
    } catch {
      // 不可达 / 超时都视为未运行
    }
  }

  return {
    installed: Boolean(executablePath),
    ...(executablePath ? { executablePath } : {}),
    ...(runningUrl ? { runningUrl } : {}),
  };
}

/**
 * 将项目内 skills/study-studio-assistant/SKILL.md 安装到 ~/.dsh/skills/study-studio-assistant/。
 * 仅在用户主动点击「安装技能」时由 IPC 处理器调用。卸载时仅删除该技能目录。
 */
export function installDshSkill(projectDir: string): {
  installed: boolean;
  skillPath: string;
  mcpScriptPath: string;
} {
  const resolvedProject = path.resolve(projectDir);
  const sourcePath = path.join(resolvedProject, 'skills', DSH_SKILL_NAME, 'SKILL.md');
  const skillDir = getDshSkillDir();
  const skillPath = path.join(skillDir, 'SKILL.md');
  const mcpScriptPath = path.join(resolvedProject, DSH_MCP_SCRIPT_REL);

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`未找到技能源文件：${sourcePath}`);
  }
  fs.mkdirSync(skillDir, { recursive: true });
  fs.copyFileSync(sourcePath, skillPath);
  return { installed: true, skillPath, mcpScriptPath };
}

export function uninstallDshSkill(): { removed: boolean } {
  const skillDir = path.resolve(getDshSkillDir());
  const expectedParent = path.resolve(path.join(os.homedir(), '.dsh', 'skills')).toLowerCase();
  if (path.dirname(skillDir).toLowerCase() !== expectedParent) {
    return { removed: false };
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(skillDir);
  } catch {
    return { removed: false };
  }
  if (stat.isSymbolicLink()) {
    // 只删除链接本身，不触碰链接目标
    fs.unlinkSync(skillDir);
    return { removed: true };
  }
  if (!stat.isDirectory()) return { removed: false };
  fs.rmSync(skillDir, { recursive: true, force: true });
  return { removed: true };
}

class BridgeHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  try {
    if (res.writableEnded) return;
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    // 连接可能已被客户端关闭
  }
}

function readJsonBody(req: http.IncomingMessage, maxBytes = 256 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let done = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        done = true;
        req.resume();
        reject(new BridgeHttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new BridgeHttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', (error) => {
      if (done) return;
      done = true;
      reject(error);
    });
  });
}

/**
 * 本地 DSH Bridge 管理器。构造时不会启动任何东西；必须显式 await syncWithConfig(config)。
 */
export class DshBridgeManager {
  private readonly deps: DshBridgeDeps;
  private readonly runtimeFilePath: string;
  private server: http.Server | null = null;
  private port: number | null = null;
  private token: string | null = null;
  private requestedPort: number | null = null;
  private starting: Promise<void> | null = null;
  private lastError: string | undefined;
  private latestContext: ActiveStudyContextState | null = null;

  constructor(deps: DshBridgeDeps) {
    this.deps = deps;
    this.runtimeFilePath = path.join(DATA_DIR, DSH_BRIDGE_RUNTIME_FILE);
  }

  /** 当前 Bridge 运行时信息（仅本进程正在监听时存在） */
  getRuntimeInfo(): DshBridgeRuntimeInfo | null {
    if (!this.server || !this.port || !this.token) return null;
    return {
      port: this.port,
      token: this.token,
      pid: process.pid,
      projectDir: this.deps.projectDir,
      dataDir: DATA_DIR,
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * 按配置对齐 Bridge 运行态：
   * - enabled=false 或 enableLocalBridge=false → 关闭并删除运行时文件（不抛错）；
   * - enabled=true 且 enableLocalBridge=true → 幂等启动（端口变化时重启）。
   */
  async syncWithConfig(config: StudioConfig): Promise<void> {
    try {
      const cfg: Partial<DshBridgeConfig> | undefined = config?.dshBridge;
      const shouldRun = Boolean(cfg?.enabled && cfg?.enableLocalBridge);
      if (!shouldRun) {
        this.stop();
        return;
      }
      const desiredPort = normalizeBridgePort(cfg?.bridgePort);
      if (this.server && this.requestedPort === desiredPort) return;

      if (this.starting) {
        try {
          await this.starting;
        } catch {
          // ignore
        }
      }
      if (this.server) this.stop();
      this.requestedPort = desiredPort;
      const startPromise = this.startServer(desiredPort).catch((error) => {
        this.lastError = `启动 DSH Bridge 失败：${errorMessage(error)}`;
        this.server = null;
        this.port = null;
        this.token = null;
        this.requestedPort = null;
      });
      this.starting = startPromise;
      try {
        await startPromise;
      } finally {
        if (this.starting === startPromise) this.starting = null;
      }
    } catch (error) {
      this.lastError = `同步 DSH Bridge 配置失败：${errorMessage(error)}`;
    }
  }

  /** 同步前端上报的当前学习上下文快照（仅保存在内存中） */
  syncActiveContext(ctx: ActiveStudyContextState): void {
    if (!ctx || typeof ctx !== 'object') return;
    try {
      const clean: ActiveStudyContextState = {
        activeNav: typeof ctx.activeNav === 'string' && ctx.activeNav ? ctx.activeNav : 'plan',
        updatedAt:
          typeof ctx.updatedAt === 'string' && ctx.updatedAt
            ? ctx.updatedAt
            : new Date().toISOString(),
      };
      if (ctx.activeTask && typeof ctx.activeTask === 'object') {
        clean.activeTask = {
          date: String(ctx.activeTask.date ?? ''),
          blockId: String(ctx.activeTask.blockId ?? ''),
          title: String(ctx.activeTask.title ?? ''),
          ...(typeof ctx.activeTask.subtitle === 'string' ? { subtitle: ctx.activeTask.subtitle } : {}),
          ...(typeof ctx.activeTask.webUrl === 'string' ? { webUrl: ctx.activeTask.webUrl } : {}),
          ...(Array.isArray(ctx.activeTask.videoIds)
            ? { videoIds: ctx.activeTask.videoIds.filter((v): v is string => typeof v === 'string') }
            : {}),
          ...(typeof ctx.activeTask.bookId === 'string' ? { bookId: ctx.activeTask.bookId } : {}),
        };
      }
      if (ctx.activeLesson && typeof ctx.activeLesson === 'object') {
        clean.activeLesson = {
          source: ctx.activeLesson.source === 'bilibili' ? 'bilibili' : 'local',
          id: String(ctx.activeLesson.id ?? ''),
          title: String(ctx.activeLesson.title ?? ''),
          ...(typeof ctx.activeLesson.url === 'string' ? { url: ctx.activeLesson.url } : {}),
          currentSec: Number.isFinite(ctx.activeLesson.currentSec)
            ? Math.max(0, Number(ctx.activeLesson.currentSec))
            : 0,
          durationSec: Number.isFinite(ctx.activeLesson.durationSec)
            ? Math.max(0, Number(ctx.activeLesson.durationSec))
            : 0,
        };
      }
      if (ctx.activePdf && typeof ctx.activePdf === 'object') {
        clean.activePdf = {
          bookId: String(ctx.activePdf.bookId ?? ''),
          title: String(ctx.activePdf.title ?? ''),
          page: Number.isFinite(ctx.activePdf.page) ? Math.max(1, Math.floor(Number(ctx.activePdf.page))) : 1,
        };
      }
      this.latestContext = clean;
    } catch {
      // ignore malformed context
    }
  }

  /** 汇总 Bridge 实时状态（不启动/不修改任何东西） */
  async getStatus(): Promise<DshBridgeStatus> {
    let cfg: DshBridgeConfig | undefined;
    try {
      cfg = this.deps.getConfig()?.dshBridge;
    } catch {
      cfg = undefined;
    }
    // 零配置自动发现：优先使用 DSH 侧栏插件写入的握手文件地址；旧版手填 URL 仅作兜底
    const handshake = readDshHandshakeLink();
    const legacyManualUrl = typeof cfg?.manualUrl === 'string' ? cfg.manualUrl.trim() : '';
    const preferredUrl = handshake?.dshWebUrl || legacyManualUrl;
    let detection: DshDetectionResult = { installed: false };
    try {
      detection = await detectLocalDsh({ manualUrl: preferredUrl });
    } catch {
      detection = { installed: false };
    }
    // 握手文件有效（URL 合法且进程存活）时立即视为已在线；即便快速 HTTP 探测超时也保留地址
    const resolvedWebUrl = handshake?.dshWebUrl || detection.runningUrl;
    const dshOnline = Boolean(handshake?.dshWebUrl) || Boolean(detection.runningUrl);
    const running = Boolean(this.server && this.port);
    const status: DshBridgeStatus = {
      enabled: Boolean(cfg?.enabled),
      dshInstalled: detection.installed,
      ...(detection.executablePath ? { dshExecutablePath: detection.executablePath } : {}),
      ...(resolvedWebUrl ? { runningDshUrl: resolvedWebUrl, dshWebUrl: resolvedWebUrl } : {}),
      dshOnline,
      dshPluginInstalled: isDshPluginInstalled(),
      dshPluginDir: getDshPluginDir(this.deps.projectDir),
      localBridgeRunning: running,
      ...(running && this.port ? { localBridgePort: this.port } : {}),
      ...(running && this.token ? { localBridgeToken: this.token } : {}),
      mcpScriptPath: path.join(this.deps.projectDir, DSH_MCP_SCRIPT_REL),
      skillInstalled: isDshSkillInstalled(),
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
    return status;
  }

  /** 干净关闭 HTTP Server（同步），并在运行时文件属于本会话时删除它 */
  stop(): void {
    const ownToken = this.token;
    if (this.server) {
      try {
        const srv = this.server as http.Server & { closeAllConnections?: () => void };
        srv.close();
        srv.closeAllConnections?.();
      } catch {
        // ignore
      }
      this.server = null;
    }
    this.port = null;
    this.token = null;
    this.requestedPort = null;
    this.removeRuntimeFile(ownToken);
  }

  private removeRuntimeFile(ownToken: string | null): void {
    try {
      if (!fs.existsSync(this.runtimeFilePath)) return;
      let parsed: Partial<DshBridgeRuntimeInfo> | null = null;
      try {
        parsed = JSON.parse(fs.readFileSync(this.runtimeFilePath, 'utf8')) as Partial<DshBridgeRuntimeInfo>;
      } catch {
        parsed = null;
      }
      if (ownToken) {
        // 本会话写过运行时文件：仅当文件仍属于本会话 token（或已被外部损坏）时才删除
        if (parsed?.token && parsed.token !== ownToken) return;
      } else {
        // 本会话从未启动过 Bridge：只清理本项目/本数据目录遗留的陈旧运行时文件
        if (!parsed || parsed.dataDir !== DATA_DIR || parsed.projectDir !== this.deps.projectDir) return;
        if (typeof parsed.pid === 'number' && parsed.pid !== process.pid) {
          try {
            process.kill(parsed.pid, 0);
            return; // 原进程仍存活（例如另一实例），不要删除属于它的文件
          } catch (killError) {
            if ((killError as NodeJS.ErrnoException)?.code === 'EPERM') return;
            // ESRCH：进程已退出，可以安全清理
          }
        }
      }
      fs.unlinkSync(this.runtimeFilePath);
    } catch {
      // ignore
    }
  }

  private writeRuntimeFile(): void {
    if (!this.port || !this.token) return;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const runtime: DshBridgeRuntimeInfo = {
        port: this.port,
        token: this.token,
        pid: process.pid,
        projectDir: this.deps.projectDir,
        dataDir: DATA_DIR,
        updatedAt: new Date().toISOString(),
      };
      const tmpPath = `${this.runtimeFilePath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmpPath, `${JSON.stringify(runtime, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.runtimeFilePath);
      try {
        fs.chmodSync(this.runtimeFilePath, 0o600);
      } catch {
        // Windows 上忽略 POSIX 权限
      }
    } catch (error) {
      this.lastError = `写入 DSH Bridge 运行时文件失败：${errorMessage(error)}`;
    }
  }

  private async startServer(preferredPort: number): Promise<void> {
    const token = crypto.randomBytes(24).toString('hex');
    const handler = (req: http.IncomingMessage, res: http.ServerResponse): void => {
      void this.handleRequest(req, res, token).catch((error) => {
        sendJson(res, 500, { ok: false, error: errorMessage(error) });
      });
    };

    const tryListen = (port: number, allowFallback: boolean): Promise<{ server: http.Server; port: number }> =>
      new Promise((resolve, reject) => {
        const candidate = http.createServer(handler);
        const onError = (error: NodeJS.ErrnoException): void => {
          candidate.removeListener('listening', onListening);
          try {
            candidate.close();
          } catch {
            // ignore
          }
          if (allowFallback && (error.code === 'EADDRINUSE' || error.code === 'EACCES')) {
            tryListen(0, false).then(resolve, reject);
          } else {
            reject(error);
          }
        };
        const onListening = (): void => {
          candidate.removeListener('error', onError);
          const addr = candidate.address() as AddressInfo;
          resolve({ server: candidate, port: addr.port });
        };
        candidate.once('error', onError);
        candidate.once('listening', onListening);
        candidate.listen(port, '127.0.0.1');
      });

    const { server, port } = await tryListen(preferredPort, true);
    server.on('error', (error) => {
      this.lastError = `DSH Bridge HTTP 错误：${errorMessage(error)}`;
    });
    this.server = server;
    this.port = port;
    this.token = token;
    this.lastError = undefined;
    this.writeRuntimeFile();
  }

  private buildContextPayload(): unknown {
    const schedule = this.deps.getSchedule();
    const progress = this.deps.getProgress();
    const today = todayIsoLocal();
    const day = schedule?.days?.find((d) => d.date === today);
    const context: ActiveStudyContextState = this.latestContext ?? {
      activeNav: 'plan',
      updatedAt: new Date().toISOString(),
    };
    return {
      context,
      today: {
        date: today,
        focusSec: progress?.dailyFocusSec?.[today] ?? 0,
        completedBlocks: day ? day.blocks.filter((b) => b.done).length : 0,
        totalBlocks: day ? day.blocks.length : 0,
        tasks: (day?.blocks ?? []).map((b) => ({
          id: b.id,
          type: b.type,
          title: b.title,
          subtitle: b.subtitle,
          estimatedMin: b.estimatedMin,
          done: b.done,
          ...(b.webUrl ? { webUrl: b.webUrl } : {}),
          ...(b.biliBvid ? { biliBvid: b.biliBvid } : {}),
          ...(b.biliPart ? { biliPart: b.biliPart } : {}),
        })),
      },
      scheduleUpdatedAt: schedule?.updatedAt ?? null,
      syncedAt: new Date().toISOString(),
    };
  }

  /** /api/overview：一次返回 DSH 侧栏插件与专属终端所需的全部学习概况 */
  private buildOverviewPayload(): unknown {
    const schedule = this.deps.getSchedule();
    const today = todayIsoLocal();
    const day = schedule?.days?.find((d) => d.date === today);
    const activeContext: ActiveStudyContextState = this.latestContext ?? {
      activeNav: 'plan',
      updatedAt: new Date().toISOString(),
    };
    return {
      ok: true,
      activeContext,
      todayDate: today,
      todayTasks: (day?.blocks ?? []).map((b) => ({
        id: b.id,
        type: b.type,
        title: b.title,
        subtitle: b.subtitle,
        estimatedMin: b.estimatedMin,
        done: b.done,
        ...(b.webUrl ? { webUrl: b.webUrl } : {}),
        ...(b.biliBvid ? { biliBvid: b.biliBvid } : {}),
        ...(b.biliPart ? { biliPart: b.biliPart } : {}),
        ...(b.videoIds && b.videoIds.length > 0 ? { videoIds: b.videoIds } : {}),
        ...(b.bookId ? { bookId: b.bookId } : {}),
      })),
      summary: schedule?.summary ?? null,
      userPlugins: this.deps.getUserPlugins(),
      dataDir: DATA_DIR,
      projectDir: this.deps.projectDir,
    };
  }

  private sanitizeCommand(raw: unknown): BridgeCommand {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BridgeHttpError(400, '命令格式无效：需要 { type, payload }');
    }
    const obj = raw as Record<string, unknown>;
    const type = obj.type;
    const payload = obj.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BridgeHttpError(400, '命令缺少 payload 对象');
    }
    const p = payload as Record<string, unknown>;
    const active = this.latestContext?.activeLesson;

    if (type === 'jump-lesson') {
      const clean: { source?: 'local' | 'bilibili'; videoId?: string; webUrl?: string; seekSec?: number } = {};
      if (p.source === 'local' || p.source === 'bilibili') clean.source = p.source;
      const videoId = nonEmptyString(p.videoId);
      if (videoId) clean.videoId = videoId.slice(0, 200);
      const webUrl = nonEmptyString(p.webUrl);
      if (webUrl) {
        if (!isHttpUrl(webUrl)) throw new BridgeHttpError(400, 'webUrl 仅支持 http(s) 链接');
        clean.webUrl = webUrl.slice(0, 2000);
      }
      if (typeof p.seekSec === 'number' && Number.isFinite(p.seekSec)) {
        clean.seekSec = Math.max(0, p.seekSec);
      }
      if (!clean.videoId && !clean.webUrl) {
        throw new BridgeHttpError(400, 'jump-lesson 需要 videoId 或 webUrl');
      }
      return { type: 'jump-lesson', payload: clean };
    }

    if (type === 'add-note') {
      const text = nonEmptyString(p.text);
      if (!text) throw new BridgeHttpError(400, 'add-note 需要非空的 text');
      const videoId = nonEmptyString(p.videoId) || active?.id || 'dsh-note';
      const timestampSec =
        typeof p.timestampSec === 'number' && Number.isFinite(p.timestampSec)
          ? Math.max(0, Math.round(p.timestampSec))
          : Math.max(0, Math.round(active?.currentSec ?? 0));
      let source: 'local' | 'bilibili' | undefined;
      if (p.source === 'local' || p.source === 'bilibili') source = p.source;
      else if (active?.source) source = active.source;
      let webUrl: string | undefined;
      const rawWebUrl = nonEmptyString(p.webUrl) || active?.url;
      if (rawWebUrl && isHttpUrl(rawWebUrl)) webUrl = rawWebUrl.slice(0, 2000);
      const lessonTitle = nonEmptyString(p.lessonTitle) || active?.title;
      return {
        type: 'add-note',
        payload: {
          videoId: videoId.slice(0, 200),
          timestampSec,
          text: text.slice(0, 4000),
          ...(source ? { source } : {}),
          ...(webUrl ? { webUrl } : {}),
          ...(lessonTitle ? { lessonTitle: lessonTitle.slice(0, 200) } : {}),
        },
      };
    }

    if (type === 'open-tab') {
      const tab = nonEmptyString(p.tab);
      if (!tab) throw new BridgeHttpError(400, 'open-tab 需要非空的 tab');
      return { type: 'open-tab', payload: { tab: tab.slice(0, 80) } };
    }

    if (type === 'toast') {
      const message = nonEmptyString(p.message);
      if (!message) throw new BridgeHttpError(400, 'toast 需要非空的 message');
      const level = p.level === 'success' || p.level === 'error' || p.level === 'info' ? p.level : undefined;
      return { type: 'toast', payload: { ...(level ? { level } : {}), message: message.slice(0, 500) } };
    }

    throw new BridgeHttpError(400, '不支持的命令类型');
  }

  private notifyDataChanged(kind: 'note' | 'mistake', item: VideoNote | MistakeItem): void {
    try {
      const toast: BridgeCommand = {
        type: 'toast',
        payload: {
          level: 'success',
          message:
            kind === 'note' ? 'DSH 助手已在当前课程时间轴添加一条笔记' : 'DSH 助手已将一道错题收进复盘本',
        },
      };
      this.deps.emitToRenderer('study:bridge-data-changed', {
        kind,
        ...(kind === 'note' ? { note: item } : { mistake: item }),
        progress: this.deps.getProgress(),
        mistakes: this.deps.getMistakes(),
      });
      this.deps.emitToRenderer('study:bridge-command', toast);
    } catch {
      // 通知失败不影响已写入的数据
    }
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    expectedToken: string,
  ): Promise<void> {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = reqUrl.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // 公开健康检查：仅返回最小身份信息
      if (pathname === '/health') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        sendJson(res, 200, { ok: true, app: 'study-studio' });
        return;
      }

      const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      if (!safeTokenEqual(auth, `Bearer ${expectedToken}`)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        return;
      }

      if (pathname === '/api/context') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        sendJson(res, 200, this.buildContextPayload());
        return;
      }

      if (pathname === '/api/overview') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        sendJson(res, 200, this.buildOverviewPayload());
        return;
      }

      if (pathname === '/api/import') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        const raw = await readJsonBody(req);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new BridgeHttpError(400, '请求体必须是 JSON 对象');
        }
        const body = raw as Record<string, unknown>;
        const kind = body.kind === 'files' || body.kind === 'bilibili' ? body.kind : null;
        if (!kind) {
          throw new BridgeHttpError(400, "kind 仅支持 'files' 或 'bilibili'");
        }

        if (kind === 'files') {
          const paths = Array.isArray(body.paths)
            ? body.paths
                .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
                .map((p) => p.trim())
                .slice(0, 50)
            : [];
          if (paths.length === 0) {
            throw new BridgeHttpError(400, 'kind=files 需要非空的 paths 字符串数组');
          }
          if (!this.deps.importFiles) {
            throw new BridgeHttpError(503, '当前运行环境未接入文件导入器');
          }
          const summary = await this.deps.importFiles(paths);
          const command: BridgeCommand = { type: 'files-imported', payload: { summary } };
          const delivered = this.deps.emitToRenderer('study:bridge-command', command);
          sendJson(res, 200, { ok: true, kind, summary, delivered });
          return;
        }

        const url = nonEmptyString(body.url);
        if (!url) throw new BridgeHttpError(400, 'kind=bilibili 需要非空的 url');
        if (!isHttpUrl(url)) throw new BridgeHttpError(400, 'url 仅支持 http(s) 链接');
        const command: BridgeCommand = {
          type: 'open-import',
          payload: { tab: 'bilibili', url: url.slice(0, 2000) },
        };
        const delivered = this.deps.emitToRenderer('study:bridge-command', command);
        sendJson(res, 200, { ok: true, kind, delivered, command });
        return;
      }

      if (pathname === '/api/schedule') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        sendJson(res, 200, this.deps.getSchedule());
        return;
      }

      if (pathname === '/api/plugins') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        sendJson(res, 200, { plugins: this.deps.getUserPlugins(), pluginsDir: PLUGINS_DIR });
        return;
      }

      if (pathname === '/api/command') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        const body = await readJsonBody(req);
        const command = this.sanitizeCommand(body);
        const delivered = this.deps.emitToRenderer('study:bridge-command', command);
        sendJson(res, 200, { ok: true, delivered, command });
        return;
      }

      if (pathname === '/api/notes') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        const raw = await readJsonBody(req);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new BridgeHttpError(400, '请求体必须是 JSON 对象');
        }
        const body = raw as Record<string, unknown>;
        const text = nonEmptyString(body.text);
        if (!text) throw new BridgeHttpError(400, '笔记内容 text 不能为空');
        const active = this.latestContext?.activeLesson;
        const videoId = nonEmptyString(body.videoId) || active?.id || 'dsh-note';
        const timestampSec =
          typeof body.timestampSec === 'number' && Number.isFinite(body.timestampSec)
            ? Math.max(0, Math.round(body.timestampSec))
            : Math.max(0, Math.round(active?.currentSec ?? 0));
        let source: 'local' | 'bilibili' | undefined;
        if (body.source === 'local' || body.source === 'bilibili') source = body.source;
        else if (active?.source) source = active.source;
        let webUrl: string | undefined;
        const rawWebUrl = nonEmptyString(body.webUrl) || active?.url;
        if (rawWebUrl && isHttpUrl(rawWebUrl)) webUrl = rawWebUrl.slice(0, 2000);
        const lessonTitle = nonEmptyString(body.lessonTitle) || active?.title;
        const note = this.deps.addNote({
          videoId: videoId.slice(0, 200),
          timestampSec,
          text: text.slice(0, 4000),
          ...(source ? { source } : {}),
          ...(webUrl ? { webUrl } : {}),
          ...(lessonTitle ? { lessonTitle: lessonTitle.slice(0, 200) } : {}),
        });
        this.notifyDataChanged('note', note);
        sendJson(res, 200, { ok: true, note });
        return;
      }

      if (pathname === '/api/mistakes') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }
        const raw = await readJsonBody(req);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new BridgeHttpError(400, '请求体必须是 JSON 对象');
        }
        const body = raw as Record<string, unknown>;
        const title = nonEmptyString(body.title);
        if (!title) throw new BridgeHttpError(400, '错题标题 title 不能为空');
        const stage = VALID_STAGES.includes(body.stage as StageId) ? (body.stage as StageId) : 'foundation';
        const source = VALID_MISTAKE_SOURCES.includes(body.source as MistakeSource)
          ? (body.source as MistakeSource)
          : '其他';
        const tags = Array.isArray(body.tags)
          ? body.tags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .map((t) => t.trim().slice(0, 24))
              .slice(0, 8)
          : [];
        const imageDataUrl =
          typeof body.imageDataUrl === 'string' &&
          /^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(body.imageDataUrl)
            ? body.imageDataUrl
            : undefined;
        const mistake = this.deps.addMistake({
          title: title.slice(0, 120),
          stage,
          category: nonEmptyString(body.category)?.slice(0, 40) || '其他',
          unitLabel: nonEmptyString(body.unitLabel)?.slice(0, 60) || 'DSH 助手',
          source,
          tags,
          note: typeof body.note === 'string' ? body.note.slice(0, 4000) : '',
          ...(imageDataUrl ? { imageDataUrl } : {}),
        });
        this.notifyDataChanged('mistake', mistake);
        sendJson(res, 200, { ok: true, mistake });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (error) {
      if (error instanceof BridgeHttpError) {
        sendJson(res, error.status, { ok: false, error: error.message });
      } else {
        sendJson(res, 500, { ok: false, error: `Internal error: ${errorMessage(error)}` });
      }
    }
  }
}
