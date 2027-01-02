/**
 * ============================================================================
 * [PART P16 · Modular First-Run Guided Tour & Quick Start]
 * File: src/components/OnboardingWizard.tsx
 * ----------------------------------------------------------------------------
 * 职责：首次打开 Study Studio 时的两步轻盈引导（也可在总设置里随时重看）：
 *   - Step 1：分 5 大模块把产品全貌讲清楚（课程与放映室 / 笔记与复盘 / AI 助手 /
 *             插件与工坊 / 外观与氛围），明确告知细项配置均归于「总设置」随时自调；
 *   - Step 2：选场景 + 三选一立即开始（导入 B 站课程 / 本地资料夹 / 7 天 B 站示例课），
 *             全程无强迫表单，随时可一步跳过进入工作台。
 * ============================================================================
 */

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  FolderOpen,
  Link2,
  Loader2,
  NotebookPen,
  Palette,
  Play,
  Puzzle,
  Settings,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AppLanguage, StudioConfig, StudySceneId } from '../types/studio';
import { getSceneList } from '../lib/scenes';
import { POPOVER_ENTER } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { OnboardingDemoStage } from './onboarding/OnboardingDemoStage';

export interface OnboardingWizardProps {
  /** 当前 Studio 配置（读取 scene 作为初始选中项） */
  config: StudioConfig;
  /** 点选场景胶囊后立即持久化切换 */
  onSelectScene: (scene: StudySceneId) => Promise<void>;
  /** 带着（可选的）B 站链接呼出统一导入弹窗 */
  onStartBiliImport: (initialUrl?: string) => void;
  /** 选择本地课程文件夹并扫描排期 */
  onStartLocalImport: () => Promise<void>;
  /** 载入自带 7 天 B 站示例计划 */
  onLoadSample: () => Promise<void>;
  /** 跳过，直接进入工作台 */
  onSkip: () => Promise<void>;
  /** 直接跳去总设置细调参数（可选） */
  onOpenSettings?: () => void;
  /** 切换界面语言（可选；由宿主写回 config.language） */
  onChangeLanguage?: (lang: AppLanguage) => Promise<void> | void;
}

type PendingAction = 'local' | 'sample' | 'skip' | null;
type TourModuleId = 'courses' | 'notes' | 'ai' | 'plugins' | 'appearance';

interface TourModuleSpec {
  id: TourModuleId;
  icon: React.ComponentType<{ className?: string }>;
  shortZh: string;
  shortEn: string;
  titleZh: string;
  titleEn: string;
  leadZh: string;
  leadEn: string;
  pointsZh: string[];
  pointsEn: string[];
  hintZh: string;
  hintEn: string;
}

