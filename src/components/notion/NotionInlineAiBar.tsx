/**
 * ============================================================================
 * [PART P13k · Native Notion Inline AI Bar]
 * File: src/components/notion/NotionInlineAiBar.tsx
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 笔记编辑器原地流式 AI 写作浮条：
 *   - 严格遵循单色微影设计体系（.notion-popover + .cta-pill / .cta-secondary）
 *   - 完整三态流转：输入指令态（idle）→ 实时流式结构化预览态（streaming）→
 *     生成完成决策与二次追改态（done）
 *   - 支持空行续写 / 选区改写 / 整页生成三种上下文模式，未配置 API Key 时
 *     提供「去配置模型」与「发送到右侧 AI 侧栏」优雅兜底
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUp,
  Check,
  CheckSquare,
  ChevronRight,
  CornerDownLeft,
  Cpu,
  KeyRound,
  PanelRightOpen,
  RotateCcw,
  Settings2,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { AiConfig, AiProviderPreset, NoteBlock } from '../../types/studio';
import { AI_PROVIDER_PRESETS } from '../../lib/aiProviders';
import {
  buildSidebarFallbackPrompt,
  canUseInlineApi,
  formatNotionAiError,
  getNotionAiPresets,
  markdownToNoteBlocks,
  streamNotionInlineAi,
  summarizeGeneratedBlocks,
  type NotionAiActionId,
  type NotionAiPreset,
} from '../../lib/notionAi';
import { useI18n } from '../../lib/i18n';
import { POPOVER_ENTER, POPOVER_EXIT } from '../../lib/motion';
import { API_KEY_GUIDE_LINKS, InfoHint } from '../common/InfoHint';

export type NotionInlineAiMode = 'empty' | 'selection' | 'page';

export interface NotionInlineAiBarProps {
  mode: NotionInlineAiMode;
  aiConfig?: AiConfig;
  pageTitle: string;
  contextBefore: string;
  selectedText?: string;
  fullPageMarkdown?: string;
  /** 外部菜单直接指定动作时，挂载后自动触发流式生成（custom 则仅聚焦输入框） */
  initialAction?: NotionAiActionId | null;
  initialCustomPrompt?: string;
  onAcceptInsert: (markdown: string, blocks: NoteBlock[]) => void;
  onAcceptReplace?: (markdown: string, blocks: NoteBlock[]) => void;
  onClose: () => void;
  onOpenAiSettings?: () => void;
  /** 在笔记内就地保存 API 密钥或本地 Ollama 配置，保存即刻可用无需跳转 */
  onQuickSaveAiConfig?: (patch: Partial<AiConfig>) => Promise<void> | void;
  onSendToSidebar?: (prompt: string) => void;
  /** AI 伴学记忆插件注入的系统背景（关闭时为空） */
  aiMemoryPrompt?: string;
}

type BarPhase = 'idle' | 'streaming' | 'done';

const MODE_PRESET_IDS: Record<NotionInlineAiMode, NotionAiActionId[]> = {
  empty: ['continue', 'summarize', 'flashcards', 'todos', 'explain'],
  selection: ['polish', 'academic', 'simplify', 'explain', 'translate', 'flashcards'],
  page: ['summarize', 'flashcards', 'todos', 'academic', 'continue'],
};

const QUICK_REFINES: Array<{
  label: string;
  labelEn: string;
  instruction: string;
  instructionEn: string;
}> = [
  {
    label: '更精简',
    labelEn: 'Shorter',
    instruction: '请进一步精简压缩，去除冗余表述，只保留最核心信息。',
    instructionEn: 'Make it more concise: cut filler and keep only the core points.',
  },
  {
    label: '更详细',
    labelEn: 'More detailed',
    instruction: '请展开补充关键细节、推理步骤或直观示例，使内容更丰满。',
    instructionEn: 'Expand with key details, reasoning steps, or intuitive examples.',
  },
  {
    label: '更专业',
    labelEn: 'More professional',
    instruction: '请改写为更严谨、专业、结构清晰的书面学术风格。',
    instructionEn: 'Rewrite in a more rigorous, professional, clearly structured academic style.',
  },
];

/** English display names for cloud provider presets whose catalog names are localized. */
const PROVIDER_DISPLAY_NAMES_EN: Partial<Record<AiProviderPreset, string>> = {
  deepseek: 'DeepSeek',
  doubao: 'Doubao · Volcano Ark',
  qwen: 'Qwen · Bailian',
  kimi: 'Kimi · Moonshot',
  zhipu: 'Zhipu GLM',
  siliconflow: 'SiliconFlow',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
};

const PREVIEW_CALLOUT_STYLES: Record<string, { bg: string; border: string }> = {
  neutral: {
    bg: 'var(--surface-subtle)',
    border: 'var(--border-subtle)',
  },
  blue: {
    bg: 'color-mix(in srgb, var(--accent-primary) 8%, transparent)',
    border: 'color-mix(in srgb, var(--accent-primary) 20%, transparent)',
  },
  amber: {
    bg: 'color-mix(in srgb, var(--tone-ochre) 9%, transparent)',
    border: 'color-mix(in srgb, var(--tone-ochre) 22%, transparent)',
  },
  sage: {
    bg: 'color-mix(in srgb, var(--tone-sage) 9%, transparent)',
    border: 'color-mix(in srgb, var(--tone-sage) 22%, transparent)',
  },
  rose: {
    bg: 'color-mix(in srgb, var(--tone-terracotta) 8%, transparent)',
    border: 'color-mix(in srgb, var(--tone-terracotta) 20%, transparent)',
  },
};

