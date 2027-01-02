/**
 * ============================================================================
 * [PART P14 · Pluggable AI Study Companion Drawer]  src/components/AiDrawer.tsx
 * ----------------------------------------------------------------------------
 * 职责：右侧可拖拽调宽的通用 AI 伴学侧边栏抽屉，支持三种模式：
 *   1. api     — 原生 OpenAI 兼容流式对话（DeepSeek / 豆包 / 通义 / Kimi / Ollama 等，
 *                支持图片多模态与一键应用 `study-plan-json`）；
 *   2. webview — 网页 AI 内嵌（豆包 / DeepSeek / Kimi / 千问 / 元宝等，支持 0ms 预加载
 *                以及划词、截题、任务上下文自动填入）；
 *   3. agent   — 外部 Agent 文件协议（复制计划提示词、打开 data/ 目录、粘贴 JSON 导入）。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowUp,
  Bot,
  Brain,
  CalendarPlus,
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  FileUp,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Loader2,
  NotebookPen,
  PanelRightClose,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AiChatMessage,
  AiConfig,
  AiMemoryData,
  AiProviderPreset,
  CatalogData,
  ScheduleData,
  StudioConfig,
} from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';
import {
  AI_PROVIDER_PRESETS,
  buildAiCustomizeWindowPrompt,
  buildPlanCustomizationPrompt,
  extractStudyPlanJson,
  streamOpenAiCompatibleChat,
} from '../lib/aiProviders';
import {
  buildAiMemoryPromptBlock,
  extractMemoryCandidateFromText,
  upsertAiMemoryItem,
} from '../lib/aiMemory';
import {
  buildAppHelpPromptBlock,
  isAppHelpQuestion,
  type StudioDiagnosticCounts,
} from '../lib/appHelpManual';
import {
  buildAiWorkspaceCustomizationSystemPrompt,
  extractWorkspaceActionPlan,
  isWorkspaceCustomizationQuestion,
  summarizeWorkspaceAction,
  type WorkspaceActionPlan,
} from '../lib/aiWorkspaceActions';
import { useI18n } from '../lib/i18n';
import { canUseInlineApi, formatNotionAiError } from '../lib/notionAi';
import { SPRING_DRAWER } from '../lib/motion';
import { RichContent } from './common/RichContent';
import { API_KEY_GUIDE_LINKS, InfoHint } from './common/InfoHint';

export interface AiAutoInjection {
  id: string;
  text: string;
  imageDataUrl?: string;
  hasImage: boolean;
  /** @deprecated 兼容保留 */
  preferDsh?: boolean;
  /** @deprecated 兼容保留 */
  autoSend?: boolean;
}

export interface AiDrawerProps {
  open: boolean;
  width: number;
  isDragging: boolean;
  dragHandlers: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  };
  onClose: () => void;
  config: StudioConfig;
  catalog: CatalogData;
  schedule: ScheduleData;
  dataDir: string;
  projectDir: string;
  messages: AiChatMessage[];
  onSaveMessages: (next: AiChatMessage[]) => void;
  onImportScheduleJson: (rawJson: string) => Promise<boolean>;
  onPickPlanFile: () => Promise<boolean>;
  onQuickSwitchWebview: (name: string, url: string) => void;
  onOpenAiSettings: () => void;
  onQuickSaveAiConfig?: (patch: Partial<AiConfig>) => Promise<void> | void;
  onOpenDataFolder: () => void;
  pendingInjection: AiAutoInjection | null;
  onInjectionConsumed: (id: string) => void;
  /** 将 AI 问答一键精简提炼写入笔记工作区（支持 API 回复与网页版剪贴板） */
  onDistillToNotes?: (input: {
    question: string;
    answer: string;
    targetMode: 'active' | 'ai-inbox';
  }) => Promise<void> | void;
  /** 将 AI 问答直接存入 FSRS 主动回忆闪卡 */
  onSaveQaFlashcard?: (input: { question: string; answer: string }) => Promise<void> | void;
  /** 点击 AI 回复里的 [[双链]] 直接跳到对应笔记 */
  onWikiLinkClick?: (targetTitle: string) => void;
  /** 当前笔记页标题（用于提示沉淀落点） */
  activeNoteTitle?: string;
  /** 官方内置插件 ai-memory 是否开启 */
  aiMemoryEnabled?: boolean;
  /** AI 伴学长期记忆库 */
  aiMemory?: AiMemoryData;
  /** 保存更新后的长期记忆 */
  onSaveAiMemory?: (next: AiMemoryData) => Promise<void> | void;
  /** 打开记忆管理弹窗 */
  onOpenMemoryModal?: () => void;
  /** 脱敏统计快照（用于软件用法/排障答疑时自动给 AI 注入权威手册与当前配置） */
  diagnosticCounts?: StudioDiagnosticCounts;
  /** 应用 AI 生成的可编程工作台定制动作方案 */
  onApplyWorkspaceActions?: (plan: WorkspaceActionPlan) => Promise<string[]>;
  /** @deprecated 兼容保留 */
  dshBridgeEnabled?: boolean;
  /** @deprecated 兼容保留 */
  dshWebUrl?: string;
  /** @deprecated 兼容保留 */
  onRefreshDshStatus?: () => Promise<unknown> | void;
  /** @deprecated 兼容保留 */
  dshActivateSignal?: number;
  /** @deprecated 兼容保留 */
  onOpenWorkshopDsh?: () => void;
}

const FOCUS_COMPOSER_SCRIPT = `(() => {
  const nodes = [
    ...document.querySelectorAll('[contenteditable="true"]'),
    ...document.querySelectorAll('textarea'),
    ...document.querySelectorAll('[role="textbox"]'),
  ].filter((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 80 && r.height > 16 && cs.visibility !== 'hidden' && cs.display !== 'none';
  });
  if (nodes.length === 0) return false;
  nodes.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  nodes[0].focus();
  return true;
})()`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CJK_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

/** 英文模式下为内置 AI 厂商提供地道英文名称（避免中文预设名泄漏） */
const PROVIDER_NAME_EN: Record<string, string> = {
  deepseek: 'DeepSeek',
  doubao: 'Doubao · Volcano Ark',
  qwen: 'Qwen · DashScope',
  kimi: 'Kimi · Moonshot',
  zhipu: 'Zhipu GLM',
  siliconflow: 'SiliconFlow',
  ollama: 'Ollama (local)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  custom: 'Custom OpenAI-Compatible Endpoint',
};

function providerDisplayName(preset: { id: string; name: string }, isEn: boolean): string {
  if (!isEn) return preset.name;
  return PROVIDER_NAME_EN[preset.id] ?? preset.name;
}

