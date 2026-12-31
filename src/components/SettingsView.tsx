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
  Blocks,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  Compass,
  Download,
  Eye,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Laptop,
  Layers,
  Moon,
  Palette,
  Pipette,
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
import { SCENE_LIST } from '../lib/scenes';
import { daysBetween, formatDateShort } from '../lib/format';
import { POPOVER_ENTER } from '../lib/motion';

export type SettingsSectionId = 'appearance' | 'schedule' | 'library' | 'ai';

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
  onApplyScenePreset: (scene: StudySceneId, includeRecommendedTabs?: boolean) => Promise<void>;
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
}

const SECTION_NAV: Array<{
  id: SettingsSectionId;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'appearance',
    label: '外观与色彩',
    subtitle: '页面底色、强调色、玻璃材质、字号与放映室光晕实时生效',
    icon: Palette,
  },
  {
    id: 'schedule',
    label: '排期与目标',
    subtitle: '自定义空间名称、目标日期、每日时长与学习占比',
    icon: CalendarClock,
  },
  {
    id: 'library',
    label: '本地资料库',
    subtitle: '添加或移除本地视频/PDF 课程文件夹，管理数据目录',
    icon: HardDrive,
  },
  {
    id: 'ai',
    label: 'AI 助手接入',
    subtitle: '自由切换 OpenAI 兼容 API、网页 AI 内嵌或外部 Agent 文件协议',
    icon: Bot,
  },
];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const SPEED_OPTIONS = [1.0, 1.25, 1.5, 1.75, 2.0];
const FONT_SCALES = [0.92, 1, 1.08, 1.15];

