/**
 * ============================================================================
 * [PART P16 · Interactive 5-Step Onboarding Wizard]  OnboardingWizard.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   首次打开（或随时点左下角指南针重开）展示清晰的 5 步新手引导：
 *   1. 选学习场景（语言 / 技能编程 / 考试考证 / 阅读科研 / 通用自驱）；
 *   2. 全功能导览（今日顺延调度 / 双模放映室含 B 站 / 双栏阅读与网盘搜索导入 / 复盘库 / 外观工坊）；
 *   3. 接 AI 与部署（保留豆包/WorkBuddy 等推荐不变，补充 Codex / Claude Code / DSH 一键部署与协同方式）；
 *   4. 上传 / 创建计划（AI 提示词 + .json/.md 上传或整段粘贴 + 本地文件夹 + 含演示视频的 7 天示例）；
 *   5. 网页端常驻勾选（支持默认勾选 B 站学习区等网页端常驻侧栏 Keep-Alive）+ AI 自主定制新窗口。
 * ============================================================================
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  CalendarClock,
  Check,
  Cloud,
  Copy,
  FileUp,
  FolderPlus,
  Globe,
  Layers,
  Palette,
  Play,
  Sparkles,
  Terminal,
  Tv,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AiConfig,
  CatalogData,
  CustomTabItem,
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
  onFinishWithTabs: (
    scene: StudySceneId,
    includeRecommendedBoard: boolean,
    pinnedWebTabs: Array<Omit<CustomTabItem, 'id'>>,
  ) => Promise<void>;
  onSkip: () => Promise<void>;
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

const FEATURE_CARDS = [
  {
    icon: CalendarClock,
    title: '今日专注 & 任务推后顺延',
    desc: '打卡、专注计时一气呵成；临时有事随时点「调整/顺延」把未完成任务推后 1/2/3 天或整体顺延，支持撤销。',
  },
  {
    icon: Tv,
    title: '三模放映室（本地 + bilibili / YouTube）',
    desc: '本地视频支持倍速、断点续播与边缘实时氛围光；也可直接看 bilibili / YouTube，切换页面不重载，还能截帧问 AI。',
  },
  {
    icon: Cloud,
    title: '双栏阅读 + 搜全网 & 网盘导入',
    desc: '本地 PDF 支持双栏对照与框选截题；「搜索与网盘」支持全网搜资料，并一键解析百度/夸克/阿里云盘口令与提取码。',
  },
  {
    icon: BookOpen,
    title: '艾宾浩斯复盘库',
    desc: '截题、生词、踩坑笔记或文献摘录自动收进复盘库，按 3 → 7 → 14 → 30 天节奏提醒二刷回顾。',
  },
  {
    icon: Bot,
    title: '零锁定通用 AI 侧栏',
    desc: '同时兼容豆包/Kimi/DeepSeek 免 Key 网页版、主流 OpenAI 兼容 API，以及 WorkBuddy / DSH / Claude Code / Codex 本地协同。',
  },
  {
    icon: Palette,
    title: '纯黑默认 + 悬浮外观工坊',
    desc: '默认沉浸纯黑深色界面；随时按 Ctrl+, 实时切换浅/深各 5 套配色、自定义调色盘、玻璃质感与字号密度。',
  },
];

const PINNABLE_WEB_APPS: Array<Omit<CustomTabItem, 'id'> & { key: string; defaultChecked?: boolean }> = [
  {
    key: 'bilibili',
    title: 'B 站学习区',
    kind: 'web',
    icon: 'globe',
    url: 'https://www.bilibili.com/',
    description: '常驻侧栏刷公开课（切换页面保持后台不重载）',
    defaultChecked: true,
  },
  {
    key: 'cambridge',
    title: '剑桥词典',
    kind: 'web',
    icon: 'languages',
    url: 'https://dictionary.cambridge.org/zhs/',
    description: '语言查词与双语例句常驻工具',
  },
  {
    key: 'anki',
    title: 'AnkiWeb 闪卡',
    kind: 'web',
    icon: 'layers',
    url: 'https://ankiweb.net/',
    description: '在线间隔重复记忆卡片',
  },
  {
    key: 'excalidraw',
    title: 'Excalidraw 白板',
    kind: 'web',
    icon: 'sparkles',
    url: 'https://excalidraw.com/',
    description: '随手画知识框架与草稿图',
  },
  {
    key: 'feishu',
    title: '飞书文档',
    kind: 'web',
    icon: 'notebook',
    url: 'https://www.feishu.cn/drive/home/',
    description: '云端文档与学习知识库',
  },
  {
    key: 'notion',
    title: 'Notion',
    kind: 'web',
    icon: 'notebook',
    url: 'https://www.notion.so/',
    description: '个人数字花园与笔记数据库',
  },
  {
    key: 'mooc',
    title: '中国大学 MOOC',
    kind: 'web',
    icon: 'globe',
    url: 'https://www.icourse163.org/',
    description: '高校精品公开课常驻播放',
  },
  {
    key: 'github',
    title: 'GitHub',
    kind: 'web',
    icon: 'code',
    url: 'https://github.com/',
    description: '开源项目与代码仓库速查',
  },
];

type DeployAgentId = 'dsh' | 'claude' | 'codex';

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
  onFinishWithTabs,
  onSkip,
  onOpenAiDrawer,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [pickedScene, setPickedScene] = useState<StudySceneId>(config.scene ?? 'general');
  const [pickedAi, setPickedAi] = useState<QuickAiChoice>('doubao-web');
  const [activeDeployAgent, setActiveDeployAgent] = useState<DeployAgentId>('dsh');
  const [copiedDeployId, setCopiedDeployId] = useState<string | null>(null);
  const [copiedPlanPrompt, setCopiedPlanPrompt] = useState(false);
  const [copiedWindowPrompt, setCopiedWindowPrompt] = useState(false);
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [planReadyNote, setPlanReadyNote] = useState<string | null>(
    schedule.days.length > 0 ? `当前已有 ${schedule.days.length} 天学习计划` : null,
  );
  const [addSceneBoards, setAddSceneBoards] = useState(true);
  const [checkedWebKeys, setCheckedWebKeys] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const app of PINNABLE_WEB_APPS) {
      init[app.key] = Boolean(app.defaultChecked);
    }
    return init;
  });

  const isDark = resolvedTheme === 'ink';
  const sceneMeta = getSceneMeta(pickedScene);
  const dirLabel = projectDir || './study-studio';

  const deployGuides: Record<
    DeployAgentId,
    { name: string; badge: string; steps: string[]; copyPrompt: string }
  > = {
    dsh: {
      name: 'DeepSeek Harness (DSH)',
      badge: '内置全套工作区与 Skill',
      steps: [
        `在 DSH 中将工作目录指向 ${dirLabel}，或直接拖入项目路径；`,
        '直接对 DSH 说“阅读 AGENTS.md，帮我 npm install && npm run build && npm start 启动 Study Studio”；',
        '日常可随时让 DSH 直接读写 data/schedule.json（热刷新）或开发全新侧栏窗口。',
      ],
      copyPrompt: `请阅读 ${dirLabel}\\AGENTS.md，帮我检查依赖并运行 npm run typecheck && npm run build 启动 Study Studio；后续请按 skills/study-studio-assistant/SKILL.md 协同管理我的学习计划。`,
    },
    claude: {
      name: 'Claude Code',
      badge: '终端 CLI 一键接管',
      steps: [
        `打开终端进入项目目录：cd "${dirLabel}" 后运行 claude；`,
        '把下方指令发给 Claude Code，它会自动阅读 AGENTS.md 完成依赖安装、构建与二次定制；',
        '也可以让它直接修改 data/schedule.json 实时更新今日任务。',
      ],
      copyPrompt: `cd "${dirLabel}" && claude "请先阅读 AGENTS.md 与 ARCHITECTURE.md，运行 npm install && npm run build && npm start 启动 Study Studio，之后按我的学习目标维护 data/schedule.json。"`,
    },
    codex: {
      name: 'OpenAI Codex CLI',
      badge: '自动读取 AGENTS.md',
      steps: [
        `Codex 原生自动读取根目录的 AGENTS.md：cd "${dirLabel}" 后运行 codex；`,
        '发送下方指令即可让 Codex 一键完成环境检查、编译启动或新增功能模块；',
        '每次改动后 Codex 会自动执行 npm run typecheck && npm run build 验证零报错。',
      ],
      copyPrompt: `cd "${dirLabel}" && codex "请遵循 AGENTS.md 规范部署并启动 Study Studio（npm install && npm run build && npm start），并准备好按 docs/SCHEDULE_SCHEMA.md 帮我定制学习计划。"`,
    },
  };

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

  const handleCopyDeploy = async (id: DeployAgentId) => {
    await window.study.setClipboardText(deployGuides[id].copyPrompt);
    setCopiedDeployId(id);
    window.setTimeout(() => setCopiedDeployId(null), 1800);
    toast.success(`已复制 ${deployGuides[id].name} 部署协同指令`);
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
    const selectedWebTabs: Array<Omit<CustomTabItem, 'id'>> = PINNABLE_WEB_APPS.filter(
      (w) => checkedWebKeys[w.key],
    ).map(({ title, kind, icon, url, description }) => ({
      title,
      kind,
      icon,
      url,
      description,
    }));
    await onFinishWithTabs(pickedScene, addSceneBoards, selectedWebTabs);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: isDark ? 'rgba(0, 0, 0, 0.58)' : 'rgba(15, 23, 42, 0.24)',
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
        className="surface-float flex h-[min(680px,calc(100vh-48px))] w-[min(890px,calc(100vw-44px))] flex-col overflow-hidden rounded-[22px]"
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
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]">
                {[
                  { n: 1 as const, label: '1. 选场景' },
                  { n: 2 as const, label: '2. 功能一览' },
                  { n: 3 as const, label: '3. 接 AI 与部署' },
                  { n: 4 as const, label: '4. 建计划' },
                  { n: 5 as const, label: '5. 常驻与定制' },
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
                  不只是应试——无论是学语言、学编程、读论文还是自由涉猎，工作台的栏目名称、示例日程和推荐工具都会自动贴合你的场景（默认纯黑沉浸界面，随时可按 Ctrl+, 换色）。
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

          {/* ==================== STEP 2: FEATURE TOUR ==================== */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  30 秒看懂 Study Studio 的全部核心功能
                </h3>
                <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                  所有功能都在左侧栏与右上角一触即达，数据全保存在你本机 <code className="font-mono text-[var(--ink-primary)]">data/</code> 目录，零云端锁定。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {FEATURE_CARDS.map((f) => {
                  const Icon = f.icon;
                  return (
                    <div
                      key={f.title}
                      className="flex flex-col gap-2 rounded-[15px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--surface-solid)] text-[var(--accent-primary)]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <h4 className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                        {f.title}
                      </h4>
                      <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                        {f.desc}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ==================== STEP 3: CONNECT AI + CODEX/CLAUDE/DSH DEPLOY ==================== */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  选一个你顺手的 AI（支持豆包、WorkBuddy、DeepSeek、Kimi 等）
                </h3>
                <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                  想零配置免费用就直接选
                  <strong className="font-semibold text-[var(--ink-primary)]">豆包 / DeepSeek / Kimi / 元宝网页版</strong>
                  ；想让 AI 直接改本地文件或帮软件加新窗口，选{' '}
                  <strong className="font-semibold text-[var(--ink-primary)]">WorkBuddy / 本地 Agent</strong>
                  ；有 API Key 可选原生流式对话。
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

              {/* Codex / Claude Code / DSH Deployment & Collaboration Guide */}
              <div className="rounded-[15px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      DSH / Claude Code / Codex 部署与协同方式
                    </span>
                  </div>
                  <div className="soft-pill-inset inline-flex items-center gap-0.5 rounded-full p-0.5">
                    {(
                      [
                        { id: 'dsh' as DeployAgentId, label: 'DeepSeek Harness (DSH)' },
                        { id: 'claude' as DeployAgentId, label: 'Claude Code' },
                        { id: 'codex' as DeployAgentId, label: 'Codex' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveDeployAgent(tab.id)}
                        className="pressable h-6.5 cursor-pointer rounded-full px-2.5 text-[11px]"
                        style={{
                          backgroundColor:
                            activeDeployAgent === tab.id ? 'var(--surface-solid)' : 'transparent',
                          color:
                            activeDeployAgent === tab.id ? 'var(--ink-primary)' : 'var(--ink-muted)',
                          fontWeight: activeDeployAgent === tab.id ? 600 : 400,
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(() => {
                  const g = deployGuides[activeDeployAgent];
                  return (
                    <div className="rounded-[12px] bg-[var(--surface-solid)] p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--ink-primary)]">
                          {g.name} · <span className="font-normal text-[var(--ink-muted)]">{g.badge}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyDeploy(activeDeployAgent)}
                          className="cta-secondary pressable inline-flex h-7 cursor-pointer items-center gap-1 px-2.5 text-[11px]"
                        >
                          {copiedDeployId === activeDeployAgent ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedDeployId === activeDeployAgent ? '已复制' : '复制部署协同指令'}</span>
                        </button>
                      </div>
                      <ol className="list-decimal space-y-1 pl-4 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                        {g.steps.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ol>
                    </div>
                  );
                })()}

                <p className="text-[11.5px] text-[var(--ink-muted)]">
                  WorkBuddy（腾讯版小龙虾）/ OpenClaw 同样支持直接导入内置技能{' '}
                  <code className="font-mono text-[var(--ink-primary)]">skills/study-studio-assistant/SKILL.md</code>。
                </p>
              </div>
            </div>
          )}

          {/* ==================== STEP 4: CREATE / UPLOAD AI PLAN ==================== */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                    生成你的第一份学习计划（支持 AI 上传/导入）
                  </h3>
                  <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                    哪怕你手里只有一张课表截图、一份网盘 PDF 大纲或一句话想法，都能让 AI 帮你生成标准计划并一键导入。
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

              {/* Alternative Ways: Local Folder & 7-Day Sample WITH Demo Video */}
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
                      自动扫描硬盘课程与资料按目录排期；网盘资料可在「资料与文档 → 搜索与网盘」导入
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await onLoadSample();
                    setPlanReadyNote(`已载入「${sceneMeta.name}」7 天示例与演示视频`);
                  }}
                  className="pressable flex cursor-pointer items-start gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-left hover:bg-[var(--surface-solid)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-solid)] text-[var(--ink-primary)]">
                    <Play className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                      方式三：载入 7 天示例（含内置演示视频）
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                      自带 12 秒演示视频与 7 天场景日程，零个人文件也能立刻体验放映室氛围光与截帧问 AI
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* ==================== STEP 5: PINNED WEB APPS (BILIBILI ETC.) & AI CUSTOMIZE ==================== */}
          {step === 5 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  勾选常驻网页端（如 B 站）& 自由扩展你的工作台
                </h3>
                <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                  勾选的网页端会固定在左侧栏并开启{' '}
                  <strong className="font-semibold text-[var(--ink-primary)]">后台常驻（Keep-Alive）</strong>
                  ，切去看资料或打卡再切回 B 站也不会刷新中断；平时也可随时点「+ 添加栏目」或让 AI 定制新窗口。
                </p>
              </div>

              {/* Resident Web Apps Checkbox Grid */}
              <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
                    <Globe className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>勾选常驻侧栏的网页端（可多选，随时可增删）</span>
                  </div>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    已选 {Object.values(checkedWebKeys).filter(Boolean).length} 项
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PINNABLE_WEB_APPS.map((item) => {
                    const checked = Boolean(checkedWebKeys[item.key]);
                    return (
                      <label
                        key={item.key}
                        className="pressable flex cursor-pointer items-start gap-2.5 rounded-[12px] p-3 text-left"
                        style={{
                          backgroundColor: checked ? 'var(--surface-solid)' : 'transparent',
                          boxShadow: checked
                            ? '0 0 0 1.5px var(--accent-primary)'
                            : 'inset 0 0 0 1px var(--border-subtle)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setCheckedWebKeys((prev) => ({ ...prev, [item.key]: e.target.checked }))
                          }
                          className="mt-0.5 accent-[var(--accent-primary)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                              {item.title}
                            </span>
                            {item.key === 'bilibili' && (
                              <span className="rounded-full bg-[var(--accent-primary)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]">
                                推荐常驻
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {item.description}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {sceneMeta.recommendedTabs.some((t) => t.kind === 'board') && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-[10px] bg-[var(--surface-solid)] px-3 py-2 text-xs text-[var(--ink-primary)]">
                    <input
                      type="checkbox"
                      checked={addSceneBoards}
                      onChange={(e) => setAddSceneBoards(e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>
                      同时添加「{sceneMeta.name}」推荐笔记板（
                      {sceneMeta.recommendedTabs
                        .filter((t) => t.kind === 'board')
                        .map((t) => t.title)
                        .join('、')}
                      ）
                    </span>
                  </label>
                )}
              </div>

              {/* AI Autonomous Window Customization Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[15px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
                    <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>还想要更深的专属窗口？让 AI 直接替你写</span>
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                    项目源码按 <code className="font-mono text-[var(--ink-primary)]">[PART P01..P18]</code> 拆解，把定制指令发给 WorkBuddy / DSH / Claude Code / Codex 就能直接长出「背单词翻卡机」「番茄统计图表」等专属窗口。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCustomizePrompt()}
                  className="cta-secondary pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 px-3.5 text-xs"
                >
                  {copiedWindowPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedWindowPrompt ? '已复制指令' : '复制 AI 定制窗口指令'}</span>
                </button>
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
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : s))}
                className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>上一步</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onSkip()}
                className="pressable cursor-pointer text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                跳过引导，直接进入工作台
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 5 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s < 5 ? ((s + 1) as 1 | 2 | 3 | 4 | 5) : s))}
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