const TOUR_MODULES: TourModuleSpec[] = [
  {
    id: 'courses',
    icon: Tv,
    shortZh: '课程与放映室',
    shortEn: 'Courses & Cinema',
    titleZh: '课程排期 + 本地 / B 站统一放映室',
    titleEn: 'Schedules + Unified Local & Bilibili Cinema',
    leadZh: '把网课计划、B 站看课和本地视频收进同一套防分心剧场，看课不再被推荐流打断。',
    leadEn: 'Plan your study timeline and watch Bilibili or local lectures inside one distraction-free theater.',
    pointsZh: [
      '贴一个 B 站多 P / 合集链接或选本地文件夹，自动按每日学习时长拆成每日任务',
      '本地视频与 B 站共享同一套全屏交互：全屏悬浮条、画中画小窗切页不中断、一次 Esc 退全屏',
      '看课时随时 Ctrl+Shift+S 框选视频画面（可一键框住纯视频），Alt+N 滑出「随看随记」',
    ],
    pointsEn: [
      'Paste a Bilibili series URL or pick a local folder to auto-split lessons into daily blocks',
      'Unified fullscreen controls across local & Bilibili: top hover HUD, persistent PiP, 1-press Esc exit',
      'Press Ctrl+Shift+S to snip video regions or Alt+N for the floating Quick Notes drawer anytime',
    ],
    hintZh: '排期比例、默认倍速与每周缓冲日可在「总设置 → 排期」里按习惯细调。',
    hintEn: 'Fine-tune daily ratios, playback speed, and buffer days anytime in Settings → Schedule.',
  },
  {
    id: 'notes',
    icon: NotebookPen,
    shortZh: '笔记与复盘',
    shortEn: 'Notes & FSRS',
    titleZh: 'Notion 块级笔记 + 双链 + FSRS 间隔复盘',
    titleEn: 'Block Notes + [[Wiki-Links]] + FSRS Review',
    leadZh: '把听课随记、PDF 书签、公式截图沉淀成互相联通的知识库，并自然长出主动回忆闪卡。',
    leadEn: 'Turn lecture notes, PDF bookmarks, math, and screenshots into a connected knowledge graph with spaced repetition.',
    pointsZh: [
      '支持 14 种知识块：输入 / 唤起命令，输入 [[ 关联双链页面，Ctrl+V 直接粘贴截图，内置离线 LaTeX 公式',
      '顶栏随时切换标准 / 宽幅 / 铺满与 90%–120% 字号缩放，左侧目录支持拖拽调宽',
      '折叠块（Toggle）可同步进 FSRS 动态间隔复盘库，修改内容自动更新，刷卡时一键回跳原笔记或 PDF',
    ],
    pointsEn: [
      '14 block types: type / for commands, [[ for bi-directional links, Ctrl+V for images, plus offline LaTeX',
      'Adjust page width (Standard / Wide / Full) and 90%–120% typography scale right from the toolbar',
      'Toggle blocks sync with the FSRS spaced-repetition deck and link right back to source notes or PDFs',
    ],
    hintZh: '在任意页面按 Ctrl+K 可秒搜全部笔记、闪卡、PDF 与计划任务。',
    hintEn: 'Press Ctrl+K anywhere to jump across notes, flashcards, PDFs, and tasks.',
  },
  {
    id: 'ai',
    icon: Bot,
    shortZh: 'AI 伴学助手',
    shortEn: 'AI Companion',
    titleZh: '免 Key 网页版 + 多模型 API 通用伴学',
    titleEn: 'Zero-Key Web AI + Any OpenAI-Compatible API',
    leadZh: '右侧常驻 AI 伴学抽屉（Ctrl+J），既能截题讲解，也能把好回答一键提炼沉淀回笔记。',
    leadEn: 'Slide out your AI Companion (Ctrl+J) to explain screenshots, draft notes, and distill answers directly into knowledge.',
    pointsZh: [
      '支持零门槛网页版（豆包 / DeepSeek 等后台常驻），也支持 DeepSeek / OpenAI / 本地 Ollama 等 API 直连',
      '在笔记里输入 /ai、按 Ctrl+Shift+A 或划词点「AI 改写」，原地流式续写、润色或生成折叠回忆卡',
      '聊完点「精简入笔记」或「存闪卡」，自动剔除客套话并附上当前 PDF / 视频来源锚点',
    ],
    pointsEn: [
      'Use embedded Web AI with zero setup, or connect DeepSeek, OpenAI, or local Ollama via API',
      'Trigger inline note writing via /ai, Ctrl+Shift+A, or text selection to polish or generate flashcards',
      'One-click "Distill to Note" strips fluff and attaches source PDF/video anchors automatically',
    ],
    hintZh: '模型预设、密钥加密保存、温度与系统提示词均在「总设置 → AI 助手」里自行配置。',
    hintEn: 'Configure models, encrypted API keys, temperature, and system prompts in Settings → AI.',
  },
  {
    id: 'plugins',
    icon: Puzzle,
    shortZh: '插件与工坊',
    shortEn: 'Plugins & Workshop',
    titleZh: '按需开关的模块化插件工坊',
    titleEn: 'Modular Extensions on Demand',
    leadZh: '不想用就关掉，想加小工具就自己装——所有扩展都在左下角「工作台工坊」集中管理。',
    leadEn: 'Keep the workspace minimal by toggling only what you need in the Workbench Workshop.',
    pointsZh: [
      '内置「AI 伴学记忆」插件：把你的专业画像、薄弱点与讲解偏好存在本机，提问按相关度轻量注入，随时可关',
      '内置「常驻网页工具」与「自由笔记板」：把词典、AnkiWeb、GitHub 或清单钉在侧栏，后台常驻不重载',
      '支持零编译自定义插件：在 data/plugins/ 放一个单文件 HTML，保存即热加载进侧边栏',
    ],
    pointsEn: [
      'Built-in "AI Study Memory" plugin stores your profile & weak points locally and injects relevant context',
      'Pin persistent web tools (dictionaries, AnkiWeb, GitHub) or checklist boards directly to your sidebar',
      'Build zero-compile personal widgets in data/plugins/ with a single HTML file and live reload',
    ],
    hintZh: '默认保持克制简洁，像「放映室时间戳笔记」等可选功能默认关闭，需要时去工坊一键打开。',
    hintEn: 'Optional tools like timestamp notes stay off by default; enable anything anytime in Workshop.',
  },
  {
    id: 'appearance',
    icon: Palette,
    shortZh: '外观与细节',
    shortEn: 'Appearance & Fine-Tuning',
    titleZh: '纸墨双主题、沉浸氛围光与自由排序',
    titleEn: 'Paper & Ink Themes, Ambient Glow & Custom Layout',
    leadZh: '先用顺手的默认外观直接开始学，所有细粒度参数都收在总设置里，想改随时改。',
    leadEn: 'Start immediately with calm defaults, and personalize every visual detail whenever you like.',
    pointsZh: [
      '支持纸感浅色 / 墨感深色（也可按昼夜自动切换），顶栏一键切主题',
      '左侧边栏每一项（核心栏目、自定义网页、插件）都能直接按住上下拖动重排',
      '色盘、强调色、圆角、紧凑度、氛围光强度与数据备份都放在「总设置（Ctrl+,）」里随时细调',
    ],
    pointsEn: [
      'Switch between calm Paper light and Ink dark themes (or auto day/night) right from the title bar',
      'Drag and reorder any item in the left sidebar to match your personal workflow',
      'Palettes, accent tones, corners, density, ambient glow strength, and backups live in Settings (Ctrl+,)',
    ],
    hintZh: '每个设置区旁边都配有安静的「?」隐藏说明，鼠标悬停或点击即可查看用途，不打扰界面清爽。',
    hintEn: 'Look for subtle "?" hints beside settings and tools for quick explanations without visual clutter.',
  },
];

