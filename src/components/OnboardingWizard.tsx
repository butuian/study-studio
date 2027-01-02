/**
 * ============================================================================
 * [PART P16 · Large-Format Dot-Paginated Interactive Onboarding]
 * File: src/components/OnboardingWizard.tsx
 * ----------------------------------------------------------------------------
 * 职责：极简、大画幅、手机主屏式圆点分页（● ○ ○ ○ ○ ○）的新手引导：
 *   1. 优先接入 AI API（配官方 ? 获取链接与一键连通测试，也可改用网页 AI 或跳过）；
 *   2. 纯动画实操演示①：课程排期 + 统一本地/B 站放映室；
 *   3. 纯动画实操演示②：全宽块级笔记 + 双链 + FSRS 刷卡；
 *   4. 纯动画实操演示③：AI 伴学记忆 + 可编程小工具工坊；
 *   5. 极简功能微调：主题、笔记铺满宽度、AI 记忆与 Toggle 自动同步；
 *   6. 一句话让 AI 定制你的工作台（未接 AI 时平滑回落默认通用工作台 + 快捷开局）。
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  FolderOpen,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Moon,
  NotebookPen,
  Play,
  Settings,
  Sparkles,
  Sun,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AiProviderPreset,
  AppLanguage,
  StudioConfig,
  StudioConfigPatch,
  StudySceneId,
  ThemeMode,
} from '../types/studio';
import { AI_PROVIDER_PRESETS, streamOpenAiCompatibleChat } from '../lib/aiProviders';
import {
  buildAiWorkspaceCustomizationSystemPrompt,
  extractWorkspaceActionPlan,
  summarizeWorkspaceAction,
  type WorkspaceActionPlan,
} from '../lib/aiWorkspaceActions';
import { canUseInlineApi, formatNotionAiError } from '../lib/notionAi';
import { POPOVER_ENTER } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { API_KEY_GUIDE_LINKS, InfoHint } from './common/InfoHint';
import { OnboardingDemoStage } from './onboarding/OnboardingDemoStage';

export interface OnboardingWizardProps {
  config: StudioConfig;
  /** @deprecated 通用工作台已替代固定场景，保留兼容 */
  onSelectScene?: (scene: StudySceneId) => Promise<void>;
  onUpdateConfig?: (patch: StudioConfigPatch, regenerateSchedule?: boolean) => Promise<void>;
  onSetPluginEnabled?: (pluginId: string, enabled: boolean) => Promise<void> | void;
  onApplyWorkspaceActions?: (plan: WorkspaceActionPlan) => Promise<string[]>;
  onStartBiliImport: (initialUrl?: string) => void;
  onStartLocalImport: () => Promise<void>;
  onLoadSample: () => Promise<void>;
  onSkip: () => Promise<void>;
  onOpenSettings?: () => void;
  onChangeLanguage?: (lang: AppLanguage) => Promise<void> | void;
}

const TOTAL_STEPS = 6;

const QUICK_PROVIDER_IDS: AiProviderPreset[] = [
  'deepseek',
  'qwen',
  'kimi',
  'doubao',
  'zhipu',
  'openai',
  'ollama',
];

const PROVIDER_SHORT_EN: Record<string, string> = {
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  kimi: 'Kimi',
  doubao: 'Doubao',
  zhipu: 'Zhipu GLM',
  openai: 'OpenAI',
  ollama: 'Ollama (Local)',
};

const CUSTOMIZE_INSPIRATIONS_ZH = [
  '我在备考研究生，把侧栏改成更贴合冲刺的名称，加一个剑桥词典网页工具和一页复盘模板笔记',
  '我在自学 CS 与算法，帮我把侧栏改名，添加 GitHub 常驻网页和一页算法刷题笔记模板',
  '我在练英语听力和阅读，把侧栏改名并添加 DeepL 网页工具，再帮我记一条口语写作纠错偏好',
];

