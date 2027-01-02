/**
 * ============================================================================
 * [PART P15 · Floating Preferences Modal]  src/components/SettingsView.tsx
 * ----------------------------------------------------------------------------
 * 职责：悬浮毛玻璃偏好设置窗口（Ctrl+, / Esc / 点击外部关闭，支持「按住预览」透视背后页面）：
 *   1. 外观与色彩：明暗模式、浅/深各 5 套配色 + 自定义色盘、强调色、玻璃材质、圆角、字号、光晕；
 *   2. 排期与目标：工作空间名称、目标标题/日期、每日时长、倍速、三段占比与重算排期；
 *   3. 本地资料库：系统目录选择器增删学习文件夹、重扫索引、打开 data/ 目录；
 *   4. AI 助手接入：一键切换 原生 API（DeepSeek/OpenAI/OpenRouter/Ollama）/ 网页内嵌 / 外部 Agent。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  Compass,
  Download,
  Eye,
  FlaskConical,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Keyboard,
  Laptop,
  Layers,
  Moon,
  NotebookPen,
  Palette,
  Pipette,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AccentPresetId,
  AiMode,
  AiProviderPreset,
  AppLanguage,
  AppearanceConfig,
  CatalogData,
  CinemaGlowStrength,
  CornerStyleId,
  DarkPaletteId,
  LightPaletteId,
  ScheduleData,
  StudioConfig,
  StudioConfigPatch,
  StudySceneId,
  SurfaceStyleId,
  ThemeMode,
  UiDensityId,
} from '../types/studio';
import {
  ACCENT_PRESETS,
  applyAppearanceToDocument,
  DARK_PALETTES,
  DEFAULT_APPEARANCE,
  LIGHT_PALETTES,
  normalizeHexColor,
} from '../lib/appearance';
import {
  AI_PROVIDER_PRESETS,
  WEBVIEW_AI_PRESETS,
  buildAiCustomizeWindowPrompt,
} from '../lib/aiProviders';
import { formatNotionAiError } from '../lib/notionAi';
import { getSceneMeta } from '../lib/scenes';
import {
  SHORTCUT_DEFINITIONS,
  SHORTCUT_DISABLED,
  findShortcutConflicts,
  formatShortcutBadge,
  keyboardEventToCombo,
  resolveShortcutMap,
  type ShortcutActionId,
  type ShortcutCategory,
} from '../lib/shortcuts';
import { daysBetween, formatDateShort } from '../lib/format';
import { POPOVER_ENTER } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { API_KEY_GUIDE_LINKS, InfoHint } from './common/InfoHint';

export type SettingsSectionId =
  | 'appearance'
  | 'schedule'
  | 'notes'
  | 'shortcuts'
  | 'ai'
  | 'library'
  | 'labs';

export interface SettingsModalProps {
  initialSection?: SettingsSectionId;
  config: StudioConfig;
  resolvedTheme: 'paper' | 'ink';
  catalog: CatalogData;
  schedule: ScheduleData;
  dataDir: string;
  projectDir: string;
  onClose: () => void;
  onUpdateConfig: (patch: StudioConfigPatch, regenerateSchedule?: boolean) => Promise<void>;
  onApplyScenePreset?: (scene: StudySceneId, includeRecommendedTabs?: boolean) => Promise<void>;
  /** 打开工作台工坊：管理插件 / 自定义栏目 / 可选扩展 */
  onOpenWorkshop: () => void;
  /** 重新查看一屏极简新手引导 */
  onOpenOnboarding: () => void;
  onOpenReschedule: () => void;
  onPickFolders: () => Promise<void>;
  onRemoveFolder: (folder: string) => Promise<void>;
  onRescanLibrary: () => Promise<void>;
  onOpenDataFolder: () => void;
  onBackupRestored?: () => Promise<void>;
  onSetPluginEnabled?: (pluginId: string, enabled: boolean) => Promise<void> | void;
  onAskSoftwareHelp?: () => void;
}

const SECTION_NAV: Array<{
  id: SettingsSectionId;
  label: [zh: string, en: string];
  subtitle: [zh: string, en: string];
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'appearance',
    label: ['外观与色彩', 'Appearance'],
    subtitle: [
      '页面底色、强调色、玻璃材质、字号与放映室光晕实时生效',
      'Page canvas, accent color, glass surface, font scale, and cinema glow apply live',
    ],
    icon: Palette,
  },
  {
    id: 'schedule',
    label: ['课程与排期', 'Courses & Plan'],
    subtitle: [
      '自定义空间名称、目标日期、每日时长与学习占比',
      'Customize workspace name, goal date, daily hours, and study mix',
    ],
    icon: CalendarClock,
  },
  {
    id: 'notes',
    label: ['笔记与复盘', 'Notes & FSRS'],
    subtitle: [
      '开放笔记默认排版缩放、Toggle 自动同步与 FSRS 记忆保持率',
      'Default note layout scale, Toggle sync, and FSRS target retention',
    ],
    icon: NotebookPen,
  },
  {
    id: 'shortcuts',
    label: ['快捷键', 'Shortcuts'],
    subtitle: [
      '自由录制与自定义全局快捷键，实时冲突检测，一键还原默认',
      'Record and customize global shortcuts with conflict detection and one-click reset',
    ],
    icon: Keyboard,
  },
  {
    id: 'ai',
    label: ['AI 助手接入', 'AI Assistant'],
    subtitle: [
      '自由切换 OpenAI 兼容 API、网页 AI 内嵌或外部 Agent 文件协议',
      'Switch freely between OpenAI-compatible APIs, embedded web AI, or external Agent file protocols',
    ],
    icon: Bot,
  },
  {
    id: 'library',
    label: ['资料与备份', 'Library & Backup'],
    subtitle: [
      '添加或移除本地视频/PDF 课程文件夹，导出与恢复学习档案',
      'Add or remove local course folders and export/restore backups',
    ],
    icon: HardDrive,
  },
  {
    id: 'labs',
    label: ['实验室功能', 'Labs'],
    subtitle: [
      '实验性或依赖外部网页结构的进阶能力，可按需一键隔离开关',
      'Experimental or web-dependent capabilities — toggle anytime without affecting core flow',
    ],
    icon: FlaskConical,
  },
];

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SPEED_OPTIONS = [1.0, 1.25, 1.5, 1.75, 2.0];
const FONT_SCALES = [0.92, 1, 1.08, 1.15];

const QUICK_CUSTOM_LIGHT = ['#F4F3FA', '#EFF6FB', '#EFF7F3', '#FAF4EB', '#FAF1F4', '#F1F2F4'];
const QUICK_CUSTOM_DARK = ['#09111E', '#100C18', '#081414', '#160D10', '#0E130D', '#101318'];
const CJK_PATTERN = /[\u3400-\u9fff]/;

/** 英文模式下为外观预设、AI 预设提供的地道英文名（helper 表本身仅含中文） */
const PALETTE_META_EN: Record<string, { name: string; desc: string }> = {
  porcelain: { name: 'Porcelain White', desc: 'Default cool cloud-gray frame × snow-white canvas' },
  'warm-paper': { name: 'Warm Paper', desc: 'Soft ivory paper tone, easy on the eyes' },
  celadon: { name: 'Celadon Mist', desc: 'Pale lake-blue tint for calm focus' },
  matcha: { name: 'Sage Mist', desc: 'Gentle green tint that eases fatigue' },
  'rose-mist': { name: 'Rose Fog', desc: 'Subtle rosy-gray haze, soft and restrained' },
  obsidian: { name: 'Obsidian', desc: 'Default charcoal frame × cool moonlight' },
  midnight: { name: 'Midnight Indigo', desc: 'Deep ocean blue with airy depth' },
  forest: { name: 'Pine Ink', desc: 'Deep pine green, soothing at night' },
  espresso: { name: 'Warm Espresso', desc: 'Warm charcoal-brown, gentler on the eyes at night' },
  oled: { name: 'True Black OLED', desc: 'Pure zero-leak black, maximum contrast' },
};

const ACCENT_NAME_EN: Record<string, string> = {
  cobalt: 'Glacier Cobalt',
  monochrome: 'Ink & Silver',
  emerald: 'Pine Emerald',
  amber: 'Warm Amber',
  crimson: 'Vermilion Crimson',
  violet: 'Dusk Violet',
};

const AI_PROVIDER_NAME_EN: Record<string, string> = {
  deepseek: 'DeepSeek',
  doubao: 'Doubao · Volcengine Ark',
  qwen: 'Qwen · DashScope',
  kimi: 'Kimi · Moonshot',
  zhipu: 'Zhipu GLM',
  siliconflow: 'SiliconFlow',
  ollama: 'Ollama (local, offline)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  custom: 'Custom compatible endpoint',
};

const WEBVIEW_PRESET_META_EN: Record<string, { name: string; desc: string }> = {
  'https://www.doubao.com/chat/': {
    name: 'Doubao Web',
    desc: 'Official ByteDance Doubao web app — free, no API key, supports files and images',
  },
  'https://chat.deepseek.com': {
    name: 'DeepSeek Web',
    desc: 'DeepSeek official free web chat',
  },
  'https://kimi.moonshot.cn': {
    name: 'Kimi',
    desc: 'Great for uploading long PDFs, outlines, and reading lists to plan study',
  },
  'https://tongyi.aliyun.com/qianwen/': {
    name: 'Qwen (Tongyi)',
    desc: 'Alibaba Tongyi official web app',
  },
  'https://yuanbao.tencent.com/': {
    name: 'Tencent Yuanbao',
    desc: 'Hunyuan + DeepSeek dual-engine web app',
  },
  'https://chatglm.cn/': {
    name: 'Zhipu Qingyan',
    desc: 'Zhipu official web assistant',
  },
  'https://chatgpt.com': {
    name: 'ChatGPT',
    desc: 'OpenAI web app',
  },
  'https://claude.ai': {
    name: 'Claude',
    desc: 'Anthropic web app',
  },
  'http://127.0.0.1:3000': {
    name: 'Local Open WebUI',
    desc: 'Self-hosted private frontend',
  },
  'http://127.0.0.1:51788': {
    name: 'Local Agent Web',
    desc: 'DeepSeek Harness / local agent port',
  },
};

