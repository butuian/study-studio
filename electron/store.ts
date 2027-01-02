/**
 * ============================================================================
 * [PART P05 · Local JSON Persistence & Live External Watcher]  electron/store.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 管理 data/ 目录下的全部本地 JSON 文件（config / catalog / schedule /
 *      schedule-undo / progress / mistakes / ai-chats）；
 *   2. 使用原子写入（tmp + rename）防止断电损坏；
 *   3. 监听外部 AI Agent 对 data/schedule.json 或 data/config.json 的直接修改并触发热重载。
 * 改造指南：
 *   - 新增配置字段时，请同步更新 createDefaultConfig() 与 normalizeConfig()，保证旧配置平滑兼容。
 * ============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccentPresetId,
  AiChatMessage,
  AiConfig,
  AiMemoryData,
  AiMode,
  AiProviderPreset,
  AppearanceConfig,
  CatalogData,
  CinemaGlowStrength,
  CornerStyleId,
  CustomBoardsData,
  CustomTabIconId,
  CustomTabItem,
  DarkPaletteId,
  DshBridgeConfig,
  LabsConfig,
  LightPaletteId,
  MistakeItem,
  NoteBlock,
  NotePage,
  NotesWorkspaceData,
  PluginRuntimeConfig,
  ProgressData,
  ScheduleData,
  StudioConfig,
  StudyPrefsConfig,
  StudySceneId,
  SurfaceStyleId,
  UiDensityId,
} from '../src/types/studio';
import { DEFAULT_SYSTEM_PROMPT } from '../src/lib/aiProviders';
import { normalizeAiMemoryData } from '../src/lib/aiMemory';

export const DATA_DIR = process.env.STUDY_STUDIO_DATA_DIR
  ? path.resolve(process.env.STUDY_STUDIO_DATA_DIR)
  : path.resolve(__dirname, '..', 'data');
export const MISTAKES_DIR = path.join(DATA_DIR, 'mistakes');
/** 笔记图片资产目录：粘贴或插入的图片落盘在此，避免 base64 撑大 notes.json */
export const NOTE_IMAGES_DIR = path.join(DATA_DIR, 'note-images');
/** 用户插件目录：每个子目录包含 manifest.json（及可选 index.html） */
export const PLUGINS_DIR = path.join(DATA_DIR, 'plugins');

const CONFIG_FILE = 'config.json';
const CATALOG_FILE = 'catalog.json';
const SCHEDULE_FILE = 'schedule.json';
const SCHEDULE_UNDO_FILE = 'schedule-undo.json';
const PROGRESS_FILE = 'progress.json';
const MISTAKES_FILE = 'mistakes.json';
const AI_CHATS_FILE = 'ai-chats.json';
const AI_MEMORY_FILE = 'ai-memory.json';
const CUSTOM_BOARDS_FILE = 'custom-tabs.json';
const NOTES_WORKSPACE_FILE = 'notes.json';
const SECRET_PREFIX = 'enc:v1:';

function encryptApiKeyForDisk(plain: string): string {
  const clean = (plain || '').trim();
  if (!clean) return '';
  if (clean.startsWith(SECRET_PREFIX)) return clean;
  try {
    if (process.versions?.electron) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { safeStorage } = require('electron') as typeof import('electron');
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        const buf = safeStorage.encryptString(clean);
        return `${SECRET_PREFIX}${buf.toString('base64')}`;
      }
    }
  } catch {
    // fall back to storing verbatim if OS keychain unavailable
  }
  return clean;
}

function decryptApiKeyFromDisk(stored: string): string {
  const clean = (stored || '').trim();
  if (!clean) return '';
  if (!clean.startsWith(SECRET_PREFIX)) return clean;
  try {
    if (process.versions?.electron) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { safeStorage } = require('electron') as typeof import('electron');
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        const buf = Buffer.from(clean.slice(SECRET_PREFIX.length), 'base64');
        return safeStorage.decryptString(buf);
      }
    }
  } catch {
    return '';
  }
  return '';
}

const SELF_WRITE_IGNORE_MS = 1200;
const lastSelfWriteAt = new Map<string, number>();

export function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MISTAKES_DIR, { recursive: true });
  fs.mkdirSync(NOTE_IMAGES_DIR, { recursive: true });
  fs.mkdirSync(PLUGINS_DIR, { recursive: true });
}

function todayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysLocal(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00`);
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const VALID_LIGHT_PALETTES = new Set<LightPaletteId>([
  'porcelain',
  'warm-paper',
  'celadon',
  'matcha',
  'rose-mist',
  'custom',
]);
const VALID_DARK_PALETTES = new Set<DarkPaletteId>([
  'obsidian',
  'midnight',
  'forest',
  'espresso',
  'oled',
  'custom',
]);
const VALID_ACCENTS = new Set<AccentPresetId>([
  'cobalt',
  'monochrome',
  'emerald',
  'amber',
  'crimson',
  'violet',
  'custom',
]);
const VALID_SURFACES = new Set<SurfaceStyleId>(['translucent', 'balanced', 'solid']);
const VALID_CORNERS = new Set<CornerStyleId>(['sharp', 'balanced', 'rounded']);
const VALID_DENSITIES = new Set<UiDensityId>(['compact', 'comfortable']);
const VALID_GLOW_STRENGTHS = new Set<CinemaGlowStrength>(['soft', 'standard', 'vivid']);
const VALID_AI_MODES = new Set<AiMode>(['api', 'webview', 'agent']);
const VALID_AI_PRESETS = new Set<AiProviderPreset>([
  'deepseek',
  'doubao',
  'qwen',
  'kimi',
  'zhipu',
  'openai',
  'openrouter',
  'siliconflow',
  'ollama',
  'custom',
]);
const VALID_SCENES = new Set<StudySceneId>(['general', 'language', 'skill', 'exam', 'research']);
const VALID_TAB_ICONS = new Set<CustomTabIconId>([
  'bookmark',
  'languages',
  'code',
  'notebook',
  'globe',
  'sparkles',
  'checklist',
  'layers',
]);

function normalizeCustomTabs(raw: unknown): CustomTabItem[] {
  if (!Array.isArray(raw)) return [];
  const result: CustomTabItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Partial<CustomTabItem>;
    if (typeof t.id !== 'string' || !t.id.trim()) continue;
    if (typeof t.title !== 'string' || !t.title.trim()) continue;
    const kind = t.kind === 'web' ? 'web' : 'board';
    const icon: CustomTabIconId =
      t.icon && VALID_TAB_ICONS.has(t.icon) ? t.icon : kind === 'web' ? 'globe' : 'notebook';
    result.push({
      id: t.id.trim().slice(0, 48),
      title: t.title.trim().slice(0, 24),
      kind,
      icon,
      url: typeof t.url === 'string' && t.url.trim() ? t.url.trim() : undefined,
      description: typeof t.description === 'string' ? t.description.trim().slice(0, 120) : undefined,
    });
  }
  return result.slice(0, 12);
}

function normalizeSidebarOrder(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 80);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 48) break;
  }
  return out.length > 0 ? out : undefined;
}

function normalizeSidebarLabels(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().slice(0, 80);
    const val = typeof v === 'string' ? v.trim().slice(0, 20) : '';
    if (key && val) out[key] = val;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeShortcuts(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().slice(0, 48);
    const val = typeof v === 'string' ? v.trim().slice(0, 32) : '';
    if (key && val) out[key] = val;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function cleanHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const s = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  }
  return fallback;
}

export function createDefaultAppearance(): AppearanceConfig {
  return {
    lightPalette: 'porcelain',
    darkPalette: 'obsidian',
    customLightBg: '#F6F7FB',
    customDarkBg: '#0B0D12',
    accentPreset: 'cobalt',
    customAccent: '#3B6FD8',
    surfaceStyle: 'balanced',
    workspaceGlow: true,
    cornerStyle: 'balanced',
    fontScale: 1,
    density: 'comfortable',
    cinemaAmbient: true,
    cinemaAmbientStrength: 'standard',
    reducedEffects: false,
  };
}

export function createDefaultAiConfig(): AiConfig {
  return {
    mode: 'api',
    assistantName: 'AI 导师',
    providerPreset: 'deepseek',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.6,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    webviewUrl: 'https://chat.deepseek.com',
    preloadWebview: true,
  };
}

export function createDefaultPluginsConfig(): PluginRuntimeConfig {
  return {
    enabledPlugins: {
      'custom-boards': true,
      'web-embeds': true,
      'ai-assistant': true,
      'ai-memory': true,
      'timestamp-notes': false,
      'dsh-bridge': false,
    },
    pluginSettings: {},
  };
}

export function createDefaultDshBridgeConfig(): DshBridgeConfig {
  return {
    enabled: false,
    mode: 'auto-detect',
    manualUrl: '',
    workspacePath: '',
    enableLocalBridge: true,
    bridgePort: 17862,
    autoSyncContext: true,
  };
}

export function createDefaultStudyPrefs(): StudyPrefsConfig {
  return {
    noteDefaultWidth: 'full',
    noteDefaultScale: 100,
    toggleAutoSyncFsrs: true,
    aiDistillDefaultTarget: 'active',
    fsrsTargetRetention: 0.9,
    aiMemoryBudgetChars: 1200,
  };
}

export function createDefaultLabsConfig(): LabsConfig {
  return {
    webAiAutoPaste: true,
    biliAmbientExperiment: true,
    noteInlineLatexPreview: true,
  };
}

function normalizeStudyPrefs(raw: Partial<StudyPrefsConfig> | null | undefined): StudyPrefsConfig {
  const def = createDefaultStudyPrefs();
  if (!raw || typeof raw !== 'object') return def;
  const noteDefaultWidth =
    raw.noteDefaultWidth === 'standard' || raw.noteDefaultWidth === 'wide' || raw.noteDefaultWidth === 'full'
      ? raw.noteDefaultWidth
      : def.noteDefaultWidth;
  const noteDefaultScale =
    raw.noteDefaultScale === 90 || raw.noteDefaultScale === 100 || raw.noteDefaultScale === 110 || raw.noteDefaultScale === 120
      ? raw.noteDefaultScale
      : def.noteDefaultScale;
  const fsrsTargetRetention =
    raw.fsrsTargetRetention === 0.85 || raw.fsrsTargetRetention === 0.9 || raw.fsrsTargetRetention === 0.93
      ? raw.fsrsTargetRetention
      : def.fsrsTargetRetention;
  const aiMemoryBudgetChars =
    typeof raw.aiMemoryBudgetChars === 'number' && Number.isFinite(raw.aiMemoryBudgetChars)
      ? Math.max(400, Math.min(2400, Math.round(raw.aiMemoryBudgetChars)))
      : def.aiMemoryBudgetChars;
  return {
    noteDefaultWidth,
    noteDefaultScale,
    toggleAutoSyncFsrs: typeof raw.toggleAutoSyncFsrs === 'boolean' ? raw.toggleAutoSyncFsrs : def.toggleAutoSyncFsrs,
    aiDistillDefaultTarget:
      raw.aiDistillDefaultTarget === 'ai-inbox' ? 'ai-inbox' : 'active',
    fsrsTargetRetention,
    aiMemoryBudgetChars,
  };
}

function normalizeLabsConfig(raw: Partial<LabsConfig> | null | undefined): LabsConfig {
  const def = createDefaultLabsConfig();
  if (!raw || typeof raw !== 'object') return def;
  return {
    webAiAutoPaste: typeof raw.webAiAutoPaste === 'boolean' ? raw.webAiAutoPaste : def.webAiAutoPaste,
    biliAmbientExperiment:
      typeof raw.biliAmbientExperiment === 'boolean'
        ? raw.biliAmbientExperiment
        : def.biliAmbientExperiment,
    noteInlineLatexPreview:
      typeof raw.noteInlineLatexPreview === 'boolean'
        ? raw.noteInlineLatexPreview
        : def.noteInlineLatexPreview,
  };
}

function normalizePluginsConfig(raw: Partial<PluginRuntimeConfig> | null | undefined): PluginRuntimeConfig {
  const def = createDefaultPluginsConfig();
  if (!raw || typeof raw !== 'object') return def;
  const enabledPlugins: Record<string, boolean> = { ...def.enabledPlugins };
  if (raw.enabledPlugins && typeof raw.enabledPlugins === 'object' && !Array.isArray(raw.enabledPlugins)) {
    for (const [key, value] of Object.entries(raw.enabledPlugins)) {
      const id = key.trim();
      if (!id || id.length > 80) continue;
      if (typeof value === 'boolean') enabledPlugins[id] = value;
    }
  }
  const pluginSettings: Record<string, Record<string, unknown>> = {};
  if (raw.pluginSettings && typeof raw.pluginSettings === 'object' && !Array.isArray(raw.pluginSettings)) {
    for (const [key, value] of Object.entries(raw.pluginSettings)) {
      const id = key.trim();
      if (!id || id.length > 80) continue;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        pluginSettings[id] = { ...(value as Record<string, unknown>) };
      }
    }
  }
  return { enabledPlugins, pluginSettings };
}

function normalizeDshBridgeConfig(raw: Partial<DshBridgeConfig> | null | undefined): DshBridgeConfig {
  const def = createDefaultDshBridgeConfig();
  if (!raw || typeof raw !== 'object') return def;
  const mode: DshBridgeConfig['mode'] =
    raw.mode === 'manual-url' || raw.mode === 'managed' || raw.mode === 'auto-detect' ? raw.mode : def.mode;
  const port = Number(raw.bridgePort);
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : def.enabled,
    mode,
    manualUrl: typeof raw.manualUrl === 'string' ? raw.manualUrl.trim().slice(0, 500) : def.manualUrl,
    workspacePath:
      typeof raw.workspacePath === 'string' ? raw.workspacePath.trim().slice(0, 1000) : def.workspacePath,
    enableLocalBridge:
      typeof raw.enableLocalBridge === 'boolean' ? raw.enableLocalBridge : def.enableLocalBridge,
    bridgePort:
      Number.isFinite(port) && port >= 1024 && port <= 65535 ? Math.round(port) : def.bridgePort,
    autoSyncContext:
      typeof raw.autoSyncContext === 'boolean' ? raw.autoSyncContext : def.autoSyncContext,
  };
}

function normalizeAppearance(raw: Partial<AppearanceConfig> | null | undefined): AppearanceConfig {
  const def = createDefaultAppearance();
  if (!raw || typeof raw !== 'object') return def;
  return {
    lightPalette: raw.lightPalette && VALID_LIGHT_PALETTES.has(raw.lightPalette) ? raw.lightPalette : def.lightPalette,
    darkPalette: raw.darkPalette && VALID_DARK_PALETTES.has(raw.darkPalette) ? raw.darkPalette : def.darkPalette,
    customLightBg: cleanHex(raw.customLightBg, def.customLightBg),
    customDarkBg: cleanHex(raw.customDarkBg, def.customDarkBg),
    accentPreset: raw.accentPreset && VALID_ACCENTS.has(raw.accentPreset) ? raw.accentPreset : def.accentPreset,
    customAccent: cleanHex(raw.customAccent, def.customAccent),
    surfaceStyle: raw.surfaceStyle && VALID_SURFACES.has(raw.surfaceStyle) ? raw.surfaceStyle : def.surfaceStyle,
    workspaceGlow: typeof raw.workspaceGlow === 'boolean' ? raw.workspaceGlow : def.workspaceGlow,
    cornerStyle: raw.cornerStyle && VALID_CORNERS.has(raw.cornerStyle) ? raw.cornerStyle : def.cornerStyle,
    fontScale:
      typeof raw.fontScale === 'number' && Number.isFinite(raw.fontScale) && raw.fontScale >= 0.85 && raw.fontScale <= 1.25
        ? Math.round(raw.fontScale * 100) / 100
        : def.fontScale,
    density: raw.density && VALID_DENSITIES.has(raw.density) ? raw.density : def.density,
    cinemaAmbient: typeof raw.cinemaAmbient === 'boolean' ? raw.cinemaAmbient : def.cinemaAmbient,
    cinemaAmbientStrength:
      raw.cinemaAmbientStrength && VALID_GLOW_STRENGTHS.has(raw.cinemaAmbientStrength)
        ? raw.cinemaAmbientStrength
        : def.cinemaAmbientStrength,
    reducedEffects: typeof raw.reducedEffects === 'boolean' ? raw.reducedEffects : def.reducedEffects,
  };
}

function normalizeAiConfig(raw: Partial<AiConfig> | null | undefined): AiConfig {
  const def = createDefaultAiConfig();
  if (!raw || typeof raw !== 'object') return def;
  return {
    mode: raw.mode && VALID_AI_MODES.has(raw.mode) ? raw.mode : def.mode,
    assistantName:
      typeof raw.assistantName === 'string' && raw.assistantName.trim().length > 0
        ? raw.assistantName.trim().slice(0, 24)
        : def.assistantName,
    providerPreset:
      raw.providerPreset && VALID_AI_PRESETS.has(raw.providerPreset)
        ? raw.providerPreset
        : def.providerPreset,
    apiBaseUrl:
      typeof raw.apiBaseUrl === 'string' && raw.apiBaseUrl.trim().length > 0
        ? raw.apiBaseUrl.trim()
        : def.apiBaseUrl,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : def.apiKey,
    model:
      typeof raw.model === 'string' && raw.model.trim().length > 0
        ? raw.model.trim()
        : def.model,
    temperature:
      typeof raw.temperature === 'number' && Number.isFinite(raw.temperature) && raw.temperature >= 0 && raw.temperature <= 2
        ? Math.round(raw.temperature * 100) / 100
        : def.temperature,
    systemPrompt: typeof raw.systemPrompt === 'string' ? raw.systemPrompt : def.systemPrompt,
    webviewUrl:
      typeof raw.webviewUrl === 'string' && raw.webviewUrl.trim().length > 0
        ? raw.webviewUrl.trim()
        : def.webviewUrl,
    preloadWebview: typeof raw.preloadWebview === 'boolean' ? raw.preloadWebview : def.preloadWebview,
  };
}

export function createDefaultConfig(): StudioConfig {
  const today = todayIsoLocal();
  return {
    workspaceName: 'Study Studio',
    goalTitle: '阶段目标',
    scene: 'general',
    language: 'zh-CN',
    onboardingCompleted: false,
    customTabs: [],
    startDate: today,
    targetDate: addDaysLocal(today, 120),
    dailyMinutes: 180,
    playbackSpeed: 1.25,
    ratios: {
      lecture: 40,
      exercise: 30,
      drill: 30,
    },
    bufferWeekday: 0,
    lowEnergyMinutes: 60,
    roots: [],
    theme: 'ink',
    showExcluded: false,
    appearance: createDefaultAppearance(),
    ai: createDefaultAiConfig(),
    plugins: createDefaultPluginsConfig(),
    dshBridge: createDefaultDshBridgeConfig(),
    studyPrefs: createDefaultStudyPrefs(),
    labs: createDefaultLabsConfig(),
  };
}

export function createEmptyCatalog(): CatalogData {
  return {
    scannedAt: '',
    roots: [],
    stats: {
      totalFilesScanned: 0,
      videoCount: 0,
      excludedVideoCount: 0,
      totalVideoHours: 0,
      bookCount: 0,
      unitCount: 0,
    },
    units: [],
    videos: [],
    books: [],
  };
}

export function createDefaultProgress(): ProgressData {
  return {
    videoPositions: {},
    pdfPages: {},
    notes: [],
    dailyFocusSec: {},
  };
}

function tryParseJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function readJsonFile<T>(fileName: string): T | null {
  const fullPath = path.join(DATA_DIR, fileName);
  const primary = tryParseJsonFile<T>(fullPath);
  if (primary !== null) return primary;

  // 主文件缺失或写入中断损坏时，自动尝试从 .bak 滚动备份自愈
  const bakPath = `${fullPath}.bak`;
  const recovered = tryParseJsonFile<T>(bakPath);
  if (recovered !== null) {
    console.warn(`[Study Studio] 检测到 ${fileName} 异常，已自动从 .bak 快照恢复`);
    return recovered;
  }
  return null;
}

function writeJsonFile<T>(fileName: string, data: T): void {
  ensureDataDirs();
  const fullPath = path.join(DATA_DIR, fileName);
  const bakPath = `${fullPath}.bak`;
  const tmpPath = `${fullPath}.tmp.${process.pid}.${Date.now()}`;
  const content = `${JSON.stringify(data, null, 2)}\n`;

  // 覆盖前保留一份上一版有效快照，防止异常断电或进程崩溃丢数据
  try {
    if (fs.existsSync(fullPath)) {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && stat.size > 2) {
        fs.copyFileSync(fullPath, bakPath);
      }
    }
  } catch {
    // best-effort backup
  }

  lastSelfWriteAt.set(fileName, Date.now());
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, fullPath);
  } catch {
    try {
      fs.writeFileSync(fullPath, content, 'utf8');
    } finally {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  }
  lastSelfWriteAt.set(fileName, Date.now());
}

function normalizeConfig(raw: Partial<StudioConfig> | null | undefined): StudioConfig {
  const defaults = createDefaultConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const ratios =
    raw.ratios && typeof raw.ratios === 'object'
      ? {
          lecture: typeof raw.ratios.lecture === 'number' && raw.ratios.lecture >= 0 ? raw.ratios.lecture : defaults.ratios.lecture,
          exercise: typeof raw.ratios.exercise === 'number' && raw.ratios.exercise >= 0 ? raw.ratios.exercise : defaults.ratios.exercise,
          drill: typeof raw.ratios.drill === 'number' && raw.ratios.drill >= 0 ? raw.ratios.drill : defaults.ratios.drill,
        }
      : defaults.ratios;

  return {
    workspaceName:
      typeof raw.workspaceName === 'string' && raw.workspaceName.trim().length > 0
        ? raw.workspaceName.trim().slice(0, 40)
        : defaults.workspaceName,
    goalTitle:
      typeof raw.goalTitle === 'string' && raw.goalTitle.trim().length > 0
        ? raw.goalTitle.trim().slice(0, 32)
        : defaults.goalTitle,
    scene: raw.scene && VALID_SCENES.has(raw.scene) ? raw.scene : defaults.scene,
    language: raw.language === 'en' ? 'en' : 'zh-CN',
    onboardingCompleted:
      typeof raw.onboardingCompleted === 'boolean'
        ? raw.onboardingCompleted
        : defaults.onboardingCompleted,
    customTabs: normalizeCustomTabs(raw.customTabs),
    sidebarOrder: normalizeSidebarOrder(raw.sidebarOrder),
    sidebarLabels: normalizeSidebarLabels(raw.sidebarLabels),
    shortcuts: normalizeShortcuts(raw.shortcuts),
    startDate:
      typeof raw.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.startDate)
        ? raw.startDate
        : defaults.startDate,
    targetDate:
      typeof raw.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.targetDate)
        ? raw.targetDate
        : defaults.targetDate,
    dailyMinutes:
      typeof raw.dailyMinutes === 'number' && raw.dailyMinutes >= 30
        ? raw.dailyMinutes
        : defaults.dailyMinutes,
    playbackSpeed:
      typeof raw.playbackSpeed === 'number' && raw.playbackSpeed >= 0.5 && raw.playbackSpeed <= 3
        ? raw.playbackSpeed
        : defaults.playbackSpeed,
    ratios,
    bufferWeekday:
      typeof raw.bufferWeekday === 'number' && raw.bufferWeekday >= 0 && raw.bufferWeekday <= 6
        ? raw.bufferWeekday
        : defaults.bufferWeekday,
    lowEnergyMinutes:
      typeof raw.lowEnergyMinutes === 'number' && raw.lowEnergyMinutes >= 20
        ? raw.lowEnergyMinutes
        : defaults.lowEnergyMinutes,
    roots: Array.isArray(raw.roots)
      ? raw.roots.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      : defaults.roots,
    theme:
      raw.theme === 'auto' || raw.theme === 'paper' || raw.theme === 'ink'
        ? raw.theme
        : defaults.theme,
    showExcluded: typeof raw.showExcluded === 'boolean' ? raw.showExcluded : defaults.showExcluded,
    appearance: normalizeAppearance(raw.appearance),
    ai: normalizeAiConfig(raw.ai),
    plugins: normalizePluginsConfig(raw.plugins),
    dshBridge: normalizeDshBridgeConfig(raw.dshBridge),
    studyPrefs: normalizeStudyPrefs(raw.studyPrefs),
    labs: normalizeLabsConfig(raw.labs),
  };
}

export function loadConfig(): StudioConfig {
  const existing = readJsonFile<Partial<StudioConfig>>(CONFIG_FILE);
  const normalized = normalizeConfig(existing);
  if (normalized.ai.apiKey) {
    normalized.ai = {
      ...normalized.ai,
      apiKey: decryptApiKeyFromDisk(normalized.ai.apiKey),
    };
  }
  if (!existing) saveConfig(normalized);
  return normalized;
}

export function saveConfig(config: StudioConfig): StudioConfig {
  const normalized = normalizeConfig(config);
  const diskCopy: StudioConfig = {
    ...normalized,
    ai: {
      ...normalized.ai,
      apiKey: encryptApiKeyForDisk(normalized.ai.apiKey),
    },
  };
  writeJsonFile(CONFIG_FILE, diskCopy);
  return normalized;
}

export function loadCatalog(): CatalogData | null {
  const data = readJsonFile<CatalogData>(CATALOG_FILE);
  if (!data || !Array.isArray(data.units) || !Array.isArray(data.videos) || !Array.isArray(data.books)) {
    return null;
  }
  return data;
}

export function saveCatalog(catalog: CatalogData): void {
  writeJsonFile(CATALOG_FILE, catalog);
}

export function isValidSchedule(data: unknown): data is ScheduleData {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<ScheduleData>;
  if (!Array.isArray(candidate.days)) return false;
  if (!candidate.summary || typeof candidate.summary !== 'object') return false;
  return true;
}

export function loadSchedule(): ScheduleData | null {
  const data = readJsonFile<ScheduleData>(SCHEDULE_FILE);
  return isValidSchedule(data) ? data : null;
}

export function saveSchedule(schedule: ScheduleData, saveUndoSnapshot = false): void {
  if (saveUndoSnapshot) {
    const prev = loadSchedule();
    if (prev) writeJsonFile(SCHEDULE_UNDO_FILE, prev);
  }
  writeJsonFile(SCHEDULE_FILE, schedule);
}

export function loadUndoSchedule(): ScheduleData | null {
  const data = readJsonFile<ScheduleData>(SCHEDULE_UNDO_FILE);
  return isValidSchedule(data) ? data : null;
}

export function clearUndoSchedule(): void {
  const fullPath = path.join(DATA_DIR, SCHEDULE_UNDO_FILE);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore
  }
}

export function loadProgress(): ProgressData {
  const raw = readJsonFile<Partial<ProgressData>>(PROGRESS_FILE);
  if (!raw || typeof raw !== 'object') {
    const def = createDefaultProgress();
    saveProgress(def);
    return def;
  }
  return {
    videoPositions: raw.videoPositions && typeof raw.videoPositions === 'object' ? raw.videoPositions : {},
    pdfPages: raw.pdfPages && typeof raw.pdfPages === 'object' ? raw.pdfPages : {},
    notes: Array.isArray(raw.notes) ? raw.notes : [],
    dailyFocusSec: raw.dailyFocusSec && typeof raw.dailyFocusSec === 'object' ? raw.dailyFocusSec : {},
  };
}

export function saveProgress(progress: ProgressData): void {
  writeJsonFile(PROGRESS_FILE, progress);
}

const VALID_MISTAKE_STAGES = new Set(['warmup', 'foundation', 'intensive', 'practice', 'review']);
const VALID_MISTAKE_SOURCES = new Set(['课后练习', '专题刷题', '真题/模拟', '讲义例题', '其他']);
const VALID_FSRS_STATES = new Set(['new', 'learning', 'review', 'relearning']);
const VALID_BLOCK_TYPES = new Set([
  'paragraph',
  'heading1',
  'heading2',
  'heading3',
  'todo',
  'bullet',
  'numbered',
  'toggle',
  'callout',
  'quote',
  'code',
  'divider',
  'bookmark',
  'image',
]);

export function normalizeMistakesList(raw: unknown): MistakeItem[] {
  if (!Array.isArray(raw)) return [];
  const today = todayIsoLocal();
  const out: MistakeItem[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const m = item as Partial<MistakeItem>;
    const id =
      typeof m.id === 'string' && m.id.trim()
        ? m.id.trim()
        : `mis_recovered_${Date.now()}_${i}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const title = typeof m.title === 'string' && m.title.trim() ? m.title.trim() : '未命名复盘项';
    const stage =
      typeof m.stage === 'string' && VALID_MISTAKE_STAGES.has(m.stage)
        ? m.stage
        : 'foundation';
    const source =
      typeof m.source === 'string' && VALID_MISTAKE_SOURCES.has(m.source)
        ? m.source
        : '其他';
    const nextReviewDate =
      typeof m.nextReviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.nextReviewDate)
        ? m.nextReviewDate
        : today;

    let fsrs = m.fsrs;
    if (fsrs && typeof fsrs === 'object') {
      const f = fsrs as Partial<NonNullable<MistakeItem['fsrs']>>;
      fsrs = {
        stability:
          typeof f.stability === 'number' && Number.isFinite(f.stability) && f.stability > 0
            ? f.stability
            : 1,
        difficulty:
          typeof f.difficulty === 'number' && Number.isFinite(f.difficulty)
            ? Math.min(10, Math.max(1, f.difficulty))
            : 5,
        elapsedDays:
          typeof f.elapsedDays === 'number' && Number.isFinite(f.elapsedDays) && f.elapsedDays >= 0
            ? f.elapsedDays
            : 0,
        scheduledDays:
          typeof f.scheduledDays === 'number' && Number.isFinite(f.scheduledDays) && f.scheduledDays >= 0
            ? f.scheduledDays
            : 0,
        reps: typeof f.reps === 'number' && Number.isFinite(f.reps) && f.reps >= 0 ? Math.floor(f.reps) : 0,
        lapses:
          typeof f.lapses === 'number' && Number.isFinite(f.lapses) && f.lapses >= 0
            ? Math.floor(f.lapses)
            : 0,
        state:
          typeof f.state === 'string' && VALID_FSRS_STATES.has(f.state)
            ? (f.state as NonNullable<MistakeItem['fsrs']>['state'])
            : 'new',
        ...(typeof f.lastReviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.lastReviewDate)
          ? { lastReviewDate: f.lastReviewDate }
          : {}),
      };
    } else {
      fsrs = undefined;
    }

    const cardKind =
      m.cardKind === 'flashcard' || m.cardKind === 'excerpt' || m.cardKind === 'mistake'
        ? m.cardKind
        : undefined;

    out.push({
      id,
      createdAt:
        typeof m.createdAt === 'string' && m.createdAt.trim()
          ? m.createdAt
          : new Date().toISOString(),
      title,
      stage: stage as MistakeItem['stage'],
      category: typeof m.category === 'string' && m.category.trim() ? m.category.trim() : '综合',
      unitLabel: typeof m.unitLabel === 'string' ? m.unitLabel : '',
      source: source as MistakeItem['source'],
      tags: Array.isArray(m.tags)
        ? m.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
        : [],
      note: typeof m.note === 'string' ? m.note : '',
      ...(typeof m.imageFile === 'string' && m.imageFile.trim() ? { imageFile: m.imageFile.trim() } : {}),
      reviewCount:
        typeof m.reviewCount === 'number' && Number.isFinite(m.reviewCount) && m.reviewCount >= 0
          ? Math.floor(m.reviewCount)
          : 0,
      nextReviewDate,
      mastered: Boolean(m.mastered),
      ...(cardKind ? { cardKind } : {}),
      ...(typeof m.answer === 'string' ? { answer: m.answer } : {}),
      ...(fsrs ? { fsrs } : {}),
      ...(typeof m.sourceNotePageId === 'string' && m.sourceNotePageId.trim()
        ? { sourceNotePageId: m.sourceNotePageId.trim() }
        : {}),
      ...(typeof m.sourceNoteBlockId === 'string' && m.sourceNoteBlockId.trim()
        ? { sourceNoteBlockId: m.sourceNoteBlockId.trim() }
        : {}),
      ...(typeof m.sourceBookId === 'string' && m.sourceBookId.trim()
        ? { sourceBookId: m.sourceBookId.trim() }
        : {}),
      ...(typeof m.sourcePdfPage === 'number' && Number.isFinite(m.sourcePdfPage) && m.sourcePdfPage >= 1
        ? { sourcePdfPage: Math.floor(m.sourcePdfPage) }
        : {}),
      ...(typeof m.sourceVideoId === 'string' && m.sourceVideoId.trim()
        ? { sourceVideoId: m.sourceVideoId.trim() }
        : {}),
      ...(typeof m.sourceVideoSec === 'number' && Number.isFinite(m.sourceVideoSec) && m.sourceVideoSec >= 0
        ? { sourceVideoSec: Math.floor(m.sourceVideoSec) }
        : {}),
      ...(typeof m.sourceWebUrl === 'string' && m.sourceWebUrl.trim()
        ? { sourceWebUrl: m.sourceWebUrl.trim() }
        : {}),
    });
  }
  return out;
}