const CUSTOMIZE_INSPIRATIONS_EN = [
  'I am preparing for grad exams: tailor sidebar labels, add a dictionary web tool, and create a review template note.',
  'I am learning CS & algorithms: rename sidebar tabs, pin GitHub web tool, and create an algorithm tracker note.',
  'I am learning a language: adapt sidebar labels, pin DeepL web tool, and save a writing feedback preference in memory.',
];

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  return String(error);
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  config,
  onUpdateConfig,
  onSetPluginEnabled,
  onApplyWorkspaceActions,
  onStartBiliImport,
  onStartLocalImport,
  onLoadSample,
  onSkip,
  onOpenSettings,
  onChangeLanguage,
}) => {
  const { isEn, lang, t } = useI18n();
  const [stepIdx, setStepIdx] = useState(0); // 0..5
  const [pendingAction, setPendingAction] = useState<'local' | 'sample' | 'skip' | null>(null);
  const [biliUrl, setBiliUrl] = useState('');

  // Step 1: AI API Setup
  const [providerId, setProviderId] = useState<AiProviderPreset>(
    QUICK_PROVIDER_IDS.includes(config.ai.providerPreset) ? config.ai.providerPreset : 'deepseek',
  );
  const [apiKeyDraft, setApiKeyDraft] = useState(config.ai.apiKey || '');
  const [modelDraft, setModelDraft] = useState(config.ai.model || '');
  const [testingApi, setTestingApi] = useState(false);
  const [apiVerified, setApiVerified] = useState<boolean>(
    () => canUseInlineApi(config.ai, lang).ready,
  );
  const [apiTestMessage, setApiTestMessage] = useState('');

  // Step 6: AI Workspace Customizer
  const [customBrief, setCustomBrief] = useState('');
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [generatedPlan, setGeneratedPlan] = useState<WorkspaceActionPlan | null>(null);
  const [applyingPlan, setApplyingPlan] = useState(false);

  const selectedPreset = useMemo(
    () => AI_PROVIDER_PRESETS.find((p) => p.id === providerId) ?? AI_PROVIDER_PRESETS[0],
    [providerId],
  );

  const effectiveAiReady = useMemo(
    () => apiVerified || canUseInlineApi(config.ai, lang).ready,
    [apiVerified, config.ai, lang],
  );

  // Sync preset default model when switching provider in Step 1
  const handlePickProvider = (id: AiProviderPreset) => {
    setProviderId(id);
    const meta = AI_PROVIDER_PRESETS.find((p) => p.id === id);
    if (meta) {
      setModelDraft(meta.defaultModel);
    }
    setApiTestMessage('');
  };

  // Keyboard navigation (Left / Right arrows when not inside text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      if (e.key === 'ArrowRight') {
        setStepIdx((cur) => Math.min(TOTAL_STEPS - 1, cur + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((cur) => Math.max(0, cur - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSaveAndTestAi = async () => {
    if (!onUpdateConfig) return;
    const trimmedKey = apiKeyDraft.trim();
    const resolvedModel = modelDraft.trim() || selectedPreset.defaultModel;
    if (selectedPreset.requiresKey && !trimmedKey) {
      toast.error(t('请先粘贴 API Key，或点右侧「改用免 Key 网页 AI」', 'Paste an API key first, or use free Web AI.'));
      return;
    }

    setTestingApi(true);
    setApiTestMessage('');
    try {
      const nextAi = {
        ...config.ai,
        mode: 'api' as const,
        providerPreset: selectedPreset.id,
        apiBaseUrl: selectedPreset.apiBaseUrl,
        apiKey: trimmedKey,
        model: resolvedModel,
      };
      await onUpdateConfig(
        {
          ai: {
            mode: 'api',
            providerPreset: selectedPreset.id,
            apiBaseUrl: selectedPreset.apiBaseUrl,
            apiKey: trimmedKey,
            model: resolvedModel,
          },
        },
        false,
      );

      const ping = await streamOpenAiCompatibleChat({
        ai: nextAi,
        messages: [
          {
            id: 'ping',
            role: 'user',
            content: 'Reply with OK only.',
            createdAt: new Date().toISOString(),
          },
        ],
        onDelta: () => {},
      });

      if (ping.trim()) {
        setApiVerified(true);
        setApiTestMessage(
          t('连接成功！API 密钥已本机加密保存。', 'Connected! Key saved with local encryption.'),
        );
        toast.success(t('AI API 已接通', 'AI API connected'));
      }
    } catch (err) {
      setApiVerified(false);
      const msg = formatNotionAiError(err, config.ai, lang);
      setApiTestMessage(msg);
      toast.error(msg);
    } finally {
      setTestingApi(false);
    }
  };

  const handleUseFreeWebAi = async () => {
    if (!onUpdateConfig) {
      setStepIdx(1);
      return;
    }
    await onUpdateConfig(
      {
        ai: {
          mode: 'webview',
          assistantName: isEn ? 'Doubao Web' : '豆包网页版',
          webviewUrl: 'https://www.doubao.com/chat/',
          preloadWebview: true,
        },
      },
      false,
    );
    toast.success(t('已切换为免 Key 网页版 AI', 'Switched to free Web AI'));
    setStepIdx(1);
  };

  const handleGenerateCustomWorkspace = async () => {
    const prompt = customBrief.trim();
    if (!prompt) {
      toast.error(t('先用一句话说说你在学什么、想要什么工具吧', 'Describe what you are studying first'));
      return;
    }
    setGeneratingPlan(true);
    setGeneratedPlan(null);
    try {
      const systemPrompt = buildAiWorkspaceCustomizationSystemPrompt(lang, config);
      const reply = await streamOpenAiCompatibleChat({
        ai: config.ai,
        extraSystemPrompt: systemPrompt,
        messages: [
          {
            id: `onb_custom_${Date.now()}`,
            role: 'user',
            content: prompt,
            createdAt: new Date().toISOString(),
          },
        ],
        onDelta: () => {},
      });
      const plan = extractWorkspaceActionPlan(reply);
      if (!plan) {
        toast.error(
          t(
            'AI 未返回标准方案格式，可以换种说法再试一次，或直接进入默认工作台。',
            'AI did not return a valid action plan. Try rephrasing or enter the default workbench.',
          ),
        );
      } else {
        setGeneratedPlan(plan);
      }
    } catch (err) {
      toast.error(formatNotionAiError(err, config.ai, lang));
    } finally {
      setGeneratingPlan(false);
    }
  };

  const handleApplyAndEnter = async () => {
    if (!generatedPlan || !onApplyWorkspaceActions) return;
    setApplyingPlan(true);
    try {
      await onApplyWorkspaceActions(generatedPlan);
      await onSkip();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setApplyingPlan(false);
    }
  };

  const runAction = async (kind: 'local' | 'sample' | 'skip', fn: () => Promise<void>) => {
    if (pendingAction) return;
    setPendingAction(kind);
    try {
      await fn();
    } catch (err) {
      toast.error(errorText(err));
      setPendingAction(null);
    }
  };

  const noteWidth = config.studyPrefs?.noteDefaultWidth ?? 'full';
  const aiMemoryOn = config.plugins?.enabledPlugins?.['ai-memory'] !== false;
  const toggleSyncFsrs = config.studyPrefs?.toggleAutoSyncFsrs !== false;

  const stepTitles = [
    {
      badge: t('01 · 优先接入 AI', '01 · Connect AI First'),
      title: t('接入你的 AI，开启伴学与可编程工作台', 'Connect your AI companion first'),
      caption: t(
        '密钥仅在本机加密保存；也可先用免 Key 网页版或跳过，随时在设置修改',
        'Keys stay encrypted locally. Or use free Web AI / skip and configure anytime in Settings.',
      ),
    },
    {
      badge: t('02 · 课程与放映室', '02 · Courses & Cinema'),
      title: t('贴链接自动排期，沉浸放映室专心看课', 'Auto-schedule courses & distraction-free Cinema'),
      caption: t(
        '本地视频与 B 站共享全屏悬浮条、画中画、框选截屏与一键时间戳记笔记',
        'Local & Bilibili share one fullscreen HUD, PiP, region snip, and timestamp notes.',
      ),
    },
    {
      badge: t('03 · 全宽笔记与 FSRS', '03 · Full-Width Notes & FSRS'),
      title: t('铺满画布写双链笔记，折叠块自动进 FSRS 刷卡', 'Full-width linked notes synced to FSRS'),
      caption: t(
        '斜杠菜单、离线 LaTeX、[[双向链接]] 与四档记忆稳定性复盘无缝闭环',
        'Slash blocks, offline KaTeX, [[WikiLinks]], and dynamic FSRS review in one flow.',
      ),
    },
    {
      badge: t('04 · AI 记忆与可编程工坊', '04 · Memory & Programmable Widgets'),
      title: t('记住你的学习画像，用一句话定制工作台工具', 'Local AI memory & programmable sidebar tools'),
      caption: t(
        '问答一键精简沉淀进笔记，还能让 AI 直接定制侧栏与零编译 HTML 学习小工具',
        'Distill Q&A into notes, store local memory, or have AI build custom HTML sidebar widgets.',
      ),
    },
    {
      badge: t('05 · 轻调常用偏好', '05 · Quick Preferences'),
      title: t('按顺手程度拨动几项默认开关', 'Tune a few core defaults'),
      caption: t(
        '其余配色、排期与自定义快捷键都在「总设置 Ctrl+,」里随时开放调节',
        'All palettes, schedules, and custom shortcuts stay accessible anytime in Settings (Ctrl+,).',
      ),
    },
    {
      badge: t('06 · 专属工作台开局', '06 · Launch Your Workbench'),
      title: effectiveAiReady
        ? t('用一句话，让 AI 为你定制侧栏与起始模板', 'Describe your goal — let AI tailor your workbench')
        : t('通用工作台已就绪，选一种方式马上开学', 'Universal workbench ready — jump right in'),
      caption: effectiveAiReady
        ? t(
            '侧边栏名称随时可双击改名；不定制也会直接以清爽的通用工作台进入',
            'You can always double-click any sidebar item to rename it, or start with defaults right away.',
          )
        : t(
            '未接 AI 也没关系，左侧栏支持自由改名与拖动排序，之后接入 AI 随时可编程定制',
            'No AI required to start — rename or drag sidebar items freely, and connect AI anytime.',
          ),
    },
  ];

  const activeHeader = stepTitles[stepIdx];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-md sm:p-6"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="glass-panel flex max-h-[92vh] w-full max-w-[1040px] flex-col overflow-hidden rounded-[26px]"
        style={{ backgroundColor: 'var(--surface-solid)' }}
      >
        {/* Minimal Top Header */}
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4 sm:px-8">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                <Sparkles className="h-3 w-3" />
                <span>{activeHeader.badge}</span>
              </span>
              <span className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                {stepIdx + 1} / {TOTAL_STEPS}
              </span>
            </div>
            <h2 className="mt-1.5 truncate text-[20px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)] sm:text-[22px]">
              {activeHeader.title}
            </h2>
            <p className="mt-0.5 truncate text-[12.5px] text-[var(--ink-muted)]">
              {activeHeader.caption}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {onChangeLanguage && (
              <div className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => void onChangeLanguage('zh-CN')}
                  className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                    !isEn
                      ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-2xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  中
                </button>
                <button
                  type="button"
                  onClick={() => void onChangeLanguage('en')}
                  className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                    isEn
                      ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-2xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  EN
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={pendingAction !== null}
              onClick={() => void runAction('skip', onSkip)}
              className="pressable inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            >
              <span>{t('跳过引导', 'Skip')}</span>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Main Enlarged Stage Body */}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8 sm:py-6">
          <AnimatePresence mode="wait" initial={false}>
            {/* STEP 1: Connect AI API First */}
            {stepIdx === 0 && (
              <motion.div
                key="step-ai"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="mx-auto grid max-w-[880px] grid-cols-1 gap-5 md:grid-cols-12"
              >
                <div className="space-y-4 rounded-[20px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-5 md:col-span-8">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                      <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" />
                      <span>{t('选择模型服务商并填入 API Key', 'Pick a provider & paste your API Key')}</span>
                    </span>
                    <InfoHint
                      title={t('各平台 API Key 获取入口', 'Where to get an API Key')}
                      text={t(
                        '点击下方任一官方控制台即可创建密钥，仅保存在你本机安全存储中，不会上传任何第三方服务器。',
                        'Click any official console below to create a key. It is encrypted locally on your machine.',
                      )}
                      links={API_KEY_GUIDE_LINKS}
                    />
                  </div>

                  {/* Provider Pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_PROVIDER_IDS.map((pid) => {
                      const meta = AI_PROVIDER_PRESETS.find((p) => p.id === pid);
                      if (!meta) return null;
                      const active = providerId === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => handlePickProvider(pid)}
                          className={`pressable h-8 cursor-pointer rounded-full px-3 text-[12px] font-medium transition-all ${
                            active
                              ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] shadow-xs'
                              : 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {isEn ? PROVIDER_SHORT_EN[pid] ?? meta.name : meta.name}
                        </button>
                      );
                    })}
                  </div>

                  {/* Key + Model Inputs */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-[11.5px] text-[var(--ink-muted)]">
                        {selectedPreset.requiresKey
                          ? 'API Key'
                          : t('API Key（Ollama 本地无需密钥）', 'API Key (Optional for local Ollama)')}
                      </span>
                      <input
                        type="password"
                        value={apiKeyDraft}
                        onChange={(e) => setApiKeyDraft(e.target.value)}
                        placeholder={
                          selectedPreset.requiresKey
                            ? 'sk-...'
                            : t('本地免密钥，直接测试即可', 'No key required locally')
                        }
                        className="selectable h-10 w-full rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 font-mono text-[12.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11.5px] text-[var(--ink-muted)]">
                        {t('模型名称', 'Model')}
                      </span>
                      <input
                        type="text"
                        value={modelDraft || selectedPreset.defaultModel}
                        onChange={(e) => setModelDraft(e.target.value)}
                        className="selectable h-10 w-full rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 font-mono text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--accent-primary)]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11.5px] text-[var(--ink-muted)]">
                      {apiTestMessage || (
                        apiVerified
                          ? t('当前已接通原生 AI API，可直接体验全部智能功能。', 'AI API is ready.')
                          : t('接通后解锁：AI 定制工作台、笔记原地续写、问答一键提炼与软件答疑。', 'Unlocks AI workspace builder, inline writing, note distillation & app help.')
                      )}
                    </span>

                    <button
                      type="button"
                      disabled={testingApi}
                      onClick={() => void handleSaveAndTestAi()}
                      className="cta-pill pressable inline-flex h-9.5 cursor-pointer items-center gap-1.5 px-4 text-[12.5px] font-medium disabled:opacity-50"
                    >
                      {testingApi ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : apiVerified ? (
                        <CheckCircle2 className="h-4 w-4 text-[var(--tone-sage)]" />
                      ) : (
                        <Bot className="h-4 w-4" />
                      )}
                      <span>
                        {testingApi
                          ? t('正在测试连通…', 'Testing…')
                          : t('保存并测试连接', 'Save & Test')}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Right Compact Alternative: Zero-Key Web AI */}
                <div className="flex flex-col justify-between gap-4 rounded-[20px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 p-5 md:col-span-4">
                  <div className="space-y-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
                      <Globe className="h-4.5 w-4.5" />
                    </div>
                    <h3 className="text-[14px] font-semibold text-[var(--ink-primary)]">
                      {t('手头暂时没有 API Key？', 'No API key right now?')}
                    </h3>
                    <p className="text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                      {t(
                        '可以直接用内嵌免 Key 网页版 AI（豆包 / DeepSeek / Kimi），一样支持框选截题与学习问答。',
                        'Use embedded free Web AI (Doubao / DeepSeek / Kimi) with zero setup.',
                      )}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => void handleUseFreeWebAi()}
                      className="pressable flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[12px] font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>{t('改用免 Key 网页版 AI', 'Use Free Web AI')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStepIdx(1)}
                      className="flex h-8 w-full cursor-pointer items-center justify-center text-[11.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      {t('先跳过这一步 →', 'Skip for now →')}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STEP 2: Pure Interactive Animation — Courses & Unified Cinema */}
            {stepIdx === 1 && (
              <motion.div
                key="step-demo-courses"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="mx-auto max-w-[900px]"
              >
                <OnboardingDemoStage moduleId="courses" large />
              </motion.div>
            )}

            {/* STEP 3: Pure Interactive Animation — Full-Width Notes & FSRS */}
            {stepIdx === 2 && (
              <motion.div
                key="step-demo-notes"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="mx-auto max-w-[900px]"
              >
                <OnboardingDemoStage moduleId="notes" large />
              </motion.div>
            )}

            {/* STEP 4: Pure Interactive Animation — AI Memory & Programmable Plugins */}
            {stepIdx === 3 && (
              <motion.div
                key="step-demo-ai"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="mx-auto grid max-w-[940px] grid-cols-1 gap-4 md:grid-cols-2"
              >
                <OnboardingDemoStage moduleId="ai" />
                <OnboardingDemoStage moduleId="plugins" />
              </motion.div>
            )}

            {/* STEP 5: Quick Visual Feature Settings */}
            {stepIdx === 4 && (
              <motion.div
                key="step-prefs"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="mx-auto grid max-w-[880px] grid-cols-1 gap-4 md:grid-cols-3"
              >
                {/* Card 1: Theme */}
                <div className="flex flex-col justify-between gap-4 rounded-[20px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-5">
                  <div className="space-y-1">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
                      {config.theme === 'paper' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    </span>
                    <h3 className="pt-1 text-[14px] font-semibold text-[var(--ink-primary)]">
                      {t('外观主题', 'Theme Mode')}
                    </h3>
                    <p className="text-[11.5px] text-[var(--ink-muted)]">
                      {t('纸感浅色或墨感深色，点击实时生效', 'Paper light or Ink dark, live preview')}
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'ink', label: t('墨深', 'Ink') },
                        { id: 'paper', label: t('纸浅', 'Paper') },
                        { id: 'auto', label: t('自动', 'Auto') },
                      ] as Array<{ id: ThemeMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void onUpdateConfig?.({ theme: opt.id }, false)}
                        className={`pressable h-9 cursor-pointer rounded-[10px] text-[12px] font-medium transition-colors ${
                          config.theme === opt.id
                            ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)]'
                            : 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Card 2: Note Default Width */}
                <div className="flex flex-col justify-between gap-4 rounded-[20px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-5">
                  <div className="space-y-1">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
                      <NotebookPen className="h-4 w-4" />
                    </span>
                    <h3 className="pt-1 text-[14px] font-semibold text-[var(--ink-primary)]">
                      {t('笔记默认宽度', 'Default Note Width')}
                    </h3>
                    <p className="text-[11.5px] text-[var(--ink-muted)]">
                      {t('默认铺满画布，宽屏写公式与对照最舒展', 'Full canvas by default for spacious writing')}
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'full', label: t('铺满', 'Full') },
                        { id: 'wide', label: t('宽幅', 'Wide') },
                        { id: 'standard', label: t('标准', 'Std') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          void onUpdateConfig?.({ studyPrefs: { noteDefaultWidth: opt.id } }, false)
                        }
                        className={`pressable h-9 cursor-pointer rounded-[10px] text-[12px] font-medium transition-colors ${
                          noteWidth === opt.id
                            ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)]'
                            : 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Card 3: AI Memory & FSRS Auto-Sync */}
                <div className="flex flex-col justify-between gap-3 rounded-[20px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-5">
                  <div className="space-y-1">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
                      <Brain className="h-4 w-4" />
                    </span>
                    <h3 className="pt-1 text-[14px] font-semibold text-[var(--ink-primary)]">
                      {t('智能联动开关', 'Smart Toggles')}
                    </h3>
                  </div>

                  <div className="space-y-2.5">
                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[12px]">
                      <span className="flex items-center gap-1.5 text-[var(--ink-primary)]">
                        <Brain className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        <span>{t('AI 伴学记忆', 'AI Study Memory')}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiMemoryOn}
                        onChange={(e) => {
                          if (onSetPluginEnabled) void onSetPluginEnabled('ai-memory', e.target.checked);
                          else {
                            void onUpdateConfig?.(
                              { plugins: { enabledPlugins: { 'ai-memory': e.target.checked } } },
                              false,
                            );
                          }
                        }}
                        className="h-4 w-4 cursor-pointer accent-[var(--accent-primary)]"
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[12px]">
                      <span className="flex items-center gap-1.5 text-[var(--ink-primary)]">
                        <Layers className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        <span>{t('折叠块同步 FSRS', 'Toggle → FSRS')}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={toggleSyncFsrs}
                        onChange={(e) =>
                          void onUpdateConfig?.(
                            { studyPrefs: { toggleAutoSyncFsrs: e.target.checked } },
                            false,
                          )
                        }
                        className="h-4 w-4 cursor-pointer accent-[var(--accent-primary)]"
                      />
                    </label>
                  </div>

                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      <Settings className="h-3 w-3" />
                      <span>{t('更多快捷键与细项在总设置 (Ctrl+,)', 'More options & shortcuts in Settings')}</span>
                    </button>
                  )}
                </div>
              </motion.div>
            )}

            {/* STEP 6: AI Workspace Customizer + Universal Quick Start */}
            {stepIdx === 5 && (
              <motion.div
                key="step-launch"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="mx-auto max-w-[900px] space-y-4"
              >
                {/* Top: AI 1-Sentence Workspace Customizer (when AI API ready) */}
                {effectiveAiReady && onApplyWorkspaceActions ? (
                  <div className="rounded-[20px] border border-[var(--accent-primary)]/35 bg-[var(--surface-base)] p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                        <Wand2 className="h-4 w-4 text-[var(--accent-primary)]" />
                        <span>{t('一句话让 AI 定制你的工作台（可选）', 'Tailor your workbench with AI (Optional)')}</span>
                      </span>
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-primary)]">
                        {t('可自动改侧栏 / 加工具 / 建笔记 / 写记忆', 'Sidebar · Tools · Notes · Memory')}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(isEn ? CUSTOMIZE_INSPIRATIONS_EN : CUSTOMIZE_INSPIRATIONS_ZH).map((sample, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setCustomBrief(sample)}
                          className="pressable max-w-full cursor-pointer truncate rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        >
                          {sample.slice(0, isEn ? 42 : 24)}…
                        </button>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={customBrief}
                        onChange={(e) => setCustomBrief(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter' && customBrief.trim() && !generatingPlan) {
                            void handleGenerateCustomWorkspace();
                          }
                        }}
                        placeholder={t(
                          '例如：我在备考 431 金融，把侧栏改成更顺手的名字，加一个词典工具和复盘模板笔记…',
                          'e.g., Studying CS61B — tailor sidebar labels, pin GitHub, create a starter review note…',
                        )}
                        className="selectable h-10 flex-1 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 text-[12.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--accent-primary)]"
                      />
                      <button
                        type="button"
                        disabled={generatingPlan || !customBrief.trim()}
                        onClick={() => void handleGenerateCustomWorkspace()}
                        className="cta-pill pressable inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-4 text-[12.5px] font-medium disabled:opacity-45"
                      >
                        {generatingPlan ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Wand2 className="h-4 w-4" />
                        )}
                        <span>{generatingPlan ? t('正在定制…', 'Building…') : t('生成定制方案', 'Generate Plan')}</span>
                      </button>
                    </div>

                    {generatedPlan && (
                      <div className="mt-3 rounded-[14px] border border-[var(--accent-primary)]/35 bg-[var(--surface-solid)] p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                            {generatedPlan.summary || t('已生成定制方案', 'Customization plan ready')}
                          </span>
                          <button
                            type="button"
                            disabled={applyingPlan}
                            onClick={() => void handleApplyAndEnter()}
                            className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3.5 text-[12px] font-medium disabled:opacity-50"
                          >
                            {applyingPlan ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            <span>{t('应用并进入工作台', 'Apply & Enter')}</span>
                          </button>
                        </div>
                        <ul className="mt-2 grid grid-cols-1 gap-1 text-[11.5px] text-[var(--ink-secondary)] sm:grid-cols-2">
                          {generatedPlan.actions.map((act, i) => (
                            <li key={i} className="flex items-center gap-1.5">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" />
                              <span className="truncate">{summarizeWorkspaceAction(act, lang)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 px-5 py-3.5 text-[12px]">
                    <span className="text-[var(--ink-secondary)]">
                      {t(
                        '通用工作台已配置完毕。现在未接 AI API，你可随时双击左侧栏改名，或回到第 1 步接通 AI 让它帮你编程定制。',
                        'Universal workbench is ready. Double-click any sidebar label to rename, or connect AI in Step 1 anytime.',
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setStepIdx(0)}
                      className="pressable shrink-0 cursor-pointer rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1 text-[11.5px] font-medium text-[var(--ink-primary)]"
                    >
                      {t('去第 1 步接 AI', 'Connect AI')}
                    </button>
                  </div>
                )}

                {/* Bottom: 3 Universal Quick-Start Cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {/* Bilibili URL */}
                  <div className="flex flex-col justify-between gap-3 rounded-[18px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-4">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        <Link2 className="h-4 w-4 text-[#FB7299]" />
                        <span>{t('导入 B 站课程', 'Import Bilibili Course')}</span>
                      </span>
                      <input
                        type="text"
                        value={biliUrl}
                        onChange={(e) => setBiliUrl(e.target.value)}
                        placeholder="https://www.bilibili.com/video/BV..."
                        className="selectable mt-1 h-8.5 w-full rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onStartBiliImport(biliUrl.trim())}
                      className="pressable flex h-8.5 w-full cursor-pointer items-center justify-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[12px] font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                    >
                      {t('解析并开始排期', 'Parse & Schedule')}
                    </button>
                  </div>

                  {/* Local Folder */}
                  <div className="flex flex-col justify-between gap-3 rounded-[18px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-4">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        <FolderOpen className="h-4 w-4 text-[var(--accent-primary)]" />
                        <span>{t('导入本地资料夹', 'Local Course Folder')}</span>
                      </span>
                      <p className="text-[11.5px] text-[var(--ink-muted)]">
                        {t('自动扫描 MP4/MKV 视频与 PDF 讲义并排期', 'Auto-scan local videos & PDFs')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      onClick={() => void runAction('local', onStartLocalImport)}
                      className="pressable flex h-8.5 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[12px] font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                    >
                      {pendingAction === 'local' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{t('选择文件夹', 'Choose Folder')}</span>
                    </button>
                  </div>

                  {/* 7-Day Sample */}
                  <div className="flex flex-col justify-between gap-3 rounded-[18px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-4">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        <Play className="h-4 w-4 text-[var(--tone-sage)]" />
                        <span>{t('体验 7 天 B 站示例课', 'Try 7-Day Demo Course')}</span>
                      </span>
                      <p className="text-[11.5px] text-[var(--ink-muted)]">
                        {t('零素材直接体验完整排期、看课与复盘闭环', 'Explore the full flow immediately')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      onClick={() => void runAction('sample', onLoadSample)}
                      className="pressable flex h-8.5 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[12px] font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                    >
                      {pendingAction === 'sample' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{t('载入示例体验', 'Load Demo')}</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Phone Home-Screen Style Bottom Dot Pagination Bar */}
        <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-[var(--border-subtle)] px-6 py-4 sm:px-8">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="pressable inline-flex h-9 min-w-[96px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-4 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t('上一步', 'Back')}</span>
          </button>

          {/* Phone Home-Screen Dot Pagination */}
          <div className="flex items-center gap-2" role="tablist" aria-label={t('引导步骤', 'Onboarding steps')}>
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => {
              const active = idx === stepIdx;
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={stepTitles[idx].badge}
                  title={stepTitles[idx].badge}
                  onClick={() => setStepIdx(idx)}
                  className={`h-2.5 cursor-pointer rounded-full transition-all duration-200 ${
                    active
                      ? 'w-7 bg-[var(--accent-primary)]'
                      : 'w-2.5 bg-[var(--border-strong)] hover:bg-[var(--ink-muted)]'
                  }`}
                />
              );
            })}
          </div>

          {stepIdx < TOTAL_STEPS - 1 ? (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(TOTAL_STEPS - 1, i + 1))}
              className="cta-pill pressable inline-flex h-9 min-w-[104px] cursor-pointer items-center justify-center gap-1.5 px-5 text-[12.5px] font-medium"
            >
              <span>{t('下一步', 'Next')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={pendingAction !== null}
              onClick={() => void runAction('skip', onSkip)}
              className="cta-pill pressable inline-flex h-9 min-w-[120px] cursor-pointer items-center justify-center gap-1.5 px-5 text-[12.5px] font-medium"
            >
              {pendingAction === 'skip' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>{t('进入工作台', 'Enter Studio')}</span>
            </button>
          )}
        </footer>
      </motion.div>
    </motion.div>
  );
};
