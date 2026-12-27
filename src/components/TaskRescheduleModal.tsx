/**
 * ============================================================================
 * [PART P18 · Task Reschedule & Delay Manager]  src/components/TaskRescheduleModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：替代原「低电量保底模式」，提供真正好用的「任务修改与推后顺延」界面：
 *   1. 一键将当日未完成任务顺延到明天 / +2 天 / +3 天 / 指定日期；
 *   2. 支持「整体计划向后顺延 N 天」（把今天及之后未完成日程整体后移，防止任务堆砌）；
 *   3. 支持对单条任务单独推后改期、修改标题/副标题/时长/类型、删除或新增任务；
 *   4. 所有改动自动写入 data/schedule.json 并保留一键撤销快照。
 * ============================================================================
 */

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CalendarClock,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  FastForward,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ScheduleData,
  ScheduleMutationAction,
  StudySceneId,
  TaskBlock,
  TaskBlockType,
} from '../types/studio';
import { formatDateShort, todayIso } from '../lib/format';
import { getSceneMeta } from '../lib/scenes';
import { POPOVER_ENTER } from '../lib/motion';

export interface TaskRescheduleModalProps {
  schedule: ScheduleData;
  initialDate: string;
  scene: StudySceneId;
  resolvedTheme: 'paper' | 'ink';
  onClose: () => void;
  onMutate: (action: ScheduleMutationAction, toastLabel?: string) => Promise<void>;
  onSelectDate: (date: string) => void;
}

function addDaysIso(iso: string, offset: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + offset);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

const BLOCK_TYPES: TaskBlockType[] = ['lecture', 'exercise', 'drill', 'review'];