const SCENE_PILL_ORDER: StudySceneId[] = ['general', 'exam', 'skill', 'language', 'research'];

const CARD_CLASS =
  'flex h-full flex-col gap-3 rounded-[16px] bg-[var(--surface-solid)] p-4 text-left sm:p-4.5';

const CARD_STYLE: React.CSSProperties = {
  boxShadow: 'inset 0 0 0 1px var(--border-subtle), var(--shadow-card)',
};

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  config,
  onSelectScene,
  onStartBiliImport,
  onStartLocalImport,
  onLoadSample,
  onSkip,
  onOpenSettings,
  onChangeLanguage,
}) => {
  const { isEn, lang, t } = useI18n();
  const [step, setStep] = useState<'tour' | 'start'>('tour');
  const [activeModIdx, setActiveModIdx] = useState(0);
  const [scene, setScene] = useState<StudySceneId>(config.scene ?? 'general');
  const [pendingScene, setPendingScene] = useState<StudySceneId | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [biliUrl, setBiliUrl] = useState('');

  const sceneList = getSceneList(lang);
  const sceneMeta = sceneList.find((entry) => entry.id === scene) ?? sceneList[0];
  const scenePills = SCENE_PILL_ORDER.map(
    (id) => sceneList.find((entry) => entry.id === id) ?? sceneList[0],
  );
  const activeMod = TOUR_MODULES[activeModIdx] ?? TOUR_MODULES[0];
  const ActiveModIcon = activeMod.icon;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pendingAction === null) {
        void onSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSkip, pendingAction]);

  const handleSwitchLanguage = (next: AppLanguage) => {
    if (next === lang) return;
    void onChangeLanguage?.(next);
  };

  const handleSelectScene = async (next: StudySceneId) => {
    if (pendingScene !== null || next === scene) return;
    const previous = scene;
    setScene(next);
    setPendingScene(next);
    try {
      await onSelectScene(next);
    } catch (error) {
      setScene(previous);
      toast.error(
        t(`切换学习场景失败：${errorText(error)}`, `Failed to switch scene: ${errorText(error)}`),
      );
    } finally {
      setPendingScene(null);
    }
  };

  const handleBiliSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = biliUrl.trim();
    try {
      onStartBiliImport(url || undefined);
    } catch (error) {
      toast.error(
        t(`打开 B 站导入失败：${errorText(error)}`, `Failed to open Bilibili import: ${errorText(error)}`),
      );
    }
  };

  const runAction = async (kind: Exclude<PendingAction, null>, runner: () => Promise<void>) => {
    if (pendingAction !== null) return;
    setPendingAction(kind);
    try {
      await runner();
    } catch (error) {
      toast.error(t(`操作失败：${errorText(error)}`, `Action failed: ${errorText(error)}`));
    } finally {
      setPendingAction(null);
    }
  };

  const busy = pendingAction !== null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/48 p-3.5 backdrop-blur-md sm:p-6"
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={POPOVER_ENTER}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        className="surface-float flex max-h-[90vh] w-full max-w-[900px] flex-col overflow-hidden rounded-[22px] border border-[var(--border-subtle)] shadow-2xl"
        style={{ backgroundColor: 'var(--surface-base)' }}
      >
        {/* Top Bar: Brand + Step Pill + Language + Close */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-solid)]/80 px-5 py-3.5 sm:px-7">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h1
                id="onboarding-title"
                className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]"
              >
                {t('欢迎来到 Study Studio', 'Welcome to Study Studio')}
              </h1>
              <p className="text-[11px] text-[var(--ink-muted)]">
                {step === 'tour'
                  ? t('第 1 / 2 步 · 先花 30 秒认识 5 大核心模块，细节留给总设置慢慢调', 'Step 1 / 2 · Meet the 5 core modules — fine-tune details later in Settings')
                  : t('第 2 / 2 步 · 选一个学习场景和起步方式，立刻开始', 'Step 2 / 2 · Pick a scene and choose how to start')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Step Switcher */}
            <div className="soft-pill-inset inline-flex items-center gap-0.5 rounded-full p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setStep('tour')}
                className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                  step === 'tour'
                    ? 'soft-pill-raised text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t('1. 功能导览', '1. Overview')}
              </button>
              <button
                type="button"
                onClick={() => setStep('start')}
                className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                  step === 'start'
                    ? 'soft-pill-raised text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t('2. 立即开始', '2. Get Started')}
              </button>
            </div>

            {onChangeLanguage && (
              <div className="soft-pill-inset inline-flex items-center gap-0.5 rounded-full p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleSwitchLanguage('zh-CN')}
                  className={`cursor-pointer rounded-full px-2 py-1 font-medium ${
                    lang === 'zh-CN'
                      ? 'soft-pill-raised text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  中文
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchLanguage('en')}
                  className={`cursor-pointer rounded-full px-2 py-1 font-medium ${
                    lang === 'en'
                      ? 'soft-pill-raised text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  EN
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction('skip', onSkip)}
              className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('跳过导览进入工作台', 'Skip tour')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
          <AnimatePresence mode="wait">
            {step === 'tour' ? (
              <motion.div
                key="tour"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                {/* 5 Module Tabs */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {TOUR_MODULES.map((mod, idx) => {
                    const Icon = mod.icon;
                    const active = idx === activeModIdx;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => setActiveModIdx(idx)}
                        className={`pressable flex cursor-pointer items-center gap-2 rounded-[13px] border px-3 py-2.5 text-left transition-all ${
                          active
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] shadow-sm'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate text-[12px] font-medium">
                          {isEn ? mod.shortEn : mod.shortZh}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Active Module Showcase Card */}
                <div
                  className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 sm:p-6"
                  style={{ boxShadow: 'var(--shadow-card)' }}
                >
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.06fr_0.94fr] lg:items-stretch">
                    {/* Left: Concise Core Flow */}
                    <div className="flex flex-col justify-between">
                      <div>
                        <div className="flex items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                            <ActiveModIcon className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--ink-muted)]">
                                0{activeModIdx + 1} / 0{TOUR_MODULES.length}
                              </span>
                              <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                                {isEn ? activeMod.titleEn : activeMod.titleZh}
                              </h2>
                            </div>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                              {isEn ? activeMod.leadEn : activeMod.leadZh}
                            </p>
                          </div>
                        </div>

                        <ul className="mt-4 space-y-2">
                          {(isEn ? activeMod.pointsEn : activeMod.pointsZh).map((pt, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 rounded-[10px] bg-[var(--surface-base)]/80 px-3 py-2 text-[12px] leading-relaxed text-[var(--ink-primary)]"
                            >
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-2 text-[11px] text-[var(--ink-muted)]">
                        <span>{isEn ? activeMod.hintEn : activeMod.hintZh}</span>
                        {activeModIdx < TOUR_MODULES.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => setActiveModIdx((i) => Math.min(TOUR_MODULES.length - 1, i + 1))}
                            className="pressable inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--border-subtle)]"
                          >
                            <span>{t('看下一块', 'Next')}</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setStep('start')}
                            className="cta-pill pressable inline-flex shrink-0 cursor-pointer items-center gap-1 px-3 py-1 text-[11px]"
                          >
                            <span>{t('立即起步', 'Get Started')}</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Right: Interactive Miniature Operation Walkthrough */}
                    <OnboardingDemoStage moduleId={activeMod.id} />
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="start"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="space-y-5"
              >
                {/* Scene Selector */}
                <div className="flex flex-col items-start justify-between gap-2.5 rounded-[15px] border border-[var(--border-subtle)] bg-[var(--surface-solid)]/85 px-4 py-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t('你现在主要在学什么？', 'What are you mainly studying?')}
                    </div>
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {sceneMeta.tagline}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {scenePills.map((item) => {
                      const selected = item.id === scene;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={pendingScene !== null}
                          onClick={() => void handleSelectScene(item.id)}
                          className={`pressable inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-3 text-[11.5px] font-medium transition-all ${
                            selected
                              ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                              : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {selected && <Check className="h-3 w-3" />}
                          <span>{item.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3 Quick-Start Cards */}
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
                  {/* Card 1: Bilibili */}
                  <form onSubmit={handleBiliSubmit} className={CARD_CLASS} style={CARD_STYLE}>
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#FB7299]/14 text-[#FB7299]">
                        <Tv className="h-4.5 w-4.5" />
                      </span>
                      <div>
                        <h3 className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                          {t('导入 B 站课程', 'Import Bilibili Course')}
                        </h3>
                        <p className="text-[11px] text-[var(--ink-muted)]">
                          {t('多 P / 合集自动按天排期', 'Auto-schedule multi-part series')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-1.5">
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                      <input
                        value={biliUrl}
                        onChange={(e) => setBiliUrl(e.target.value)}
                        placeholder="https://www.bilibili.com/video/BV…"
                        className="selectable w-full min-w-0 bg-transparent font-mono text-[11px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/65"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="cta-pill pressable mt-auto inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 text-[12px] disabled:opacity-50"
                    >
                      <span>{t('解析并排课', 'Parse & Schedule')}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </form>

                  {/* Card 2: Local Folder */}
                  <div className={CARD_CLASS} style={CARD_STYLE}>
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                        <FolderOpen className="h-4.5 w-4.5" />
                      </span>
                      <div>
                        <h3 className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                          {t('导入本地网课 / PDF', 'Local Videos & PDFs')}
                        </h3>
                        <p className="text-[11px] text-[var(--ink-muted)]">
                          {t('扫描本地目录自动配齐讲义', 'Scan folders & pair handouts')}
                        </p>
                      </div>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                      {t(
                        '已有下载好的视频课或 PDF 讲义？选中文件夹即可按章节时长自动排进日程，绝不移动原文件。',
                        'Already have downloaded lectures or PDFs? Pick a folder to build a schedule without moving files.',
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction('local', onStartLocalImport)}
                      className="cta-secondary pressable mt-auto inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 text-[12px] disabled:opacity-50"
                    >
                      {pendingAction === 'local' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="h-3.5 w-3.5" />
                      )}
                      <span>{t('选择本地文件夹', 'Choose Folder')}</span>
                    </button>
                  </div>

                  {/* Card 3: Pure Bilibili Sample Plan */}
                  <div className={CARD_CLASS} style={CARD_STYLE}>
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--tone-sage)]/15 text-[var(--tone-sage)]">
                        <Play className="h-4.5 w-4.5" />
                      </span>
                      <div>
                        <h3 className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                          {t('逛逛 7 天 B 站示例课', 'Try 7-Day Sample Plan')}
                        </h3>
                        <p className="text-[11px] text-[var(--ink-muted)]">
                          {t('零文件开箱体验全流程', 'Explore with zero setup')}
                        </p>
                      </div>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                      {t(
                        '生成 7 天 B 站演示课排期，马上体验统一放映室、随看随记、框选截屏与 FSRS 复盘闭环。',
                        'Generates a 7-day Bilibili sample schedule so you can test Cinema, Notes, Snip, and FSRS immediately.',
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction('sample', onLoadSample)}
                      className="cta-secondary pressable mt-auto inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 text-[12px] disabled:opacity-50"
                    >
                      {pendingAction === 'sample' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {pendingAction === 'sample'
                          ? t('正在载入示例课…', 'Loading sample…')
                          : t('载入示例课体验', 'Load Sample Plan')}
                      </span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer Bar */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-solid)]/80 px-5 py-3 text-[11.5px] sm:px-7">
          <div className="flex items-center gap-2 text-[var(--ink-muted)]">
            {step === 'start' ? (
              <button
                type="button"
                onClick={() => setStep('tour')}
                className="pressable inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('回看 5 大模块介绍', 'Back to overview')}</span>
              </button>
            ) : (
              <span>
                {t('细节参数均放在左下角「总设置」里，随时可按需细调', 'All fine-grained preferences live in Settings whenever you want them')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onOpenSettings && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void runAction('skip', async () => {
                    await onSkip();
                    onOpenSettings();
                  });
                }}
                className="pressable inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[11.5px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>{t('去总设置细调', 'Open Settings')}</span>
              </button>
            )}
            {step === 'tour' ? (
              <button
                type="button"
                onClick={() => setStep('start')}
                className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1 px-4 text-[12px]"
              >
                <span>{t('下一步：开始使用', 'Next: Get Started')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction('skip', onSkip)}
                className="pressable inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-[12px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              >
                {t('先跳过，直接进入', 'Skip for now')}
              </button>
            )}
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
};
