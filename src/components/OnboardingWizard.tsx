/**
 * ============================================================================
 * [PART P16 · Interactive 4-Step Onboarding Wizard]  OnboardingWizard.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   首次打开（或随时点击「新手引导」）展示 4 步清晰引导：
 *   1. 选择学习场景（语言 / 技能编程 / 考试考证 / 阅读科研 / 通用自驱）；
 *   2. 一键接入顺手的 AI（豆包网页/火山方舟、WorkBuddy 本地智能体、DeepSeek、Kimi、
 *      通义千问、腾讯元宝、ChatGPT、Ollama 本地离线）；
 *   3. 重点引导通过 AI 上传/创建计划（复制提示词 → 上传课表/大纲给 AI → 上传 .json/.md
 *      文件或直接粘贴整段 AI 回复自动提取导入），并并列提供本地文件夹扫描与场景示例；
 *   4. 引导用户自由扩展：一键添加场景推荐栏目、手动点「+ 添加栏目」、或复制指令让 AI
 *      （WorkBuddy / Claude Code / Codex / DSH）自主开发新窗口。
 * ============================================================================
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  Copy,
  FileUp,
  FolderPlus,
  Globe,
  Layers,
  Play,
  Sparkles,
  Terminal,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AiConfig,
  CatalogData,
  ScheduleData,
  StudioConfig,
  StudySceneId,
} from '../types/studio';
import { SCENE_LIST, getSceneMeta } from '../lib/scenes';
import {
  buildAiCustomizeWindowPrompt,
  buildPlanCustomizationPrompt,
  extractStudyPlanJson,
} from '../lib/aiProviders';
import { POPOVER_ENTER } from '../lib/motion';

export interface OnboardingWizardProps {
  config: StudioConfig;
  catalog: CatalogData;
  schedule: ScheduleData;
  dataDir: string;
  projectDir: string;
  resolvedTheme: 'paper' | 'ink';
  onClose: () => void;
  onSelectScene: (scene: StudySceneId, includeRecommendedTabs?: boolean) => Promise<void>;
  onUpdateAi: (patch: Partial<AiConfig>) => Promise<void>;
  onPickFolders: () => Promise<void>;
  onPickPlanFile: () => Promise<boolean>;
  onImportPlanText: (rawJson: string) => Promise<boolean>;
  onLoadSample: () => Promise<void>;
  onFinish: () => Promise<void>;
  onOpenAiDrawer: () => void;
}

type QuickAiChoice =
  | 'doubao-web'
  | 'deepseek-web'
  | 'kimi-web'
  | 'yuanbao-web'
  | 'workbuddy-agent'
  | 'doubao-api'
  | 'deepseek-api'
  | 'ollama-local';

const QUICK_AI_CHOICES: Array<{
  id: QuickAiChoice;
  title: string;
  badge: string;
  desc: string;
  patch: Partial<AiConfig>;
}> = [
  {
    id: 'doubao-web',
    title: '豆包网页版（推荐免费）',
    badge: '免 API Key',
    desc: '右侧栏直接内嵌豆包网页，免费登录、可直接上传大纲文件与图片生成计划',
    patch: {
      mode: 'webview',
      assistantName: '豆包',
      webviewUrl: 'https://www.doubao.com/chat/',
      preloadWebview: true,
    },
  },
  {
    id: 'workbuddy-agent',
    title: 'WorkBuddy / 本地 Agent',
    badge: '直改本地文件',
    desc: '腾讯 WorkBuddy / DeepSeek Harness / Claude Code / Codex 直接读写计划与定制窗口',
    patch: {
      mode: 'agent',
      assistantName: 'WorkBuddy / Agent',
    },
  },
  {
    id: 'deepseek-web',
    title: 'DeepSeek 网页版',
    badge: '免 API Key',
    desc: '右侧栏直接内嵌 DeepSeek 官方免费网页对话',
    patch: {
      mode: 'webview',
      assistantName: 'DeepSeek',
      webviewUrl: 'https://chat.deepseek.com',
      preloadWebview: true,
    },
  },
  {
    id: 'kimi-web',
    title: 'Kimi 网页版',
    badge: '长文档大纲',
    desc: '擅长上传超长 PDF 教材、课程表或论文目录来拆解计划',
    patch: {
      mode: 'webview',
      assistantName: 'Kimi',
      webviewUrl: 'https://kimi.moonshot.cn',
      preloadWebview: true,
    },
  },
  {
    id: 'yuanbao-web',
    title: '腾讯元宝 / 通义千问',
    badge: '免 API Key',
    desc: '内嵌腾讯元宝网页版（也可在设置里一键切通义千问 / 智谱清言）',
    patch: {
      mode: 'webview',
      assistantName: '腾讯元宝',
      webviewUrl: 'https://yuanbao.tencent.com/',
      preloadWebview: true,
    },
  },
  {
    id: 'doubao-api',
    title: '豆包 · 火山方舟 API',
    badge: '一键应用计划',
    desc: '原生流式对话 + 自动识别 AI 回复里的学习计划一键导入（需填方舟 API Key）',
    patch: {
      mode: 'api',
      assistantName: '豆包 API',
      providerPreset: 'doubao',
      apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      model: 'doubao-seed-2-2-turbo-261215',
    },
  },
  {
    id: 'deepseek-api',
    title: 'DeepSeek 原生 API',
    badge: '一键应用计划',
    desc: '原生流式对话 + 一键应用计划（在设置里填 DeepSeek API Key 即可）',
    patch: {
      mode: 'api',
      assistantName: 'DeepSeek API',
      providerPreset: 'deepseek',
      apiBaseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    },
  },
  {
    id: 'ollama-local',
    title: 'Ollama 本地离线模型',
    badge: '零费用纯离线',
    desc: '免 Key 直连本机 http://127.0.0.1:11434/v1，断网也能用',
    patch: {
      mode: 'api',
      assistantName: 'Ollama',
      providerPreset: 'ollama',
      apiBaseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5:7b',
    },
  },
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  config,
  catalog,
  schedule,
  dataDir,
  projectDir,
  resolvedTheme,
  onClose,
  onSelectScene,
  onUpdateAi,
  onPickFolders,
  onPickPlanFile,
  onImportPlanText,
  onLoadSample,
  onFinish,
  onOpenAiDrawer,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [pickedScene, setPickedScene] = useState<StudySceneId>(config.scene ?? 'general');
  const [pickedAi, setPickedAi] = useState<QuickAiChoice>('doubao-web');
  const [copiedPlanPrompt, setCopiedPlanPrompt] = useState(false);
  const [copiedWindowPrompt, setCopiedWindowPrompt] = useState(false);
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [planReadyNote, setPlanReadyNote] = useState<string | null>(
    schedule.days.length > 0 ? `当前已有 ${schedule.days.length} 天学习计划` : null,
  );
  const [addRecommendedTabs, setAddRecommendedTabs] = useState(true);

  const isDark = resolvedTheme === 'ink';
  const sceneMeta = getSceneMeta(pickedScene);

  const handleChooseScene = async (sc: StudySceneId) => {
    setPickedScene(sc);
    await onSelectScene(sc, false);
  };

  const handleChooseAi = async (choice: QuickAiChoice) => {
    setPickedAi(choice);
    const meta = QUICK_AI_CHOICES.find((c) => c.id === choice);
    if (meta) {
      await onUpdateAi(meta.patch);
    }
  };

  const handleCopyPlanPrompt = async () => {
    const prompt = buildPlanCustomizationPrompt(
      { ...config, scene: pickedScene, workspaceName: sceneMeta.defaultWorkspaceName },
      catalog,
      schedule,
      dataDir,
    );
    await window.study.setClipboardText(prompt);
    setCopiedPlanPrompt(true);
    window.setTimeout(() => setCopiedPlanPrompt(false), 2000);
    toast.success('已复制计划生成提示词，直接发给豆包/Kimi/DeepSeek/WorkBuddy 即可');
  };

  const handlePasteImport = async () => {
    const raw = pasteText.trim();
    if (!raw) return;
    // Smartly extract fenced JSON even if user pasted the entire AI reply!
    const extracted = extractStudyPlanJson(raw) ?? raw;
    const ok = await onImportPlanText(extracted);
    if (ok) {
      setPasteText('');
      setPasteBoxOpen(false);
      setPlanReadyNote('已成功导入 AI 定制学习计划');
    }
  };

  const handleUploadFile = async () => {
    const ok = await onPickPlanFile();
    if (ok) setPlanReadyNote('已成功从文件导入学习计划');
  };

  const handleCopyCustomizePrompt = async () => {
    const prompt = buildAiCustomizeWindowPrompt(projectDir || 'study-studio', dataDir);
    await window.study.setClipboardText(prompt);
    setCopiedWindowPrompt(true);
    window.setTimeout(() => setCopiedWindowPrompt(false), 2000);
    toast.success('已复制 AI 定制窗口指令');
  };

  const handleComplete = async () => {
    await onSelectScene(pickedScene, addRecommendedTabs);
    await onFinish();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: isDark ? 'rgba(0, 0, 0, 0.54)' : 'rgba(15, 23, 42, 0.24)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Study Studio 新手引导"
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="surface-float flex h-[min(660px,calc(100vh-52px))] w-[min(860px,calc(100vw-44px))] flex-col overflow-hidden rounded-[22px]"
      >
        {/* Top Progress Header */}
        <header
          className="flex shrink-0 items-center justify-between gap-4 border-b px-6 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                Study Studio 新手引导 · 1 分钟配好你的通用学习工作台
              </h2>
              <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]">
                {[
                  { n: 1 as const, label: '1. 选场景' },
                  { n: 2 as const, label: '2. 接 AI' },
                  { n: 3 as const, label: '3. 建计划' },
                  { n: 4 as const, label: '4. 自由定制' },
                ].map((s) => (
                  <button
                    key={s.n}
                    type="button"
                    onClick={() => setStep(s.n)}
                    className="cursor-pointer rounded-full px-2 py-0.5 transition-colors"
                    style={{
                      backgroundColor: step === s.n ? 'var(--sidebar-active)' : 'transparent',
                      color: step === s.n ? 'var(--ink-primary)' : 'var(--ink-muted)',
                      fontWeight: step === s.n ? 500 : 400,
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title="稍后再说"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Step Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {/* ==================== STEP 1: CHOOSE SCENE ==================== */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  你主要想用 Study Studio 学什么？
                </h3>
                <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                  不只是应试——无论是学语言、学编程、读论文还是自由涉猎，工作台的栏目名称、示例日程和推荐工具都会自动贴合你的场景（随时可在设置里修改）。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {SCENE_LIST.map((sc) => {
                  const selected = pickedScene === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => void handleChooseScene(sc.id)}
                      className="pressable flex cursor-pointer flex-col justify-between gap-2.5 rounded-[16px] p-4 text-left"
                      style={{
                        backgroundColor: selected ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                        boxShadow: selected
                          ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                          : 'inset 0 0 0 1px var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                          {sc.name}
                        </span>
                        {selected && (
                          <span
                            className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-white"
                            style={{ backgroundColor: 'var(--accent-primary)' }}
                          >
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                        {sc.tagline}
                      </p>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {[sc.navLabels.video, sc.navLabels.study, sc.navLabels.mistakes].map((lb) => (
                          <span
                            key={lb}
                            className="rounded-full bg-[var(--surface-base)] px-2 py-0.5 text-[10.5px] text-[var(--ink-secondary)]"
                          >
                            {lb}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ==================== STEP 2: CONNECT CHINESE / GLOBAL AI ==================== */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  选一个你顺手的 AI（支持豆包、WorkBuddy、DeepSeek、Kimi 等）
                </h3>
                <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                  想零配置免费用就直接选<strong className="font-semibold text-[var(--ink-primary)]">豆包 / DeepSeek / Kimi / 元宝网页版</strong>；想让 AI 直接改本地文件或帮软件加新窗口，选 <strong className="font-semibold text-[var(--ink-primary)]">WorkBuddy / 本地 Agent</strong>；有 API Key 可选原生流式对话。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {QUICK_AI_CHOICES.map((c) => {
                  const selected = pickedAi === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void handleChooseAi(c.id)}
                      className="pressable flex cursor-pointer flex-col gap-1.5 rounded-[14px] p-3.5 text-left"
                      style={{
                        backgroundColor: selected ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                        boxShadow: selected
                          ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                          : 'inset 0 0 0 1px var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                          {c.title}
                        </span>
                        <span className="rounded-full bg-[var(--surface-base)] px-2 py-0.5 text-[10.5px] text-[var(--ink-secondary)]">
                          {c.badge}
                        </span>
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                        {c.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                <strong className="font-semibold text-[var(--ink-primary)]">小贴士：</strong>
                项目内置了面向 WorkBuddy / OpenClaw / DeepSeek Harness 的标准技能文件{' '}
                <code className="font-mono text-[var(--ink-primary)]">skills/study-studio-assistant/SKILL.md</code>
                ，导入后甚至可以在手机微信里给 WorkBuddy 发消息直接改电脑上的学习计划。
              </div>
            </div>
          )}

          {/* ==================== STEP 3: CREATE / UPLOAD AI PLAN ==================== */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                    生成你的第一份学习计划（支持 AI 上传/导入）
                  </h3>
                  <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                    哪怕你手里只有一张课表截图、一份 PDF 大纲或一句话想法，都能让 AI 帮你生成标准计划并一键导入。
                  </p>
                </div>
                {planReadyNote && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--tone-sage)]/15 px-3 py-1 text-xs font-medium text-[var(--tone-sage)]">
                    <Check className="h-3.5 w-3.5" />
                    {planReadyNote}
                  </span>
                )}
              </div>

              {/* Highlighted Card: AI Plan Creation & Upload Flow */}
              <div
                className="rounded-[16px] border p-4.5"
                style={{
                  borderColor: 'var(--accent-primary)',
                  backgroundColor: 'var(--surface-subtle)',
                }}
              >
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink-primary)]">
                  <Wand2 className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>方式一（推荐）：通过豆包 / DeepSeek / Kimi / WorkBuddy 生成并上传计划</span>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 text-[12px] text-[var(--ink-secondary)] sm:grid-cols-3">
                  <div className="rounded-[12px] bg-[var(--surface-solid)] p-3">
                    <p className="font-semibold text-[var(--ink-primary)]">① 复制标准提示词</p>
                    <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                      提示词已自动带好你的场景、日期和 JSON 格式约定
                    </p>
                  </div>
                  <div className="rounded-[12px] bg-[var(--surface-solid)] p-3">
                    <p className="font-semibold text-[var(--ink-primary)]">② 发给任意 AI（可传大纲）</p>
                    <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                      在豆包/Kimi/右侧栏贴出提示词，顺手把你的书单/PDF/课表发给 AI
                    </p>
                  </div>
                  <div className="rounded-[12px] bg-[var(--surface-solid)] p-3">
                    <p className="font-semibold text-[var(--ink-primary)]">③ 上传文件或整段粘贴</p>
                    <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">
                      支持上传 .json/.md/.txt，或直接粘贴 AI 整段回复自动提取
                    </p>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPlanPrompt()}
                    className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs"
                  >
                    {copiedPlanPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedPlanPrompt ? '已复制提示词' : '① 复制 AI 计划提示词'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleUploadFile()}
                    className="cta-secondary pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>③ 上传计划文件 (.json/.md)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPasteBoxOpen((v) => !v)}
                    className="soft-pill-inset pressable inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs"
                  >
                    <span>{pasteBoxOpen ? '收起粘贴框' : '或直接粘贴 AI 回复'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onOpenAiDrawer();
                      onClose();
                    }}
                    className="pressable inline-flex h-9 cursor-pointer items-center gap-1 text-xs text-[var(--accent-primary)] hover:underline"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>打开右侧 AI 侧栏</span>
                  </button>
                </div>

                {pasteBoxOpen && (
                  <div className="mt-3 space-y-2">
                    <textarea
                      rows={5}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="把豆包 / DeepSeek / Kimi / WorkBuddy 回复的整段内容或 JSON 直接粘贴在这里，客户端会自动提取其中的学习计划…"
                      className="w-full rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                    />
                    <button
                      type="button"
                      disabled={!pasteText.trim()}
                      onClick={() => void handlePasteImport()}
                      className="cta-pill pressable h-8.5 cursor-pointer px-4 text-xs disabled:opacity-40"
                    >
                      自动识别并导入计划
                    </button>
                  </div>
                )}
              </div>

              {/* Alternative Ways: Local Folder & Sample Schedule */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onPickFolders();
                    setPlanReadyNote('已扫描本地文件夹并自动排期');
                  }}
                  className="pressable flex cursor-pointer items-start gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-left hover:bg-[var(--surface-solid)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-solid)] text-[var(--ink-primary)]">
                    <FolderPlus className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      方式二：导入本地视频 / PDF 文件夹
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                      自动扫描你硬盘里的课程视频与资料，按目录结构自动生成每日排期
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await onLoadSample();
                    setPlanReadyNote(`已载入「${sceneMeta.name}」7 天示例计划`);
                  }}
                  className="pressable flex cursor-pointer items-start gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-left hover:bg-[var(--surface-solid)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-solid)] text-[var(--ink-primary)]">
                    <Play className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      方式三：先载入「{sceneMeta.name}」7 天示例
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                      暂时没有材料？先加载一套贴合当前场景的示例计划上手体验
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* ==================== STEP 4: EXTEND WITH CUSTOM TABS OR AI ==================== */}
          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  把 Study Studio 变成只属于你的工作台
                </h3>
                <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                  Study Studio 不是写死的固定软件——你既可以<strong className="font-semibold text-[var(--ink-primary)]">自己手动加栏目</strong>，也可以<strong className="font-semibold text-[var(--ink-primary)]">直接让 AI 帮你定制全新功能窗口</strong>。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {/* Manual Custom Tabs */}
                <div className="flex flex-col justify-between gap-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4.5">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
                      <span>自己手动添加自定义栏目</span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                      随时点左侧导航栏的 <strong className="text-[var(--ink-primary)]">「+ 添加栏目」</strong>，3 秒新增：
                    </p>
                    <ul className="space-y-1 text-[11.5px] text-[var(--ink-muted)]">
                      <li>• <strong>自由清单 / 笔记板</strong>：单词速记、口语打卡、项目看板、论文灵感</li>
                      <li>• <strong>内嵌任意网页工具</strong>：剑桥词典、AnkiWeb、多邻国、飞书文档、Excalidraw 白板</li>
                    </ul>
                  </div>

                  {sceneMeta.recommendedTabs.length > 0 && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-[12px] bg-[var(--surface-solid)] p-3 text-xs">
                      <input
                        type="checkbox"
                        checked={addRecommendedTabs}
                        onChange={(e) => setAddRecommendedTabs(e.target.checked)}
                        className="mt-0.5 accent-[var(--accent-primary)]"
                      />
                      <span className="text-[var(--ink-primary)]">
                        完成引导时顺手为我添加「{sceneMeta.name}」推荐栏目：
                        <span className="mt-1 flex flex-wrap gap-1">
                          {sceneMeta.recommendedTabs.map((t) => (
                            <span
                              key={t.title}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--ink-secondary)]"
                            >
                              {t.kind === 'web' ? <Globe className="h-2.5 w-2.5" /> : <Layers className="h-2.5 w-2.5" />}
                              {t.title}
                            </span>
                          ))}
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                {/* AI Autonomous Window Customization */}
                <div className="flex flex-col justify-between gap-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4.5">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      <Terminal className="h-4 w-4 text-[var(--accent-primary)]" />
                      <span>用 AI 自主定制专属新窗口</span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                      本项目每个源文件都标好了 <code className="font-mono text-[var(--ink-primary)]">[PART P01..P17]</code> 并配有{' '}
                      <code className="font-mono text-[var(--ink-primary)]">AGENTS.md</code>。
                    </p>
                    <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                      想要「背单词翻卡机」「番茄统计图表」「代码练习沙盒」等任何定制功能？把下方指令发给{' '}
                      <strong>WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor</strong>，AI 就能直接帮你开发并热部署进软件！
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyCustomizePrompt()}
                    className="cta-secondary pressable inline-flex h-9 w-fit cursor-pointer items-center gap-1.5 px-3.5 text-xs"
                  >
                    {copiedWindowPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedWindowPrompt ? '已复制定制窗口指令' : '复制 AI 定制窗口指令'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <footer
          className="flex shrink-0 items-center justify-between border-t px-6 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>上一步</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onFinish()}
                className="pressable cursor-pointer text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                跳过引导，直接进入工作台
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s))}
                className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-5 text-xs"
              >
                <span>下一步</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleComplete()}
                className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-5 text-xs"
              >
                <Check className="h-3.5 w-3.5" />
                <span>进入 Study Studio</span>
              </button>
            )}
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
};