/* -------------------------------------------------------------------------- */
/*  Structured Live Block Preview Renderer                                    */
/* -------------------------------------------------------------------------- */

const BlockPreviewList: React.FC<{
  blocks: NoteBlock[];
  rawText: string;
  isStreaming: boolean;
}> = ({ blocks, rawText, isStreaming }) => {
  const { t } = useI18n();
  const [expandedToggleIds, setExpandedToggleIds] = useState<Record<string, boolean>>({});

  // Compute numbered indices per indent level
  const numberedMap = useMemo(() => {
    const map = new Map<string, number>();
    const counters: Record<number, number> = {};
    for (const b of blocks) {
      if (b.type !== 'numbered') {
        Object.keys(counters).forEach((k) => delete counters[Number(k)]);
        continue;
      }
      const indent = Math.max(0, Math.min(3, b.indent ?? 0));
      for (const k of Object.keys(counters)) {
        if (Number(k) > indent) delete counters[Number(k)];
      }
      const next = (counters[indent] ?? 0) + 1;
      counters[indent] = next;
      map.set(b.id, next);
    }
    return map;
  }, [blocks]);

  if (blocks.length === 0) {
    return (
      <div className="whitespace-pre-wrap text-[13.5px] leading-[1.7] text-[var(--ink-secondary)]">
        {rawText || (isStreaming ? t('正在构思结构化内容…', 'Structuring content...') : '')}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {blocks.map((block) => {
        const indentPx =
          block.type === 'todo' || block.type === 'bullet' || block.type === 'numbered'
            ? Math.max(0, Math.min(3, block.indent ?? 0)) * 18
            : 0;

        if (block.type === 'heading1') {
          return (
            <h3
              key={block.id}
              className="pt-1.5 text-[18px] font-bold leading-[1.35] tracking-[-0.02em] text-[var(--ink-primary)]"
            >
              {block.content}
            </h3>
          );
        }

        if (block.type === 'heading2') {
          return (
            <h4
              key={block.id}
              className="pt-1 text-[15.5px] font-semibold leading-[1.4] tracking-[-0.015em] text-[var(--ink-primary)]"
            >
              {block.content}
            </h4>
          );
        }

        if (block.type === 'heading3') {
          return (
            <h5
              key={block.id}
              className="pt-0.5 text-[14px] font-semibold leading-[1.45] text-[var(--ink-primary)]"
            >
              {block.content}
            </h5>
          );
        }

        if (block.type === 'todo') {
          return (
            <div
              key={block.id}
              style={{ paddingLeft: indentPx ? `${indentPx}px` : undefined }}
              className="flex items-start gap-2 text-[13.5px] leading-[1.65]"
            >
              <span
                className={`mt-[4px] flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border ${
                  block.checked
                    ? 'border-[var(--tab-underline)] bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                    : 'border-[var(--border-strong)] bg-transparent'
                }`}
              >
                {block.checked && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
              </span>
              <span
                className={
                  block.checked
                    ? 'text-[var(--ink-muted)] line-through'
                    : 'text-[var(--ink-primary)]'
                }
              >
                {block.content}
              </span>
            </div>
          );
        }

        if (block.type === 'bullet') {
          return (
            <div
              key={block.id}
              style={{ paddingLeft: indentPx ? `${indentPx}px` : undefined }}
              className="flex items-start gap-2 text-[13.5px] leading-[1.65] text-[var(--ink-primary)]"
            >
              <span className="mt-[9px] h-[4.5px] w-[4.5px] shrink-0 rounded-full bg-[var(--ink-secondary)]" />
              <span className="min-w-0 flex-1">{block.content}</span>
            </div>
          );
        }

        if (block.type === 'numbered') {
          const num = numberedMap.get(block.id) ?? 1;
          return (
            <div
              key={block.id}
              style={{ paddingLeft: indentPx ? `${indentPx}px` : undefined }}
              className="flex items-start gap-2 text-[13.5px] leading-[1.65] text-[var(--ink-primary)]"
            >
              <span className="w-4 shrink-0 text-right text-[12.5px] font-medium tabular-nums text-[var(--ink-muted)]">
                {num}.
              </span>
              <span className="min-w-0 flex-1">{block.content}</span>
            </div>
          );
        }

        if (block.type === 'toggle') {
          const isOpen = Boolean(expandedToggleIds[block.id]);
          return (
            <div
              key={block.id}
              className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 px-2.5 py-2"
            >
              <button
                type="button"
                onClick={() =>
                  setExpandedToggleIds((prev) => ({
                    ...prev,
                    [block.id]: !prev[block.id],
                  }))
                }
                className="flex w-full cursor-pointer items-start gap-1.5 text-left text-[13px] font-medium leading-[1.55] text-[var(--ink-primary)]"
              >
                <ChevronRight
                  className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-150"
                  style={{ transform: isOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}
                />
                <span className="min-w-0 flex-1">{block.content}</span>
                <span className="shrink-0 rounded bg-[var(--surface-solid)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--ink-muted)]">
                  {t('折叠卡', 'Flashcard')}
                </span>
              </button>
              {(isOpen || isStreaming) && block.childrenText && (
                <div className="mt-1.5 ml-5 border-l border-[var(--border-strong)] pl-2.5 whitespace-pre-wrap text-[12.5px] leading-[1.6] text-[var(--ink-secondary)]">
                  {block.childrenText}
                </div>
              )}
            </div>
          );
        }

        if (block.type === 'callout') {
          const toneStyle =
            PREVIEW_CALLOUT_STYLES[block.calloutTone ?? 'neutral'] ??
            PREVIEW_CALLOUT_STYLES.neutral;
          return (
            <div
              key={block.id}
              className="flex items-start gap-2.5 rounded-[9px] px-3 py-2 text-[13px] leading-[1.62] text-[var(--ink-primary)]"
              style={{
                backgroundColor: toneStyle.bg,
                border: `1px solid ${toneStyle.border}`,
              }}
            >
              <span className="shrink-0 text-[14px] leading-[1.45]">
                {block.icon || '💡'}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap">{block.content}</span>
            </div>
          );
        }

        if (block.type === 'quote') {
          return (
            <div
              key={block.id}
              className="border-l-[2.5px] pl-3 text-[13.5px] leading-[1.65] text-[var(--ink-secondary)] italic whitespace-pre-wrap"
              style={{ borderColor: 'var(--tab-underline)' }}
            >
              {block.content}
            </div>
          );
        }

        if (block.type === 'code') {
          return (
            <div
              key={block.id}
              className="overflow-hidden rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-2.5 py-1 text-[10.5px] font-mono text-[var(--ink-muted)]">
                <span>{block.language || 'text'}</span>
              </div>
              <pre className="scroll-thin overflow-x-auto px-3 py-2 font-mono text-[12px] leading-[1.6] text-[var(--ink-primary)]">
                <code>{block.content}</code>
              </pre>
            </div>
          );
        }

        if (block.type === 'divider') {
          return (
            <div key={block.id} className="py-1.5">
              <div className="h-px w-full bg-[var(--border-strong)]" />
            </div>
          );
        }

        return (
          <p
            key={block.id}
            className="whitespace-pre-wrap text-[13.5px] leading-[1.7] text-[var(--ink-primary)]"
          >
            {block.content}
          </p>
        );
      })}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Main NotionInlineAiBar Component                                          */
/* -------------------------------------------------------------------------- */

export const NotionInlineAiBar: React.FC<NotionInlineAiBarProps> = ({
  mode,
  aiConfig,
  pageTitle,
  contextBefore,
  selectedText,
  fullPageMarkdown,
  initialAction,
  initialCustomPrompt,
  onAcceptInsert,
  onAcceptReplace,
  onClose,
  onOpenAiSettings,
  onQuickSaveAiConfig,
  onSendToSidebar,
  aiMemoryPrompt,
}) => {
  const { lang, t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const apiStatus = useMemo(() => canUseInlineApi(aiConfig, lang), [aiConfig, lang]);

  const [phase, setPhase] = useState<BarPhase>('idle');
  const [promptInput, setPromptInput] = useState(initialCustomPrompt ?? '');
  const [refineInput, setRefineInput] = useState('');
  const [output, setOutput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<NotionAiActionId>(
    initialAction ?? 'custom',
  );
  const [lastCustomPrompt, setLastCustomPrompt] = useState<string>(
    initialCustomPrompt ?? '',
  );
  const [setupExpanded, setSetupExpanded] = useState(false);
  const [setupTab, setSetupTab] = useState<'apikey' | 'local'>('apikey');
  const cloudPresets = useMemo(
    () => AI_PROVIDER_PRESETS.filter((p) => p.region !== 'local' && p.id !== 'custom'),
    [],
  );
  const initialCloudPreset = useMemo<AiProviderPreset>(() => {
    if (
      aiConfig?.providerPreset &&
      aiConfig.providerPreset !== 'ollama' &&
      aiConfig.providerPreset !== 'custom'
    ) {
      return aiConfig.providerPreset;
    }
    return 'deepseek';
  }, [aiConfig?.providerPreset]);
  const [quickProvider, setQuickProvider] = useState<AiProviderPreset>(initialCloudPreset);
  const [quickApiKey, setQuickApiKey] = useState(aiConfig?.apiKey ?? '');
  const [quickLocalUrl, setQuickLocalUrl] = useState(
    aiConfig?.providerPreset === 'ollama' && aiConfig.apiBaseUrl
      ? aiConfig.apiBaseUrl
      : 'http://127.0.0.1:11434/v1',
  );
  const [quickLocalModel, setQuickLocalModel] = useState(
    aiConfig?.providerPreset === 'ollama' && aiConfig.model ? aiConfig.model : 'qwen2.5:7b',
  );
  const [savingSetup, setSavingSetup] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const refineInputRef = useRef<HTMLInputElement | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const autoTriggeredRef = useRef(false);

  const visiblePresets = useMemo<NotionAiPreset[]>(() => {
    const ids = MODE_PRESET_IDS[mode];
    const presetMap = new Map(getNotionAiPresets(lang).map((p) => [p.id, p]));
    return ids
      .map((id) => presetMap.get(id))
      .filter((p): p is NotionAiPreset => Boolean(p));
  }, [lang, mode]);

  const parsedBlocks = useMemo(() => markdownToNoteBlocks(output), [output]);
  const summaryText = useMemo(() => {
    if (lang !== 'en') return summarizeGeneratedBlocks(parsedBlocks);
    if (parsedBlocks.length === 0) return 'Nothing to insert yet';
    const flashcardCount = parsedBlocks.filter((b) => b.type === 'toggle').length;
    const todoCount = parsedBlocks.filter((b) => b.type === 'todo').length;
    const codeCount = parsedBlocks.filter((b) => b.type === 'code').length;
    const calloutCount = parsedBlocks.filter((b) => b.type === 'callout').length;
    const highlights: string[] = [];
    if (flashcardCount > 0) {
      highlights.push(`${flashcardCount} flashcard${flashcardCount === 1 ? '' : 's'}`);
    }
    if (todoCount > 0) highlights.push(`${todoCount} to-do${todoCount === 1 ? '' : 's'}`);
    if (calloutCount > 0) {
      highlights.push(`${calloutCount} callout${calloutCount === 1 ? '' : 's'}`);
    }
    if (codeCount > 0) {
      highlights.push(`${codeCount} code block${codeCount === 1 ? '' : 's'}`);
    }
    const base = `Generated ${parsedBlocks.length} block${parsedBlocks.length === 1 ? '' : 's'}`;
    return highlights.length > 0 ? `${base} (${highlights.join(', ')})` : base;
  }, [lang, parsedBlocks]);

  // Abort any in-flight stream on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  // Auto-focus primary input in idle state
  useEffect(() => {
    if (phase === 'idle') {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 24);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [phase]);

  // Smoothly keep preview scrolled to bottom while streaming
  useEffect(() => {
    if (phase !== 'streaming') return;
    const el = previewScrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    if (nearBottom) {
      el.scrollTop = el.scrollHeight;
    }
  }, [output, phase]);

  const runGeneration = useCallback(
    async (params: {
      action: NotionAiActionId;
      customPrompt?: string;
      refineInstruction?: string;
      previousOutput?: string;
    }) => {
      if (!aiConfig || !apiStatus.ready) {
        setActiveAction(params.action);
        if (params.customPrompt) setLastCustomPrompt(params.customPrompt);
        setErrorMsg(
          apiStatus.reason ||
            t(
              '原地流式写作需配置 API Key 或启用本地 Ollama',
              'Inline streaming needs an API key or local Ollama enabled',
            ),
        );
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setActiveAction(params.action);
      if (params.customPrompt !== undefined) {
        setLastCustomPrompt(params.customPrompt);
      }
      setErrorMsg(null);
      setOutput('');
      setPhase('streaming');

      let accumulated = '';
      try {
        const finalText = await streamNotionInlineAi({
          ai: aiConfig,
          action: params.action,
          customPrompt: params.customPrompt,
          pageTitle,
          contextBefore,
          selectedText,
          fullPageMarkdown,
          refineInstruction: params.refineInstruction,
          previousOutput: params.previousOutput,
          extraSystemPrompt: aiMemoryPrompt,
          signal: controller.signal,
          onDelta: (chunk) => {
            if (!mountedRef.current || controller.signal.aborted) return;
            accumulated += chunk;
            setOutput(accumulated);
          },
        });

        if (!mountedRef.current) return;
        const resolved = (finalText || accumulated).trim();
        if (resolved) {
          setOutput(resolved);
          setPhase('done');
          setRefineInput('');
        } else {
          setErrorMsg(
            t(
              '模型返回内容为空，请重试或换一种表达',
              'The model returned an empty response. Try again or rephrase.',
            ),
          );
          setPhase('idle');
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const isAbort =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && /abort/i.test(err.name + err.message));

        if (isAbort) {
          if (accumulated.trim()) {
            setOutput(accumulated.trim());
            setPhase('done');
          } else {
            setPhase('idle');
          }
          return;
        }

        const message = formatNotionAiError(err, aiConfig, lang);
        setErrorMsg(message);
        setPhase(accumulated.trim() ? 'done' : 'idle');
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [
      aiConfig,
      apiStatus.ready,
      apiStatus.reason,
      contextBefore,
      fullPageMarkdown,
      lang,
      pageTitle,
      selectedText,
      t,
    ],
  );

  // Auto-run when launched directly from top toolbar preset (e.g. summarize / flashcards)
  useEffect(() => {
    if (autoTriggeredRef.current) return;
    if (!initialAction || initialAction === 'custom') return;
    autoTriggeredRef.current = true;
    if (apiStatus.ready) {
      void runGeneration({
        action: initialAction,
        customPrompt: initialCustomPrompt,
      });
    } else {
      setActiveAction(initialAction);
    }
  }, [apiStatus.ready, initialAction, initialCustomPrompt, runGeneration]);

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleSubmitIdle = useCallback(() => {
    const trimmed = promptInput.trim();
    if (!trimmed) return;
    void runGeneration({ action: 'custom', customPrompt: trimmed });
  }, [promptInput, runGeneration]);

  const handleSubmitRefine = useCallback(() => {
    const trimmed = refineInput.trim();
    if (!trimmed || !output.trim()) return;
    void runGeneration({
      action: activeAction,
      customPrompt: lastCustomPrompt,
      previousOutput: output,
      refineInstruction: trimmed,
    });
  }, [activeAction, lastCustomPrompt, output, refineInput, runGeneration]);

  const handleRetry = useCallback(() => {
    void runGeneration({
      action: activeAction,
      customPrompt: lastCustomPrompt || promptInput.trim() || undefined,
    });
  }, [activeAction, lastCustomPrompt, promptInput, runGeneration]);

  const handleAcceptInsert = useCallback(() => {
    const trimmed = output.trim();
    if (!trimmed) return;
    const blocks = markdownToNoteBlocks(trimmed);
    onAcceptInsert(trimmed, blocks);
  }, [onAcceptInsert, output]);

  const handleAcceptReplace = useCallback(() => {
    const trimmed = output.trim();
    if (!trimmed) return;
    const blocks = markdownToNoteBlocks(trimmed);
    if (onAcceptReplace) {
      onAcceptReplace(trimmed, blocks);
    } else {
      onAcceptInsert(trimmed, blocks);
    }
  }, [onAcceptInsert, onAcceptReplace, output]);

  const handleFallbackToSidebar = useCallback(() => {
    if (!onSendToSidebar) return;
    const prompt = buildSidebarFallbackPrompt({
      action: promptInput.trim() ? 'custom' : activeAction,
      customPrompt: promptInput.trim() || lastCustomPrompt || undefined,
      pageTitle,
      selectedText,
      contextBefore,
      fullPageMarkdown,
      lang,
    });
    onSendToSidebar(prompt);
    onClose();
  }, [
    activeAction,
    contextBefore,
    fullPageMarkdown,
    lang,
    lastCustomPrompt,
    onClose,
    onSendToSidebar,
    pageTitle,
    promptInput,
    selectedText,
  ]);

  const handleSaveQuickSetup = useCallback(async () => {
    if (!onQuickSaveAiConfig) {
      onOpenAiSettings?.();
      return;
    }
    setSavingSetup(true);
    setErrorMsg(null);
    try {
      if (setupTab === 'apikey') {
        const key = quickApiKey.trim();
        if (!key) {
          setErrorMsg(
            t(
              '请先粘贴你的 API 密钥，保存后即可原地流式生成',
              'Paste your API key first — once saved, you can generate inline.',
            ),
          );
          return;
        }
        const preset =
          cloudPresets.find((p) => p.id === quickProvider) ?? cloudPresets[0];
        const presetDisplayName =
          lang === 'en'
            ? PROVIDER_DISPLAY_NAMES_EN[preset.id] ?? preset.name
            : preset.name;
        await onQuickSaveAiConfig({
          mode: 'api',
          providerPreset: preset.id,
          apiBaseUrl: preset.apiBaseUrl,
          model: preset.defaultModel,
          apiKey: key,
          assistantName:
            presetDisplayName.split('·')[0].trim() || t('AI 导师', 'AI Tutor'),
        });
      } else {
        await onQuickSaveAiConfig({
          mode: 'api',
          providerPreset: 'ollama',
          apiBaseUrl: quickLocalUrl.trim() || 'http://127.0.0.1:11434/v1',
          model: quickLocalModel.trim() || 'qwen2.5:7b',
          apiKey: '',
          assistantName: t('Ollama 本地 AI', 'Ollama Local AI'),
        });
      }
      setSetupExpanded(false);
    } finally {
      if (mountedRef.current) setSavingSetup(false);
    }
  }, [
    cloudPresets,
    lang,
    onOpenAiSettings,
    onQuickSaveAiConfig,
    quickApiKey,
    quickLocalModel,
    quickLocalUrl,
    quickProvider,
    setupTab,
    t,
  ]);

  const handleBarKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Prevent block editor container from hijacking Ctrl+Z or arrow keys
      e.stopPropagation();
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (phase === 'streaming') {
          handleStop();
        } else {
          onClose();
        }
      }
    },
    [handleStop, onClose, phase],
  );

  const inputPlaceholder =
    mode === 'selection'
      ? t(
          '告诉 AI 如何改写选中内容，例如：精简成 3 条要点、译为英文…',
          'Tell AI how to rewrite the selection, e.g. condense into 3 key points, translate to English...',
        )
      : mode === 'page'
        ? t(
            '告诉 AI 基于整页做什么，例如：整理成康奈尔笔记、出 5 道思考题…',
            'Tell AI what to do with this page, e.g. turn it into Cornell notes, create 5 review questions...',
          )
        : t(
            '告诉 AI 要写什么，例如：整理成康奈尔笔记、出 5 道思考题…',
            'Tell AI what to write, e.g. Cornell notes, 5 review questions...',
          );

  const modeBadgeLabel =
    mode === 'selection'
      ? t('选区改写', 'Rewrite selection')
      : mode === 'page'
        ? t('整页生成', 'Page generation')
        : t('原地写作', 'Inline writing');

  const motionProps = prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0.12 },
      }
    : {
        initial: { opacity: 0, y: 6, scale: 0.99 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: 4, scale: 0.99 },
        transition: phase === 'idle' ? POPOVER_ENTER : POPOVER_EXIT,
      };

  return (
    <motion.div
      data-notion-inline-ai
      {...motionProps}
      onKeyDown={handleBarKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      className="notion-popover my-2 w-full overflow-hidden rounded-[13px]"
    >
      {/* ================================================================== */}
      {/*  1. Idle State: Prompt Input + Mode Presets + Fallback Strip       */}
      {/* ================================================================== */}
      {phase === 'idle' && (
        <div>
          {/* Top Input Row */}
          <div className="flex items-center gap-2 px-3 py-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>

            <input
              ref={inputRef}
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmitIdle();
                }
              }}
              placeholder={inputPlaceholder}
              className="selectable min-w-0 flex-1 border-0 bg-transparent text-[13.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/75"
            />

            {/* Model Badge */}
            <button
              type="button"
              onClick={() => {
                if (onQuickSaveAiConfig) {
                  setSetupExpanded((v) => !v);
                } else {
                  onOpenAiSettings?.();
                }
              }}
              disabled={!onQuickSaveAiConfig && !onOpenAiSettings}
              className="pressable hidden shrink-0 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ink-muted)] transition-[border-color,color] duration-150 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:cursor-default sm:inline-flex"
              title={t(
                `当前：${apiStatus.modelLabel}（点击快速切换 API 密钥或本地 AI）`,
                `Current: ${apiStatus.modelLabel} (click to quickly switch API key or local AI)`,
              )}
            >
              <span className="max-w-[118px] truncate">{apiStatus.modelLabel}</span>
            </button>

            {/* Submit Pill */}
            <button
              type="button"
              disabled={!promptInput.trim()}
              onClick={handleSubmitIdle}
              className="cta-pill pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] p-0"
              title={t('发送生成（Enter）', 'Generate (Enter)')}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('关闭（Esc）', 'Close (Esc)')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Selection Excerpt Context Chip */}
          {mode === 'selection' && selectedText?.trim() && (
            <div className="mx-3 mb-2 flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/65 px-2.5 py-1.5 text-[11.5px] text-[var(--ink-secondary)]">
              <span className="shrink-0 rounded bg-[var(--surface-solid)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {t('已选中', 'Selected')}
              </span>
              <span className="min-w-0 flex-1 truncate">{selectedText.trim()}</span>
            </div>
          )}

          {/* Error Notice (if any) */}
          {errorMsg && apiStatus.ready && (
            <div className="mx-3 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-2 text-[11.5px]">
              <div className="flex min-w-0 flex-1 items-start gap-2 text-[var(--tone-terracotta)]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 flex-1 leading-[1.5] break-words">{errorMsg}</span>
              </div>
              {(onOpenAiSettings || onSendToSidebar) && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {onOpenAiSettings && (
                    <button
                      type="button"
                      onClick={() => onOpenAiSettings()}
                      className="cta-pill pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11px]"
                    >
                      <Settings2 className="h-3 w-3" />
                      <span>{t('去配置模型', 'Configure model')}</span>
                    </button>
                  )}
                  {onSendToSidebar && (
                    <button
                      type="button"
                      onClick={handleFallbackToSidebar}
                      className="cta-secondary pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11px]"
                    >
                      <PanelRightOpen className="h-3 w-3" />
                      <span>{t('发到右侧 AI', 'Send to AI sidebar')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Quick Action Chips */}
          <div className="border-t border-[var(--border-subtle)] px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between text-[10.5px] text-[var(--ink-muted)]">
              <span className="font-medium">
                {t('快捷动作 · ', 'Quick actions · ')}
                {modeBadgeLabel}
              </span>
              <span>{t('Enter 生成 · Esc 关闭', 'Enter to generate · Esc to close')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visiblePresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    if (!apiStatus.ready) {
                      setActiveAction(preset.id);
                      return;
                    }
                    void runGeneration({
                      action: preset.id,
                      customPrompt: promptInput.trim() || undefined,
                    });
                  }}
                  className={`pressable inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] transition-colors ${
                    !apiStatus.ready && activeAction === preset.id
                      ? 'border-[var(--border-strong)] bg-[var(--surface-subtle)] font-medium text-[var(--ink-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                  }`}
                  title={preset.desc}
                >
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Non-blocking API Setup & Sidebar Fallback Strip */}
          {(!apiStatus.ready || setupExpanded) && (
            <div className="space-y-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/65 px-3 py-2.5">
              {/* Two-track selector: Recommended API Key vs Optional Local AI */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setSetupTab('apikey');
                    setErrorMsg(null);
                  }}
                  className="pressable flex cursor-pointer items-start gap-2 rounded-[9px] p-2.5 text-left transition-[background-color,box-shadow] duration-150"
                  style={{
                    backgroundColor:
                      setupTab === 'apikey' ? 'var(--surface-solid)' : 'transparent',
                    boxShadow:
                      setupTab === 'apikey'
                        ? '0 0 0 1.25px var(--ink-primary), var(--shadow-card)'
                        : 'inset 0 0 0 1px var(--border-subtle)',
                  }}
                >
                  <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-primary)]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                        {t('添加 API 密钥', 'Add API Key')}
                      </span>
                      <span className="rounded-full bg-[var(--ink-primary)] px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--surface-solid)]">
                        {t('推荐', 'Recommended')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--ink-muted)]">
                      {t(
                        '方便稳定 · 零环境部署 · 贴入即用',
                        'Reliable · Zero setup · Paste and go',
                      )}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSetupTab('local');
                    setErrorMsg(null);
                  }}
                  className="pressable flex cursor-pointer items-start gap-2 rounded-[9px] p-2.5 text-left transition-[background-color,box-shadow] duration-150"
                  style={{
                    backgroundColor:
                      setupTab === 'local' ? 'var(--surface-solid)' : 'transparent',
                    boxShadow:
                      setupTab === 'local'
                        ? '0 0 0 1.25px var(--ink-primary), var(--shadow-card)'
                        : 'inset 0 0 0 1px var(--border-subtle)',
                  }}
                >
                  <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                        {t('本地 AI（Ollama）', 'Local AI (Ollama)')}
                      </span>
                      <span className="rounded-full border border-[var(--border-subtle)] px-1.5 py-[1px] text-[9.5px] text-[var(--ink-muted)]">
                        {t('可选', 'Optional')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--ink-muted)]">
                      {t(
                        '需先在本机安装并运行 Ollama · 纯离线',
                        'Requires Ollama installed and running locally · Fully offline',
                      )}
                    </p>
                  </div>
                </button>
              </div>

              {/* Inline Quick Setup Form */}
              {setupTab === 'apikey' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {cloudPresets.map((p) => {
                      const active = quickProvider === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setQuickProvider(p.id)}
                          className={`pressable cursor-pointer rounded-[6px] border px-2 py-0.5 text-[11px] transition-colors ${
                            active
                              ? 'border-[var(--ink-primary)] bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                              : 'border-[var(--border-subtle)] bg-transparent text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {lang === 'en'
                            ? PROVIDER_DISPLAY_NAMES_EN[p.id] ?? p.name
                            : p.name}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="password"
                      value={quickApiKey}
                      onChange={(e) => setQuickApiKey(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveQuickSetup();
                        }
                      }}
                      placeholder={t(
                        '粘贴 API Key（sk-...，使用系统密钥链加密保存在本机）',
                        'Paste API key (sk-..., stored encrypted on this device via the system keychain)',
                      )}
                      className="selectable h-7.5 min-w-[200px] flex-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                    />
                    <InfoHint
                      title={t('怎么获取 API Key？', 'How to get an API Key')}
                      text={t(
                        '先点上方平台胶囊，再点下面对应官网链接申请以 sk- 开头的密钥贴进来即可。',
                        'Pick a provider above, open its official console below to create an sk- key, and paste it here.',
                      )}
                      links={API_KEY_GUIDE_LINKS}
                    />
                    <button
                      type="button"
                      disabled={savingSetup || !quickApiKey.trim()}
                      onClick={() => void handleSaveQuickSetup()}
                      className="cta-pill pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-[7px] px-3 text-[11.5px] disabled:opacity-45"
                    >
                      <Check className="h-3 w-3" />
                      <span>
                        {savingSetup
                          ? t('保存中…', 'Saving...')
                          : t('保存并使用', 'Save & use')}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={quickLocalUrl}
                    onChange={(e) => setQuickLocalUrl(e.target.value)}
                    placeholder="http://127.0.0.1:11434/v1"
                    className="selectable h-7.5 min-w-[170px] flex-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                  />
                  <input
                    type="text"
                    value={quickLocalModel}
                    onChange={(e) => setQuickLocalModel(e.target.value)}
                    placeholder={t('模型名，如 qwen2.5:7b', 'Model name, e.g. qwen2.5:7b')}
                    className="selectable h-7.5 w-[135px] rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                  />
                  <button
                    type="button"
                    disabled={savingSetup}
                    onClick={() => void handleSaveQuickSetup()}
                    className="cta-pill pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-[7px] px-3 text-[11.5px]"
                  >
                    <Check className="h-3 w-3" />
                    <span>
                      {savingSetup
                        ? t('保存中…', 'Saving...')
                        : t('启用本地 AI', 'Enable local AI')}
                    </span>
                  </button>
                </div>
              )}

              {/* Secondary links: Full Settings & Right Sidebar Fallback */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-[var(--ink-muted)]">
                <span>
                  {t(
                    '密钥仅保存在本机安全存储，不上传也不写入备份',
                    'Keys are stored only in local secure storage — never uploaded or written to backups',
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  {onOpenAiSettings && (
                    <button
                      type="button"
                      onClick={() => onOpenAiSettings()}
                      className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                    >
                      <Settings2 className="h-3 w-3" />
                      <span>{t('完整 AI 设置', 'Full AI settings')}</span>
                    </button>
                  )}
                  {onSendToSidebar && (
                    <button
                      type="button"
                      onClick={handleFallbackToSidebar}
                      className="cta-secondary pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11px]"
                    >
                      <PanelRightOpen className="h-3 w-3" />
                      <span>{t('发到右侧 AI 侧栏', 'Send to AI sidebar')}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/*  2. Streaming State: Live Structured Preview + Stop                */}
      {/* ================================================================== */}
      {phase === 'streaming' && (
        <div>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <motion.span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-[var(--ink-primary)]"
                animate={
                  prefersReducedMotion
                    ? { opacity: 0.85 }
                    : { opacity: [0.3, 1, 0.3], scale: [0.92, 1.08, 0.92] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 1.35, repeat: Infinity, ease: 'easeInOut' }
                }
              />
              <span className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                {t('AI 正在生成…', 'AI is writing...')}
              </span>
              <span className="hidden rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)] sm:inline">
                {apiStatus.modelLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={handleStop}
              className="cta-secondary pressable inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[11.5px]"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>{t('停止', 'Stop')}</span>
            </button>
          </div>

          <div
            ref={previewScrollRef}
            className="scroll-thin max-h-[300px] px-4 py-3"
          >
            <BlockPreviewList
              blocks={parsedBlocks}
              rawText={output}
              isStreaming={true}
            />
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/*  3. Done State: Block Summary + Preview + Decision & Refine Bar    */}
      {/* ================================================================== */}
      {phase === 'done' && (
        <div>
          {/* Top Summary Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--ink-primary)]" />
              <span className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                {summaryText}
              </span>
            </div>
            <span className="shrink-0 rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
              {apiStatus.modelLabel}
            </span>
          </div>

          {/* Preview Body */}
          <div
            ref={previewScrollRef}
            className="scroll-thin max-h-[300px] px-4 py-3"
          >
            <BlockPreviewList
              blocks={parsedBlocks}
              rawText={output}
              isStreaming={false}
            />
          </div>

          {/* Error Notice (if partial or refine error) */}
          {errorMsg && (
            <div className="mx-3.5 mb-2 flex items-center gap-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11.5px] text-[var(--tone-terracotta)]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{errorMsg}</span>
            </div>
          )}

          {/* Inline Follow-up Refine Input */}
          <div className="flex items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-3 py-1.5">
            <Sparkles className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />
            <input
              ref={refineInputRef}
              type="text"
              value={refineInput}
              onChange={(e) => setRefineInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmitRefine();
                }
              }}
              placeholder={t(
                '继续输入微调要求，例如：补充一个生活案例、再加 2 张折叠卡…',
                'Enter follow-up edits, e.g. add a real-life example, add 2 more flashcards...',
              )}
              className="selectable min-w-0 flex-1 border-0 bg-transparent text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/75"
            />
            {refineInput.trim() && (
              <button
                type="button"
                onClick={handleSubmitRefine}
                className="pressable inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--surface-solid)] px-2 text-[11px] font-medium text-[var(--ink-primary)] shadow-[0_0_0_1px_var(--border-subtle)] hover:bg-[var(--surface-subtle)]"
              >
                <CornerDownLeft className="h-3 w-3" />
                <span>{t('追改', 'Refine')}</span>
              </button>
            )}
          </div>

          {/* Decision & Quick Refine Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2">
            {/* Primary Accept Actions */}
            <div className="flex flex-wrap items-center gap-1.5">
              {mode === 'selection' && onAcceptReplace ? (
                <>
                  <button
                    type="button"
                    onClick={handleAcceptReplace}
                    className="cta-pill pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[12px]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{t('替换原文', 'Replace selection')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAcceptInsert}
                    className="cta-secondary pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-[12px]"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    <span>{t('插入下方', 'Insert below')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleAcceptInsert}
                  className="cta-pill pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[12px]"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{t('插入笔记', 'Insert into note')}</span>
                </button>
              )}

              <div className="mx-0.5 hidden h-4 w-px bg-[var(--border-subtle)] sm:block" />

              {/* Quick Refine Chips */}
              <button
                type="button"
                onClick={handleRetry}
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('重新生成一版', 'Regenerate a new version')}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t('再试一次', 'Try again')}</span>
              </button>
              {QUICK_REFINES.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() =>
                    void runGeneration({
                      action: activeAction,
                      customPrompt: lastCustomPrompt,
                      previousOutput: output,
                      refineInstruction:
                        lang === 'en' ? item.instructionEn : item.instruction,
                    })
                  }
                  className="pressable inline-flex h-7 cursor-pointer items-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 text-[11.5px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                >
                  {t(item.label, item.labelEn)}
                </button>
              ))}
            </div>

            {/* Discard */}
            <button
              type="button"
              onClick={onClose}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('丢弃结果（Esc）', 'Discard result (Esc)')}
            >
              <X className="h-3.5 w-3.5" />
              <span>{t('丢弃', 'Discard')}</span>
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
};