export function loadMistakes(): MistakeItem[] {
  const raw = readJsonFile<unknown>(MISTAKES_FILE);
  if (!Array.isArray(raw)) {
    saveMistakes([]);
    return [];
  }
  return normalizeMistakesList(raw);
}

export function saveMistakes(mistakes: MistakeItem[]): void {
  writeJsonFile(MISTAKES_FILE, normalizeMistakesList(mistakes));
}

export function loadAiMessages(): AiChatMessage[] {
  const raw = readJsonFile<AiChatMessage[]>(AI_CHATS_FILE);
  if (!Array.isArray(raw)) return [];
  return raw.slice(-80);
}

export function saveAiMessages(messages: AiChatMessage[]): void {
  writeJsonFile(AI_CHATS_FILE, messages.slice(-80));
}

export function loadAiMemory(): AiMemoryData {
  const raw = readJsonFile<AiMemoryData>(AI_MEMORY_FILE);
  return normalizeAiMemoryData(raw);
}

export function saveAiMemory(data: AiMemoryData): AiMemoryData {
  const clean = normalizeAiMemoryData(data);
  writeJsonFile(AI_MEMORY_FILE, clean);
  return clean;
}

export function loadCustomBoards(): CustomBoardsData {
  const raw = readJsonFile<CustomBoardsData>(CUSTOM_BOARDS_FILE);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw;
}