const QUICK_CUSTOM_LIGHT = ['#F4F3FA', '#EFF6FB', '#EFF7F3', '#FAF4EB', '#FAF1F4', '#F1F2F4'];
const QUICK_CUSTOM_DARK = ['#09111E', '#100C18', '#081414', '#160D10', '#0E130D', '#101318'];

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
  onApplyScenePreset,
  onOpenWorkshop,
  onOpenOnboarding,
  onOpenReschedule,
  onPickFolders,
  onRemoveFolder,
  onRescanLibrary,
  onOpenDataFolder,
  onBackupRestored,
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [peeking, setPeeking] = useState(false);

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
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
  const [systemPrompt, setSystemPrompt] = useState(config.ai.systemPrompt);
  const [webviewUrl, setWebviewUrl] = useState(config.ai.webviewUrl);
  const [preloadWebview, setPreloadWebview] = useState(config.ai.preloadWebview);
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
      setAiTestResult({ ok: false, text: '请先填写 API Key 再测试连接。' });
      return;
    }
    if (!cleanBase) {
      setAiTestResult({ ok: false, text: '请先填写 API Base URL。' });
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
      setAiTestResult({ ok: true, text: `连接成功 · ${cleanModel}（${elapsed} ms）` });
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'AbortError'
          ? '连接超时（12 秒无响应），请检查网络或接口地址。'
          : formatNotionAiError(err, {
              ...config.ai,
              providerPreset,
              apiBaseUrl: cleanBase,
              model: cleanModel,
              apiKey: cleanKey,
            });
      setAiTestResult({ ok: false, text: msg });
    } finally {
      window.clearTimeout(timer);
      setTestingAi(false);
    }
  };

  const updateAppearance = (patch: Partial<AppearanceConfig>) => {
    void onUpdateConfig({ appearance: patch }, false);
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
          goalTitle: goalTitle.trim() || '目标节点',
          startDate,
          targetDate,
          dailyMinutes,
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
    await onUpdateConfig(
      {
        ai: {
          mode: aiMode,
          assistantName: assistantName.trim() || 'AI 导师',
          providerPreset,
          apiBaseUrl: apiBaseUrl.trim(),
          apiKey: apiKey.trim(),
          model: model.trim(),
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
  const activeMeta = SECTION_NAV.find((s) => s.id === activeSection) ?? SECTION_NAV[0];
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
        aria-label="偏好设置"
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
              偏好设置
            </div>
            {SECTION_NAV.map((item) => {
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
            <p className="mt-0.5 truncate font-medium text-[var(--ink-primary)]">
              MIT Open Source
            </p>
          </div>
        </aside>

        {/* Right Panel */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b px-5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0">
              <h2 className="truncate text-[14.5px] font-semibold text-[var(--ink-primary)]">
                {activeMeta.label}
              </h2>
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
                  <span>按住预览</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {/* ==================== TAB 1: 外观与色彩 ==================== */}
            {activeSection === 'appearance' && (
              <div className="space-y-5 pb-3">
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">明暗模式</span>
                    <button
                      type="button"
                      onClick={() => updateAppearance(DEFAULT_APPEARANCE)}
                      className="pressable inline-flex cursor-pointer items-center gap-1 text-[11.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>恢复默认外观</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'paper' as ThemeMode, label: '浅色模式', icon: Sun },
                        { id: 'ink' as ThemeMode, label: '深色模式', icon: Moon },
                        { id: 'auto' as ThemeMode, label: '日夜自动', icon: Laptop },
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
                      页面颜色预设（{isDark ? '深色画布' : '浅色画布'}）
                    </span>
                    <button
                      type="button"
                      onClick={() => void onUpdateConfig({ theme: isDark ? 'paper' : 'ink' }, false)}
                      className="pressable soft-pill-inset inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11.5px]"
                    >
                      {isDark ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
                      <span>切去配{isDark ? '浅色' : '深色'}页色</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    {(isDark ? DARK_PALETTES : LIGHT_PALETTES).map((preset) => {
                      const selected = isDark
                        ? appearance.darkPalette === preset.id
                        : appearance.lightPalette === preset.id;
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
                                {preset.name}
                              </p>
                              <p className="truncate text-[10.5px] text-[var(--ink-muted)]">{preset.desc}</p>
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
                          <p className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">自定义页面色</p>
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
                  <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">强调色</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((item) => {
                      const active = appearance.accentPreset === item.id;
                      const dot = isDark ? item.darkHex : item.lightHex;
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
                          <span>{item.name}</span>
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
                      <span>自定义</span>
                    </label>
                  </div>
                </section>

                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">卡片玻璃质感</p>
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
                          {id === 'translucent' ? '通透玻璃' : id === 'balanced' ? '均衡柔砂' : '纯净实底'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">卡片圆角风格</p>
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
                          {id === 'sharp' ? '利落 12px' : id === 'balanced' ? '柔和 18px' : '圆润 24px'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">全局字号缩放</p>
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
                    <p className="mb-2 text-[12px] font-semibold text-[var(--ink-primary)]">排版密度</p>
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
                          {id === 'comfortable' ? '舒适留白' : '紧凑高效'}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="divide-y rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-1.5">
                  <ToggleSwitch
                    checked={appearance.workspaceGlow}
                    onChange={(v) => updateAppearance({ workspaceGlow: v })}
                    label="工作区环境微光"
                    desc="在主画布顶部渲染极柔和的自然天光 / 冷月漫射"
                  />
                  <div className="py-2">
                    <ToggleSwitch
                      checked={appearance.cinemaAmbient}
                      onChange={(v) => updateAppearance({ cinemaAmbient: v })}
                      label="放映室实时边缘光晕"
                      desc="随视频画面实时向四周磨砂玻璃漫射氛围光"
                    />
                    {appearance.cinemaAmbient && (
                      <div className="mt-2 flex items-center justify-between rounded-[10px] bg-[var(--surface-solid)]/60 px-3 py-2">
                        <span className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>晕染浓度</span>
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
                              {st === 'soft' ? '柔和' : st === 'standard' ? '标准' : '浓郁'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <ToggleSwitch
                    checked={appearance.reducedEffects}
                    onChange={(v) => updateAppearance({ reducedEffects: v })}
                    label="轻省低耗渲染"
                    desc="关闭高斯模糊与过渡动效，笔记本续航更久"
                  />
                </section>
              </div>
            )}

            {/* ==================== TAB 2: 排期与目标 ==================== */}
            {activeSection === 'schedule' && (
              <div className="space-y-4 pb-3">
                {/* Universal Learning Scene Switcher */}
                <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        通用学习场景预设
                      </p>
                      <p className="text-[11.5px] text-[var(--ink-muted)]">
                        切换后自动调整侧栏名称、任务标签与示例日程；插件、自定义栏目与可选扩展都在「工作台工坊」集中管理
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
                        title="打开工作台工坊：管理插件 / 自定义栏目 / 可选扩展"
                      >
                        <Blocks className="h-3 w-3" />
                        <span>打开工作台工坊</span>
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
                        <span>重新查看新手引导</span>
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {SCENE_LIST.map((sc) => {
                      const active = (config.scene ?? 'general') === sc.id;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => void onApplyScenePreset(sc.id, false)}
                          className="pressable h-8 cursor-pointer rounded-full px-3 text-[12px]"
                          style={{
                            backgroundColor: active ? 'var(--surface-solid)' : 'transparent',
                            color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                            boxShadow: active
                              ? '0 0 0 1.5px var(--accent-primary)'
                              : 'inset 0 0 0 1px var(--border-subtle)',
                            fontWeight: active ? 600 : 400,
                          }}
                        >
                          {sc.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="soft-pill-inset flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-4 py-3 text-[12.5px] tabular-nums">
                  <span>
                    预计收官：
                    <strong className="font-semibold text-[var(--ink-primary)]">
                      {schedule.summary.estimatedFinishDate}（{formatDateShort(schedule.summary.estimatedFinishDate)}）
                    </strong>
                  </span>
                  <span style={{ color: daysLeft >= 0 ? 'var(--tone-sage)' : 'var(--tone-terracotta)' }}>
                    {daysLeft >= 0 ? `余量 ${daysLeft} 天` : `超期 ${Math.abs(daysLeft)} 天`}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">工作空间名称</span>
                    <input
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Study Studio"
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">目标节点名称</span>
                    <input
                      value={goalTitle}
                      onChange={(e) => setGoalTitle(e.target.value)}
                      placeholder="例如：考研初试 / 期末考 / 项目上线"
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">启动日期</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] tabular-nums text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">目标日期</span>
                    <input
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="soft-pill-inset h-10 rounded-[12px] px-3 text-[13px] tabular-nums text-[var(--ink-primary)] outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">每周缓冲复盘日</span>
                    <select
                      value={bufferWeekday}
                      onChange={(e) => setBufferWeekday(Number(e.target.value))}
                      className="soft-pill-inset h-10 cursor-pointer rounded-[12px] px-3 text-[13px] text-[var(--ink-primary)] outline-none"
                    >
                      {WEEKDAYS.map((d, idx) => (
                        <option key={d} value={idx}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">任务修改与推后顺延</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenReschedule();
                      }}
                      className="pressable soft-pill-inset flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] px-3 text-[12.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-solid)]"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>打开任务顺延与修改面板</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--ink-primary)]">每日目标时长</span>
                    <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                      {dailyMinutes} 分钟 · {(dailyMinutes / 60).toFixed(1)} 小时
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
                  <span className="text-xs font-medium text-[var(--ink-primary)]">默认放映室倍速</span>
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
                    { label: '主课占比 %', val: lectureRatio, set: setLectureRatio },
                    { label: '练习占比 %', val: exerciseRatio, set: setExerciseRatio },
                    { label: '巩固占比 %', val: drillRatio, set: setDrillRatio },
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

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={savingSchedule}
                    onClick={() => void handleSaveSchedule()}
                    className="cta-pill pressable h-10 cursor-pointer px-5 text-[13px]"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingSchedule ? '重算中…' : '保存并重算排期'}</span>
                  </button>
                  {savedBanner && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--tone-sage)]">
                      <CheckCircle2 className="h-4 w-4" />
                      已保存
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
                    <p className="text-[13px] font-semibold text-[var(--ink-primary)]">课程与文档目录</p>
                    <p className="text-[11.5px] text-[var(--ink-muted)]">
                      所有扫描与索引均在本地完成，不上传任何个人文件
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onPickFolders()}
                      className="cta-pill pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 px-3.5 text-xs"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      <span>添加文件夹</span>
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
                      <span>重新扫描</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {config.roots.length === 0 ? (
                    <div className="soft-pill-inset rounded-[14px] p-5 text-center text-xs text-[var(--ink-muted)]">
                      尚未绑定任何本地学习文件夹（零文件纯净状态）。点击上方「添加文件夹」即可导入。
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
                          title="移除该目录"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    { label: '已索引视频', value: `${catalog.stats.videoCount} 节` },
                    { label: '总视频时长', value: `${catalog.stats.totalVideoHours} h` },
                    { label: 'PDF 文档', value: `${catalog.stats.bookCount} 份` },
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
                    <p className="text-[11.5px] text-[var(--ink-muted)]">本地数据目录（配置 / 排期 / 错题）</p>
                    <p className="mt-0.5 truncate font-mono text-xs text-[var(--ink-secondary)]">{dataDir}</p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenDataFolder}
                    className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>打开目录</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      学习档案一键备份与迁移
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                      打包导出计划、进度、笔记、复盘库与自定义栏目（自动剔除 API Key，换电脑一键恢复）
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await window.study.exportBackup();
                          if (res?.savedPath) toast.success('已导出学习档案备份');
                        } catch (err) {
                          toast.error(`导出失败：${err instanceof Error ? err.message : String(err)}`);
                        }
                      }}
                      className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>导出备份</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await window.study.importBackup();
                          if (res?.restored) {
                            await onBackupRestored?.();
                            toast.success(res.summary || '已从备份恢复学习档案');
                          }
                        } catch (err) {
                          toast.error(`恢复失败：${err instanceof Error ? err.message : String(err)}`);
                        }
                      }}
                      className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>从备份恢复</span>
                    </button>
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
                      { id: 'api' as AiMode, label: 'API 密钥 / 本地 AI', desc: '推荐添加 API 密钥（方便稳定零门槛），亦支持 Ollama 本地离线', icon: Bot },
                      { id: 'webview' as AiMode, label: '网页 / 本地内嵌', desc: '免 Key 嵌入豆包 / DeepSeek / Kimi / 元宝', icon: Globe },
                      { id: 'agent' as AiMode, label: 'WorkBuddy / Agent', desc: 'WorkBuddy / DSH / Claude Code 直改本地文件', icon: Terminal },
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
                  <span className="text-xs font-medium text-[var(--ink-primary)]">助手显示名称</span>
                  <input
                    value={assistantName}
                    onChange={(e) => setAssistantName(e.target.value)}
                    placeholder="AI 导师"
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
                          <span>添加云端 API 密钥</span>
                          <span className="rounded-full bg-[var(--ink-primary)] px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--surface-solid)]">
                            推荐
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
                          方便稳定 · 技术要求低 · 无需配置本地环境，笔记与侧栏均支持流式生成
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
                          <span>本地 AI（Ollama）</span>
                          <span className="rounded-full border border-[var(--border-subtle)] px-1.5 py-[1px] text-[9.5px] text-[var(--ink-muted)]">
                            可选
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
                          免 Key 纯离线运行，需提前在本机安装 Ollama 并拉取模型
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
                          {p.name}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-[var(--ink-primary)]">API Base URL</span>
                        <input
                          value={apiBaseUrl}
                          onChange={(e) => setApiBaseUrl(e.target.value)}
                          placeholder="https://api.deepseek.com/v1"
                          className="soft-pill-inset h-9 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-[var(--ink-primary)]">模型名称 (Model)</span>
                        <input
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                          placeholder="deepseek-chat"
                          className="soft-pill-inset h-9 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--ink-primary)]">
                        API Key（使用系统安全存储 safeStorage 加密存本地，绝不上传或写入备份）
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          value={apiKey}
                          onChange={(e) => {
                            setApiKey(e.target.value);
                            setAiTestResult(null);
                          }}
                          placeholder="sk-...（Ollama 本地模型可留空）"
                          className="soft-pill-inset h-9 min-w-0 flex-1 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                        />
                        <button
                          type="button"
                          disabled={testingAi}
                          onClick={() => void handleTestAiConnection()}
                          className="cta-secondary pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-xs disabled:opacity-50"
                        >
                          <span>{testingAi ? '测试中…' : '测试连接'}</span>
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

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--ink-primary)]">系统提示词 / 人设</span>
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
                      {WEBVIEW_AI_PRESETS.map((p) => (
                        <button
                          key={p.url}
                          type="button"
                          onClick={() => setWebviewUrl(p.url)}
                          className="pressable soft-pill-inset h-7.5 cursor-pointer rounded-full px-3 text-[11.5px]"
                          title={p.desc}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[var(--ink-primary)]">内嵌 AI 网址 / 本地端口</span>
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
                      label="启动时后台预加载网页 AI 栏"
                      desc="开启后软件启动即在后台加载网页，点击侧栏时零延迟展开"
                    />
                  </div>
                )}

                {aiMode === 'agent' && (
                  <div className="soft-pill-inset space-y-2.5 rounded-[14px] p-4 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    <p>
                      <strong className="font-semibold text-[var(--ink-primary)]">WorkBuddy（腾讯版小龙虾）& 本地 Agent 接入方式：</strong>
                      导入项目内置技能文件{' '}
                      <code className="font-mono text-[var(--ink-primary)]">skills/study-studio-assistant/SKILL.md</code>
                      ，或直接让 WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor 读写{' '}
                      <code className="font-mono text-[var(--ink-primary)]">data/schedule.json</code> 与{' '}
                      <code className="font-mono text-[var(--ink-primary)]">data/custom-tabs.json</code>
                      ，界面自动热刷新。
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
                      <span>复制「让 AI 自主开发专属新窗口」指令</span>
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
                    <span>保存 AI 配置</span>
                  </button>
                  {aiSavedBanner && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--tone-sage)]">
                      <CheckCircle2 className="h-4 w-4" />
                      已保存并生效
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
