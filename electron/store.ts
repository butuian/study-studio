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
  LightPaletteId,
  MistakeItem,
  ProgressData,
  ResourceLinkItem,
  ScheduleData,
  StudioConfig,
  StudySceneId,
  SurfaceStyleId,
  UiDensityId,
} from '../src/types/studio';
import { DEFAULT_SYSTEM_PROMPT } from '../src/lib/aiProviders';

export const DATA_DIR = process.env.STUDY_STUDIO_DATA_DIR
  ? path.resolve(process.env.STUDY_STUDIO_DATA_DIR)
  : path.resolve(__dirname, '..', 'data');
export const MISTAKES_DIR = path.join(DATA_DIR, 'mistakes');

const CONFIG_FILE = 'config.json';
const CATALOG_FILE = 'catalog.json';
const SCHEDULE_FILE = 'schedule.json';
const SCHEDULE_UNDO_FILE = 'schedule-undo.json';
const PROGRESS_FILE = 'progress.json';
const MISTAKES_FILE = 'mistakes.json';
const AI_CHATS_FILE = 'ai-chats.json';
const CUSTOM_BOARDS_FILE = 'custom-tabs.json';
const RESOURCES_FILE = 'resources.json';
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

function readJsonFile<T>(fileName: string): T | null {
  const fullPath = path.join(DATA_DIR, fileName);
  try {
    if (!fs.existsSync(fullPath)) return null;
    const raw = fs.readFileSync(fullPath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonFile<T>(fileName: string, data: T): void {
  ensureDataDirs();
  const fullPath = path.join(DATA_DIR, fileName);
  const tmpPath = `${fullPath}.tmp.${process.pid}.${Date.now()}`;
  const content = `${JSON.stringify(data, null, 2)}\n`;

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
    onboardingCompleted:
      typeof raw.onboardingCompleted === 'boolean'
        ? raw.onboardingCompleted
        : defaults.onboardingCompleted,
    customTabs: normalizeCustomTabs(raw.customTabs),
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

export function loadMistakes(): MistakeItem[] {
  const raw = readJsonFile<MistakeItem[]>(MISTAKES_FILE);
  if (!Array.isArray(raw)) {
    saveMistakes([]);
    return [];
  }
  return raw;
}

export function saveMistakes(mistakes: MistakeItem[]): void {
  writeJsonFile(MISTAKES_FILE, mistakes);
}

export function loadAiMessages(): AiChatMessage[] {
  const raw = readJsonFile<AiChatMessage[]>(AI_CHATS_FILE);
  if (!Array.isArray(raw)) return [];
  return raw.slice(-80);
}

export function saveAiMessages(messages: AiChatMessage[]): void {
  writeJsonFile(AI_CHATS_FILE, messages.slice(-80));
}

export function loadCustomBoards(): CustomBoardsData {
  const raw = readJsonFile<CustomBoardsData>(CUSTOM_BOARDS_FILE);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw;
}

export function saveCustomBoards(boards: CustomBoardsData): void {
  writeJsonFile(CUSTOM_BOARDS_FILE, boards);
}

export function loadResources(): ResourceLinkItem[] {
  const raw = readJsonFile<ResourceLinkItem[]>(RESOURCES_FILE);
  if (!Array.isArray(raw)) return [];
  return raw;
}

export function saveResources(items: ResourceLinkItem[]): void {
  writeJsonFile(RESOURCES_FILE, items);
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
