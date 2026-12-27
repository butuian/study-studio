/**
 * ============================================================================
 * [PART P19 · Bilibili Course Auto-Schedule Modal]  BiliImportModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 粘贴任意 B 站视频 / 多 P 课程 / 合集链接（或自动带入放映室当前观看的 B 站链接）；
 *   2. 自动调用主进程解析全部分 P 标题与精确时长；
 *   3. 支持勾选起始/结束集数范围、设置起跑日期与每日学习时长，一键按倍速拆解排进每日任务，
 *      每条任务直接绑定该集 B 站直达链接（?p=k），点击任务零干扰直达播放。
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CalendarPlus,
  Clock,
  Link2,
  Loader2,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import type {
  BiliCoursePreview,
  BiliScheduleImportOptions,
  StudioConfig,
} from '../types/studio';
import { formatDurationLabel, todayIso } from '../lib/format';
import { POPOVER_ENTER } from '../lib/motion';

export interface BiliImportModalProps {
  initialUrl?: string;
  initialPreview?: BiliCoursePreview | null;
  config: StudioConfig;
  resolvedTheme: 'paper' | 'ink';
  hasExistingSchedule: boolean;
  onClose: () => void;
  onImport: (options: BiliScheduleImportOptions) => Promise<boolean>;
}

export const BiliImportModal: React.FC<BiliImportModalProps> = ({
  initialUrl = '',
  initialPreview = null,
  config,
  resolvedTheme,
  hasExistingSchedule,
  onClose,
  onImport,
}) => {
  const isDark = resolvedTheme === 'ink';
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BiliCoursePreview | null>(initialPreview);

  const [fromIndex, setFromIndex] = useState(1);
  const [toIndex, setToIndex] = useState(initialPreview?.episodes.length ?? 1);
  const [startDate, setStartDate] = useState(() => todayIso());
  const [dailyMinutes, setDailyMinutes] = useState(() => Math.min(240, Math.max(45, config.dailyMinutes || 120)));
  const [mode, setMode] = useState<'append' | 'replace'>(hasExistingSchedule ? 'append' : 'replace');
  const [importing, setImporting] = useState(false);

  const runResolve = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) return;
    setResolving(true);
    setResolveError(null);
    try {
      const data = await window.study.resolveBiliCourse(clean);
      setPreview(data);
      setFromIndex(1);
      setToIndex(data.episodes.length);
    } catch (err) {
      setPreview(null);
      setResolveError(err instanceof Error ? err.message : String(err));
    } finally {
      setResolving(false);
    }
  };

  useEffect(() => {
    if (initialPreview) {
      setPreview(initialPreview);
      setFromIndex(1);
      setToIndex(initialPreview.episodes.length);
      return;
    }
    if (
      initialUrl &&
      (/BV[0-9A-Za-z]{10}/.test(initialUrl) ||
        /b23\.tv/i.test(initialUrl) ||
        /youtube\.com|youtu\.be/i.test(initialUrl))
    ) {
      void runResolve(initialUrl);
    }
  }, [initialUrl, initialPreview]);

  const selectedEpisodes = useMemo(() => {
    if (!preview) return [];
    const lo = Math.max(1, Math.min(fromIndex, toIndex));
    const hi = Math.min(preview.episodes.length, Math.max(fromIndex, toIndex));
    return preview.episodes.filter((e) => e.index >= lo && e.index <= hi);
  }, [preview, fromIndex, toIndex]);

  const estSummary = useMemo(() => {
    const speed = Math.max(0.75, config.playbackSpeed || 1.25);
    const totalSec = selectedEpisodes.reduce((s, e) => s + e.durationSec, 0);
    const totalWatchMin = Math.max(1, Math.round(totalSec / 60 / speed));
    const estDays = Math.max(1, Math.ceil(totalWatchMin / Math.max(20, dailyMinutes)));
    return { totalSec, totalWatchMin, estDays, speed };
  }, [selectedEpisodes, config.playbackSpeed, dailyMinutes]);

  const handleConfirmImport = async () => {
    if (!preview || selectedEpisodes.length === 0) return;
    setImporting(true);
    try {
      const ok = await onImport({
        preview,
        startDate,
        dailyMinutes,
        selectedIndices: selectedEpisodes.map((e) => e.index),
        mode,
      });
      if (ok) onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: isDark ? 'rgba(0, 0, 0, 0.56)' : 'rgba(15, 23, 42, 0.24)',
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
        aria-label="识别 B 站课程并自动排期"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="surface-float flex h-[min(660px,calc(100vh-52px))] w-[min(780px,calc(100vw-44px))] flex-col overflow-hidden rounded-[22px]"
      >
        {/* Header */}
        <header
          className="flex shrink-0 items-center justify-between gap-3 border-b px-6 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
              <Tv className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                B 站 / YouTube 课程识别与自动排期
              </h2>
              <p className="text-[11.5px] text-[var(--ink-muted)]">
                支持 B 站多 P / 合集、YouTube 播放列表 / 长视频章节，也支持从放映室当前网页一键提取排进「今日」与「计划」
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
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Link Resolver Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runResolve(urlInput);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="soft-pill-inset flex h-10 min-w-[260px] flex-1 items-center gap-2 rounded-[12px] px-3.5">
              <Link2 className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="粘贴 B 站或 YouTube 链接（BV号 / b23.tv / youtube.com/watch 或 playlist）"
                className="w-full bg-transparent font-mono text-xs text-[var(--ink-primary)] outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={resolving || !urlInput.trim()}
              className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-1.5 px-5 text-xs disabled:opacity-40"
            >
              {resolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span>{resolving ? '正在识别…' : '识别课程目录'}</span>
            </button>
          </form>

          {resolveError && (
            <div className="rounded-[12px] border border-[var(--tone-terracotta)]/40 bg-[var(--tone-terracotta)]/10 px-4 py-3 text-xs text-[var(--tone-terracotta)]">
              {resolveError}
            </div>
          )}

          {!preview && !resolving && !resolveError && (
            <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-6 text-center space-y-2">
              <Tv className="mx-auto h-7 w-7 text-[var(--ink-muted)]" />
              <p className="text-[13.5px] font-medium text-[var(--ink-primary)]">
                把 B 站与 YouTube 好课变成每天可打卡、零干扰直达的学习计划
              </p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--ink-muted)]">
                支持自动识别 B 站多 P / 合集与 YouTube 播放列表 / 时间戳章节。排入后同步显示在「今日」与「计划」，点击即可直达该集并自动开启 3 层动态环境光与专注净化。
              </p>
            </div>
          )}

          {preview && (
            <div className="space-y-4">
              {/* Course Metadata Card */}
              <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      className="rounded-full px-2 py-0.5 font-medium"
                      style={{
                        backgroundColor:
                          preview.platform === 'youtube'
                            ? 'rgba(255, 69, 58, 0.18)'
                            : preview.platform === 'web'
                              ? 'var(--surface-solid)'
                              : 'rgba(251, 114, 153, 0.20)',
                        color:
                          preview.platform === 'youtube'
                            ? '#FF453A'
                            : preview.platform === 'web'
                              ? 'var(--ink-primary)'
                              : '#FB7299',
                      }}
                    >
                      {preview.sourceKind === 'multipage'
                        ? 'B 站多 P 分集'
                        : preview.sourceKind === 'season'
                          ? 'B 站 UP 主合集'
                          : preview.sourceKind === 'playlist'
                            ? 'YouTube 播放列表'
                            : preview.sourceKind === 'chapters'
                              ? 'YouTube 章节拆解'
                              : preview.platform === 'youtube'
                                ? 'YouTube 视频'
                                : preview.platform === 'web'
                                  ? '网页课程提取'
                                  : 'B 站单视频'}
                    </span>
                    <span className="text-[var(--ink-muted)]">{preview.owner}</span>
                    <span className="font-mono text-[var(--ink-muted)]">· {preview.bvid}</span>
                  </div>
                  <h3 className="mt-1.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                    {preview.title}
                  </h3>
                  <p className="mt-1 text-xs tabular-nums text-[var(--ink-secondary)]">
                    共识别 {preview.episodes.length} 集 · 原片总长 {formatDurationLabel(preview.totalDurationSec)}
                    {' · '}已选 {selectedEpisodes.length} 集（按 {estSummary.speed}x 约 {estSummary.totalWatchMin} 分钟，预计 {estSummary.estDays} 天看完）
                  </p>
                </div>
              </div>

              {/* Episode Range + Schedule Settings */}
              <div className="grid grid-cols-1 gap-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[var(--ink-primary)]">
                    选择要排期的集数范围（跳过已看集数）
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--ink-muted)]">从 P</span>
                    <input
                      type="number"
                      min={1}
                      max={preview.episodes.length}
                      value={fromIndex}
                      onChange={(e) =>
                        setFromIndex(Math.max(1, Math.min(preview.episodes.length, Number(e.target.value) || 1)))
                      }
                      className="soft-pill-inset h-8.5 w-16 rounded-[9px] px-2 text-center font-mono text-xs text-[var(--ink-primary)] outline-none"
                    />
                    <span className="text-xs text-[var(--ink-muted)]">到 P</span>
                    <input
                      type="number"
                      min={1}
                      max={preview.episodes.length}
                      value={toIndex}
                      onChange={(e) =>
                        setToIndex(Math.max(1, Math.min(preview.episodes.length, Number(e.target.value) || 1)))
                      }
                      className="soft-pill-inset h-8.5 w-16 rounded-[9px] px-2 text-center font-mono text-xs text-[var(--ink-primary)] outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[var(--ink-primary)]">起跑日期</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="soft-pill-inset h-8.5 w-full rounded-[9px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--ink-primary)]">每日安排看课时长</span>
                    <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                      {dailyMinutes} 分钟
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={300}
                    step={15}
                    value={dailyMinutes}
                    onChange={(e) => setDailyMinutes(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer"
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[var(--ink-primary)]">排期写入方式</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'append' as const, label: '追加进现有计划' },
                        { id: 'replace' as const, label: '生成新计划' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMode(m.id)}
                        className="pressable h-8.5 cursor-pointer rounded-[9px] text-xs"
                        style={{
                          backgroundColor: mode === m.id ? 'var(--surface-solid)' : 'transparent',
                          color: mode === m.id ? 'var(--ink-primary)' : 'var(--ink-muted)',
                          boxShadow:
                            mode === m.id
                              ? '0 0 0 1.5px var(--accent-primary)'
                              : 'inset 0 0 0 1px var(--border-subtle)',
                          fontWeight: mode === m.id ? 600 : 400,
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Episode Preview List */}
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--ink-secondary)]">
                  分集目录预览（共 {selectedEpisodes.length} 集将自动绑定直达链接）
                </p>
                <div className="max-h-[190px] space-y-1 overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2">
                  {selectedEpisodes.slice(0, 80).map((ep) => (
                    <div
                      key={`${ep.bvid}_${ep.index}`}
                      className="flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-solid)]"
                    >
                      <span className="min-w-0 flex-1 truncate text-[var(--ink-primary)]">
                        <span className="mr-2 font-mono text-[11px] text-[var(--ink-muted)]">
                          P{ep.index}
                        </span>
                        {ep.title}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 tabular-nums text-[11px] text-[var(--ink-muted)]">
                        <Clock className="h-3 w-3" />
                        {formatDurationLabel(ep.durationSec)}
                      </span>
                    </div>
                  ))}
                  {selectedEpisodes.length > 80 && (
                    <p className="py-1 text-center text-[11px] text-[var(--ink-muted)]">
                      … 其余 {selectedEpisodes.length - 80} 集也会全部自动排入日程
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer
          className="flex shrink-0 items-center justify-between border-t px-6 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="text-[11.5px] text-[var(--ink-muted)]">
            导入后自动同步到「今日」与「计划」，点击即可零干扰直达播放（支持一键撤销）
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="soft-pill-inset pressable h-9 cursor-pointer rounded-full px-4 text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!preview || selectedEpisodes.length === 0 || importing}
              onClick={() => void handleConfirmImport()}
              className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-5 text-xs disabled:opacity-40"
            >
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarPlus className="h-3.5 w-3.5" />}
              <span>{importing ? '排期中…' : '自动拆解并排进日程'}</span>
            </button>
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
};