export function saveCustomBoards(boards: CustomBoardsData): void {
  writeJsonFile(CUSTOM_BOARDS_FILE, boards);
}

function createDefaultNotesWorkspace(): NotesWorkspaceData {
  const now = new Date().toISOString();
  const welcomeId = 'note_welcome_guide';
  const sampleBlocks: NoteBlock[] = [
    {
      id: 'blk_1',
      type: 'callout',
      icon: '✦',
      calloutTone: 'neutral',
      content:
        '欢迎来到 Study Studio 块级笔记空间：输入 / 唤起块命令，输入 [[ 关联双链页面，Ctrl+V 直接粘贴截图，输入 /ai 或按 Ctrl+Shift+A 唤起原地 AI 写作，选中文字即可原地改写或问 AI。',
    },
    { id: 'blk_2', type: 'heading2', content: '高效记笔记快捷手势' },
    { id: 'blk_3', type: 'todo', checked: true, content: '输入 / 选择标题、待办、折叠块、提示框、代码块或课程书签' },
    { id: 'blk_4', type: 'todo', checked: false, content: '把鼠标移到块左侧，拖动 ⋮⋮ 随时调整顺序，或点 + 插入新块' },
    { id: 'blk_5', type: 'todo', checked: false, content: '输入 /ai、按 Ctrl+Shift+A 或选中文字点「AI 改写」，原地流式续写、提炼总结或生成折叠回忆卡' },
    {
      id: 'blk_6',
      type: 'toggle',
      collapsed: false,
      content: '点击展开：如何用折叠块（Toggle）做主动回忆自测？',
      childrenText: '把问题写在折叠标题里，把核心推导、公式或易错点收进折叠区。复盘时先凭记忆口述，再点开核对。',
    },
    { id: 'blk_7', type: 'divider', content: '' },
    {
      id: 'blk_8',
      type: 'quote',
      content: '真正留下的知识，不是抄下来的那一遍，而是用自己的话重新组织出来的那一刻。',
    },
  ];
  const welcomePage: NotePage = {
    id: welcomeId,
    parentId: null,
    title: '学习笔记指南',
    icon: '📝',
    coverTone: 'mist',
    tags: ['指南', '高效学习'],
    pinned: true,
    blocks: sampleBlocks,
    createdAt: now,
    updatedAt: now,
  };
  return { pages: [welcomePage], activePageId: welcomeId };
}

