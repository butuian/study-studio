/**
 * ============================================================================
 * [PART P17 · Add Custom Sidebar Tab Modal]  src/components/AddTabModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：让用户自己 3 秒往侧边栏添加自定义栏目（自由笔记清单板 或 内嵌在线学习网页），
 *       同时内置「让 AI 自主开发专属新窗口」一键复制指令入口。
 * ============================================================================
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Bookmark,
  Check,
  Code2,
  Copy,
  Globe,
  Languages,
  Layers,
  ListChecks,
  NotebookPen,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CustomTabIconId, CustomTabItem, CustomTabKind } from '../types/studio';
import { WEB_TOOL_PRESETS } from '../lib/scenes';
import { buildAiCustomizeWindowPrompt } from '../lib/aiProviders';
import { POPOVER_ENTER } from '../lib/motion';

export interface AddTabModalProps {
  projectDir: string;
  dataDir: string;
  resolvedTheme: 'paper' | 'ink';
  onClose: () => void;
  onCreate: (tab: Omit<CustomTabItem, 'id'>) => Promise<void>;
}

const ICON_OPTIONS: Array<{
  id: CustomTabIconId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'notebook', label: '笔记', Icon: NotebookPen },
  { id: 'languages', label: '语言', Icon: Languages },
  { id: 'code', label: '代码', Icon: Code2 },
  { id: 'checklist', label: '清单', Icon: ListChecks },
  { id: 'bookmark', label: '书签', Icon: Bookmark },
  { id: 'layers', label: '卡片', Icon: Layers },
  { id: 'sparkles', label: '灵感', Icon: Sparkles },
  { id: 'globe', label: '网页', Icon: Globe },
];

export const AddTabModal: React.FC<AddTabModalProps> = ({
  projectDir,
  dataDir,
  resolvedTheme,
  onClose,
  onCreate,
}) => {
  const [kind, setKind] = useState<CustomTabKind>('board');
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState<CustomTabIconId>('notebook');
  const [url, setUrl] = useState('https://');
  const [description, setDescription] = useState('');
  const [copiedAiCmd, setCopiedAiCmd] = useState(false);

  const isDark = resolvedTheme === 'ink';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    let cleanUrl = url.trim();
    if (kind === 'web') {
      if (!cleanUrl || cleanUrl === 'https://') return;
      if (!/^https?:\/\//i.test(cleanUrl)) cleanUrl = `https://${cleanUrl}`;
    }
    await onCreate({
      title: title.trim(),
      kind,
      icon,
      url: kind === 'web' ? cleanUrl : undefined,
      description: description.trim() || undefined,
    });
    onClose();
  };

  const handleCopyAiCustomize = async () => {
    const prompt = buildAiCustomizeWindowPrompt(projectDir || 'study-studio', dataDir);
    await window.study.setClipboardText(prompt);
    setCopiedAiCmd(true);
    window.setTimeout(() => setCopiedAiCmd(false), 1800);
    toast.success('已复制 AI 定制窗口指令，发给 WorkBuddy / Claude Code / Codex 即可');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: isDark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(15, 23, 42, 0.22)',
        backdropFilter: 'blur(2px)',
        WebkitBackdropFilter: 'blur(2px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.form
        onSubmit={(e) => void handleSubmit(e)}
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 6 }}
        transition={POPOVER_ENTER}
        className="surface-float flex w-full max-w-[540px] flex-col gap-4 rounded-[20px] p-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--ink-primary)]">
              添加自定义侧边栏栏目
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
              自由扩充你的学习工作台，随时可移除
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setKind('board');
              if (icon === 'globe') setIcon('notebook');
            }}
            className="pressable flex cursor-pointer flex-col gap-1 rounded-[14px] p-3 text-left"
            style={{
              backgroundColor: kind === 'board' ? 'var(--surface-solid)' : 'var(--surface-subtle)',
              boxShadow:
                kind === 'board'
                  ? '0 0 0 1.5px var(--accent-primary)'
                  : 'inset 0 0 0 1px var(--border-subtle)',
            }}
          >
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              自由清单 / 笔记板
            </span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              单词卡片、口语打卡、踩坑笔记、论文灵感
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setKind('web');
              setIcon('globe');
            }}
            className="pressable flex cursor-pointer flex-col gap-1 rounded-[14px] p-3 text-left"
            style={{
              backgroundColor: kind === 'web' ? 'var(--surface-solid)' : 'var(--surface-subtle)',
              boxShadow:
                kind === 'web'
                  ? '0 0 0 1.5px var(--accent-primary)'
                  : 'inset 0 0 0 1px var(--border-subtle)',
            }}
          >
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              内嵌在线学习网页
            </span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              词典、AnkiWeb、多邻国、飞书文档、白板等
            </span>
          </button>
        </div>

        {/* Quick Web Presets */}
        {kind === 'web' && (
          <div className="space-y-1.5">
            <span className="text-[11.5px] text-[var(--ink-muted)]">常用学习网页一键填入：</span>
            <div className="flex flex-wrap gap-1.5">
              {WEB_TOOL_PRESETS.map((p) => (
                <button
                  key={p.title}
                  type="button"
                  onClick={() => {
                    setTitle(p.title);
                    setUrl(p.url);
                    setIcon(p.icon);
                    setDescription(p.desc);
                  }}
                  className="pressable soft-pill-inset h-7 cursor-pointer rounded-full px-2.5 text-[11.5px] hover:text-[var(--ink-primary)]"
                >
                  {p.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-[var(--ink-primary)]">栏目名称</span>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={kind === 'web' ? '例如：剑桥词典 / 飞书笔记' : '例如：词句速记板 / 项目看板'}
              className="soft-pill-inset h-9.5 rounded-[11px] px-3 text-xs text-[var(--ink-primary)] outline-none"
            />
          </label>

          {kind === 'web' ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--ink-primary)]">网页地址 (URL)</span>
              <input
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://dictionary.cambridge.org/zhs/"
                className="soft-pill-inset h-9.5 rounded-[11px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--ink-primary)]">简介（可选）</span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="例如：记录高频英语地道表达与例句"
                className="soft-pill-inset h-9.5 rounded-[11px] px-3 text-xs text-[var(--ink-primary)] outline-none"
              />
            </label>
          )}
        </div>

        {/* Icon Picker */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[var(--ink-primary)]">选择图标</span>
          <div className="flex flex-wrap gap-1.5">
            {ICON_OPTIONS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setIcon(id)}
                className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11.5px]"
                style={{
                  backgroundColor: icon === id ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                  boxShadow:
                    icon === id
                      ? '0 0 0 1.5px var(--accent-primary)'
                      : 'inset 0 0 0 1px var(--border-subtle)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* AI Custom Window Callout */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[11.5px]">
          <span className="flex items-center gap-1.5 text-[var(--ink-secondary)]">
            <Terminal className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>想让 AI 为你定制专属复杂窗口（如背单词卡机/统计图）？</span>
          </span>
          <button
            type="button"
            onClick={() => void handleCopyAiCustomize()}
            className="pressable inline-flex cursor-pointer items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
          >
            {copiedAiCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copiedAiCmd ? '已复制指令' : '复制 AI 定制指令'}</span>
          </button>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="pressable soft-pill-inset h-9 cursor-pointer rounded-full px-4 text-xs"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!title.trim()}
            className="cta-pill pressable h-9 cursor-pointer px-5 text-xs disabled:opacity-40"
          >
            添加到侧边栏
          </button>
        </div>
      </motion.form>
    </motion.div>
  );
};