function ToggleSwitch({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  desc?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-[var(--ink-primary)]">{label}</p>
        {desc && <p className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">{desc}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="pressable relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-[background-color] duration-200"
        style={{
          backgroundColor: checked ? 'var(--accent-primary)' : 'var(--border-strong)',
        }}
      >
        <span
          className="inline-block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-[transform] duration-200"
          style={{ transform: checked ? 'translateX(19px)' : 'translateX(3px)' }}
        />
      </button>
    </div>
  );
}

function MiniWindowSwatch({
  chrome,
  canvas,
  card,
  isDark,
}: {
  chrome: string;
  canvas: string;
  card: string;
  isDark: boolean;
}) {
  const borderCol = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)';
  const lineCol = isDark ? 'rgba(255,255,255,0.68)' : 'rgba(17,24,39,0.72)';
  const subCol = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)';

  return (
    <div
      aria-hidden="true"
      className="relative h-[54px] w-full overflow-hidden rounded-[10px] border"
      style={{ backgroundColor: chrome, borderColor: borderCol }}
    >
      <div className="flex h-3 items-center gap-1 px-1.5">
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: lineCol }} />
        <span className="h-1 w-5 rounded-full" style={{ backgroundColor: subCol }} />
      </div>
      <div className="flex h-[calc(100%-12px)]">
        <div className="flex w-5 flex-col gap-1 px-1 pt-0.5">
          <span className="h-1.5 w-full rounded-full" style={{ backgroundColor: subCol }} />
          <span className="h-1.5 w-4/5 rounded-full" style={{ backgroundColor: subCol }} />
        </div>
        <div
          className="flex flex-1 items-center rounded-tl-[6px] border-t border-l p-1.5"
          style={{ backgroundColor: canvas, borderColor: borderCol }}
        >
          <div
            className="flex h-full w-full items-center justify-between rounded-[5px] border px-2"
            style={{ backgroundColor: card, borderColor: borderCol }}
          >
            <div className="space-y-1">
              <span className="block h-1 w-8 rounded-full" style={{ backgroundColor: lineCol }} />
              <span className="block h-1 w-5 rounded-full" style={{ backgroundColor: subCol }} />
            </div>
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({
  initialSection = 'appearance',
  config,
  resolvedTheme,
  catalog,
  schedule,
  dataDir,
  projectDir,
  onClose,
  onUpdateConfig,
  onOpenWorkshop,
  onOpenOnboarding,
  onOpenReschedule,
  onPickFolders,
  onRemoveFolder,
  onRescanLibrary,
  onOpenDataFolder,
  onBackupRestored,
  onSetPluginEnabled,
  onAskSoftwareHelp,
}: SettingsModalProps) {
  const { lang, isEn, t } = useI18n();
  const sectionNav = SECTION_NAV.map((item) => ({
    ...item,
    label: t(item.label[0], item.label[1]),
    subtitle: t(item.subtitle[0], item.subtitle[1]),
  }));
  const weekdays = isEn ? WEEKDAYS_EN : WEEKDAYS_ZH;
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [peeking, setPeeking] = useState(false);
  const [recordingShortcutId, setRecordingShortcutId] = useState<ShortcutActionId | null>(null);

  const resolvedShortcuts = useMemo(
    () => resolveShortcutMap(config.shortcuts),
    [config.shortcuts],
  );
  const shortcutConflicts = useMemo(
    () => findShortcutConflicts(resolvedShortcuts),
    [resolvedShortcuts],
  );
  const conflictingActionIds = useMemo(() => {
    const set = new Set<ShortcutActionId>();
    for (const c of shortcutConflicts) {
      for (const id of c.actions) set.add(id);
    }
    return set;
  }, [shortcutConflicts]);

  const appearance: AppearanceConfig = useMemo(
    () => ({ ...DEFAULT_APPEARANCE, ...(config.appearance ?? {}) }),
    [config.appearance],
  );

  const [draftCustomBg, setDraftCustomBg] = useState(
    resolvedTheme === 'paper' ? appearance.customLightBg : appearance.customDarkBg,
  );
  const [draftCustomAccent, setDraftCustomAccent] = useState(appearance.customAccent);
  const colorTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraftCustomBg(
      resolvedTheme === 'paper' ? appearance.customLightBg : appearance.customDarkBg,
    );
  }, [resolvedTheme, appearance.customLightBg, appearance.customDarkBg]);

  useEffect(() => {
    setDraftCustomAccent(appearance.customAccent);
  }, [appearance.customAccent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingShortcutId) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setRecordingShortcutId(null);
          return;
        }
        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          void onUpdateConfig({ shortcuts: { [recordingShortcutId]: SHORTCUT_DISABLED } }, false);
          setRecordingShortcutId(null);
          toast.success(t('已禁用该快捷键', 'Shortcut disabled'));
          return;
        }
        const combo = keyboardEventToCombo(e);
        if (!combo) return;
        void onUpdateConfig({ shortcuts: { [recordingShortcutId]: combo } }, false);
        setRecordingShortcutId(null);
        toast.success(t(`已更新快捷键：${combo}`, `Shortcut updated: ${combo}`));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, onUpdateConfig, recordingShortcutId, t]);

  useEffect(() => {
    if (!peeking) return;
    const stop = () => setPeeking(false);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', stop);
    };
  }, [peeking]);

  // Schedule form states
  const [workspaceName, setWorkspaceName] = useState(config.workspaceName);
  const [goalTitle, setGoalTitle] = useState(config.goalTitle);
  const [startDate, setStartDate] = useState(config.startDate);
  const [targetDate, setTargetDate] = useState(config.targetDate);
  const [dailyMinutes, setDailyMinutes] = useState(config.dailyMinutes);
  const [lowEnergyMinutes, setLowEnergyMinutes] = useState(config.lowEnergyMinutes ?? 60);
  const [showExcluded, setShowExcluded] = useState(Boolean(config.showExcluded));
  const [playbackSpeed, setPlaybackSpeed] = useState(config.playbackSpeed);
  const [lectureRatio, setLectureRatio] = useState(config.ratios.lecture);
  const [exerciseRatio, setExerciseRatio] = useState(config.ratios.exercise);
  const [drillRatio, setDrillRatio] = useState(config.ratios.drill);
  const [bufferWeekday, setBufferWeekday] = useState(config.bufferWeekday);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  // AI form states
  const [aiMode, setAiMode] = useState<AiMode>(config.ai.mode);
  const [assistantName, setAssistantName] = useState(config.ai.assistantName);
  const [providerPreset, setProviderPreset] = useState<AiProviderPreset>(config.ai.providerPreset);
  const [apiBaseUrl, setApiBaseUrl] = useState(config.ai.apiBaseUrl);
  const [apiKey, setApiKey] = useState(config.ai.apiKey);
  const [model, setModel] = useState(config.ai.model);
  const [temperature, setTemperature] = useState<number>(
    typeof config.ai.temperature === 'number' && Number.isFinite(config.ai.temperature)
      ? config.ai.temperature
      : 0.4,
  );
  const [systemPrompt, setSystemPrompt] = useState(config.ai.systemPrompt);
  const [webviewUrl, setWebviewUrl] = useState(config.ai.webviewUrl);
  const [preloadWebview, setPreloadWebview] = useState(config.ai.preloadWebview);

  const studyPrefs = useMemo(
    () => ({
      noteDefaultWidth: config.studyPrefs?.noteDefaultWidth ?? 'full',
      noteDefaultScale: config.studyPrefs?.noteDefaultScale ?? 100,
      toggleAutoSyncFsrs: config.studyPrefs?.toggleAutoSyncFsrs ?? true,
      aiDistillDefaultTarget: config.studyPrefs?.aiDistillDefaultTarget ?? 'active',
      fsrsTargetRetention: config.studyPrefs?.fsrsTargetRetention ?? 0.9,
      aiMemoryBudgetChars: config.studyPrefs?.aiMemoryBudgetChars ?? 1200,
    }),
    [config.studyPrefs],
  );

  const labs = useMemo(
    () => ({
      webAiAutoPaste: config.labs?.webAiAutoPaste ?? true,
      biliAmbientExperiment: config.labs?.biliAmbientExperiment ?? true,
      noteInlineLatexPreview: config.labs?.noteInlineLatexPreview ?? true,
    }),
    [config.labs],
  );

  const updateStudyPrefs = (patch: Partial<typeof studyPrefs>) => {
    void onUpdateConfig({ studyPrefs: patch }, false);
  };

  const updateLabs = (patch: Partial<typeof labs>) => {
    void onUpdateConfig({ labs: patch }, false);
  };
  const [aiSavedBanner, setAiSavedBanner] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [rescanning, setRescanning] = useState(false);

  const handleTestAiConnection = async () => {
    if (testingAi) return;
    const cleanBase = (apiBaseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = apiKey.trim();
    const cleanModel = model.trim() || 'deepseek-chat';
    if (providerPreset !== 'ollama' && !cleanKey) {
      setAiTestResult({
        ok: false,
        text: t('请先填写 API Key 再测试连接。', 'Enter an API key before testing the connection.'),
      });
      return;
    }
    if (!cleanBase) {
      setAiTestResult({
        ok: false,
        text: t('请先填写 API Base URL。', 'Enter an API Base URL first.'),
      });
      return;
    }
    setTestingAi(true);
    setAiTestResult(null);
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const endpoint = cleanBase.endsWith('/chat/completions')
        ? cleanBase
        : `${cleanBase}/chat/completions`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cleanKey) headers.Authorization = `Bearer ${cleanKey}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cleanModel,
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 4,
          stream: false,
        }),
      });
      const elapsed = Date.now() - startedAt;
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${bodyText ? ` ${bodyText.slice(0, 120)}` : ''}`);
      }
      setAiTestResult({
        ok: true,
        text: t(
          `连接成功 · ${cleanModel}（${elapsed} ms）`,
          `Connected · ${cleanModel} (${elapsed} ms)`,
        ),
      });
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'AbortError'
          ? t(
              '连接超时（12 秒无响应），请检查网络或接口地址。',
              'Connection timed out (no response in 12 seconds). Check your network or API base URL.',
            )
          : formatNotionAiError(err, {
              ...config.ai,
              providerPreset,
              apiBaseUrl: cleanBase,
              model: cleanModel,
              apiKey: cleanKey,
            }, lang);
      setAiTestResult({ ok: false, text: msg });
    } finally {
      window.clearTimeout(timer);
      setTestingAi(false);
    }
  };

  const updateAppearance = (patch: Partial<AppearanceConfig>) => {
    void onUpdateConfig({ appearance: patch }, false);
  };

  const handleSwitchLanguage = (nextLang: AppLanguage) => {
    if (nextLang === lang) return;
    setAiTestResult(null);
    void onUpdateConfig({ language: nextLang }, false);
    toast.success(nextLang === 'en' ? 'Switched to English' : '已切换为简体中文');
  };

  const handleLiveBg = (raw: string) => {
    setDraftCustomBg(raw);
    if (!/^#[0-9a-fA-F]{6}$/.test(raw.trim())) return;
    const hex = normalizeHexColor(
      raw,
      resolvedTheme === 'paper' ? DEFAULT_APPEARANCE.customLightBg : DEFAULT_APPEARANCE.customDarkBg,
    );
    const patch: Partial<AppearanceConfig> =
      resolvedTheme === 'paper'
        ? { lightPalette: 'custom', customLightBg: hex }
        : { darkPalette: 'custom', customDarkBg: hex };
    applyAppearanceToDocument(resolvedTheme, { ...appearance, ...patch });
    if (colorTimerRef.current) window.clearTimeout(colorTimerRef.current);
    colorTimerRef.current = window.setTimeout(() => updateAppearance(patch), 120);
  };

  const handleLiveAccent = (raw: string) => {
    setDraftCustomAccent(raw);
    if (!/^#[0-9a-fA-F]{6}$/.test(raw.trim())) return;
    const hex = normalizeHexColor(raw, DEFAULT_APPEARANCE.customAccent);
    const patch: Partial<AppearanceConfig> = { accentPreset: 'custom', customAccent: hex };
    applyAppearanceToDocument(resolvedTheme, { ...appearance, ...patch });
    if (colorTimerRef.current) window.clearTimeout(colorTimerRef.current);
    colorTimerRef.current = window.setTimeout(() => updateAppearance(patch), 120);
  };

  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    try {
      const sum = Math.max(1, lectureRatio + exerciseRatio + drillRatio);
      const lec = Math.round((lectureRatio / sum) * 100);
      const ex = Math.round((exerciseRatio / sum) * 100);
      await onUpdateConfig(
        {
          workspaceName: workspaceName.trim() || 'Study Studio',
          goalTitle: goalTitle.trim() || t('目标节点', 'Milestone'),
          startDate,
          targetDate,
          dailyMinutes,
          lowEnergyMinutes,
          showExcluded,
          playbackSpeed,
          ratios: { lecture: lec, exercise: ex, drill: Math.max(0, 100 - lec - ex) },
          bufferWeekday,
        },
        true,
      );
      setSavedBanner(true);
      window.setTimeout(() => setSavedBanner(false), 2200);
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSaveAi = async () => {
    const trimmedAssistantName = assistantName.trim();
    // Never persist the legacy Chinese default when the UI is running in English
    const nextAssistantName =
      isEn && CJK_PATTERN.test(trimmedAssistantName)
        ? 'AI Tutor'
        : trimmedAssistantName || t('AI 导师', 'AI Tutor');
    await onUpdateConfig(
      {
        ai: {
          mode: aiMode,
          assistantName: nextAssistantName,
          providerPreset,
          apiBaseUrl: apiBaseUrl.trim(),
          apiKey: apiKey.trim(),
          model: model.trim(),
          temperature,
          systemPrompt,
          webviewUrl: webviewUrl.trim(),
          preloadWebview,
        },
      },
      false,
    );
    setAiSavedBanner(true);
    window.setTimeout(() => setAiSavedBanner(false), 2000);
  };

  const isDark = resolvedTheme === 'ink';
  const activeMeta = sectionNav.find((s) => s.id === activeSection) ?? sectionNav[0];
  const assistantNameValue =
    isEn && CJK_PATTERN.test(assistantName) ? 'AI Tutor' : assistantName;
  const activeCustomSelected = isDark
    ? appearance.darkPalette === 'custom'
    : appearance.lightPalette === 'custom';
  const daysLeft = daysBetween(schedule.summary.estimatedFinishDate || targetDate, targetDate);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: peeking
          ? 'transparent'
          : isDark
            ? 'rgba(0, 0, 0, 0.46)'
            : 'rgba(15, 23, 42, 0.20)',
        backdropFilter: peeking ? 'none' : 'blur(2px)',
        WebkitBackdropFilter: peeking ? 'none' : 'blur(2px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={t('偏好设置', 'Preferences')}
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: peeking ? 0.1 : 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={peeking ? { duration: 0.14 } : POPOVER_ENTER}
        className="surface-float flex h-[min(640px,calc(100vh-58px))] w-[min(840px,calc(100vw-44px))] overflow-hidden rounded-[20px]"
      >
        {/* Left Navigation */}
        <aside
          className="flex w-[158px] shrink-0 flex-col justify-between border-r p-3 select-none"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: isDark ? 'rgba(0, 0, 0, 0.18)' : 'rgba(15, 23, 42, 0.025)',
          }}
        >
          <div className="flex flex-col gap-1">
            <div className="mb-2 px-2.5 pt-1 text-[13px] font-semibold text-[var(--ink-primary)]">
              {t('偏好设置', 'Preferences')}
            </div>
            {sectionNav.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className="pressable flex h-[34px] w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px]"
                  style={{
                    backgroundColor: active ? 'var(--sidebar-active)' : 'transparent',
                    color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  <Icon className="h-[15px] w-[15px] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div
            className="rounded-[12px] border px-2.5 py-2 text-[11px]"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--surface-subtle)',
            }}
          >
            <p className="text-[var(--ink-muted)]">Study Studio</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenOnboarding();
              }}
              className="mt-1 inline-flex cursor-pointer items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
            >
              <Compass className="h-3 w-3" />
              <span>{t('重看 5 模块导览', 'Replay 5-Module Tour')}</span>
            </button>
          </div>
        </aside>

        {/* Right Panel */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b px-5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[14.5px] font-semibold text-[var(--ink-primary)]">
                  {activeMeta.label}
                </h2>
                {activeSection === 'appearance' && (
                  <InfoHint
                    title={t('外观细调说明', 'Appearance Fine-Tuning')}
                    text={t(
                      '所有配色、强调色、圆角、紧凑度与氛围光都即时生效并保存在本机 config.json，点右侧「按住预览」可透视背后页面效果。',
                      'All themes, accents, radii, density, and ambient glow save locally and apply live. Hold Preview to peek behind.',
                    )}
                    tips={[
                      t('日常使用无需频繁调整，随时可一键恢复默认外观', 'Reset to calm defaults anytime with one click'),
                      t('放映室环境光强度支持柔和 / 标准 / 强烈三档，低性能设备可开启减弱动效', 'Choose Subtle / Standard / Vivid cinema glow or toggle reduced motion'),
                    ]}
                  />
                )}
                {activeSection === 'schedule' && (
                  <InfoHint
                    title={t('排期与节奏说明', 'Schedule & Pace')}
                    text={t(
                      '学习场景决定默认模块文案与示例；每日学习时长、倍速与三段占比仅影响自动排期分配，不会删除你已勾选的历史记录。',
                      'Scene sets workspace wording; daily budget, playback speed, and ratios guide auto-scheduling without losing completed logs.',
                    )}
                    tips={[
                      t('留 1 天作为每周缓冲日，防止计划连续积压引发焦虑', 'Keep one weekly buffer day to absorb unexpected delays'),
                      t('每次改期或重算都会自动留存撤销快照，可一键退回', 'Every schedule update saves an undo snapshot'),
                    ]}
                  />
                )}
                {activeSection === 'library' && (
                  <InfoHint
                    title={t('本地资料与备份说明', 'Local Library & Backups')}
                    text={t(
                      'Study Studio 只建立本地索引，绝不移动或修改你的原视频与 PDF 文件。全部个人数据都在 data/ 目录，支持导出单个 JSON 备份迁移。',
                      'Your videos and PDFs are indexed in place and never moved. All study data stays in data/ and exports cleanly as one JSON backup.',
                    )}
                    tips={[
                      t('备份导出时会自动剔除 API 密钥，保护隐私安全', 'API keys are automatically stripped when exporting backups'),
                      t('所有关键数据写入前自动保留 .bak 副本，防意外断电损坏', 'Atomic writes keep rolling .bak copies to prevent corruption'),
                    ]}
                  />
                )}
                {activeSection === 'notes' && (
                  <InfoHint
                    title={t('笔记与复盘开放参数说明', 'Notes & FSRS Parameters')}
                    text={t(
                      '所有参数立即生效并写入本机 config.json。FSRS 目标保持率越高，复习越频繁但考前记忆越稳。',
                      'Changes apply live. Higher FSRS retention schedules more frequent reviews for higher recall.',
                    )}
                  />
                )}
                {activeSection === 'labs' && (
                  <InfoHint
                    title={t('为什么设立实验室分区？', 'Why Experimental Labs?')}
                    text={t(
                      '把依赖外部网站 DOM 结构或尚在打磨中的进阶能力单独收拢在这里；遇到波动时关掉即可恢复最纯净稳定的核心体验。',
                      'Isolates experimental or third-party-DOM-dependent toggles so core studying always stays rock-solid.',
                    )}
                  />
                )}
                {activeSection === 'ai' && (
                  <InfoHint
                    title={t('AI 接入与记忆说明', 'AI Modes & Memory')}
                    text={t(
                      '网页版免配置直接可用；填写 OpenAI 兼容 API Key 后，将同时解锁右侧流式问答与笔记原地 AI 写作。密钥经系统级加密存在本机。',
                      'Web AI works with zero keys; adding an OpenAI-compatible API key unlocks both streaming chat and inline note AI.',
                    )}
                    tips={[
                      t('长期伴学记忆以独立插件运行，可在「工作台工坊」随时开关或管理', 'Long-term Study Memory runs as an optional plugin in Workshop'),
                      t('修改系统提示词可永久调整 AI 的回答语气与结构', 'Customize the system prompt to shape tone and response structure'),
                    ]}
                  />
                )}
              </div>
              <p className="truncate text-[11.5px] text-[var(--ink-muted)]">{activeMeta.subtitle}</p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeSection === 'appearance' && (
                <button
                  type="button"
                  onPointerDown={() => setPeeking(true)}
                  className="pressable soft-pill-inset inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{t('按住预览', 'Hold to preview')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-4 w-4" />
                <span className="sr-only">{t('关闭', 'Close')}</span>
              </button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {/* ==================== TAB 1: 外观与色彩 ==================== */}
            {activeSection === 'appearance' && (
              <div className="space-y-5 pb-3">
                {/* Language Switcher — pinned to the top so it is immediately visible */}
                <section
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-3.5 py-3"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--surface-subtle)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-solid)] text-[var(--ink-secondary)]">
                      <Globe className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        {t('界面语言', 'Language')}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                        {t(
                          '即时切换整个应用的界面语言',
                          'Instantly switch the language of the whole app',
                        )}
                      </p>
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-label={t('界面语言', 'Language')}
                    className="soft-pill-inset inline-flex shrink-0 items-center gap-1 rounded-full p-1"
                  >
                    {(
                      [
                        {
                          id: 'zh-CN' as AppLanguage,
                          label: t('简体中文', 'Chinese (Simplified)'),
                        },
                        { id: 'en' as AppLanguage, label: 'English' },
                      ] as const
                    ).map((opt) => {
                      const active = lang === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSwitchLanguage(opt.id)}
                          className={`pressable h-7 cursor-pointer rounded-full px-3 text-[11.5px] ${
                            active ? 'soft-pill-raised font-semibold' : 'font-medium'
                          }`}
                          style={{
                            color: active ? 'var(--ink-primary)' : 'var(--ink-muted)',
                            boxShadow: active
                              ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                              : undefined,
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t('明暗模式', 'Theme mode')}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateAppearance(DEFAULT_APPEARANCE)}
                      className="pressable inline-flex cursor-pointer items-center gap-1 text-[11.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t('恢复默认外观', 'Reset appearance')}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'paper' as ThemeMode, label: t('浅色模式', 'Light'), icon: Sun },
                        { id: 'ink' as ThemeMode, label: t('深色模式', 'Dark'), icon: Moon },
                        { id: 'auto' as ThemeMode, label: t('日夜自动', 'Auto'), icon: Laptop },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = config.theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void onUpdateConfig({ theme: opt.id }, false)}
                          className={`pressable flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[12px] text-[12.5px] ${
                            active ? 'soft-pill-raised font-semibold' : 'soft-pill-inset font-medium'
                          }`}
                          style={{
                            borderRadius: '12px',
                            boxShadow: active
                              ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                              : undefined,
                          }}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t(
                        `页面颜色预设（${isDark ? '深色画布' : '浅色画布'}）`,
                        `Page palette (${isDark ? 'dark canvas' : 'light canvas'})`,
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onUpdateConfig({ theme: isDark ? 'paper' : 'ink' }, false)}
                      className="pressable soft-pill-inset inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11.5px]"
                    >
                      {isDark ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
                      <span>
                        {t(
                          `切去配${isDark ? '浅色' : '深色'}页色`,
                          isDark ? 'Switch to light palette' : 'Switch to dark palette',
                        )}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    {(isDark ? DARK_PALETTES : LIGHT_PALETTES).map((preset) => {
                      const selected = isDark
                        ? appearance.darkPalette === preset.id
                        : appearance.lightPalette === preset.id;
                      const enMeta = PALETTE_META_EN[preset.id];
                      const paletteName = isEn ? (enMeta?.name ?? preset.id) : preset.name;
                      const paletteDesc = isEn ? (enMeta?.desc ?? '') : preset.desc;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateAppearance(
                              isDark
                                ? { darkPalette: preset.id as DarkPaletteId }
                                : { lightPalette: preset.id as LightPaletteId },
                            )
                          }
                          className="pressable flex cursor-pointer flex-col gap-2 rounded-[14px] p-2.5 text-left"
                          style={{
                            backgroundColor: selected ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                            boxShadow: selected
                              ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                              : 'inset 0 0 0 1px var(--border-subtle)',
                          }}
                        >
                          <MiniWindowSwatch
                            chrome={preset.previewChrome}
                            canvas={preset.previewCanvas}
                            card={preset.previewCard}
                            isDark={isDark}
                          />
                          <div className="flex items-center justify-between gap-1 px-0.5">
                            <div className="min-w-0">
                              <p className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">
                                {paletteName}
                              </p>
                              <p className="truncate text-[10.5px] text-[var(--ink-muted)]">{paletteDesc}</p>
                            </div>
                            {selected && (
                              <span
                                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white"
                                style={{ backgroundColor: 'var(--accent-primary)' }}
                              >
                                <Check className="h-2.5 w-2.5" strokeWidth={3} />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() =>
                        updateAppearance(isDark ? { darkPalette: 'custom' } : { lightPalette: 'custom' })
                      }
                      className="pressable flex cursor-pointer flex-col gap-2 rounded-[14px] p-2.5 text-left"
                      style={{
                        backgroundColor: activeCustomSelected ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                        boxShadow: activeCustomSelected
                          ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                          : 'inset 0 0 0 1px var(--border-subtle)',
                      }}
                    >
                      <div
                        className="flex h-[54px] w-full items-center justify-center rounded-[10px] border"
                        style={{
                          background: `linear-gradient(135deg, ${draftCustomBg} 0%, ${isDark ? '#181A22' : '#FFFFFF'} 100%)`,
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <Pipette className="h-4 w-4 text-[var(--ink-primary)]" />
                      </div>
                      <div className="flex items-center justify-between px-0.5">
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">
                            {t('自定义页面色', 'Custom page color')}
                          </p>
                          <p className="truncate font-mono text-[10.5px] text-[var(--ink-muted)]">
                            {draftCustomBg.toUpperCase()}
                          </p>
                        </div>
                        {activeCustomSelected && (
                          <span
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white"
                            style={{ backgroundColor: 'var(--accent-primary)' }}
                          >
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </div>
                    </button>
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-[14px] border px-3.5 py-2.5"
                    style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--surface-subtle)' }}
                  >
                    <div className="flex items-center gap-2">
                      <label className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-full border border-[var(--border-strong)]">
                        <input
                          type="color"
                          value={normalizeHexColor(draftCustomBg, isDark ? '#0B0D12' : '#F6F7FB')}
                          onChange={(e) => handleLiveBg(e.target.value)}
                          className="absolute -inset-2 h-11 w-11 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </label>
                      <input
                        type="text"
                        value={draftCustomBg}
                        onChange={(e) => handleLiveBg(e.target.value)}
                        maxLength={7}
                        className="h-7 w-[82px] rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(isDark ? QUICK_CUSTOM_DARK : QUICK_CUSTOM_LIGHT).map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => handleLiveBg(hex)}
                          className="pressable h-5 w-5 cursor-pointer rounded-full border border-[var(--border-strong)]"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                    {t('强调色', 'Accent color')}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((item) => {
                      const active = appearance.accentPreset === item.id;
                      const dot = isDark ? item.darkHex : item.lightHex;
                      const accentName = isEn
                        ? (ACCENT_NAME_EN[item.id] ?? item.id)
                        : item.name;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => updateAppearance({ accentPreset: item.id as AccentPresetId })}
                          className="pressable inline-flex h-8 cursor-pointer items-center gap-2 rounded-full px-3 text-[12px]"
                          style={{
                            backgroundColor: active ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                            color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                            boxShadow: active ? `0 0 0 1.5px ${dot}` : 'inset 0 0 0 1px var(--border-subtle)',
                          }}
                        >
                          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: dot }} />
                          <span>{accentName}</span>
                        </button>
                      );
                    })}
                    <label
                      className="pressable inline-flex h-8 cursor-pointer items-center gap-2 rounded-full px-3 text-[12px]"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        boxShadow:
                          appearance.accentPreset === 'custom'
                            ? `0 0 0 1.5px ${draftCustomAccent}`
                            : 'inset 0 0 0 1px var(--border-subtle)',
                      }}
                    >
                      <span
                        className="relative h-3.5 w-3.5 overflow-hidden rounded-full"
                        style={{
                          background:
                            appearance.accentPreset === 'custom'
                              ? draftCustomAccent
                              : 'conic-gradient(#3B6FD8, #5AC092, #E4AC5E, #E47E70, #A28BF2, #3B6FD8)',
                        }}
                      >
                        <input
                          type="color"
                          value={normalizeHexColor(draftCustomAccent, '#3B6FD8')}
                          onChange={(e) => handleLiveAccent(e.target.value)}
                          className="absolute -inset-2 h-8 w-8 cursor-pointer opacity-0"
                        />
                      </span>
                      <span>{t('自定义', 'Custom')}</span>
                    </label>
                  </div>
                </section>

                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">
                      {t('卡片玻璃质感', 'Card surface glass')}
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['translucent', 'balanced', 'solid'] as SurfaceStyleId[]).map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateAppearance({ surfaceStyle: id })}
                          className="pressable h-8 cursor-pointer rounded-[9px] text-[12px]"
                          style={{
                            backgroundColor: appearance.surfaceStyle === id ? 'var(--surface-solid)' : 'transparent',
                            color: appearance.surfaceStyle === id ? 'var(--ink-primary)' : 'var(--ink-muted)',
                          }}
                        >
                          {id === 'translucent'
                            ? t('通透玻璃', 'Translucent')
                            : id === 'balanced'
                              ? t('均衡柔砂', 'Balanced')
                              : t('纯净实底', 'Solid')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">
                      {t('卡片圆角风格', 'Card corner style')}
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['sharp', 'balanced', 'rounded'] as CornerStyleId[]).map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateAppearance({ cornerStyle: id })}
                          className="pressable h-8 cursor-pointer rounded-[9px] text-[12px]"
                          style={{
                            backgroundColor: appearance.cornerStyle === id ? 'var(--surface-solid)' : 'transparent',
                            color: appearance.cornerStyle === id ? 'var(--ink-primary)' : 'var(--ink-muted)',
                          }}
                        >
                          {id === 'sharp'
                            ? t('利落 12px', 'Sharp 12px')
                            : id === 'balanced'
                              ? t('柔和 18px', 'Soft 18px')
                              : t('圆润 24px', 'Round 24px')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">
                      {t('全局字号缩放', 'Global font scale')}
                    </p>
                    <div className="grid grid-cols-4 gap-1">
                      {FONT_SCALES.map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => updateAppearance({ fontScale: sc })}
                          className="pressable h-8 cursor-pointer rounded-[9px] text-[11.5px] tabular-nums"
                          style={{
                            backgroundColor:
                              Math.abs(appearance.fontScale - sc) < 0.02 ? 'var(--surface-solid)' : 'transparent',
                            color:
                              Math.abs(appearance.fontScale - sc) < 0.02 ? 'var(--ink-primary)' : 'var(--ink-muted)',
                          }}
                        >
                          {Math.round(sc * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">
                      {t('排版密度', 'Layout density')}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['comfortable', 'compact'] as UiDensityId[]).map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateAppearance({ density: id })}
                          className="pressable h-8 cursor-pointer rounded-[9px] text-[12px]"
                          style={{
                            backgroundColor: appearance.density === id ? 'var(--surface-solid)' : 'transparent',
                            color: appearance.density === id ? 'var(--ink-primary)' : 'var(--ink-muted)',
                          }}
                        >
                          {id === 'comfortable'
                            ? t('舒适留白', 'Comfortable')
                            : t('紧凑高效', 'Compact')}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="divide-y rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-1.5">
                  <ToggleSwitch
                    checked={appearance.workspaceGlow}
                    onChange={(v) => updateAppearance({ workspaceGlow: v })}
                    label={t('工作区环境微光', 'Workspace ambient glow')}
                    desc={t(
                      '在主画布顶部渲染极柔和的自然天光 / 冷月漫射',
                      'Renders a soft daylight or cool moonlight wash at the top of the main canvas',
                    )}
                  />
                  <div className="py-2">
                    <ToggleSwitch
                      checked={appearance.cinemaAmbient}
                      onChange={(v) => updateAppearance({ cinemaAmbient: v })}
                      label={t('放映室实时边缘光晕', 'Cinema live edge glow')}
                      desc={t(
                        '随视频画面实时向四周磨砂玻璃漫射氛围光',
                        'Diffuses ambient light from the video into the frosted glass around the edges in real time',
                      )}
                    />
                    {appearance.cinemaAmbient && (
                      <div className="mt-2 flex items-center justify-between rounded-[10px] bg-[var(--surface-solid)]/60 px-3 py-2">
                        <span className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{t('晕染浓度', 'Glow intensity')}</span>
                        </span>
                        <div className="flex items-center gap-1">
                          {(['soft', 'standard', 'vivid'] as CinemaGlowStrength[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateAppearance({ cinemaAmbientStrength: st })}
                              className="pressable h-6.5 cursor-pointer rounded-full px-2.5 text-[11.5px]"
                              style={{
                                backgroundColor:
                                  appearance.cinemaAmbientStrength === st ? 'var(--accent-primary)' : 'transparent',
                                color:
                                  appearance.cinemaAmbientStrength === st ? '#FFFFFF' : 'var(--ink-muted)',
                              }}
                            >
                              {st === 'soft'
                                ? t('柔和', 'Soft')
                                : st === 'standard'
                                  ? t('标准', 'Standard')
                                  : t('浓郁', 'Vivid')}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <ToggleSwitch
                    checked={appearance.reducedEffects}
                    onChange={(v) => updateAppearance({ reducedEffects: v })}
                    label={t('轻省低耗渲染', 'Low-power rendering')}
                    desc={t(
                      '关闭高斯模糊与过渡动效，笔记本续航更久',
                      'Disables Gaussian blur and transition animations for longer battery life',
                    )}
                  />
                </section>
              </div>
            )}

            {/* ==================== TAB 2: 排期与目标 ==================== */}
            {activeSection === 'schedule' && (
              <div className="space-y-4 pb-3">
                {/* Universal Workbench + Sidebar Custom Labels */}
                <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        {t('通用工作台 · 自定义侧边栏名称', 'Universal Workbench · Custom Sidebar Labels')}
                      </p>
                      <p className="text-[11.5px] text-[var(--ink-muted)]">
                        {t(
                          '统一通用工作台，不再限制死板场景；可自由改写每个侧栏名称（亦可在左侧栏直接双击改名），留空即恢复默认',
                          'One universal workbench without rigid presets. Rename any sidebar tab below (or double-click directly in the sidebar); leave empty to reset.',
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenWorkshop();
                        }}
                        className="pressable soft-pill-inset inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px]"
                        title={t(
                          '打开工作台工坊：管理插件 / 自定义栏目 / 可选扩展',
                          'Open Workshop: manage plugins / custom tabs / optional extensions',
                        )}
                      >
                        <Puzzle className="h-3 w-3" />
                        <span>{t('打开工作台工坊', 'Open Workshop')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenOnboarding();
                        }}
                        className="pressable soft-pill-inset inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px]"
                      >
                        <Compass className="h-3 w-3" />
                        <span>{t('重新查看新手引导', 'Replay onboarding')}</span>
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {(['plan', 'notes', 'video', 'study', 'mistakes'] as const).map((tabKey) => {
                      const defaultLabel = getSceneMeta('general', lang).navLabels[tabKey];
                      const currentCustom = config.sidebarLabels?.[tabKey] ?? '';
                      return (
                        <label key={tabKey} className="flex flex-col gap-1">
                          <span className="text-[10.5px] text-[var(--ink-muted)]">{defaultLabel}</span>
                          <input
                            defaultValue={currentCustom}
                            key={`${tabKey}:${currentCustom}`}
                            onBlur={(e) => {
                              const nextVal = e.target.value.trim();
                              if (nextVal !== currentCustom) {
                                void onUpdateConfig({ sidebarLabels: { [tabKey]: nextVal } }, false);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing) return;
                              if (e.key === 'Enter') {
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            placeholder={defaultLabel}
                            className="selectable h-8 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="soft-pill-inset flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-4 py-3 text-[12.5px] tabular-nums">
                  <span>
                    {t('预计收官：', 'Estimated finish: ')}
                    <strong className="font-semibold text-[var(--ink-primary)]">
                      {isEn
                        ? `${schedule.summary.estimatedFinishDate} (${formatDateShort(
                            schedule.summary.estimatedFinishDate,
                            lang,
                          )})`
                        : `${schedule.summary.estimatedFinishDate}（${formatDateShort(
                            schedule.summary.estimatedFinishDate,
                            lang,
                          )}）`}
                    </strong>
                  </span>
                  <span style={{ color: daysLeft >= 0 ? 'var(--tone-sage)' : 'var(--tone-terracotta)' }}>
                    {daysLeft >= 0
                      ? t(`余量 ${daysLeft} 天`, `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`)
                      : t(
                          `超期 ${Math.abs(daysLeft)} 天`,
                          `${Math.abs(daysLeft)} ${Math.abs(daysLeft) === 1 ? 'day' : 'days'} over`,
                        )}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {t('工作空间名称', 'Workspace name')}
                    </span>
                    <input
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Study Studio"
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {t('目标节点名称', 'Goal title')}
                    </span>
                    <input
                      value={goalTitle}
                      onChange={(e) => setGoalTitle(e.target.value)}
                      placeholder={t(
                        '例如：考研初试 / 期末考 / 项目上线',
                        'e.g. Grad entrance exam / Final exam / Product launch',
                      )}
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {t('启动日期', 'Start date')}
                    </span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] tabular-nums text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {t('目标日期', 'Target date')}
                    </span>
                    <input
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] tabular-nums text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {t('每周缓冲复盘日', 'Weekly buffer / review day')}
                    </span>
                    <select
                      value={bufferWeekday}
                      onChange={(e) => setBufferWeekday(Number(e.target.value))}
                      className="soft-pill-inset h-10 cursor-pointer rounded-[12px] px-3 text-[13px] text-[var(--ink-primary)] outline-none"
                    >
                      {weekdays.map((d, idx) => (
                        <option key={d} value={idx}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {t('任务修改与推后顺延', 'Edit or postpone tasks')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenReschedule();
                      }}
                      className="pressable soft-pill-inset flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] px-3 text-[12.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-solid)]"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>{t('打开任务顺延与修改面板', 'Open reschedule panel')}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--ink-primary)]">
                      {t('每日目标时长', 'Daily target')}
                    </span>
                    <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                      {t(
                        `${dailyMinutes} 分钟 · ${(dailyMinutes / 60).toFixed(1)} 小时`,
                        `${dailyMinutes} min · ${(dailyMinutes / 60).toFixed(1)} h`,
                      )}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={480}
                    step={15}
                    value={dailyMinutes}
                    onChange={(e) => setDailyMinutes(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer"
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-[var(--ink-primary)]">
                    {t('默认放映室倍速', 'Default cinema playback speed')}
                  </span>
                  <div className="soft-pill-inset inline-flex flex-wrap gap-1 rounded-full p-1">
                    {SPEED_OPTIONS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaybackSpeed(spd)}
                        className={`pressable h-8 cursor-pointer rounded-full px-3 text-xs tabular-nums ${
                          Math.abs(playbackSpeed - spd) < 0.01 ? 'soft-pill-raised font-semibold' : ''
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    { label: t('主课占比 %', 'Lecture %'), val: lectureRatio, set: setLectureRatio },
                    { label: t('练习占比 %', 'Practice %'), val: exerciseRatio, set: setExerciseRatio },
                    { label: t('巩固占比 %', 'Drill %'), val: drillRatio, set: setDrillRatio },
                  ].map((r) => (
                    <label key={r.label} className="flex flex-col gap-1">
                      <span className="text-[11.5px] text-[var(--ink-secondary)]">{r.label}</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={r.val}
                        onChange={(e) => r.set(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        className="soft-pill-inset h-9 rounded-[10px] px-3 text-xs tabular-nums text-[var(--ink-primary)] outline-none"
                      />
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--ink-primary)]">
                      <span className="inline-flex items-center gap-1">
                        <span>{t('低能量日保底时长', 'Low-energy day budget')}</span>
                        <InfoHint
                          text={t(
                            '状态不好、犯困或临时有事时，在计划页切到「低能量日」后每天只保留这个保底学习时长，不断节奏。',
                            'Keeps your streak alive with a lighter study load on tired or busy days.',
                          )}
                        />
                      </span>
                      <span className="font-mono text-[11.5px] tabular-nums text-[var(--accent-primary)]">
                        {t(`${lowEnergyMinutes} 分钟`, `${lowEnergyMinutes} min`)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={150}
                      step={10}
                      value={lowEnergyMinutes}
                      onChange={(e) => setLowEnergyMinutes(Number(e.target.value))}
                      className="mt-2 w-full cursor-pointer accent-[var(--accent-primary)]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-medium text-[var(--ink-primary)]">
                        <span>{t('显示已自动过滤的导学视频', 'Show auto-excluded intro clips')}</span>
                        <InfoHint
                          text={t(
                            '扫描本地课程文件夹时，默认自动隐藏宣讲/广告/极短试听片；开启后在列表中显示它们。',
                            'Local scans auto-skip short promos/intros by default; enable to include them.',
                          )}
                        />
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {t('仅影响本地视频扫描列表', 'Applies to local folder scans')}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={showExcluded}
                      onChange={(e) => setShowExcluded(e.target.checked)}
                      className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={savingSchedule}
                    onClick={() => void handleSaveSchedule()}
                    className="cta-pill pressable h-10 cursor-pointer px-5 text-[13px]"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>
                      {savingSchedule
                        ? t('重算中…', 'Recalculating…')
                        : t('保存并重算排期', 'Save & reschedule')}
                    </span>
                  </button>
                  {savedBanner && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--tone-sage)]">
                      <CheckCircle2 className="h-4 w-4" />
                      {t('已保存', 'Saved')}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 3: 本地资料库 ==================== */}
            {activeSection === 'library' && (
              <div className="space-y-4 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      {t('课程与文档目录', 'Courses & documents')}
                    </p>
                    <p className="text-[11.5px] text-[var(--ink-muted)]">
                      {t(
                        '所有扫描与索引均在本地完成，不上传任何个人文件',
                        'All scanning and indexing happen locally; no personal files are ever uploaded',
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onPickFolders()}
                      className="cta-pill pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 px-3.5 text-xs"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      <span>{t('添加文件夹', 'Add folder')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={rescanning || config.roots.length === 0}
                      onClick={async () => {
                        setRescanning(true);
                        try {
                          await onRescanLibrary();
                        } finally {
                          setRescanning(false);
                        }
                      }}
                      className="soft-pill-inset pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs disabled:opacity-45"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? 'animate-spin' : ''}`} />
                      <span>{t('重新扫描', 'Rescan')}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {config.roots.length === 0 ? (
                    <div className="soft-pill-inset rounded-[14px] p-5 text-center text-xs text-[var(--ink-muted)]">
                      {t(
                        '尚未绑定任何本地学习文件夹（零文件纯净状态）。点击上方「添加文件夹」即可导入。',
                        'No local study folders are linked yet (clean zero-file state). Click "Add folder" above to import.',
                      )}
                    </div>
                  ) : (
                    config.roots.map((root) => (
                      <div
                        key={root}
                        className="soft-pill-inset flex items-center justify-between gap-3 rounded-[12px] px-3.5 py-2.5"
                      >
                        <span className="truncate font-mono text-xs text-[var(--ink-primary)]" title={root}>
                          {root}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onRemoveFolder(root)}
                          className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:text-[var(--tone-terracotta)]"
                          title={t('移除该目录', 'Remove this folder')}
                          aria-label={t('移除该目录', 'Remove this folder')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    {
                      label: t('已索引视频', 'Indexed videos'),
                      value: t(`${catalog.stats.videoCount} 节`, `${catalog.stats.videoCount}`),
                    },
                    {
                      label: t('总视频时长', 'Total video time'),
                      value: `${catalog.stats.totalVideoHours} h`,
                    },
                    {
                      label: t('PDF 文档', 'PDF documents'),
                      value: t(`${catalog.stats.bookCount} 份`, `${catalog.stats.bookCount}`),
                    },
                  ].map((st) => (
                    <div key={st.label} className="soft-pill-inset rounded-[12px] px-3.5 py-3">
                      <p className="text-[11px] text-[var(--ink-muted)]">{st.label}</p>
                      <p className="mt-1 text-[16px] font-semibold tabular-nums text-[var(--ink-primary)]">
                        {st.value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--border-subtle)] px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] text-[var(--ink-muted)]">
                      {t('本地数据目录（配置 / 排期 / 错题）', 'Local data directory (config / schedule / mistakes)')}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-[var(--ink-secondary)]">{dataDir}</p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenDataFolder}
                    className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>{t('打开目录', 'Open folder')}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t('学习档案一键备份与迁移', 'One-click backup & migration')}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      {t(
                        '打包导出计划、进度、笔记、复盘库与自定义栏目（自动剔除 API Key，换电脑一键恢复）',
                        'Export your schedule, progress, notes, review bank, and custom tabs as one package (API keys are excluded automatically; restore in one click on a new computer)',
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await window.study.exportBackup();
                          if (res?.savedPath) {
                            toast.success(t('已导出学习档案备份', 'Study backup exported'));
                          }
                        } catch (err) {
                          const detail = err instanceof Error ? err.message : String(err);
                          toast.error(t(`导出失败：${detail}`, `Export failed: ${detail}`));
                        }
                      }}
                      className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('导出备份', 'Export backup')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await window.study.importBackup();
                          if (res?.restored) {
                            await onBackupRestored?.();
                            toast.success(
                              isEn
                                ? 'Study data restored from backup'
                                : res.summary || '已从备份恢复学习档案',
                            );
                          }
                        } catch (err) {
                          const detail = err instanceof Error ? err.message : String(err);
                          toast.error(t(`恢复失败：${detail}`, `Restore failed: ${detail}`));
                        }
                      }}
                      className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{t('从备份恢复', 'Restore from backup')}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 3: 笔记与复盘开放参数 ==================== */}
            {activeSection === 'notes' && (
              <div className="space-y-4 pb-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                      <span>{t('默认笔记页面宽度', 'Default note page width')}</span>
                      <InfoHint
                        text={t(
                          '决定打开笔记时的初始栏宽；笔记顶栏的 Aa 图标依然可随时临时切换。',
                          'Sets the default note column width; you can still switch anytime via the Aa button in Notes.',
                        )}
                      />
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'standard', label: t('标准', 'Standard') },
                          { id: 'wide', label: t('宽幅', 'Wide') },
                          { id: 'full', label: t('铺满', 'Full') },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateStudyPrefs({ noteDefaultWidth: opt.id })}
                          className={`pressable cursor-pointer rounded-[8px] py-1.5 text-xs font-medium transition-colors ${
                            studyPrefs.noteDefaultWidth === opt.id
                              ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                              : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                      <span>{t('默认文档字号缩放', 'Default note typography scale')}</span>
                      <InfoHint
                        text={t(
                          '按比例缩放笔记标题、正文、公式与代码块字号，不影响弹窗定位精度。',
                          'Scales headings, body text, math, and code cleanly without distorting popover coordinates.',
                        )}
                      />
                    </div>
                    <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                      {([90, 100, 110, 120] as const).map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => updateStudyPrefs({ noteDefaultScale: pct })}
                          className={`pressable cursor-pointer rounded-[8px] py-1.5 text-xs font-medium tabular-nums transition-colors ${
                            studyPrefs.noteDefaultScale === pct
                              ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                              : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                    <span>{t('FSRS 间隔重复目标记忆保持率', 'FSRS Target Memory Retention')}</span>
                    <InfoHint
                      title={t('FSRS 保持率怎么选？', 'Choosing FSRS Target Retention')}
                      text={t(
                        '算法会按这个目标自动推算每张闪卡的最佳下次复习天数。',
                        'FSRS computes the next review interval to maintain this recall probability.',
                      )}
                      tips={[
                        t('85% 轻松：复习间隔更长、每日刷卡量少，适合长期泛学', '85% Relaxed: longer intervals, lighter daily workload'),
                        t('90% 均衡（推荐）：记忆效率与复习量最平衡的黄金档', '90% Balanced (Recommended): best effort-to-retention ratio'),
                        t('93% 考前冲刺：高频巩固不留死角，适合考研/考证冲刺期', '93% Exam Sprint: tighter intervals for high exam recall'),
                      ]}
                    />
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2">
                    {(
                      [
                        { val: 0.85, title: '85%', desc: t('轻松长间隔', 'Relaxed') },
                        { val: 0.9, title: '90%', desc: t('均衡推荐', 'Balanced') },
                        { val: 0.93, title: '93%', desc: t('考前冲刺', 'Exam Sprint') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => updateStudyPrefs({ fsrsTargetRetention: opt.val })}
                        className="pressable flex cursor-pointer flex-col items-start rounded-[11px] p-2.5 text-left transition-all"
                        style={{
                          backgroundColor:
                            studyPrefs.fsrsTargetRetention === opt.val
                              ? 'var(--surface-solid)'
                              : 'transparent',
                          boxShadow:
                            studyPrefs.fsrsTargetRetention === opt.val
                              ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                              : 'inset 0 0 0 1px var(--border-subtle)',
                        }}
                      >
                        <span className="font-mono text-[13px] font-semibold text-[var(--ink-primary)]">
                          {opt.title}
                        </span>
                        <span className="text-[11px] text-[var(--ink-muted)]">{opt.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                          <span>{t('Toggle 闪卡修改后自动同步', 'Auto-sync edited Toggle cards')}</span>
                          <InfoHint
                            text={t(
                              '开启后，已同步进 FSRS 复盘库的折叠块修改问题或答案，失焦时自动静默更新闪卡。',
                              'When enabled, editing a synced Toggle block updates its linked FSRS card automatically on blur.',
                            )}
                          />
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          {t('不用每次改完笔记再手动点同步按钮', 'No manual re-sync clicks needed')}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={studyPrefs.toggleAutoSyncFsrs}
                        onChange={(e) => updateStudyPrefs({ toggleAutoSyncFsrs: e.target.checked })}
                        className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
                      />
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                      <span>{t('AI 精简入笔记默认落点', 'Default AI distill destination')}</span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'active', label: t('当前打开的笔记', 'Active Note') },
                          { id: 'ai-inbox', label: t('AI 答疑复盘专页', 'AI Review Inbox') },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateStudyPrefs({ aiDistillDefaultTarget: opt.id })}
                          className={`pressable cursor-pointer rounded-[8px] py-1.5 text-[11.5px] font-medium transition-colors ${
                            studyPrefs.aiDistillDefaultTarget === opt.id
                              ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                              : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 4: AI 助手接入 ==================== */}
            {activeSection === 'ai' && (
              <div className="space-y-4 pb-3">
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'api' as AiMode,
                        label: t('API 密钥 / 本地 AI', 'API key / Local AI'),
                        desc: t(
                          '推荐添加 API 密钥（方便稳定零门槛），亦支持 Ollama 本地离线',
                          'Recommended: add an API key for stable, effortless setup. Ollama local offline is also supported.',
                        ),
                        icon: Bot,
                      },
                      {
                        id: 'webview' as AiMode,
                        label: t('网页 / 本地内嵌', 'Web / Local embed'),
                        desc: t(
                          '免 Key 嵌入豆包 / DeepSeek / Kimi / 元宝',
                          'Key-free embedding for Doubao / DeepSeek / Kimi / Yuanbao',
                        ),
                        icon: Globe,
                      },
                      {
                        id: 'agent' as AiMode,
                        label: 'WorkBuddy / Agent',
                        desc: t(
                          'WorkBuddy / DSH / Claude Code 直改本地文件',
                          'Let WorkBuddy / DSH / Claude Code edit local files directly',
                        ),
                        icon: Terminal,
                      },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = aiMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setAiMode(m.id)}
                        className="pressable flex cursor-pointer flex-col gap-1.5 rounded-[14px] p-3 text-left"
                        style={{
                          backgroundColor: active ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                          boxShadow: active
                            ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                            : 'inset 0 0 0 1px var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                          <Icon className="h-3.5 w-3.5" />
                          <span>{m.label}</span>
                        </div>
                        <p className="text-[11px] leading-snug text-[var(--ink-muted)]">{m.desc}</p>
                      </button>
                    );
                  })}
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-[var(--ink-primary)]">
                    {t('助手显示名称', 'Assistant display name')}
                  </span>
                  <input
                    value={assistantNameValue}
                    onChange={(e) => setAssistantName(e.target.value)}
                    placeholder={t('AI 导师', 'AI Tutor')}
                    className="soft-pill-inset h-9 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none"
                  />
                </label>

                {aiMode === 'api' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (providerPreset === 'ollama') {
                            const ds = AI_PROVIDER_PRESETS.find((p) => p.id === 'deepseek') ?? AI_PROVIDER_PRESETS[0];
                            setProviderPreset(ds.id);
                            setApiBaseUrl(ds.apiBaseUrl);
                            setModel(ds.defaultModel);
                          }
                        }}
                        className="pressable flex cursor-pointer flex-col gap-1 rounded-[12px] p-2.5 text-left"
                        style={{
                          backgroundColor:
                            providerPreset !== 'ollama' ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                          boxShadow:
                            providerPreset !== 'ollama'
                              ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                              : 'inset 0 0 0 1px var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-primary)]">
                          <span>{t('添加云端 API 密钥', 'Add cloud API key')}</span>
                          <span className="rounded-full bg-[var(--ink-primary)] px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--surface-solid)]">
                            {t('推荐', 'Recommended')}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
                          {t(
                            '方便稳定 · 技术要求低 · 无需配置本地环境，笔记与侧栏均支持流式生成',
                            'Stable and convenient · Low technical barrier · No local setup needed; streaming in both notes and sidebar',
                          )}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const ol = AI_PROVIDER_PRESETS.find((p) => p.id === 'ollama');
                          if (ol) {
                            setProviderPreset(ol.id);
                            setApiBaseUrl(ol.apiBaseUrl);
                            setModel(ol.defaultModel);
                          }
                        }}
                        className="pressable flex cursor-pointer flex-col gap-1 rounded-[12px] p-2.5 text-left"
                        style={{
                          backgroundColor:
                            providerPreset === 'ollama' ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                          boxShadow:
                            providerPreset === 'ollama'
                              ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                              : 'inset 0 0 0 1px var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-primary)]">
                          <span>{t('本地 AI（Ollama）', 'Local AI (Ollama)')}</span>
                          <span className="rounded-full border border-[var(--border-subtle)] px-1.5 py-[1px] text-[9.5px] text-[var(--ink-muted)]">
                            {t('可选', 'Optional')}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
                          {t(
                            '免 Key 纯离线运行，需提前在本机安装 Ollama 并拉取模型',
                            'Key-free and fully offline; requires Ollama installed locally with a model pulled in advance',
                          )}
                        </p>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {AI_PROVIDER_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setProviderPreset(p.id);
                            setApiBaseUrl(p.apiBaseUrl);
                            setModel(p.defaultModel);
                          }}
                          className="pressable h-7.5 cursor-pointer rounded-full px-3 text-[11.5px]"
                          style={{
                            backgroundColor:
                              providerPreset === p.id ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                            boxShadow:
                              providerPreset === p.id
                                ? '0 0 0 1.5px var(--ink-primary)'
                                : 'inset 0 0 0 1px var(--border-subtle)',
                          }}
                        >
                          {isEn ? (AI_PROVIDER_NAME_EN[p.id] ?? p.name) : p.name}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-primary)]">
                          <span>API Base URL</span>
                          <InfoHint
                            text={t(
                              'OpenAI 兼容接口根地址（通常以 /v1 结尾）。点上方平台胶囊会自动填好，无需手打。',
                              'OpenAI-compatible base endpoint (usually ending in /v1). Clicking any preset fills this automatically.',
                            )}
                          />
                        </span>
                        <input
                          value={apiBaseUrl}
                          onChange={(e) => setApiBaseUrl(e.target.value)}
                          placeholder="https://api.deepseek.com/v1"
                          className="soft-pill-inset h-9 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-primary)]">
                          <span>{t('模型名称 (Model)', 'Model name')}</span>
                          <InfoHint
                            text={t(
                              '填写对应平台控制台里的准确模型 ID（如 deepseek-chat、qwen-plus、moonshot-v1-8k；火山方舟需填推理接入点 ID ep-...）。',
                              'Exact model ID from your provider console (e.g. deepseek-chat, gpt-4o-mini, or Ollama model name).',
                            )}
                          />
                        </span>
                        <input
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                          placeholder="deepseek-chat"
                          className="soft-pill-inset h-9 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-[var(--ink-primary)]">
                          {t(
                            'API Key（系统安全存储加密存本地，绝不上传或写入备份）',
                            'API Key (encrypted locally via OS keychain; never uploaded or exported)',
                          )}
                        </span>
                        <InfoHint
                          title={t('怎么获取 API Key？（3 步搞定）', 'How to get an API Key (3 steps)')}
                          text={t(
                            '先点上方对应平台胶囊（自动填好 API Base URL 与模型名），再点下面任一官方控制台链接申请以 sk- 开头的密钥，粘贴后点「测试连接」显示绿色 ✓ 即可。',
                            'Click a provider preset above to auto-fill Base URL & model, open an official console below to create an sk- key, paste it here, and click Test Connection.',
                          )}
                          tips={[
                            t('新手最推荐 DeepSeek：注册充几块钱就能用很久，公式推导和看截图都很快', 'DeepSeek is great value for math derivations and screenshot Q&A'),
                            t('不想花钱也可以直接切到「网页 / 本地内嵌」免 Key 使用豆包 / DeepSeek 网页版', 'Or switch to Web Embed mode above to use web AI with zero API keys'),
                          ]}
                          links={API_KEY_GUIDE_LINKS}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          value={apiKey}
                          onChange={(e) => {
                            setApiKey(e.target.value);
                            setAiTestResult(null);
                          }}
                          placeholder={t(
                            'sk-...（Ollama 本地模型可留空）',
                            'sk-... (leave empty for local Ollama models)',
                          )}
                          className="soft-pill-inset h-9 min-w-0 flex-1 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                        />
                        <button
                          type="button"
                          disabled={testingAi}
                          onClick={() => void handleTestAiConnection()}
                          className="cta-secondary pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-xs disabled:opacity-50"
                        >
                          <span>{testingAi ? t('测试中…', 'Testing…') : t('测试连接', 'Test connection')}</span>
                        </button>
                      </div>
                      {aiTestResult && (
                        <p
                          className="mt-1 text-[11.5px] leading-snug"
                          style={{
                            color: aiTestResult.ok
                              ? 'var(--accent-success)'
                              : 'var(--tone-terracotta)',
                          }}
                        >
                          {aiTestResult.ok ? '✓ ' : '✕ '}
                          {aiTestResult.text}
                        </p>
                      )}
                    </label>

                    {/* Open AI Parameters: Temperature & Memory Injection Budget */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3">
                        <div className="flex items-center justify-between text-xs font-medium text-[var(--ink-primary)]">
                          <span className="inline-flex items-center gap-1">
                            <span>{t('回答温度 (Temperature)', 'Temperature')}</span>
                            <InfoHint
                              text={t(
                                '越低越严谨稳定，越高越有发散创造力。数学/考点推导推荐 0.2–0.5，头脑风暴/润色推荐 0.7–1.0。',
                                'Lower is more precise (0.2–0.5 for exams/math); higher is more creative (0.7–1.0 for brainstorming).',
                              )}
                            />
                          </span>
                          <span className="font-mono text-[11.5px] tabular-nums text-[var(--accent-primary)]">
                            {temperature.toFixed(1)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.4}
                          step={0.1}
                          value={temperature}
                          onChange={(e) => setTemperature(Number(e.target.value))}
                          className="mt-2 w-full cursor-pointer accent-[var(--accent-primary)]"
                        />
                      </div>

                      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-3">
                        <div className="flex items-center gap-1 text-xs font-medium text-[var(--ink-primary)]">
                          <span>{t('AI 伴学记忆注入预算', 'AI Memory Prompt Budget')}</span>
                          <InfoHint
                            text={t(
                              '控制每次提问最多携带多少字的长期伴学记忆，避免上下文膨胀拖慢回复速度。',
                              'Caps how many characters of Study Memory are injected per request to keep chats fast.',
                            )}
                          />
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-1">
                          {([600, 1200, 1800] as const).map((budget) => (
                            <button
                              key={budget}
                              type="button"
                              onClick={() => updateStudyPrefs({ aiMemoryBudgetChars: budget })}
                              className={`pressable cursor-pointer rounded-[7px] py-1 font-mono text-[11px] font-medium ${
                                studyPrefs.aiMemoryBudgetChars === budget
                                  ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                                  : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)]'
                              }`}
                            >
                              {budget}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--ink-primary)]">
                        {t('系统提示词 / 人设', 'System prompt / persona')}
                      </span>
                      <textarea
                        rows={4}
                        value={systemPrompt}
                        onChange={(e) => setSystemPrompt(e.target.value)}
                        className="soft-pill-inset rounded-[12px] p-3 text-xs leading-relaxed text-[var(--ink-primary)] outline-none"
                      />
                    </label>
                  </div>
                )}

                {aiMode === 'webview' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {WEBVIEW_AI_PRESETS.map((p) => {
                        const enMeta = WEBVIEW_PRESET_META_EN[p.url];
                        const presetName = isEn ? (enMeta?.name ?? p.name) : p.name;
                        const presetDesc = isEn ? (enMeta?.desc ?? '') : p.desc;
                        return (
                          <button
                            key={p.url}
                            type="button"
                            onClick={() => setWebviewUrl(p.url)}
                            className="pressable soft-pill-inset h-7.5 cursor-pointer rounded-full px-3 text-[11.5px]"
                            title={presetDesc}
                          >
                            {presetName}
                          </button>
                        );
                      })}
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--ink-primary)]">
                        {t('内嵌 AI 网址 / 本地端口', 'Embedded AI URL / local port')}
                      </span>
                      <input
                        type="url"
                        value={webviewUrl}
                        onChange={(e) => setWebviewUrl(e.target.value)}
                        placeholder="https://chat.deepseek.com"
                        className="soft-pill-inset h-9 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                      />
                    </label>
                    <ToggleSwitch
                      checked={preloadWebview}
                      onChange={setPreloadWebview}
                      label={t('启动时后台预加载网页 AI 栏', 'Preload web AI pane in the background on launch')}
                      desc={t(
                        '开启后软件启动即在后台加载网页，点击侧栏时零延迟展开',
                        'Loads the web page in the background at startup so the sidebar opens with zero delay',
                      )}
                    />
                  </div>
                )}

                {aiMode === 'agent' && (
                  <div className="soft-pill-inset space-y-2.5 rounded-[14px] p-4 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    <p>
                      <strong className="font-semibold text-[var(--ink-primary)]">
                        {t(
                          'WorkBuddy（腾讯版小龙虾）& 本地 Agent 接入方式：',
                          'WorkBuddy (Tencent) & local Agent setup:',
                        )}
                      </strong>
                      {t('导入项目内置技能文件 ', 'Import the built-in skill file ')}
                      <code className="font-mono text-[var(--ink-primary)]">skills/study-studio-assistant/SKILL.md</code>
                      {t(
                        '，或直接让 WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor 读写 ',
                        ', or let WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor read and write ',
                      )}
                      <code className="font-mono text-[var(--ink-primary)]">data/schedule.json</code>
                      {t(' 与 ', ' and ')}
                      <code className="font-mono text-[var(--ink-primary)]">data/custom-tabs.json</code>
                      {t('，界面自动热刷新。', ' directly — the UI hot-reloads automatically.')}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        void window.study.setClipboardText(
                          buildAiCustomizeWindowPrompt(projectDir || 'study-studio', dataDir),
                        )
                      }
                      className="pressable soft-pill-raised inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium text-[var(--ink-primary)]"
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      <span>
                        {t(
                          '复制「让 AI 自主开发专属新窗口」指令',
                          'Copy the "let AI build a custom window" prompt',
                        )}
                      </span>
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveAi()}
                    className="cta-pill pressable h-9 cursor-pointer px-5 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{t('保存 AI 配置', 'Save AI settings')}</span>
                  </button>
                  {onAskSoftwareHelp && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onAskSoftwareHelp();
                      }}
                      className="cta-secondary pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-3.5 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      <span>{t('软件不会用？直接问 AI', 'Ask AI about Study Studio')}</span>
                    </button>
                  )}
                  {aiSavedBanner && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--tone-sage)]">
                      <CheckCircle2 className="h-4 w-4" />
                      {t('已保存并生效', 'Saved & applied')}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB: 快捷键 ==================== */}
            {activeSection === 'shortcuts' && (
              <div className="space-y-4 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t('自定义全局快捷键', 'Customize Global Shortcuts')}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      {t(
                        '点击右侧键帽开始录制新组合键（需含 Ctrl / Alt 或 F1–F12）；录制时按 Esc 取消，按 Backspace 禁用。',
                        'Click any badge to record a new combo (requires Ctrl / Alt or F1–F12). Press Esc to cancel or Backspace to disable.',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const resetPatch: Record<string, string> = {};
                      for (const def of SHORTCUT_DEFINITIONS) {
                        resetPatch[def.id] = '';
                      }
                      setRecordingShortcutId(null);
                      void onUpdateConfig({ shortcuts: resetPatch }, false);
                      toast.success(t('已全部恢复默认快捷键', 'All shortcuts reset to defaults'));
                    }}
                    className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium text-[var(--ink-primary)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('恢复全部默认', 'Reset All')}</span>
                  </button>
                </div>

                {shortcutConflicts.length > 0 && (
                  <div className="flex items-start gap-2.5 rounded-[12px] border border-[var(--m3-danger)]/35 bg-[var(--m3-danger-soft)] px-3.5 py-2.5 text-[11.5px] text-[var(--ink-primary)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--m3-danger)]" />
                    <div>
                      <p className="font-semibold">
                        {t('检测到重复快捷键绑定', 'Duplicate shortcut bindings detected')}
                      </p>
                      <p className="mt-0.5 text-[var(--ink-secondary)]">
                        {shortcutConflicts
                          .map((c) => {
                            const names = c.actions
                              .map((id) => {
                                const def = SHORTCUT_DEFINITIONS.find((d) => d.id === id);
                                return def ? (isEn ? def.labelEn : def.labelZh) : id;
                              })
                              .join(' / ');
                            return `${c.combo} → ${names}`;
                          })
                          .join('；')}
                      </p>
                    </div>
                  </div>
                )}

                {(
                  [
                    { id: 'capture', zh: '截屏与随手记', en: 'Capture & Quick Notes' },
                    { id: 'workspace', zh: '工作台与抽屉', en: 'Workspace & Panels' },
                    { id: 'navigation', zh: '页面快速跳转', en: 'Navigation' },
                  ] as Array<{ id: ShortcutCategory; zh: string; en: string }>
                ).map((group) => {
                  const items = SHORTCUT_DEFINITIONS.filter((d) => d.category === group.id);
                  return (
                    <div
                      key={group.id}
                      className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-solid)]"
                    >
                      <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 px-4 py-2 text-[11.5px] font-semibold text-[var(--ink-secondary)]">
                        {t(group.zh, group.en)}
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)]/70">
                        {items.map((def) => {
                          const currentCombo = resolvedShortcuts[def.id];
                          const isRecording = recordingShortcutId === def.id;
                          const isCustom =
                            Boolean(config.shortcuts?.[def.id]) && currentCombo !== def.defaultCombo;
                          const isConflict = conflictingActionIds.has(def.id);
                          const isDisabled = currentCombo === SHORTCUT_DISABLED;
                          return (
                            <div
                              key={def.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                                    {t(def.labelZh, def.labelEn)}
                                  </span>
                                  {isConflict && (
                                    <span className="rounded-full bg-[var(--m3-danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--m3-danger)]">
                                      {t('冲突', 'Conflict')}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                                  {t(def.descZh, def.descEn)}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRecordingShortcutId((cur) => (cur === def.id ? null : def.id))
                                  }
                                  className={`pressable inline-flex h-7.5 min-w-[110px] cursor-pointer items-center justify-center rounded-[8px] border px-2.5 font-mono text-[11.5px] font-medium transition-colors ${
                                    isRecording
                                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                      : isConflict
                                        ? 'border-[var(--m3-danger)]/60 bg-[var(--m3-danger-soft)] text-[var(--m3-danger)]'
                                        : isDisabled
                                          ? 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--ink-muted)] line-through'
                                          : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--ink-primary)] hover:border-[var(--border-strong)]'
                                  }`}
                                  title={t('点击后按下新快捷键组合', 'Click then press new key combo')}
                                >
                                  {isRecording
                                    ? t('请按键…', 'Press keys…')
                                    : formatShortcutBadge(currentCombo, isEn)}
                                </button>

                                {!isDisabled ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRecordingShortcutId(null);
                                      void onUpdateConfig(
                                        { shortcuts: { [def.id]: SHORTCUT_DISABLED } },
                                        false,
                                      );
                                    }}
                                    className="pressable h-7.5 cursor-pointer rounded-[8px] px-2 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                                    title={t('禁用此快捷键', 'Disable this shortcut')}
                                  >
                                    {t('禁用', 'Off')}
                                  </button>
                                ) : null}

                                {isCustom && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRecordingShortcutId(null);
                                      void onUpdateConfig({ shortcuts: { [def.id]: '' } }, false);
                                    }}
                                    className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                                    title={t(`恢复默认 (${def.defaultCombo})`, `Reset (${def.defaultCombo})`)}
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {/* In-View Built-in Shortcuts Reference */}
                <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-4">
                  <p className="text-[12px] font-semibold text-[var(--ink-primary)]">
                    {t('视图内原生快捷交互（无需配置，开箱即用）', 'Built-in In-View Shortcuts')}
                  </p>
                  <div className="mt-2.5 grid grid-cols-1 gap-2 text-[11.5px] sm:grid-cols-2">
                    {[
                      ['/', t('笔记内呼出块类型斜杠菜单', 'Slash command menu in Notes')],
                      ['[[', t('笔记内插入双向链接', 'Insert [[WikiLink]] in Notes')],
                      ['Ctrl+Shift+A', t('笔记内呼出原地 AI 续写 / 提炼', 'Inline Notion AI in Notes')],
                      ['Ctrl+B / I / E', t('笔记选中文本加粗 / 斜体 / 行内代码', 'Bold / Italic / Code selection')],
                      ['Space / ← / →', t('放映室播放暂停与快退快进 5 秒', 'Play/pause & seek ±5s in Cinema')],
                      ['F / Esc', t('放映室沉浸全屏与一步退出全屏', 'Cinema fullscreen & single-Esc exit')],
                      ['Space / 1–4', t('FSRS 刷卡翻面与四档记忆评分', 'Flip & rate 1–4 in FSRS Review')],
                      ['Ctrl+V', t('笔记与 AI 抽屉直接粘贴剪贴板图片', 'Paste clipboard image into Notes/AI')],
                    ].map(([kbd, desc]) => (
                      <div key={kbd} className="flex items-center justify-between gap-2 rounded-[9px] bg-[var(--surface-solid)] px-3 py-1.5">
                        <span className="text-[var(--ink-secondary)]">{desc}</span>
                        <kbd className="shrink-0 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ink-primary)]">
                          {kbd}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 6: 实验室功能 (Experimental Labs) ==================== */}
            {activeSection === 'labs' && (
              <div className="space-y-3 pb-3">
                <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                  {t(
                    '实验室收录「依赖外部网页 DOM 结构」或「仍在打磨的进阶实验开关」。若某项偶发不流畅，可在此一键关闭，不影响核心看课、笔记与 FSRS 复盘体验。',
                    'Labs collects experimental toggles or features tied to third-party website DOMs. Disable any item anytime for maximum core stability.',
                  )}
                </div>

                {(
                  [
                    {
                      key: 'webAiAutoPaste',
                      title: t('网页版 AI 自动聚焦与剪贴板粘贴注入', 'Web AI Auto-Focus & Paste Injection'),
                      badge: t('依赖外部网页', 'External DOM'),
                      desc: t(
                        '使用豆包 / DeepSeek 网页版时，截题或划词自动尝试脚本聚焦输入框并粘贴。若目标网站改版导致粘贴错位，关闭后改为安全复制剪贴板（手动 Ctrl+V）。',
                        'Attempts to auto-focus and paste into embedded web AI composers. Turn off to use safe clipboard copy + manual Ctrl+V if a site changes layout.',
                      ),
                      checked: labs.webAiAutoPaste,
                      onToggle: (v: boolean) => updateLabs({ webAiAutoPaste: v }),
                    },
                    {
                      key: 'biliAmbientExperiment',
                      title: t('B 站多层动态环境光与实验性专注净化', 'Bilibili Multi-Layer Ambient Glow & Focus CSS'),
                      badge: t('实验视觉', 'Visual Lab'),
                      desc: t(
                        '向 B 站播放器注入动态采样光晕与去干扰样式；如果 B 站前端大改版造成页面排版异常，关闭即可还原原生 B 站页面。',
                        'Injects dynamic ambient glow & focus purification CSS into Bilibili. Turn off to restore raw Bilibili page if layout shifts.',
                      ),
                      checked: labs.biliAmbientExperiment,
                      onToggle: (v: boolean) => updateLabs({ biliAmbientExperiment: v }),
                    },
                    {
                      key: 'noteInlineLatexPreview',
                      title: t('笔记编辑块下方实时公式 / 双链富文本预览', 'Inline Math & Wiki-Link Preview Below Active Block'),
                      badge: t('编辑增强', 'Editor Lab'),
                      desc: t(
                        '当块内含 $LaTeX$ 公式或 [[双链]] 时在下方展示实时渲染条；超长文档追求极致纯粹打字手感时可关闭。',
                        'Shows live KaTeX / link preview under blocks containing math or [[links]]. Disable for pure minimal typing on huge notes.',
                      ),
                      checked: labs.noteInlineLatexPreview,
                      onToggle: (v: boolean) => updateLabs({ noteInlineLatexPreview: v }),
                    },
                    {
                      key: 'timestamp-notes',
                      title: t('放映室碎片时间戳笔记面板（旧版扩展）', 'Cinema Timestamp Notes Sidebar (Optional)'),
                      badge: t('默认关闭', 'Off by default'),
                      desc: t(
                        '保留给习惯按 N 键记碎片秒数笔记的老用户；日常更推荐使用 Alt+N「随看随记」直接写进结构化块级笔记。',
                        'Legacy second-accurate timestamp drawer (N key). Most users prefer Alt+N Quick Notes into structured block notes.',
                      ),
                      checked: Boolean(config.plugins?.enabledPlugins?.['timestamp-notes']),
                      onToggle: (v: boolean) => {
                        if (onSetPluginEnabled) void onSetPluginEnabled('timestamp-notes', v);
                        else void onUpdateConfig({ plugins: { enabledPlugins: { 'timestamp-notes': v } } }, false);
                      },
                    },
                    {
                      key: 'dsh-bridge',
                      title: t('DeepSeek Harness 本地桌面桥接', 'DeepSeek Harness Local Bridge'),
                      badge: t('开发者进阶', 'Advanced'),
                      desc: t(
                        '仅面向同时使用 DeepSeek Harness 桌面端的进阶用户，提供本地 HTTP/MCP 上下文联动。关闭时零端口占用、零打扰。',
                        'Optional local bridge for DeepSeek Harness power users. Completely silent with zero open ports when disabled.',
                      ),
                      checked: Boolean(config.plugins?.enabledPlugins?.['dsh-bridge']),
                      onToggle: (v: boolean) => {
                        if (onSetPluginEnabled) void onSetPluginEnabled('dsh-bridge', v);
                        else void onUpdateConfig({ plugins: { enabledPlugins: { 'dsh-bridge': v } } }, false);
                      },
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex items-start justify-between gap-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                          {item.title}
                        </span>
                        <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                          {item.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                        {item.desc}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.onToggle(e.target.checked)}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