export function normalizeNotesWorkspaceData(raw: unknown): NotesWorkspaceData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<NotesWorkspaceData>;
  if (!Array.isArray(obj.pages)) return null;
  const now = new Date().toISOString();
  const seenPageIds = new Set<string>();
  const pages: NotePage[] = [];

  for (let i = 0; i < obj.pages.length; i += 1) {
    const p = obj.pages[i];
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id.trim()) continue;
    const id = p.id.trim();
    if (seenPageIds.has(id)) continue;
    seenPageIds.add(id);

    const rawBlocks = Array.isArray(p.blocks) ? p.blocks : [];
    const blocks: NoteBlock[] = rawBlocks
      .filter((b): b is NoteBlock => Boolean(b && typeof b === 'object' && typeof b.id === 'string'))
      .map((b) => ({
        ...b,
        id: b.id.trim() || `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: VALID_BLOCK_TYPES.has(b.type) ? b.type : 'paragraph',
        content: typeof b.content === 'string' ? b.content : '',
      }));

    if (blocks.length === 0) {
      blocks.push({ id: `blk_init_${i}_${Date.now().toString(36)}`, type: 'paragraph', content: '' });
    }

    pages.push({
      ...p,
      id,
      parentId: typeof p.parentId === 'string' && p.parentId.trim() ? p.parentId.trim() : null,
      title: typeof p.title === 'string' ? p.title : '',
      icon: typeof p.icon === 'string' && p.icon.trim() ? p.icon : '📝',
      tags: Array.isArray(p.tags)
        ? p.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
        : [],
      blocks,
      createdAt: typeof p.createdAt === 'string' && p.createdAt.trim() ? p.createdAt : now,
      updatedAt: typeof p.updatedAt === 'string' && p.updatedAt.trim() ? p.updatedAt : now,
    });
  }

  if (pages.length === 0) return null;
  const activePageId =
    typeof obj.activePageId === 'string' && pages.some((p) => p.id === obj.activePageId)
      ? obj.activePageId
      : pages[0].id;
  return { pages, activePageId };
}

export function loadNotesWorkspace(): NotesWorkspaceData {
  const raw = readJsonFile<Partial<NotesWorkspaceData>>(NOTES_WORKSPACE_FILE);
  const normalized = normalizeNotesWorkspaceData(raw);
  if (!normalized) {
    const def = createDefaultNotesWorkspace();
    saveNotesWorkspace(def);
    return def;
  }
  return normalized;
}

export function saveNotesWorkspace(data: NotesWorkspaceData): void {
  const normalized = normalizeNotesWorkspaceData(data);
  if (normalized) {
    writeJsonFile(NOTES_WORKSPACE_FILE, normalized);
  }
}

export function saveNoteImageBuffer(imgBuffer: Buffer, ext = '.png'): string {
  ensureDataDirs();
  const safeExt = /^\.(?:png|jpg|jpeg|webp|gif)$/i.test(ext) ? ext.toLowerCase() : '.png';
  const suffix = crypto.randomBytes(4).toString('hex');
  const fileName = `note_img_${Date.now()}_${suffix}${safeExt}`;
  const fullPath = path.join(NOTE_IMAGES_DIR, fileName);
  fs.writeFileSync(fullPath, imgBuffer);
  return fileName;
}

export function saveNoteImageDataUrl(dataUrl: string): string | undefined {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i.exec((dataUrl || '').trim());
  if (!match) return undefined;
  try {
    const mime = match[1].toLowerCase();
    const ext = mime === 'jpeg' ? '.jpg' : `.${mime}`;
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0 || buf.length > 20 * 1024 * 1024) return undefined;
    return saveNoteImageBuffer(buf, ext);
  } catch {
    return undefined;
  }
}

export function removeNoteImageFile(fileName: string): void {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return;
  }
  const fullPath = path.join(NOTE_IMAGES_DIR, fileName);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore
  }
}

export function saveMistakeImageBuffer(pngBuffer: Buffer): string {
  ensureDataDirs();
  const suffix = crypto.randomBytes(4).toString('hex');
  const fileName = `mistake_${Date.now()}_${suffix}.png`;
  const fullPath = path.join(MISTAKES_DIR, fileName);
  fs.writeFileSync(fullPath, pngBuffer);
  return fileName;
}

export function saveMistakeImageDataUrl(dataUrl: string): string | undefined {
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return undefined;
  try {
    const buf = Buffer.from(match[1], 'base64');
    if (buf.length === 0) return undefined;
    return saveMistakeImageBuffer(buf);
  } catch {
    return undefined;
  }
}

export function removeMistakeImageFile(fileName: string): void {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return;
  }
  const fullPath = path.join(MISTAKES_DIR, fileName);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore
  }
}

export function watchExternalData(
  onExternalUpdate: (payload: { schedule: ScheduleData; config: StudioConfig }) => void,
): () => void {
  ensureDataDirs();
  let debounceTimer: NodeJS.Timeout | null = null;
  let watcher: fs.FSWatcher | null = null;

  try {
    watcher = fs.watch(DATA_DIR, (_eventType, filename) => {
      if (!filename || (filename !== SCHEDULE_FILE && filename !== CONFIG_FILE)) return;
      const lastSelf = lastSelfWriteAt.get(filename) ?? 0;
      if (Date.now() - lastSelf < SELF_WRITE_IGNORE_MS) return;

      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const schedule = loadSchedule();
        const config = loadConfig();
        if (schedule) {
          onExternalUpdate({ schedule, config });
        }
      }, 260);
    });
  } catch {
    // ignore
  }

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
    }
  };
}