/** 内嵌网页 AI 站点（显示名双语，name 作为 assistantName 持久化） */
const WEBVIEW_SITES: Array<{ nameZh: string; nameEn: string; url: string }> = [
  { nameZh: '豆包', nameEn: 'Doubao', url: 'https://www.doubao.com/chat/' },
  { nameZh: 'DeepSeek', nameEn: 'DeepSeek', url: 'https://chat.deepseek.com' },
  { nameZh: 'Kimi', nameEn: 'Kimi', url: 'https://kimi.moonshot.cn' },
  { nameZh: '千问', nameEn: 'Qwen', url: 'https://tongyi.aliyun.com/qianwen/' },
  { nameZh: '元宝', nameEn: 'Yuanbao', url: 'https://yuanbao.tencent.com/' },
];

export const AiDrawer: React.FC<AiDrawerProps> = ({
  open,
  width,
  isDragging,
  dragHandlers,
  onClose,
  config,
  catalog,
  schedule,
  dataDir,
  projectDir,
  messages,
  onSaveMessages,
  onImportScheduleJson,
  onPickPlanFile,
  onQuickSwitchWebview,
  onOpenAiSettings,
  onQuickSaveAiConfig,
  onOpenDataFolder,
  pendingInjection,
  onInjectionConsumed,
  onDistillToNotes,
  onSaveQaFlashcard,
  onWikiLinkClick,
  activeNoteTitle,
  aiMemoryEnabled = false,
  aiMemory,
  onSaveAiMemory,
  onOpenMemoryModal,
  diagnosticCounts,
  onApplyWorkspaceActions,
}) => {
  const { isEn, lang, t } = useI18n();
  const reduceMotion = useReducedMotion();
  const ai = config.ai;
  const apiReady = canUseInlineApi(ai, lang).ready;
  const generalWebviewRef = useRef<ElectronWebviewElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const consumedIdsRef = useRef<Set<string>>(new Set());

  const [inputText, setInputText] = useState('');
  const [draftImage, setDraftImage] = useState<string | undefined>(undefined);
  const [streaming, setStreaming] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [applyingPlanId, setApplyingPlanId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedCustomizePrompt, setCopiedCustomizePrompt] = useState(false);
  const [manualPlanOpen, setManualPlanOpen] = useState(false);
  const [manualPlanJson, setManualPlanJson] = useState('');
  const [quickProvider, setQuickProvider] = useState<AiProviderPreset>(
    ai.providerPreset && ai.providerPreset !== 'ollama' && ai.providerPreset !== 'custom'
      ? ai.providerPreset
      : 'deepseek',
  );
  const [quickApiKey, setQuickApiKey] = useState('');
  const [savingQuickKey, setSavingQuickKey] = useState(false);
  const defaultDistillTarget = config.studyPrefs?.aiDistillDefaultTarget ?? 'active';
  const [distillTarget, setDistillTarget] = useState<'active' | 'ai-inbox'>(defaultDistillTarget);
  useEffect(() => {
    setDistillTarget(defaultDistillTarget);
  }, [defaultDistillTarget]);
  const [distillingKey, setDistillingKey] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [applyingActionMsgId, setApplyingActionMsgId] = useState<string | null>(null);
  const [appliedActionMsgIds, setAppliedActionMsgIds] = useState<Record<string, boolean>>({});
  const [webCaptureOpen, setWebCaptureOpen] = useState(false);
  const [webCaptureQuestion, setWebCaptureQuestion] = useState('');
  const [webCaptureAnswer, setWebCaptureAnswer] = useState('');

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const findPrecedingUserQuestion = useCallback(
    (assistantIdx: number): string => {
      for (let k = assistantIdx - 1; k >= 0; k -= 1) {
        if (messages[k]?.role === 'user' && messages[k].content.trim()) {
          return messages[k].content.trim();
        }
      }
      return '';
    },
    [messages],
  );

  const handleDistillSingle = async (msgId: string, question: string, answer: string) => {
    if (!onDistillToNotes || distillingKey) return;
    setDistillingKey(msgId);
    try {
      await onDistillToNotes({ question, answer, targetMode: distillTarget });
    } finally {
      setDistillingKey(null);
    }
  };

  const handleDistillThread = async () => {
    if (!onDistillToNotes || distillingKey || messages.length === 0) return;
    const recent = messages.slice(-8);
    const firstUser = recent.find((m) => m.role === 'user')?.content.trim() || '';
    const transcript = recent
      .map((m) => `${m.role === 'user' ? '问：' : '答：'}${m.content.trim()}`)
      .join('\n\n');
    setDistillingKey('__thread__');
    try {
      await onDistillToNotes({
        question: firstUser,
        answer: transcript,
        targetMode: distillTarget,
      });
    } finally {
      setDistillingKey(null);
    }
  };

  const handleClipboardDistill = async () => {
    if (!onDistillToNotes || distillingKey) return;
    let clip = '';
    try {
      clip = (await window.study.readClipboardText()).trim();
    } catch {
      clip = '';
    }
    if (!clip) {
      setWebCaptureOpen(true);
      toast(
        t(
          '剪贴板为空：请在网页 AI 里点复制回答，或直接在下方粘贴',
          'Clipboard is empty: copy an AI reply or paste it below',
        ),
      );
      return;
    }
    setDistillingKey('__clipboard__');
    try {
      await onDistillToNotes({
        question: webCaptureQuestion.trim(),
        answer: clip,
        targetMode: distillTarget,
      });
      setWebCaptureQuestion('');
    } finally {
      setDistillingKey(null);
    }
  };

  const handleManualWebDistill = async () => {
    if (!onDistillToNotes || distillingKey || !webCaptureAnswer.trim()) return;
    setDistillingKey('__web_manual__');
    try {
      await onDistillToNotes({
        question: webCaptureQuestion.trim(),
        answer: webCaptureAnswer.trim(),
        targetMode: distillTarget,
      });
      setWebCaptureQuestion('');
      setWebCaptureAnswer('');
      setWebCaptureOpen(false);
    } finally {
      setDistillingKey(null);
    }
  };

  const cloudPresets = AI_PROVIDER_PRESETS.filter(
    (p) => p.region !== 'local' && p.id !== 'custom',
  );

  const handleSaveDrawerQuickKey = async () => {
    const key = quickApiKey.trim();
    if (!key) {
      toast.error(t('请先粘贴 API 密钥', 'Paste your API key first'));
      return;
    }
    if (!onQuickSaveAiConfig) {
      onOpenAiSettings();
      return;
    }
    const preset = cloudPresets.find((p) => p.id === quickProvider) ?? cloudPresets[0];
    const presetName = providerDisplayName(preset, isEn);
    setSavingQuickKey(true);
    try {
      await onQuickSaveAiConfig({
        mode: 'api',
        providerPreset: preset.id,
        apiBaseUrl: preset.apiBaseUrl,
        model: preset.defaultModel,
        apiKey: key,
        assistantName: presetName.split('·')[0].trim() || t('AI 导师', 'AI Tutor'),
      });
      setQuickApiKey('');
      toast.success(
        t(`已接入 ${preset.name}，现在可以直接提问了`, `Connected to ${presetName}. You can start asking now.`),
      );
    } finally {
      setSavingQuickKey(false);
    }
  };

  /* ---------- 原生 API 对话自动滚底 ---------- */
  useEffect(() => {
    if (ai.mode !== 'api') return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [ai.mode, messages.length, streamingReply]);

  /* ---------- 划词 / 截题 / 任务上下文自动填入 AI 侧栏 ---------- */
  useEffect(() => {
    if (!open || !pendingInjection) return;
    if (consumedIdsRef.current.has(pendingInjection.id)) return;

    consumedIdsRef.current.add(pendingInjection.id);

    if (ai.mode === 'api' || ai.mode === 'agent') {
      if (pendingInjection.text) setInputText(pendingInjection.text);
      if (pendingInjection.imageDataUrl) setDraftImage(pendingInjection.imageDataUrl);
      onInjectionConsumed(pendingInjection.id);
      return;
    }

    // 实验室开关关闭自动聚焦粘贴时，仅安全复制到剪贴板并轻提示手动 Ctrl+V
    if (config.labs?.webAiAutoPaste === false) {
      if (pendingInjection.text.trim()) {
        void window.study.setClipboardText(pendingInjection.text);
      }
      toast(t('已复制到剪贴板，点击网页输入框后按 Ctrl+V 粘贴', 'Copied to clipboard — click input and press Ctrl+V'));
      onInjectionConsumed(pendingInjection.id);
      return;
    }

    let cancelled = false;

    const injectAndCall = async () => {
      try {
        const el = generalWebviewRef.current;
        if (!el) return;

        await sleep(220);
        if (cancelled) return;

        el.focus();
        let focused = false;
        for (let i = 0; i < 8; i += 1) {
          if (cancelled) return;
          try {
            const ok = await el.executeJavaScript(FOCUS_COMPOSER_SCRIPT, true);
            if (ok) {
              focused = true;
              break;
            }
          } catch {
            // retry while SPA mounts
          }
          await sleep(220);
        }

        if (!focused) {
          toast(t('请点击对话栏输入框后按 Ctrl+V 粘贴', 'Click the chat input and press Ctrl+V to paste'));
          return;
        }

        if (pendingInjection.hasImage) {
          el.paste();
          await sleep(280);
        }

        if (pendingInjection.text.trim()) {
          await window.study.setClipboardText(pendingInjection.text);
          el.focus();
          await el.executeJavaScript(FOCUS_COMPOSER_SCRIPT, true);
          await sleep(40);
          el.paste();
          await sleep(140);
        }

        await window.study.restoreClipboard();
      } catch {
        toast(t('请点击对话栏输入框后按 Ctrl+V 粘贴', 'Click the chat input and press Ctrl+V to paste'));
      } finally {
        if (!cancelled) onInjectionConsumed(pendingInjection.id);
      }
    };

    void injectAndCall();
    return () => {
      cancelled = true;
    };
  }, [open, pendingInjection, ai.mode, onInjectionConsumed]);

  /* ---------- 原生 API 流式对话 ---------- */
  const handleSendApiMessage = useCallback(
    async (overrideText?: string) => {
      const content = (overrideText ?? inputText).trim();
      if ((!content && !draftImage) || streaming) return;

      const userMsg: AiChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: content || t('请帮我分析这张截图。', 'Please analyze this screenshot.'),
        imageDataUrl: draftImage,
        createdAt: new Date().toISOString(),
      };

      const nextHistory = [...messages, userMsg];
      onSaveMessages(nextHistory);
      setInputText('');
      setDraftImage(undefined);
      setStreaming(true);
      setStreamingReply('');

      const controller = new AbortController();
      abortRef.current = controller;
      let accumulated = '';

      try {
        const memoryBlock =
          aiMemoryEnabled && aiMemory && aiMemory.items.length > 0
            ? buildAiMemoryPromptBlock(
                aiMemory.items,
                content,
                config.studyPrefs?.aiMemoryBudgetChars ?? 1200,
                lang,
              )
            : '';
        const helpBlock = isAppHelpQuestion(content)
          ? buildAppHelpPromptBlock(
              config,
              diagnosticCounts ?? {
                totalTasks: schedule.summary.totalBlocks,
                completedTasks: schedule.summary.completedBlocks,
                notePages: 0,
                mistakes: 0,
                aiMemoryItems: aiMemory?.items.length ?? 0,
                localVideos: catalog.stats.videoCount,
                localBooks: catalog.stats.bookCount,
              },
              lang,
            )
          : '';
        const customizeBlock = isWorkspaceCustomizationQuestion(content)
          ? buildAiWorkspaceCustomizationSystemPrompt(lang, config)
          : '';
        const combinedExtraSystem = [memoryBlock, helpBlock, customizeBlock]
          .filter(Boolean)
          .join('\n\n');
        const full = await streamOpenAiCompatibleChat({
          ai,
          messages: nextHistory,
          extraSystemPrompt: combinedExtraSystem || undefined,
          signal: controller.signal,
          onDelta: (chunk) => {
            accumulated += chunk;
            setStreamingReply(accumulated);
          },
        });
        const assistantMsg: AiChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: full.trim() || t('（模型未返回内容）', '(The model returned no content)'),
          createdAt: new Date().toISOString(),
        };
        onSaveMessages([...nextHistory, assistantMsg]);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          if (accumulated.trim()) {
            onSaveMessages([
              ...nextHistory,
              {
                id: `a_${Date.now()}`,
                role: 'assistant',
                content: accumulated.trim(),
                createdAt: new Date().toISOString(),
              },
            ]);
          }
        } else {
          const detail = formatNotionAiError(err, ai, lang);
          const safeDetail = isEn && CJK_PATTERN.test(detail)
            ? 'Generation failed. Please check your network or AI settings.'
            : detail;
          onSaveMessages([
            ...nextHistory,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              content: t(
                `请求失败：${detail}\n\n请检查右上角设置 ->「AI 助手接入」里的 Base URL、API Key 与模型名。`,
                `Request failed: ${safeDetail}\n\nCheck the Base URL, API Key, and model name in Settings → AI Assistant (top-right).`,
              ),
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setStreamingReply('');
      }
    },
    [
      ai,
      aiMemory,
      aiMemoryEnabled,
      catalog.stats.bookCount,
      catalog.stats.videoCount,
      config,
      diagnosticCounts,
      draftImage,
      inputText,
      isEn,
      lang,
      messages,
      onSaveMessages,
      schedule.summary.completedBlocks,
      schedule.summary.totalBlocks,
      streaming,
      t,
    ],
  );

  const handleRememberMessage = useCallback(
    async (rawText: string, role: 'user' | 'assistant') => {
      if (!aiMemory || !onSaveAiMemory) return;
      const candidate = extractMemoryCandidateFromText(rawText, role);
      if (!candidate.content) return;
      const { data, deduplicated } = upsertAiMemoryItem(aiMemory, {
        category: candidate.category,
        content: candidate.content,
        source: 'chat',
      });
      await onSaveAiMemory(data);
      toast.success(
        deduplicated
          ? t('该条记忆已存在，已刷新时效', 'Memory already exists — refreshed')
          : t('已记入 AI 伴学记忆', 'Saved to AI Study Memory'),
        onOpenMemoryModal
          ? {
              action: {
                label: t('管理', 'Manage'),
                onClick: onOpenMemoryModal,
              },
            }
          : undefined,
      );
    },
    [aiMemory, onOpenMemoryModal, onSaveAiMemory, t],
  );

  const handleCopyMemoryContext = useCallback(async () => {
    if (!aiMemory || aiMemory.items.length === 0) return;
    const block = buildAiMemoryPromptBlock(aiMemory.items, '', 1400, lang);
    if (!block) return;
    await window.study.setClipboardText(block);
    toast.success(t('已复制伴学记忆背景，可直接粘贴给网页 AI', 'Copied study memory context for web AI'));
  }, [aiMemory, lang, t]);

  const handleCopyAppManual = useCallback(async () => {
    const manualBlock = buildAppHelpPromptBlock(
      config,
      diagnosticCounts ?? {
        totalTasks: schedule.summary.totalBlocks,
        completedTasks: schedule.summary.completedBlocks,
        notePages: 0,
        mistakes: 0,
        aiMemoryItems: aiMemory?.items.length ?? 0,
        localVideos: catalog.stats.videoCount,
        localBooks: catalog.stats.bookCount,
      },
      lang,
    );
    await window.study.setClipboardText(manualBlock);
    toast.success(
      t(
        '已复制 Study Studio 参数操作手册（已脱敏），粘贴给网页 AI 即可精准答疑',
        'Copied sanitized Study Studio manual for web AI troubleshooting',
      ),
    );
  }, [
    aiMemory?.items.length,
    catalog.stats.bookCount,
    catalog.stats.videoCount,
    config,
    diagnosticCounts,
    lang,
    schedule.summary.completedBlocks,
    schedule.summary.totalBlocks,
    t,
  ]);

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const handleApplyPlanFromMessage = async (msgId: string, rawJson: string) => {
    setApplyingPlanId(msgId);
    try {
      await onImportScheduleJson(rawJson);
    } finally {
      setApplyingPlanId(null);
    }
  };

  const handleCopyAgentPrompt = async () => {
    const prompt = buildPlanCustomizationPrompt(config, catalog, schedule, dataDir);
    await window.study.setClipboardText(prompt);
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), 1800);
    toast.success(t('已复制 AI 定制计划提示词', 'AI plan customization prompt copied'));
  };

  const handleCopyWindowPrompt = async () => {
    const prompt = buildAiCustomizeWindowPrompt(projectDir || 'study-studio', dataDir);
    await window.study.setClipboardText(prompt);
    setCopiedCustomizePrompt(true);
    window.setTimeout(() => setCopiedCustomizePrompt(false), 1800);
    toast.success(t('已复制 AI 自主定制新窗口指令', 'AI window customization prompt copied'));
  };

  const handleManualImport = async () => {
    if (!manualPlanJson.trim()) return;
    const raw = manualPlanJson.trim();
    const extracted = extractStudyPlanJson(raw) ?? raw;
    const ok = await onImportScheduleJson(extracted);
    if (ok) {
      setManualPlanJson('');
      setManualPlanOpen(false);
    }
  };

  const handleReloadActiveWebview = () => {
    if (ai.mode === 'webview' && generalWebviewRef.current) {
      try {
        generalWebviewRef.current.reload();
      } catch {
        // ignore
      }
    }
  };

  const modeBadge =
    ai.mode === 'api'
      ? ai.model || 'API'
      : ai.mode === 'webview'
        ? t('网页内嵌', 'Web Embed')
        : t('Agent 桥接', 'Agent Bridge');

  const displayAssistantName = isEn
    ? ai.assistantName && !CJK_PATTERN.test(ai.assistantName)
      ? ai.assistantName
      : 'AI Tutor'
    : ai.assistantName || 'AI 导师';

  return (
    <motion.aside
      aria-label={t('AI 伴学侧栏', 'AI Study Sidebar')}
      aria-hidden={!open}
      initial={false}
      animate={{
        x: open ? 0 : width + 40,
      }}
      transition={
        isDragging ? { duration: 0 } : reduceMotion ? { duration: 0.16 } : SPRING_DRAWER
      }
      style={{
        width: `${width}px`,
        pointerEvents: open ? 'auto' : 'none',
        boxShadow: open ? 'var(--shadow-drawer)' : 'none',
      }}
      className="notion-peek absolute top-0 right-0 bottom-0 z-20 flex flex-col border-t"
    >
      {/* 1:1 Pointer-Capture Drag Resize Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t(
          '拖动调整右侧对话栏宽度，向右甩动可收起',
          'Drag to resize the AI sidebar; flick right to collapse it',
        )}
        {...dragHandlers}
        className="group absolute top-0 bottom-0 -left-2 z-30 flex w-4 cursor-col-resize items-center justify-center touch-none select-none"
      >
        <div
          className="h-12 w-1 rounded-full transition-[background-color,transform] duration-150"
          style={{
            backgroundColor: isDragging ? 'var(--ink-primary)' : 'var(--border-strong)',
            transform: isDragging ? 'scaleY(1.2)' : 'scaleY(1)',
          }}
        />
      </div>

      {/* ==================== 极致清爽一体顶栏（42px） ==================== */}
      <div
        className="flex h-[42px] shrink-0 items-center justify-between gap-2 border-b px-3"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--surface-solid)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]"
            style={{ boxShadow: 'inset 0 0 0 1px var(--border-subtle)' }}
          >
            {ai.mode === 'api' ? (
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            ) : ai.mode === 'webview' ? (
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>

          <span className="truncate text-[12.5px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
            {displayAssistantName}
          </span>

          <span className="max-w-[100px] truncate rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] text-[var(--ink-muted)]">
            {modeBadge}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {ai.mode === 'api' && (
            <>
              <button
                type="button"
                onClick={() =>
                  setInputText(
                    t(
                      '请帮我定制工作台（可重命名侧边栏、加常驻网页/清单板、设快捷键、写起始笔记或做侧栏 HTML 小工具）：',
                      'Please customize my Study Studio workspace (rename sidebar tabs, add web tools/boards, set shortcuts, create starter notes, or build an HTML sidebar widget): ',
                    ),
                  )
                }
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 text-[11px] font-medium text-[var(--accent-primary)] hover:opacity-90"
                title={t('让 AI 直接编程定制你的侧边栏名称、常驻网页、起始笔记或 HTML 学习小工具', 'Let AI customize sidebar labels, web tools, starter notes, or build HTML sidebar widgets')}
              >
                <Wand2 className="h-3 w-3" />
                <span>{t('定制', 'Build')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setInputText(
                    t(
                      '我想咨询 Study Studio 的用法或设置问题：',
                      'I have a Study Studio usage or settings question: ',
                    ),
                  )
                }
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--surface-subtle)] px-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                title={t('提问 Study Studio 怎么用、设置在哪或排障，AI 会自动查阅内置软件操作手册', 'Ask about Study Studio settings, shortcuts, or troubleshooting with built-in manual')}
              >
                <Sparkles className="h-3 w-3 text-[var(--accent-primary)]" />
                <span>{t('答疑', 'Help')}</span>
              </button>
            </>
          )}
          {aiMemoryEnabled && onOpenMemoryModal && (
            <button
              type="button"
              onClick={onOpenMemoryModal}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--surface-subtle)] px-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              title={t('查看与管理 AI 伴学长期记忆（可在工作台工坊关闭）', 'Manage AI Study Memory (toggleable in Workshop)')}
            >
              <Brain className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span className="tabular-nums">
                {t('记忆', 'Mem')}
                {(aiMemory?.items.length ?? 0) > 0 ? ` ${aiMemory!.items.length}` : ''}
              </span>
            </button>
          )}
          <InfoHint
            title={t('AI 伴学抽屉说明', 'AI Companion Tips')}
            text={t(
              '支持免 Key 网页版（豆包/DeepSeek）与任意 OpenAI 兼容 API。回答可一键精简沉淀进块级笔记或 FSRS 闪卡。',
              'Supports web AI (no API key) and OpenAI-compatible APIs. Distill replies straight into notes or FSRS cards.',
            )}
            tips={[
              t('开启「AI 伴学记忆」插件后，提问会自动携带最相关的学习画像与薄弱点', 'With AI Study Memory enabled, relevant profile & weak spots are injected automatically'),
              t('Ctrl+J 随时展开/收起本侧栏', 'Press Ctrl+J anytime to toggle this drawer'),
            ]}
          />
          <button
            type="button"
            onClick={() => void onPickPlanFile()}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('上传计划文件', 'Upload plan file')}
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {ai.mode === 'api' && messages.length > 0 && onDistillToNotes && (
            <button
              type="button"
              disabled={distillingKey !== null || streaming}
              onClick={() => void handleDistillThread()}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 text-[11px] font-medium text-[var(--accent-primary)] transition-opacity hover:opacity-85 disabled:opacity-45"
              title={t(
                '把本轮问答精简提炼成结构化要点 + 回忆卡写入笔记',
                'Distill this conversation into concise notes + recall flashcards',
              )}
            >
              {distillingKey === '__thread__' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <NotebookPen className="h-3 w-3" />
              )}
              <span>{t('总结入笔记', 'Save Summary')}</span>
            </button>
          )}

          {ai.mode === 'api' && messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                onSaveMessages([]);
              }}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('清空对话记录', 'Clear chat history')}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {ai.mode === 'webview' && (
            <button
              type="button"
              onClick={handleReloadActiveWebview}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('刷新网页', 'Reload page')}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAiSettings}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('AI 助手设置', 'AI assistant settings')}
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('收起侧栏', 'Collapse sidebar')}
          >
            <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* ==================== 主体容器（AI 伴学三模式） ==================== */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--surface-solid)]">
        {/* ==================== MODE 1: NATIVE OPENAI-COMPATIBLE API CHAT ==================== */}
        {ai.mode === 'api' && (
          <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface-base)]">
            <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-4">
              {messages.length === 0 && !streaming && (
                apiReady ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <p className="text-[14px] font-semibold text-[var(--ink-primary)]">
                      {t('AI 学习规划与答疑', 'AI Study Planning & Q&A')}
                    </p>
                    <p className="mt-1 max-w-[280px] text-[12px] leading-relaxed text-[var(--ink-muted)]">
                      {t(
                        `已接入 ${ai.model || '兼容模型'}，可直接提问、截题答疑或一键生成并导入学习计划。`,
                        `Connected to ${ai.model || 'an OpenAI-compatible model'}. Ask questions, get help with screenshots, or generate and import a study plan in one click.`,
                      )}
                    </p>

                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setInputText(
                            buildPlanCustomizationPrompt(config, catalog, schedule, dataDir),
                          )
                        }
                        className="pressable soft-pill-raised inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        <span>{t('定制学习计划模板', 'Customize Study Plan Template')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onPickPlanFile()}
                        className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px]"
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        <span>{t('上传计划文件', 'Upload Plan File')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>{t('切换模型', 'Switch Model')}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="notion-surface mx-auto mt-3 space-y-3 rounded-[14px] p-4 text-left">
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
                        <KeyRound className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                            {t('快速接入 AI 助手', 'Quick AI Setup')}
                          </p>
                          <span className="rounded-full bg-[var(--ink-primary)] px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--surface-solid)]">
                            {t('推荐 API 密钥', 'API Key Recommended')}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                          {t(
                            '粘贴 API 密钥即刻开启流式对话与笔记原地 AI（方便稳定、零环境配置）；也可免 Key 切到网页版。',
                            'Paste an API key to enable streaming chat and inline AI in notes right away (reliable, zero setup). You can also switch to web AI without a key.',
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {cloudPresets.slice(0, 6).map((p) => {
                        const active = quickProvider === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setQuickProvider(p.id)}
                            className={`pressable cursor-pointer rounded-[6px] border px-2 py-0.5 text-[11px] transition-colors ${
                              active
                                ? 'border-[var(--ink-primary)] bg-[var(--surface-subtle)] font-medium text-[var(--ink-primary)]'
                                : 'border-[var(--border-subtle)] bg-transparent text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            {providerDisplayName(p, isEn)}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="password"
                        value={quickApiKey}
                        onChange={(e) => setQuickApiKey(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveDrawerQuickKey();
                          }
                        }}
                        placeholder={t('粘贴 API Key (sk-...)', 'Paste API Key (sk-...)')}
                        className="selectable h-8 min-w-0 flex-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                      />
                      <InfoHint
                        title={t('API Key 获取地址与填法', 'Where to get an API Key')}
                        text={t(
                          '点上方平台名会自动配好地址和模型，点下面对应官网链接即可申请 sk- 密钥。',
                          'Select a provider above to auto-fill URL & model, then open its console below to generate an sk- key.',
                        )}
                        links={API_KEY_GUIDE_LINKS}
                      />
                      <button
                        type="button"
                        disabled={savingQuickKey || !quickApiKey.trim()}
                        onClick={() => void handleSaveDrawerQuickKey()}
                        className="cta-pill pressable inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[11.5px] disabled:opacity-45"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{savingQuickKey ? t('保存中…', 'Saving…') : t('保存', 'Save')}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {t('或者免 Key 使用：', 'Or use without a key:')}
                      </span>
                      <button
                        type="button"
                        onClick={() => onQuickSwitchWebview(t('豆包 AI', 'Doubao AI'), 'https://www.doubao.com/chat/')}
                        className="cta-secondary pressable h-6.5 cursor-pointer rounded-[6px] px-2 text-[11px]"
                      >
                        {t('豆包网页版', 'Doubao Web')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickSwitchWebview('DeepSeek', 'https://chat.deepseek.com')}
                        className="cta-secondary pressable h-6.5 cursor-pointer rounded-[6px] px-2 text-[11px]"
                      >
                        {t('DeepSeek 网页版', 'DeepSeek Web')}
                      </button>
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="pressable ml-auto h-6.5 cursor-pointer rounded-[6px] px-2 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      >
                        {t('本地 Ollama / 更多设置', 'Local Ollama / More Settings')}
                      </button>
                    </div>
                  </div>
                )
              )}

              {messages.map((msg, msgIdx) => {
                const planJson =
                  msg.role === 'assistant' ? extractStudyPlanJson(msg.content) : null;
                const actionPlan =
                  msg.role === 'assistant' ? extractWorkspaceActionPlan(msg.content) : null;
                const pairedQuestion =
                  msg.role === 'assistant' ? findPrecedingUserQuestion(msgIdx) : '';
                const isDistillingThis = distillingKey === msg.id;
                return (
                  <div
                    key={msg.id}
                    className={`group flex flex-col gap-1.5 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`selectable max-w-[94%] rounded-[14px] px-3.5 py-2.5 text-[12.5px] leading-relaxed break-words ${
                        msg.role === 'user'
                          ? 'whitespace-pre-wrap bg-[var(--sidebar-active)] text-[var(--ink-primary)]'
                          : 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-primary)]'
                      }`}
                    >
                      {msg.imageDataUrl && (
                        <img
                          src={msg.imageDataUrl}
                          alt={t('学习截图', 'Study screenshot')}
                          className="mb-2 max-h-44 rounded-[8px] border border-[var(--border-subtle)] object-contain"
                        />
                      )}
                      {msg.role === 'assistant' ? (
                        <RichContent
                          text={msg.content}
                          compact
                          onWikiLinkClick={onWikiLinkClick}
                        />
                      ) : (
                        msg.content
                      )}
                    </div>

                    {msg.role === 'assistant' && !streaming && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
                        {onDistillToNotes && (
                          <button
                            type="button"
                            disabled={distillingKey !== null}
                            onClick={() =>
                              void handleDistillSingle(msg.id, pairedQuestion, msg.content)
                            }
                            className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-45"
                            title={
                              distillTarget === 'active'
                                ? t(
                                    `精简提炼要点与回忆卡，追加到当前笔记「${activeNoteTitle || '当前页'}」`,
                                    `Distill takeaways & flashcard into "${activeNoteTitle || 'Active Note'}"`,
                                  )
                                : t(
                                    '精简提炼要点与回忆卡，追加到「AI 答疑复盘」专页',
                                    'Distill takeaways & flashcard into "AI Q&A Review Notes"',
                                  )
                            }
                          >
                            {isDistillingThis ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <NotebookPen className="h-3 w-3" />
                            )}
                            <span>
                              {isDistillingThis
                                ? t('提炼中…', 'Distilling…')
                                : t('精简入笔记', 'Distill to Note')}
                            </span>
                          </button>
                        )}

                        {onSaveQaFlashcard && (
                          <button
                            type="button"
                            disabled={distillingKey !== null}
                            onClick={() =>
                              void onSaveQaFlashcard({
                                question: pairedQuestion,
                                answer: msg.content,
                              })
                            }
                            className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-45"
                            title={t('直接生成 FSRS 主动回忆闪卡', 'Save directly as an FSRS flashcard')}
                          >
                            <Layers className="h-3 w-3" />
                            <span>{t('存闪卡', 'Flashcard')}</span>
                          </button>
                        )}

                        {aiMemoryEnabled && aiMemory && onSaveAiMemory && (
                          <button
                            type="button"
                            onClick={() => void handleRememberMessage(msg.content, 'assistant')}
                            className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                            title={t('提炼一条长期记忆，后续对话自动记住', 'Save a durable memory for future chats')}
                          >
                            <Brain className="h-3 w-3" />
                            <span>{t('记入记忆', 'Remember')}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            void window.study.setClipboardText(msg.content);
                            setCopiedMsgId(msg.id);
                            window.setTimeout(() => setCopiedMsgId(null), 1400);
                          }}
                          className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                          title={t('复制全文', 'Copy reply')}
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="h-3 w-3 text-[var(--tone-sage)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    )}

                    {planJson && (
                      <button
                        type="button"
                        disabled={applyingPlanId === msg.id}
                        onClick={() => void handleApplyPlanFromMessage(msg.id, planJson)}
                        className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3.5 text-[12px]"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        <span>
                          {applyingPlanId === msg.id
                            ? t('正在应用…', 'Applying…')
                            : t('一键应用为我的学习计划', 'Apply as My Study Plan')}
                        </span>
                      </button>
                    )}

                    {actionPlan && onApplyWorkspaceActions && (
                      <div className="w-full max-w-[94%] rounded-[14px] border border-[var(--accent-primary)]/35 bg-[var(--surface-subtle)]/75 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-primary)]">
                            <Wand2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                            <span>
                              {actionPlan.summary ||
                                t('AI 工作台定制方案', 'AI Workspace Customization Plan')}
                            </span>
                          </span>
                          <span className="rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-[10px] text-[var(--ink-muted)] tabular-nums">
                            {t(`${actionPlan.actions.length} 项改动`, `${actionPlan.actions.length} actions`)}
                          </span>
                        </div>
                        <ul className="mt-2 space-y-1 text-[11.5px] text-[var(--ink-secondary)]">
                          {actionPlan.actions.map((act, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" />
                              <span>{summarizeWorkspaceAction(act, lang)}</span>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-2.5 flex items-center justify-end">
                          <button
                            type="button"
                            disabled={applyingActionMsgId === msg.id}
                            onClick={() => {
                              void (async () => {
                                setApplyingActionMsgId(msg.id);
                                try {
                                  await onApplyWorkspaceActions(actionPlan);
                                  setAppliedActionMsgIds((prev) => ({ ...prev, [msg.id]: true }));
                                } finally {
                                  setApplyingActionMsgId(null);
                                }
                              })();
                            }}
                            className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3.5 text-[11.5px] font-medium disabled:opacity-50"
                          >
                            {applyingActionMsgId === msg.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : appliedActionMsgIds[msg.id] ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Wand2 className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {appliedActionMsgIds[msg.id]
                                ? t('已应用（可再次应用）', 'Applied (Re-apply)')
                                : t('一键应用到工作台', 'Apply to Workspace')}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {streaming && (
                <div className="flex flex-col items-start gap-1.5">
                  <div className="selectable max-w-[94%] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 py-2.5 text-[12.5px] leading-relaxed break-words text-[var(--ink-primary)]">
                    {streamingReply ? (
                      <RichContent text={streamingReply} compact />
                    ) : (
                      <span className="text-[var(--ink-muted)]">{t('正在思考…', 'Thinking…')}</span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Composer */}
            <div
              className="shrink-0 border-t p-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {onDistillToNotes && (
                <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                  <span>{t('沉淀目标：', 'Save notes to:')}</span>
                  <div className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setDistillTarget('active')}
                      className={`cursor-pointer rounded-full px-2 py-0.5 text-[10.5px] transition-colors ${
                        distillTarget === 'active'
                          ? 'bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {activeNoteTitle
                        ? t(`当前页 · ${activeNoteTitle.slice(0, 10)}`, `Active · ${activeNoteTitle.slice(0, 10)}`)
                        : t('当前笔记页', 'Active Note')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDistillTarget('ai-inbox')}
                      className={`cursor-pointer rounded-full px-2 py-0.5 text-[10.5px] transition-colors ${
                        distillTarget === 'ai-inbox'
                          ? 'bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {t('AI 复盘页', 'AI Review Page')}
                    </button>
                  </div>
                </div>
              )}

              {draftImage && (
                <div className="mb-2 flex items-center gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-1.5">
                  <img
                    src={draftImage}
                    alt={t('待发送截图', 'Screenshot to send')}
                    className="h-10 w-14 rounded-[6px] object-cover"
                  />
                  <span className="flex items-center gap-1 text-[11.5px] text-[var(--ink-secondary)]">
                    <ImageIcon className="h-3.5 w-3.5" />
                    {t('已附带截题图', 'Screenshot attached')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftImage(undefined)}
                    className="ml-auto flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-end gap-2 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-2">
                <textarea
                  rows={2}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendApiMessage();
                    }
                  }}
                  placeholder={t(
                    '输入问题，或让 AI 制定学习计划…（Enter 发送，Shift+Enter 换行）',
                    'Ask a question or have AI build a study plan… (Enter to send, Shift+Enter for a new line)',
                  )}
                  className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-1.5 py-1 text-[12.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
                />
                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    className="pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--tone-terracotta)] text-white"
                    title={t('停止生成', 'Stop generating')}
                  >
                    <Square className="h-3 w-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!inputText.trim() && !draftImage}
                    onClick={() => void handleSendApiMessage()}
                    className="cta-pill pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center p-0 disabled:opacity-40"
                    title={t('发送', 'Send')}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== MODE 2: EMBEDDED WEB AI ==================== */}
        {ai.mode === 'webview' && (
          <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface-solid)]">
            <div
              className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b px-2.5 py-1.5"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--surface-base)',
              }}
            >
              <div className="flex flex-wrap items-center gap-1">
                {WEBVIEW_SITES.map((site) => {
                  const isCur = (ai.webviewUrl || '').includes(
                    site.url.replace(/^https?:\/\//, '').split('/')[0],
                  );
                  const siteName = t(site.nameZh, site.nameEn);
                  return (
                    <button
                      key={site.url}
                      type="button"
                      onClick={() => onQuickSwitchWebview(siteName, site.url)}
                      className="pressable h-6 cursor-pointer rounded-full px-2 text-[11px]"
                      style={{
                        backgroundColor: isCur ? 'var(--sidebar-active)' : 'transparent',
                        color: isCur ? 'var(--ink-primary)' : 'var(--ink-muted)',
                        fontWeight: isCur ? 600 : 400,
                      }}
                    >
                      {siteName}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                {onDistillToNotes && (
                  <button
                    type="button"
                    disabled={distillingKey !== null}
                    onClick={() => void handleClipboardDistill()}
                    className="pressable inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 text-[10.5px] font-medium text-[var(--accent-primary)] transition-opacity hover:opacity-85 disabled:opacity-45"
                    title={t(
                      '在网页 AI 里复制回答后，点此一键精简提炼写入笔记',
                      'Copy a reply from the web AI, then click to distill and save it to your notes',
                    )}
                  >
                    {distillingKey === '__clipboard__' ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ClipboardPaste className="h-3 w-3" />
                    )}
                    <span>{t('剪贴板入笔记', 'Clip to Note')}</span>
                  </button>
                )}
                {aiMemoryEnabled && (aiMemory?.items.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopyMemoryContext()}
                    className="pressable soft-pill-inset inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px]"
                    title={t('复制你的 AI 伴学记忆背景，粘贴给网页版 AI', 'Copy study memory context to paste into web AI')}
                  >
                    <Brain className="h-3 w-3 text-[var(--accent-primary)]" />
                    <span>{t('带记忆背景', 'Copy Memory')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyAppManual()}
                  className="pressable soft-pill-inset inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px]"
                  title={t('复制软件参数与操作手册（不含密钥），粘贴给网页 AI 咨询软件用法', 'Copy Study Studio manual to ask web AI how to use the app')}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('软件手册', 'App Manual')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyAgentPrompt()}
                  className="pressable soft-pill-inset inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px]"
                  title={t(
                    '复制计划提示词，直接粘贴给网页 AI 并附带课表/书单文件',
                    'Copy the plan prompt and paste it into the web AI together with your schedule/book list files',
                  )}
                >
                  {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{t('计划提示词', 'Plan Prompt')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onPickPlanFile()}
                  className="pressable soft-pill-inset inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px]"
                  title={t(
                    '上传 AI 生成的 .json / .md / .txt 学习计划文件',
                    'Upload an AI-generated .json / .md / .txt study plan file',
                  )}
                >
                  <FileUp className="h-3 w-3" />
                  <span>{t('上传计划', 'Upload Plan')}</span>
                </button>
              </div>
            </div>

            {webCaptureOpen && onDistillToNotes && (
              <div
                className="shrink-0 space-y-2 border-b p-2.5"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--surface-base)',
                }}
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-[var(--ink-primary)]">
                  <span>{t('粘贴网页 AI 回答 → 精简入笔记', 'Paste Web AI Reply → Distill to Note')}</span>
                  <button
                    type="button"
                    onClick={() => setWebCaptureOpen(false)}
                    className="cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <input
                  value={webCaptureQuestion}
                  onChange={(e) => setWebCaptureQuestion(e.target.value)}
                  placeholder={t('你的问题标题（可选）', 'Question topic (optional)')}
                  className="selectable h-7.5 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11.5px] text-[var(--ink-primary)] outline-none"
                />
                <textarea
                  rows={3}
                  value={webCaptureAnswer}
                  onChange={(e) => setWebCaptureAnswer(e.target.value)}
                  placeholder={t('粘贴 AI 回答内容…', 'Paste the AI reply here…')}
                  className="selectable w-full resize-none rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-2 text-[11.5px] text-[var(--ink-primary)] outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!webCaptureAnswer.trim() || distillingKey !== null}
                    onClick={() => void handleManualWebDistill()}
                    className="cta-pill pressable inline-flex h-7 cursor-pointer items-center gap-1 px-3 text-[11px] disabled:opacity-45"
                  >
                    <NotebookPen className="h-3 w-3" />
                    <span>{t('精简写入笔记', 'Distill & Save')}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="relative min-h-0 flex-1">
              {isDragging && <div className="absolute inset-0 z-20 cursor-col-resize" />}
              {(open || ai.preloadWebview) && (
                <webview
                  ref={generalWebviewRef}
                  src={ai.webviewUrl || 'https://www.doubao.com/chat/'}
                  partition="persist:study-ai"
                  allowpopups={'true' as unknown as boolean}
                  className="h-full w-full border-0"
                />
              )}
            </div>
          </div>
        )}

        {/* ==================== MODE 3: EXTERNAL AGENT FILE PROTOCOL BRIDGE ==================== */}
        {ai.mode === 'agent' && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[var(--surface-base)] p-4">
            <div className="glass-panel space-y-2.5 p-4">
              <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                {t('外部 Agent 文件协议桥接', 'External Agent File Protocol Bridge')}
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                {t('你可以直接让本机任意编程 Agent 读写', 'Let any local coding agent read and write')}{' '}
                <code className="font-mono text-[var(--ink-primary)]">data/schedule.json</code>
                {t('，保存后客户端会自动热更新。', ' — saved changes hot-reload in the app automatically.')}
              </p>
              <div className="selectable rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px] break-all text-[var(--ink-secondary)]">
                {dataDir}\schedule.json
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyAgentPrompt()}
                  className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3.5 text-[12px]"
                >
                  {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>
                    {copiedPrompt
                      ? t('已复制提示词', 'Prompt Copied')
                      : t('复制定制计划提示词', 'Copy Plan Customization Prompt')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void onPickPlanFile()}
                  className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px]"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span>{t('上传计划文件', 'Upload Plan File')}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenDataFolder}
                  className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{t('打开 data/ 目录', 'Open data/ Folder')}</span>
                </button>
              </div>
            </div>

            <div className="glass-panel space-y-2.5 p-4">
              <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                {t('让 AI 自主开发专属新窗口', 'Have AI Build a Custom Window')}
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                {t(
                  '想要背单词翻卡、番茄钟统计或代码练习沙盒？复制下方指令发给任意 Agent，即可按规范扩展模块。',
                  'Want vocabulary flashcards, a Pomodoro tracker, or a coding sandbox? Copy the instruction below to any agent to extend the app following the spec.',
                )}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyWindowPrompt()}
                className="soft-pill-raised pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium"
              >
                {copiedCustomizePrompt ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Code2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {copiedCustomizePrompt
                    ? t('已复制定制指令', 'Instruction Copied')
                    : t('复制 AI 定制窗口指令', 'Copy AI Window Customization Prompt')}
                </span>
              </button>
            </div>

            <div className="glass-panel space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                  {t('粘贴整段 AI 回复或 JSON 导入计划', 'Paste an AI Reply or JSON to Import a Plan')}
                </p>
                <button
                  type="button"
                  onClick={() => setManualPlanOpen((v) => !v)}
                  className="cursor-pointer text-[11.5px] font-medium text-[var(--ink-primary)] hover:opacity-75"
                >
                  {manualPlanOpen ? t('收起', 'Collapse') : t('展开输入框', 'Expand Input')}
                </button>
              </div>
              {manualPlanOpen && (
                <div className="space-y-2">
                  <textarea
                    rows={8}
                    value={manualPlanJson}
                    onChange={(e) => setManualPlanJson(e.target.value)}
                    placeholder={t(
                      '直接粘贴 AI 回复的整段内容或 {"days": [...]} JSON，会自动提取…',
                      'Paste the full AI reply or a {"days": [...]} JSON — it will be extracted automatically…',
                    )}
                    className="w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!manualPlanJson.trim()}
                    onClick={() => void handleManualImport()}
                    className="cta-pill pressable h-8 cursor-pointer px-4 text-[12px] disabled:opacity-40"
                  >
                    {t('自动提取并导入排期', 'Extract & Import Schedule')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </motion.aside>
  );
};
