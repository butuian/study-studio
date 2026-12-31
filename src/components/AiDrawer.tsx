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
  CalendarPlus,
  Check,
  Code2,
  Copy,
  FileUp,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  KeyRound,
  PanelRightClose,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AiChatMessage,
  AiConfig,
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
import { canUseInlineApi } from '../lib/notionAi';
import { SPRING_DRAWER } from '../lib/motion';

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
}) => {
  const reduceMotion = useReducedMotion();
  const ai = config.ai;
  const apiReady = canUseInlineApi(ai).ready;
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

  const cloudPresets = AI_PROVIDER_PRESETS.filter(
    (p) => p.region !== 'local' && p.id !== 'custom',
  );

  const handleSaveDrawerQuickKey = async () => {
    const key = quickApiKey.trim();
    if (!key) {
      toast.error('请先粘贴 API 密钥');
      return;
    }
    if (!onQuickSaveAiConfig) {
      onOpenAiSettings();
      return;
    }
    const preset = cloudPresets.find((p) => p.id === quickProvider) ?? cloudPresets[0];
    setSavingQuickKey(true);
    try {
      await onQuickSaveAiConfig({
        mode: 'api',
        providerPreset: preset.id,
        apiBaseUrl: preset.apiBaseUrl,
        model: preset.defaultModel,
        apiKey: key,
        assistantName: preset.name.split('·')[0].trim() || 'AI 导师',
      });
      setQuickApiKey('');
      toast.success(`已接入 ${preset.name}，现在可以直接提问了`);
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
          toast('请点击对话栏输入框后按 Ctrl+V 粘贴');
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
        toast('请点击对话栏输入框后按 Ctrl+V 粘贴');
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
        content: content || '请帮我分析这张截图。',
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
        const full = await streamOpenAiCompatibleChat({
          ai,
          messages: nextHistory,
          signal: controller.signal,
          onDelta: (chunk) => {
            accumulated += chunk;
            setStreamingReply(accumulated);
          },
        });
        const assistantMsg: AiChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: full.trim() || '（模型未返回内容）',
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
          const msg = err instanceof Error ? err.message : String(err);
          onSaveMessages([
            ...nextHistory,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              content: `请求失败：${msg}\n\n请检查右上角设置 ->「AI 助手接入」里的 Base URL、API Key 与模型名。`,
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
    [ai, draftImage, inputText, messages, onSaveMessages, streaming],
  );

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
    toast.success('已复制 AI 定制计划提示词');
  };

  const handleCopyWindowPrompt = async () => {
    const prompt = buildAiCustomizeWindowPrompt(projectDir || 'study-studio', dataDir);
    await window.study.setClipboardText(prompt);
    setCopiedCustomizePrompt(true);
    window.setTimeout(() => setCopiedCustomizePrompt(false), 1800);
    toast.success('已复制 AI 自主定制新窗口指令');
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
        ? '网页内嵌'
        : 'Agent 桥接';

  return (
    <motion.aside
      aria-label="AI 伴学侧栏"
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
        aria-label="拖动调整右侧对话栏宽度，向右甩动可收起"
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
            {ai.assistantName || 'AI 导师'}
          </span>

          <span className="max-w-[100px] truncate rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] text-[var(--ink-muted)]">
            {modeBadge}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void onPickPlanFile()}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title="上传计划文件"
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {ai.mode === 'api' && messages.length > 0 && (
            <button
              type="button"
              onClick={() => onSaveMessages([])}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="清空对话记录"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {ai.mode === 'webview' && (
            <button
              type="button"
              onClick={handleReloadActiveWebview}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="刷新网页"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAiSettings}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title="AI 助手设置"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title="收起侧栏"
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
                      AI 学习规划与答疑
                    </p>
                    <p className="mt-1 max-w-[280px] text-[12px] leading-relaxed text-[var(--ink-muted)]">
                      已接入 {ai.model || '兼容模型'}，可直接提问、截题答疑或一键生成并导入学习计划。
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
                        <span>定制学习计划模板</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onPickPlanFile()}
                        className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px]"
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        <span>上传计划文件</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>切换模型</span>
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
                            快速接入 AI 助手
                          </p>
                          <span className="rounded-full bg-[var(--ink-primary)] px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--surface-solid)]">
                            推荐 API 密钥
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                          粘贴 API 密钥即刻开启流式对话与笔记原地 AI（方便稳定、零环境配置）；也可免 Key 切到网页版。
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
                            {p.name}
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
                        placeholder="粘贴 API Key (sk-...)"
                        className="selectable h-8 min-w-0 flex-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                      />
                      <button
                        type="button"
                        disabled={savingQuickKey || !quickApiKey.trim()}
                        onClick={() => void handleSaveDrawerQuickKey()}
                        className="cta-pill pressable inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[11.5px] disabled:opacity-45"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{savingQuickKey ? '保存中…' : '保存'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                      <span className="text-[11px] text-[var(--ink-muted)]">或者免 Key 使用：</span>
                      <button
                        type="button"
                        onClick={() => onQuickSwitchWebview('豆包 AI', 'https://www.doubao.com/chat/')}
                        className="cta-secondary pressable h-6.5 cursor-pointer rounded-[6px] px-2 text-[11px]"
                      >
                        豆包网页版
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickSwitchWebview('DeepSeek', 'https://chat.deepseek.com')}
                        className="cta-secondary pressable h-6.5 cursor-pointer rounded-[6px] px-2 text-[11px]"
                      >
                        DeepSeek 网页版
                      </button>
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="pressable ml-auto h-6.5 cursor-pointer rounded-[6px] px-2 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      >
                        本地 Ollama / 更多设置
                      </button>
                    </div>
                  </div>
                )
              )}

              {messages.map((msg) => {
                const planJson =
                  msg.role === 'assistant' ? extractStudyPlanJson(msg.content) : null;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-1.5 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`selectable max-w-[92%] rounded-[14px] px-3.5 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words ${
                        msg.role === 'user'
                          ? 'bg-[var(--sidebar-active)] text-[var(--ink-primary)]'
                          : 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-primary)]'
                      }`}
                    >
                      {msg.imageDataUrl && (
                        <img
                          src={msg.imageDataUrl}
                          alt="学习截图"
                          className="mb-2 max-h-44 rounded-[8px] border border-[var(--border-subtle)] object-contain"
                        />
                      )}
                      {msg.content}
                    </div>

                    {planJson && (
                      <button
                        type="button"
                        disabled={applyingPlanId === msg.id}
                        onClick={() => void handleApplyPlanFromMessage(msg.id, planJson)}
                        className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3.5 text-[12px]"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        <span>
                          {applyingPlanId === msg.id ? '正在应用…' : '一键应用为我的学习计划'}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}

              {streaming && (
                <div className="flex flex-col items-start gap-1.5">
                  <div className="selectable max-w-[92%] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words text-[var(--ink-primary)]">
                    {streamingReply || '正在思考…'}
                  </div>
                </div>
              )}
            </div>

            {/* Composer */}
            <div
              className="shrink-0 border-t p-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {draftImage && (
                <div className="mb-2 flex items-center gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-1.5">
                  <img
                    src={draftImage}
                    alt="待发送截图"
                    className="h-10 w-14 rounded-[6px] object-cover"
                  />
                  <span className="flex items-center gap-1 text-[11.5px] text-[var(--ink-secondary)]">
                    <ImageIcon className="h-3.5 w-3.5" />
                    已附带截题图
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
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendApiMessage();
                    }
                  }}
                  placeholder="输入问题，或让 AI 制定学习计划…（Enter 发送，Shift+Enter 换行）"
                  className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-1.5 py-1 text-[12.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
                />
                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    className="pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--tone-terracotta)] text-white"
                    title="停止生成"
                  >
                    <Square className="h-3 w-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!inputText.trim() && !draftImage}
                    onClick={() => void handleSendApiMessage()}
                    className="cta-pill pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center p-0 disabled:opacity-40"
                    title="发送"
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
                {[
                  { name: '豆包', url: 'https://www.doubao.com/chat/' },
                  { name: 'DeepSeek', url: 'https://chat.deepseek.com' },
                  { name: 'Kimi', url: 'https://kimi.moonshot.cn' },
                  { name: '千问', url: 'https://tongyi.aliyun.com/qianwen/' },
                  { name: '元宝', url: 'https://yuanbao.tencent.com/' },
                ].map((site) => {
                  const isCur = (ai.webviewUrl || '').includes(
                    site.url.replace(/^https?:\/\//, '').split('/')[0],
                  );
                  return (
                    <button
                      key={site.name}
                      type="button"
                      onClick={() => onQuickSwitchWebview(site.name, site.url)}
                      className="pressable h-6 cursor-pointer rounded-full px-2 text-[11px]"
                      style={{
                        backgroundColor: isCur ? 'var(--sidebar-active)' : 'transparent',
                        color: isCur ? 'var(--ink-primary)' : 'var(--ink-muted)',
                        fontWeight: isCur ? 600 : 400,
                      }}
                    >
                      {site.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyAgentPrompt()}
                  className="pressable soft-pill-inset inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px]"
                  title="复制计划提示词，直接粘贴给网页 AI 并附带课表/书单文件"
                >
                  {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>计划提示词</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onPickPlanFile()}
                  className="pressable soft-pill-inset inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px]"
                  title="上传 AI 生成的 .json / .md / .txt 学习计划文件"
                >
                  <FileUp className="h-3 w-3" />
                  <span>上传计划</span>
                </button>
              </div>
            </div>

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
                外部 Agent 文件协议桥接
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                你可以直接让本机任意编程 Agent 读写{' '}
                <code className="font-mono text-[var(--ink-primary)]">data/schedule.json</code>
                ，保存后客户端会自动热更新。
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
                  <span>{copiedPrompt ? '已复制提示词' : '复制定制计划提示词'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onPickPlanFile()}
                  className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px]"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span>上传计划文件</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenDataFolder}
                  className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>打开 data/ 目录</span>
                </button>
              </div>
            </div>

            <div className="glass-panel space-y-2.5 p-4">
              <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                让 AI 自主开发专属新窗口
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                想要背单词翻卡、番茄钟统计或代码练习沙盒？复制下方指令发给任意 Agent，即可按规范扩展模块。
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
                <span>{copiedCustomizePrompt ? '已复制定制指令' : '复制 AI 定制窗口指令'}</span>
              </button>
            </div>

            <div className="glass-panel space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                  粘贴整段 AI 回复或 JSON 导入计划
                </p>
                <button
                  type="button"
                  onClick={() => setManualPlanOpen((v) => !v)}
                  className="cursor-pointer text-[11.5px] font-medium text-[var(--ink-primary)] hover:opacity-75"
                >
                  {manualPlanOpen ? '收起' : '展开输入框'}
                </button>
              </div>
              {manualPlanOpen && (
                <div className="space-y-2">
                  <textarea
                    rows={8}
                    value={manualPlanJson}
                    onChange={(e) => setManualPlanJson(e.target.value)}
                    placeholder='直接粘贴 AI 回复的整段内容或 {"days": [...]} JSON，会自动提取…'
                    className="w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!manualPlanJson.trim()}
                    onClick={() => void handleManualImport()}
                    className="cta-pill pressable h-8 cursor-pointer px-4 text-[12px] disabled:opacity-40"
                  >
                    自动提取并导入排期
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
