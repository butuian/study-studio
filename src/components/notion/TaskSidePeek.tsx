/**
 * ============================================================================
 * [PART P13b · Notion Side-Peek Task Drawer]  src/components/notion/TaskSidePeek.tsx
 * ----------------------------------------------------------------------------
 * 职责：仿 Notion Database 的「Open in side peek」右侧半页滑出详情面板。
 *       支持无边框大标题实时编辑、Notion 属性表（状态/排期日期/类型/时长/课程链接）、
 *       多行任务说明自动保存、关联本地视频与配套 PDF 直达，以及一键跳转笔记与向 AI 提问。
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronsRight,
  CircleDot,
  Clock,
  ExternalLink,
  FileText,
  Layers,
  Link2,
  NotebookPen,
  Play,
  Sparkles,
  Tag,
  Trash2,
  Tv,
  Video,
  X,
} from 'lucide-react';
import type {
  CourseUnit,
  DayPlan,
  FocusTarget,
  PdfBook,
  ProgressData,
  TaskBlock,
  TaskBlockType,
  VideoItem,
} from '../../types/studio';
import {
  STAGE_META,
  formatDateShort,
  formatDurationLabel,
  formatMinLabel,
  todayIso,
} from '../../lib/format';
import type { SceneMeta } from '../../lib/scenes';
import { EASE_OUT_STRONG, SPRING_DRAWER } from '../../lib/motion';

export interface TaskSidePeekProps {
  open: boolean;
  day: DayPlan | null;
  block: TaskBlock | null;
  unit?: CourseUnit;
  videos: VideoItem[];
  primaryBook?: PdfBook;
  secondaryBook?: PdfBook;
  progress: ProgressData;
  sceneMeta: SceneMeta;
  onClose: () => void;
  onToggleDone: (date: string, block: TaskBlock) => void;
  onUpdateBlock: (
    date: string,
    blockId: string,
    patch: Partial<Pick<TaskBlock, 'title' | 'subtitle' | 'estimatedMin' | 'type' | 'webUrl'>>,
    toastLabel?: string,
  ) => Promise<void> | void;
  onMoveBlock: (fromDate: string, blockId: string, targetDate: string) => Promise<void> | void;
  onDeleteBlock: (date: string, blockId: string) => Promise<void> | void;
  onOpenFocus: (day: DayPlan, block: TaskBlock, override?: FocusTarget) => void;
  onOpenTaskNote?: (day: DayPlan, block: TaskBlock) => void;
  onAskAi?: (prompt: string) => void;
  onLocateDay?: (date: string) => void;
}

const BILI_URL_RE = /bilibili\.com|b23\.tv/i;
const BLOCK_TYPES: TaskBlockType[] = ['lecture', 'exercise', 'drill', 'review'];
const DURATION_PRESETS = [25, 45, 60, 90];

export const TASK_TYPE_STYLE: Record<
  TaskBlockType,
  { color: string; bg: string; dot: string }
> = {
  lecture: {
    color: 'var(--m3-seg-lecture)',
    bg: 'color-mix(in srgb, var(--m3-seg-lecture) 12%, transparent)',
    dot: 'var(--m3-seg-lecture)',
  },
  exercise: {
    color: 'var(--tone-ochre)',
    bg: 'color-mix(in srgb, var(--tone-ochre) 13%, transparent)',
    dot: 'var(--tone-ochre)',
  },
  drill: {
    color: 'var(--tone-sage)',
    bg: 'color-mix(in srgb, var(--tone-sage) 13%, transparent)',
    dot: 'var(--tone-sage)',
  },
  review: {
    color: 'var(--tone-terracotta)',
    bg: 'color-mix(in srgb, var(--tone-terracotta) 13%, transparent)',
    dot: 'var(--tone-terracotta)',
  },
};

function addDaysToIso(iso: string, offset: number): string {
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setDate(dt.getDate() + offset);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildAskPrompt(day: DayPlan, block: TaskBlock, typeLabel: string): string {
  const lines = [
    `我正在推进 ${day.date} 的学习任务：「${block.title}」（${typeLabel}，预计 ${block.estimatedMin} 分钟）。`,
  ];
  if (block.subtitle) lines.push(`任务说明：${block.subtitle}`);
  if (block.webUrl) lines.push(`课程链接：${block.webUrl}`);
  lines.push('请帮我梳理这项任务的核心学习要点、执行拆解，并随时解答我的疑问。');
  return lines.join('\n');
}

export const TaskSidePeek: React.FC<TaskSidePeekProps> = ({
  open,
  day,
  block,
  unit,
  videos,
  primaryBook,
  secondaryBook,
  progress,
  sceneMeta,
  onClose,
  onToggleDone,
  onUpdateBlock,
  onMoveBlock,
  onDeleteBlock,
  onOpenFocus,
  onOpenTaskNote,
  onAskAi,
  onLocateDay,
}) => {
  const reduceMotion = useReducedMotion();
  const [titleDraft, setTitleDraft] = useState('');
  const [subtitleDraft, setSubtitleDraft] = useState('');
  const [minDraft, setMinDraft] = useState('30');
  const [urlDraft, setUrlDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savedPulse, setSavedPulse] = useState(false);

  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const subtitleRef = useRef<HTMLTextAreaElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  // Sync drafts whenever selected block changes
  useEffect(() => {
    if (!block) return;
    setTitleDraft(block.title);
    setSubtitleDraft(block.subtitle ?? '');
    setMinDraft(String(block.estimatedMin));
    setUrlDraft(block.webUrl ?? '');
    setConfirmDelete(false);
  }, [block?.id, block?.title, block?.subtitle, block?.estimatedMin, block?.webUrl]);

  // Auto-size textareas
  useEffect(() => {
    if (titleRef.current) {
      titleRef.current.style.height = 'auto';
      titleRef.current.style.height = `${titleRef.current.scrollHeight}px`;
    }
  }, [titleDraft, open]);

  useEffect(() => {
    if (subtitleRef.current) {
      subtitleRef.current.style.height = 'auto';
      subtitleRef.current.style.height = `${Math.max(88, subtitleRef.current.scrollHeight)}px`;
    }
  }, [subtitleDraft, open]);

  // Escape to close
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') {
          (document.activeElement as HTMLElement).blur();
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!confirmDelete) return;
    const t = window.setTimeout(() => setConfirmDelete(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmDelete]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const flashSaved = useCallback(() => {
    setSavedPulse(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedPulse(false);
      savedTimerRef.current = null;
    }, 1500);
  }, []);

  const commitTitle = useCallback(() => {
    if (!day || !block) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(block.title);
      return;
    }
    if (trimmed !== block.title) {
      void onUpdateBlock(day.date, block.id, { title: trimmed }, '已更新任务标题');
      flashSaved();
    }
  }, [day, block, titleDraft, onUpdateBlock, flashSaved]);

  const commitSubtitle = useCallback(() => {
    if (!day || !block) return;
    const trimmed = subtitleDraft.trim();
    if (trimmed !== (block.subtitle ?? '')) {
      void onUpdateBlock(day.date, block.id, { subtitle: trimmed }, '已保存任务说明');
      flashSaved();
    }
  }, [day, block, subtitleDraft, onUpdateBlock, flashSaved]);

  const commitMinutes = useCallback(
    (nextVal?: number) => {
      if (!day || !block) return;
      const parsed = nextVal ?? Number(minDraft);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setMinDraft(String(block.estimatedMin));
        return;
      }
      const clamped = Math.max(5, Math.min(600, Math.round(parsed)));
      setMinDraft(String(clamped));
      if (clamped !== block.estimatedMin) {
        void onUpdateBlock(day.date, block.id, { estimatedMin: clamped }, '已更新预计时长');
        flashSaved();
      }
    },
    [day, block, minDraft, onUpdateBlock, flashSaved],
  );

  const commitUrl = useCallback(() => {
    if (!day || !block) return;
    const trimmed = urlDraft.trim();
    if (trimmed !== (block.webUrl ?? '')) {
      void onUpdateBlock(day.date, block.id, { webUrl: trimmed }, trimmed ? '已关联课程链接' : '已清除链接');
      flashSaved();
    }
  }, [day, block, urlDraft, onUpdateBlock, flashSaved]);

  const handleMove = useCallback(
    (targetDate: string) => {
      if (!day || !block || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return;
      if (targetDate === day.date) return;
      void onMoveBlock(day.date, block.id, targetDate);
      flashSaved();
    },
    [day, block, onMoveBlock, flashSaved],
  );

  const today = todayIso();
  const tomorrow = useMemo(() => addDaysToIso(today, 1), [today]);

  const books = useMemo(() => {
    const list: Array<{ book: PdfBook; role: string }> = [];
    if (primaryBook) list.push({ book: primaryBook, role: '主教材 / 讲义' });
    if (secondaryBook && secondaryBook.id !== primaryBook?.id) {
      list.push({ book: secondaryBook, role: '配套解析 / 辅册' });
    }
    return list;
  }, [primaryBook, secondaryBook]);

  const isBili = Boolean(urlDraft.trim() && BILI_URL_RE.test(urlDraft.trim()));
  const stageMeta = day ? STAGE_META[day.phase] : undefined;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && day && block && (
        <div
          className="fixed top-[36px] right-0 bottom-0 left-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`任务详情：${block.title}`}
        >
          {/* Subtle click-outside scrim (keeps underlying database visible like Notion) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.16, ease: EASE_OUT_STRONG }}
            onClick={onClose}
            className="absolute inset-0 bg-black/[0.08] dark:bg-black/[0.28]"
          />

          {/* Side Peek Drawer */}
          <motion.aside
            initial={reduceMotion ? { opacity: 0 } : { x: 460, opacity: 0.92 }}
            animate={reduceMotion ? { opacity: 1 } : { x: 0, opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { x: 460, opacity: 0.9 }}
            transition={reduceMotion ? { duration: 0.12 } : SPRING_DRAWER}
            className="notion-peek relative z-10 flex h-full w-full max-w-[448px] flex-col overflow-hidden"
          >
            {/* Top Utility Bar */}
            <header className="flex h-[44px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  title="收起详情面板 (Esc)"
                  aria-label="收起详情面板"
                >
                  <ChevronsRight className="h-4 w-4" />
                </button>
                <div className="flex min-w-0 items-center gap-1 text-[12px] text-[var(--ink-muted)]">
                  <span>计划</span>
                  <span className="opacity-45">/</span>
                  <button
                    type="button"
                    onClick={() => {
                      onLocateDay?.(day.date);
                      onClose();
                    }}
                    className="cursor-pointer truncate rounded-[4px] px-1 py-0.5 tabular-nums font-medium text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                    title="定位到当天视图"
                  >
                    {day.date}
                  </button>
                </div>
                {savedPulse && (
                  <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--tone-sage)]">
                    <Check className="h-2.5 w-2.5" />
                    已保存
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpenFocus(day, block)}
                  className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--cta-bg)] px-2.5 text-[11.5px] font-medium text-[var(--cta-fg)] transition-[opacity,transform] duration-150 hover:opacity-90"
                  title="立即进入放映室或资料阅读"
                >
                  <Play className="h-3 w-3" />
                  <span>学习</span>
                </button>

                {onOpenTaskNote && (
                  <button
                    type="button"
                    onClick={() => onOpenTaskNote(day, block)}
                    className="pressable flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                    title="打开或创建该任务的 Notion 笔记页"
                  >
                    <NotebookPen className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">笔记</span>
                  </button>
                )}

                {onAskAi && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAi(buildAskPrompt(day, block, sceneMeta.blockLabels[block.type].label))
                    }
                    className="pressable flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                    title="将该任务上下文发送给 AI 助手"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">问 AI</span>
                  </button>
                )}

                {confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      void onDeleteBlock(day.date, block.id);
                      onClose();
                    }}
                    className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-semibold transition-[background-color] duration-150"
                    style={{
                      backgroundColor: 'var(--m3-danger-soft)',
                      color: 'var(--tone-terracotta)',
                    }}
                    title="再次点击确认删除"
                  >
                    确认删除
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--m3-danger-soft)] hover:text-[var(--tone-terracotta)]"
                    title="删除任务"
                    aria-label="删除任务"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  title="关闭 (Esc)"
                  aria-label="关闭"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </header>

            {/* Scrollable Body */}
            <div className="scroll-thin flex-1 space-y-6 px-6 py-6">
              {/* Notion Page Title */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[5px] px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: TASK_TYPE_STYLE[block.type].bg,
                      color: TASK_TYPE_STYLE[block.type].color,
                    }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: TASK_TYPE_STYLE[block.type].dot }}
                    />
                    {sceneMeta.blockLabels[block.type].label}
                  </span>
                  {stageMeta && (
                    <span className="inline-flex items-center rounded-[5px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]">
                      {stageMeta.shortLabel}
                    </span>
                  )}
                  {block.done && (
                    <span
                      className="inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--tone-sage) 14%, transparent)',
                        color: 'var(--tone-sage)',
                      }}
                    >
                      <Check className="h-3 w-3" />
                      已完成
                    </span>
                  )}
                </div>

                <textarea
                  ref={titleRef}
                  rows={1}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      commitTitle();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      setTitleDraft(block.title);
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="无标题任务"
                  className={`selectable w-full resize-none overflow-hidden bg-transparent text-[22px] leading-[1.3] font-semibold tracking-[-0.024em] outline-none placeholder:text-[var(--ink-muted)]/60 ${
                    block.done ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink-primary)]'
                  }`}
                />
              </div>

              {/* Notion Property Table */}
              <section aria-label="任务属性" className="space-y-1">
                {/* 1. Status */}
                <div className="grid grid-cols-[106px_minmax(0,1fr)] items-center gap-2 rounded-[7px] px-1.5 py-1.5 transition-[background-color] duration-150 hover:bg-[var(--surface-subtle)]/70">
                  <span className="flex items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                    <CircleDot className="h-3.5 w-3.5 shrink-0" />
                    状态
                  </span>
                  <div>
                    <button
                      type="button"
                      onClick={() => onToggleDone(day.date, block)}
                      className="pressable inline-flex h-7 cursor-pointer items-center gap-2 rounded-[6px] px-2.5 text-[12px] font-medium transition-[background-color,color] duration-150"
                      style={
                        block.done
                          ? {
                              backgroundColor:
                                'color-mix(in srgb, var(--tone-sage) 14%, transparent)',
                              color: 'var(--tone-sage)',
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              color: 'var(--ink-primary)',
                            }
                      }
                    >
                      <span
                        className="flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border"
                        style={
                          block.done
                            ? {
                                backgroundColor: 'var(--tone-sage)',
                                borderColor: 'var(--tone-sage)',
                                color: '#FFFFFF',
                              }
                            : {
                                borderColor: 'var(--border-strong)',
                              }
                        }
                      >
                        {block.done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                      </span>
                      <span>{block.done ? '已完成' : '未完成'}</span>
                    </button>
                  </div>
                </div>

                {/* 2. Scheduled Date (move_block) */}
                <div className="grid grid-cols-[106px_minmax(0,1fr)] items-start gap-2 rounded-[7px] px-1.5 py-1.5 transition-[background-color] duration-150 hover:bg-[var(--surface-subtle)]/70">
                  <span className="flex h-7 items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                    排期日期
                  </span>
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="date"
                        value={day.date}
                        onChange={(e) => handleMove(e.target.value)}
                        className="h-7 cursor-pointer rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 tabular-nums text-[12px] text-[var(--ink-primary)] outline-none transition-[border-color] duration-150 focus:border-[var(--border-strong)]"
                      />
                      <span className="text-[11.5px] text-[var(--ink-muted)]">
                        {formatDateShort(day.date)} · {day.weekday}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {day.date !== today && (
                        <button
                          type="button"
                          onClick={() => handleMove(today)}
                          className="pressable cursor-pointer rounded-[5px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:text-[var(--ink-primary)]"
                        >
                          移至今天
                        </button>
                      )}
                      {day.date !== tomorrow && (
                        <button
                          type="button"
                          onClick={() => handleMove(tomorrow)}
                          className="pressable cursor-pointer rounded-[5px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:text-[var(--ink-primary)]"
                        >
                          移至明天
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleMove(addDaysToIso(day.date, 1))}
                        className="pressable cursor-pointer rounded-[5px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:text-[var(--ink-primary)]"
                      >
                        顺延 +1 天
                      </button>
                    </div>
                  </div>
                </div>

                {/* 3. Task Type (4 Morandi Pills) */}
                <div className="grid grid-cols-[106px_minmax(0,1fr)] items-start gap-2 rounded-[7px] px-1.5 py-1.5 transition-[background-color] duration-150 hover:bg-[var(--surface-subtle)]/70">
                  <span className="flex h-7 items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                    <Tag className="h-3.5 w-3.5 shrink-0" />
                    任务类型
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {BLOCK_TYPES.map((t) => {
                      const active = block.type === t;
                      const style = TASK_TYPE_STYLE[t];
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            if (t !== block.type) {
                              void onUpdateBlock(day.date, block.id, { type: t }, '已更改任务类型');
                              flashSaved();
                            }
                          }}
                          className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] font-medium transition-[box-shadow,opacity,background-color] duration-150"
                          style={{
                            backgroundColor: active ? style.bg : 'var(--surface-subtle)',
                            color: active ? style.color : 'var(--ink-secondary)',
                            boxShadow: active ? `inset 0 0 0 1px ${style.color}` : 'none',
                            opacity: active ? 1 : 0.78,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: style.dot }}
                          />
                          <span>{sceneMeta.blockLabels[t].label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Estimated Duration */}
                <div className="grid grid-cols-[106px_minmax(0,1fr)] items-start gap-2 rounded-[7px] px-1.5 py-1.5 transition-[background-color] duration-150 hover:bg-[var(--surface-subtle)]/70">
                  <span className="flex h-7 items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    预计时长
                  </span>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => commitMinutes(Math.max(5, block.estimatedMin - 5))}
                        className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-base)] text-[13px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        aria-label="减少 5 分钟"
                      >
                        −
                      </button>
                      <div className="flex h-7 items-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 focus-within:border-[var(--border-strong)]">
                        <input
                          type="number"
                          min={5}
                          max={600}
                          step={5}
                          value={minDraft}
                          onChange={(e) => setMinDraft(e.target.value)}
                          onBlur={() => commitMinutes()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              commitMinutes();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              setMinDraft(String(block.estimatedMin));
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-12 bg-transparent text-center tabular-nums text-[12.5px] font-medium text-[var(--ink-primary)] outline-none"
                        />
                        <span className="text-[11px] text-[var(--ink-muted)]">分钟</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => commitMinutes(Math.min(600, block.estimatedMin + 5))}
                        className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-base)] text-[13px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        aria-label="增加 5 分钟"
                      >
                        +
                      </button>
                      <span className="ml-1 tabular-nums text-[11.5px] text-[var(--ink-muted)]">
                        ({formatMinLabel(block.estimatedMin)})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {DURATION_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => commitMinutes(preset)}
                          className={`pressable cursor-pointer rounded-[5px] px-2 py-0.5 tabular-nums text-[11px] transition-[background-color,color] duration-150 ${
                            block.estimatedMin === preset
                              ? 'bg-[var(--cta-bg)] font-medium text-[var(--cta-fg)]'
                              : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {preset}m
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 5. Course / Web URL */}
                <div className="grid grid-cols-[106px_minmax(0,1fr)] items-start gap-2 rounded-[7px] px-1.5 py-1.5 transition-[background-color] duration-150 hover:bg-[var(--surface-subtle)]/70">
                  <span className="flex h-7 items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                    课程链接
                  </span>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={urlDraft}
                        onChange={(e) => setUrlDraft(e.target.value)}
                        onBlur={commitUrl}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            commitUrl();
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            setUrlDraft(block.webUrl ?? '');
                            e.currentTarget.blur();
                          }
                        }}
                        placeholder="粘贴 B 站或任意课程网页 URL…"
                        className="selectable h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--border-strong)]"
                      />
                      {urlDraft.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            commitUrl();
                            onOpenFocus(day, block, {
                              mode: 'video',
                              webUrl: urlDraft.trim(),
                              taskDate: day.date,
                              taskBlockId: block.id,
                            });
                          }}
                          className="pressable inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium transition-[background-color,color] duration-150"
                          style={
                            isBili
                              ? { backgroundColor: 'rgba(251, 114, 153, 0.14)', color: '#FB7299' }
                              : {
                                  backgroundColor: 'var(--surface-subtle)',
                                  color: 'var(--ink-primary)',
                                }
                          }
                          title="在放映室中打开该链接"
                        >
                          {isBili ? (
                            <Tv className="h-3 w-3" />
                          ) : (
                            <ExternalLink className="h-3 w-3" />
                          )}
                          <span>直达播放</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* 6. Stage / Unit info (if any) */}
                {(stageMeta || unit) && (
                  <div className="grid grid-cols-[106px_minmax(0,1fr)] items-center gap-2 rounded-[7px] px-1.5 py-1.5">
                    <span className="flex items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                      <Layers className="h-3.5 w-3.5 shrink-0" />
                      所属阶段
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                      {stageMeta && <span>{stageMeta.label}</span>}
                      {unit && (
                        <>
                          <span className="opacity-40">·</span>
                          <span className="truncate text-[var(--ink-primary)]">{unit.title}</span>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </section>

              <hr className="border-[var(--border-subtle)]" />

              {/* Task Description / Subtitle */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[12px] font-medium text-[var(--ink-muted)]">
                    任务说明 / 副标题
                  </h3>
                  <span className="text-[11px] text-[var(--ink-muted)]/75">失焦自动保存</span>
                </div>
                <textarea
                  ref={subtitleRef}
                  value={subtitleDraft}
                  onChange={(e) => setSubtitleDraft(e.target.value)}
                  onBlur={commitSubtitle}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      commitSubtitle();
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="补充章节范围、关键例题、课后复盘提醒或待办要点…"
                  className="selectable min-h-[88px] w-full resize-none rounded-[8px] border border-transparent bg-[var(--surface-subtle)]/55 px-3 py-2.5 text-[13px] leading-relaxed text-[var(--ink-primary)] outline-none transition-[border-color,background-color] duration-150 placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--border-strong)] focus:bg-[var(--surface-base)]"
                />
              </section>

              {/* Linked Local Videos */}
              {videos.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ink-muted)]">
                      <Video className="h-3.5 w-3.5" />
                      关联本地视频 ({videos.length})
                    </h3>
                  </div>
                  <div className="space-y-1.5">
                    {videos.map((v) => {
                      const vp = progress.videoPositions[v.id];
                      const pct =
                        vp && vp.durationSec > 0
                          ? Math.min(100, Math.round((vp.currentSec / vp.durationSec) * 100))
                          : 0;
                      const doneVid = Boolean(vp?.completed || pct >= 95);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            onOpenFocus(day, block, {
                              mode: 'video',
                              unitId: block.unitId,
                              videoId: v.id,
                              taskDate: day.date,
                              taskBlockId: block.id,
                            })
                          }
                          className="pressable group flex w-full cursor-pointer items-center justify-between gap-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2.5 text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]/60"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">
                              {v.title}
                            </p>
                            <div className="flex items-center gap-2">
                              <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                                {v.durationSec > 0 ? formatDurationLabel(v.durationSec) : '本地视频'}
                              </span>
                              {pct > 0 && (
                                <div className="flex items-center gap-1.5">
                                  <span className="h-1 w-14 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                                    <span
                                      className="liquid-fill block h-full rounded-full"
                                      style={{
                                        transform: `scaleX(${pct / 100})`,
                                        backgroundColor: doneVid
                                          ? 'var(--tone-sage)'
                                          : 'var(--ink-primary)',
                                      }}
                                    />
                                  </span>
                                  <span
                                    className="tabular-nums text-[10.5px]"
                                    style={{
                                      color: doneVid ? 'var(--tone-sage)' : 'var(--ink-muted)',
                                    }}
                                  >
                                    {doneVid ? '已看完' : `${pct}%`}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--surface-subtle)] text-[var(--ink-primary)] transition-[background-color,color] duration-150 group-hover:bg-[var(--cta-bg)] group-hover:text-[var(--cta-fg)]">
                            <Play className="h-3 w-3 translate-x-[0.5px]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Linked PDF Books */}
              {books.length > 0 && (
                <section className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ink-muted)]">
                    <FileText className="h-3.5 w-3.5" />
                    配套 PDF 资料 ({books.length})
                  </h3>
                  <div className="space-y-1.5">
                    {books.map(({ book, role }) => {
                      const savedPage = progress.pdfPages[book.id];
                      return (
                        <button
                          key={book.id}
                          type="button"
                          onClick={() =>
                            onOpenFocus(day, block, {
                              mode: 'pdf',
                              unitId: block.unitId,
                              primaryBookId: book.id,
                              secondaryBookId:
                                book.id === primaryBook?.id ? secondaryBook?.id : undefined,
                              taskDate: day.date,
                              taskBlockId: block.id,
                            })
                          }
                          className="pressable group flex w-full cursor-pointer items-center justify-between gap-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2.5 text-left transition-[border-color,background-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]/60"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">
                              {book.title}
                            </p>
                            <p className="mt-0.5 tabular-nums text-[11px] text-[var(--ink-muted)]">
                              {role}
                              {savedPage && savedPage > 1 ? ` · 上次读至第 ${savedPage} 页` : ''}
                            </p>
                          </div>
                          <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] bg-[var(--surface-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--ink-primary)] transition-[background-color,color] duration-150 group-hover:bg-[var(--cta-bg)] group-hover:text-[var(--cta-fg)]">
                            <BookOpen className="h-3 w-3" />
                            <span>阅读</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* Footer Action Strip */}
            <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-base)]/60 px-5 py-3">
              <div className="flex items-center gap-1.5">
                {onOpenTaskNote && (
                  <button
                    type="button"
                    onClick={() => onOpenTaskNote(day, block)}
                    className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12px] font-medium text-[var(--ink-primary)] transition-[border-color,background-color] duration-150 hover:border-[var(--border-strong)]"
                  >
                    <NotebookPen className="h-3.5 w-3.5" />
                    <span>专属笔记</span>
                  </button>
                )}
                {onAskAi && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAi(buildAskPrompt(day, block, sceneMeta.blockLabels[block.type].label))
                    }
                    className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12px] font-medium text-[var(--ink-primary)] transition-[border-color,background-color] duration-150 hover:border-[var(--border-strong)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>发给 AI 助手</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => onOpenFocus(day, block)}
                className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--cta-bg)] px-3.5 text-[12px] font-medium text-[var(--cta-fg)] transition-[opacity] duration-150 hover:opacity-92"
              >
                <Play className="h-3 w-3" />
                <span>立即学习</span>
              </button>
            </footer>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
};

export default TaskSidePeek;