export const TaskRescheduleModal: React.FC<TaskRescheduleModalProps> = ({
  schedule,
  initialDate,
  scene,
  resolvedTheme,
  onClose,
  onMutate,
  onSelectDate,
}) => {
  const isDark = resolvedTheme === 'ink';
  const sceneMeta = useMemo(() => getSceneMeta(scene), [scene]);

  const [curDate, setCurDate] = useState(
    schedule.days.some((d) => d.date === initialDate)
      ? initialDate
      : schedule.days[0]?.date ?? todayIso(),
  );
  const [customTargetDate, setCustomTargetDate] = useState(() => addDaysIso(initialDate || todayIso(), 1));
  const [cascadeDays, setCascadeDays] = useState(1);

  // Single block editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editWebUrl, setEditWebUrl] = useState('');
  const [editMin, setEditMin] = useState(45);
  const [editType, setEditType] = useState<TaskBlockType>('lecture');

  // Single block custom move date
  const [movingBlockId, setMovingBlockId] = useState<string | null>(null);
  const [moveTargetDate, setMoveTargetDate] = useState(() => addDaysIso(initialDate || todayIso(), 1));

  // Add new block form
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newWebUrl, setNewWebUrl] = useState('');
  const [newMin, setNewMin] = useState(40);
  const [newType, setNewType] = useState<TaskBlockType>('lecture');

  const dayIndex = useMemo(
    () => schedule.days.findIndex((d) => d.date === curDate),
    [schedule.days, curDate],
  );
  const dayPlan = dayIndex >= 0 ? schedule.days[dayIndex] : undefined;
  const prevDay = dayIndex > 0 ? schedule.days[dayIndex - 1] : undefined;
  const nextDay =
    dayIndex >= 0 && dayIndex < schedule.days.length - 1 ? schedule.days[dayIndex + 1] : undefined;

  const undoneCount = dayPlan ? dayPlan.blocks.filter((b) => !b.done).length : 0;

  const switchDay = (nextIso: string) => {
    setCurDate(nextIso);
    setCustomTargetDate(addDaysIso(nextIso, 1));
    setMoveTargetDate(addDaysIso(nextIso, 1));
    setEditingId(null);
    setMovingBlockId(null);
    onSelectDate(nextIso);
  };

  const startEdit = (b: TaskBlock) => {
    setEditingId(b.id);
    setEditTitle(b.title);
    setEditSubtitle(b.subtitle);
    setEditWebUrl(b.webUrl || '');
    setEditMin(b.estimatedMin);
    setEditType(b.type);
    setMovingBlockId(null);
  };

  const saveEdit = async () => {
    if (!editingId || !editTitle.trim()) return;
    await onMutate(
      {
        kind: 'update_block',
        date: curDate,
        blockId: editingId,
        patch: {
          title: editTitle.trim(),
          subtitle: editSubtitle.trim(),
          webUrl: editWebUrl.trim(),
          estimatedMin: Math.max(5, Number(editMin) || 30),
          type: editType,
        },
      },
      '已更新任务内容',
    );
    setEditingId(null);
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onMutate(
      {
        kind: 'add_block',
        date: curDate,
        block: {
          type: newType,
          title: newTitle.trim(),
          subtitle: newSubtitle.trim(),
          webUrl: newWebUrl.trim() || undefined,
          estimatedMin: Math.max(5, Number(newMin) || 30),
        },
      },
      `已向 ${formatDateShort(curDate)} 新增任务`,
    );
    setNewTitle('');
    setNewSubtitle('');
    setNewWebUrl('');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: isDark ? 'rgba(0, 0, 0, 0.54)' : 'rgba(15, 23, 42, 0.24)',
        backdropFilter: 'blur(3px)',
        WebkitBackdropFilter: 'blur(3px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="任务修改与推后顺延"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="surface-float flex h-[min(660px,calc(100vh-52px))] w-[min(820px,calc(100vw-44px))] flex-col overflow-hidden rounded-[22px]"
      >
        {/* Header */}
        <header
          className="flex shrink-0 items-center justify-between gap-3 border-b px-6 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
              <CalendarClock className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                任务修改与推后顺延
              </h2>
              <p className="text-[11.5px] text-[var(--ink-muted)]">
                今天没空或临时有事？可一键顺延未完成任务、整体计划后移，或自由修改单条任务（支持撤销）
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Date Picker Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!prevDay}
                onClick={() => prevDay && switchDay(prevDay.date)}
                className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)] disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                value={curDate}
                onChange={(e) => e.target.value && switchDay(e.target.value)}
                className="soft-pill-inset h-8 rounded-full px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
              />
              <button
                type="button"
                disabled={!nextDay}
                onClick={() => nextDay && switchDay(nextDay.date)}
                className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)] disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="ml-1 text-xs font-medium text-[var(--ink-secondary)]">
                {dayPlan ? `${formatDateShort(dayPlan.date)} · ${dayPlan.weekday} · ${dayPlan.title}` : '该日暂无排期'}
              </span>
            </div>

            <span className="tabular-nums rounded-full bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] text-[var(--ink-secondary)]">
              待完成 {undoneCount} 项
            </span>
          </div>

          {/* Quick Postpone / Delay Controls */}
          <section className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4.5 space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
              <FastForward className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>一键推后 / 顺延今日未完成任务</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: '顺延到明天 (+1 天)', days: 1 },
                { label: '推后 2 天', days: 2 },
                { label: '推后 3 天', days: 3 },
                { label: '推后 1 周 (+7 天)', days: 7 },
              ].map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  disabled={undoneCount === 0}
                  onClick={async () => {
                    const nextIso = addDaysIso(curDate, opt.days);
                    await onMutate(
                      {
                        kind: 'postpone_day',
                        fromDate: curDate,
                        offsetDays: opt.days,
                        cascadeAllFollowing: false,
                      },
                      `已将 ${undoneCount} 项未完成任务顺延至 ${formatDateShort(nextIso)}`,
                    );
                    switchDay(nextIso);
                  }}
                  className="cta-secondary pressable h-8.5 cursor-pointer px-3.5 text-xs disabled:opacity-40"
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
              {/* Postpone to exact date */}
              <div className="flex items-center gap-2 rounded-[12px] bg-[var(--surface-solid)] p-2.5">
                <span className="shrink-0 text-[11.5px] text-[var(--ink-secondary)]">移到指定日：</span>
                <input
                  type="date"
                  value={customTargetDate}
                  onChange={(e) => setCustomTargetDate(e.target.value)}
                  className="soft-pill-inset h-7.5 min-w-0 flex-1 rounded-full px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                />
                <button
                  type="button"
                  disabled={undoneCount === 0 || !customTargetDate || customTargetDate === curDate}
                  onClick={async () => {
                    await onMutate(
                      {
                        kind: 'postpone_day',
                        fromDate: curDate,
                        targetDate: customTargetDate,
                        cascadeAllFollowing: false,
                      },
                      `已将未完成任务移至 ${formatDateShort(customTargetDate)}`,
                    );
                    switchDay(customTargetDate);
                  }}
                  className="cta-pill pressable h-7.5 shrink-0 cursor-pointer px-3 text-[11.5px] disabled:opacity-40"
                >
                  顺延
                </button>
              </div>

              {/* Cascade entire remaining schedule forward */}
              <div className="flex items-center gap-2 rounded-[12px] bg-[var(--surface-solid)] p-2.5">
                <span className="shrink-0 text-[11.5px] text-[var(--ink-secondary)]">整体计划后移：</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={cascadeDays}
                  onChange={(e) => setCascadeDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                  className="soft-pill-inset h-7.5 w-14 rounded-full px-2.5 text-center font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                />
                <span className="text-[11.5px] text-[var(--ink-muted)]">天</span>
                <button
                  type="button"
                  disabled={schedule.days.length === 0}
                  onClick={async () => {
                    const nextIso = addDaysIso(curDate, cascadeDays);
                    await onMutate(
                      {
                        kind: 'postpone_day',
                        fromDate: curDate,
                        offsetDays: cascadeDays,
                        cascadeAllFollowing: true,
                      },
                      `已将 ${formatDateShort(curDate)} 及后续计划整体顺延 ${cascadeDays} 天`,
                    );
                    switchDay(nextIso);
                  }}
                  className="cta-secondary pressable ml-auto h-7.5 shrink-0 cursor-pointer px-3 text-[11.5px] disabled:opacity-40"
                >
                  整体顺延
                </button>
              </div>
            </div>
          </section>

          {/* Per-Task Edit & Individual Postpone List */}
          <section className="space-y-2.5">
            <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
              当日任务列表（可单条修改或单独推后）
            </h3>

            {!dayPlan || dayPlan.blocks.length === 0 ? (
              <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-6 text-center text-xs text-[var(--ink-muted)]">
                这一天目前没有任务，可以在下方直接新增一条，或切换其他日期查看。
              </div>
            ) : (
              <div className="space-y-2">
                {dayPlan.blocks.map((block) => {
                  const isEditing = editingId === block.id;
                  const isMoving = movingBlockId === block.id;
                  const label = sceneMeta.blockLabels[block.type]?.label ?? block.type;

                  return (
                    <div
                      key={block.id}
                      className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5"
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <select
                              value={editType}
                              onChange={(e) => setEditType(e.target.value as TaskBlockType)}
                              className="soft-pill-inset h-8.5 rounded-[9px] px-2.5 text-xs text-[var(--ink-primary)] outline-none sm:col-span-3"
                            >
                              {BLOCK_TYPES.map((t) => (
                                <option key={t} value={t}>
                                  {sceneMeta.blockLabels[t].label}
                                </option>
                              ))}
                            </select>
                            <input
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="soft-pill-inset h-8.5 rounded-[9px] px-3 text-xs text-[var(--ink-primary)] outline-none sm:col-span-7"
                              placeholder="任务标题"
                            />
                            <input
                              type="number"
                              min={5}
                              max={360}
                              value={editMin}
                              onChange={(e) => setEditMin(Number(e.target.value) || 30)}
                              className="soft-pill-inset h-8.5 rounded-[9px] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] outline-none sm:col-span-2"
                              title="预计分钟数"
                            />
                          </div>
                          <input
                            value={editSubtitle}
                            onChange={(e) => setEditSubtitle(e.target.value)}
                            className="soft-pill-inset h-8.5 w-full rounded-[9px] px-3 text-xs text-[var(--ink-primary)] outline-none"
                            placeholder="备注 / 具体章节或行动清单"
                          />
                          <input
                            value={editWebUrl}
                            onChange={(e) => setEditWebUrl(e.target.value)}
                            className="soft-pill-inset h-8.5 w-full rounded-[9px] px-3 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
                            placeholder="关联视频网址（可选，如 https://www.bilibili.com/video/BV...?p=3）"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="soft-pill-inset pressable h-7.5 cursor-pointer rounded-full px-3 text-xs"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveEdit()}
                              className="cta-pill pressable inline-flex h-7.5 cursor-pointer items-center gap-1 px-3.5 text-xs"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>保存修改</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-secondary)]">
                                {label}
                              </span>
                              <span
                                className={`truncate text-[13px] font-semibold ${
                                  block.done
                                    ? 'line-through text-[var(--ink-muted)]'
                                    : 'text-[var(--ink-primary)]'
                                }`}
                              >
                                {block.title}
                              </span>
                            </div>
                            <p className="mt-1 flex items-center gap-2 text-[11.5px] text-[var(--ink-muted)]">
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="h-3 w-3" />
                                {block.estimatedMin} 分钟
                              </span>
                              {block.subtitle && <span className="truncate">· {block.subtitle}</span>}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {!block.done && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextIso = addDaysIso(curDate, 1);
                                    void onMutate(
                                      {
                                        kind: 'move_block',
                                        fromDate: curDate,
                                        blockId: block.id,
                                        targetDate: nextIso,
                                      },
                                      `已将「${block.title}」推后到明天`,
                                    );
                                  }}
                                  className="soft-pill-inset pressable h-7.5 cursor-pointer rounded-full px-2.5 text-[11px] hover:text-[var(--ink-primary)]"
                                  title="单独推后到明天"
                                >
                                  推后 1 天
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMovingBlockId(isMoving ? null : block.id);
                                    setMoveTargetDate(addDaysIso(curDate, 1));
                                  }}
                                  className="soft-pill-inset pressable h-7.5 cursor-pointer rounded-full px-2.5 text-[11px] hover:text-[var(--ink-primary)]"
                                  title="改期到指定日期"
                                >
                                  改期
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => startEdit(block)}
                              className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                              title="编辑此任务"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onMutate(
                                  { kind: 'delete_block', date: curDate, blockId: block.id },
                                  `已删除「${block.title}」`,
                                )
                              }
                              className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--tone-terracotta)]"
                              title="删除此任务"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {isMoving && (
                        <div className="mt-2.5 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                          <span className="text-[11.5px] text-[var(--ink-secondary)]">移至日期：</span>
                          <input
                            type="date"
                            value={moveTargetDate}
                            onChange={(e) => setMoveTargetDate(e.target.value)}
                            className="soft-pill-inset h-7.5 rounded-full px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                          />
                          <button
                            type="button"
                            disabled={!moveTargetDate || moveTargetDate === curDate}
                            onClick={async () => {
                              await onMutate(
                                {
                                  kind: 'move_block',
                                  fromDate: curDate,
                                  blockId: block.id,
                                  targetDate: moveTargetDate,
                                },
                                `已将「${block.title}」移至 ${formatDateShort(moveTargetDate)}`,
                              );
                              setMovingBlockId(null);
                            }}
                            className="cta-pill pressable h-7.5 cursor-pointer px-3 text-[11.5px] disabled:opacity-40"
                          >
                            确认改期
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Add New Task Form */}
          <form
            onSubmit={(e) => void handleAddBlock(e)}
            className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 space-y-2.5"
          >
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--ink-primary)]">
              <CalendarPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>给 {formatDateShort(curDate)} 手动新增一条任务</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as TaskBlockType)}
                className="soft-pill-inset h-9 rounded-[10px] px-2.5 text-xs text-[var(--ink-primary)] outline-none sm:col-span-3"
              >
                {BLOCK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {sceneMeta.blockLabels[t].label}
                  </option>
                ))}
              </select>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="输入新任务标题（如：精读一篇经济学人短文）"
                className="soft-pill-inset h-9 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none sm:col-span-5"
              />
              <input
                type="number"
                min={5}
                max={360}
                value={newMin}
                onChange={(e) => setNewMin(Number(e.target.value) || 30)}
                className="soft-pill-inset h-9 rounded-[10px] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] outline-none sm:col-span-2"
                title="预计分钟"
              />
              <button
                type="submit"
                disabled={!newTitle.trim()}
                className="cta-pill pressable inline-flex h-9 cursor-pointer items-center justify-center gap-1 px-3 text-xs disabled:opacity-40 sm:col-span-2"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>添加</span>
              </button>
            </div>
            <input
              value={newSubtitle}
              onChange={(e) => setNewSubtitle(e.target.value)}
              placeholder="补充章节、网盘资料或具体步骤（可选）"
              className="soft-pill-inset h-8.5 w-full rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none"
            />
            <input
              value={newWebUrl}
              onChange={(e) => setNewWebUrl(e.target.value)}
              placeholder="关联视频直达链接（可选，如 B 站某集、MOOC 或 YouTube 网址）"
              className="soft-pill-inset h-8.5 w-full rounded-[10px] px-3 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
            />
          </form>
        </div>
      </motion.div>
    </motion.div>
  );
};
