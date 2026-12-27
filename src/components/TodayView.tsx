/**
 * ============================================================================
 * [PART P13a · Today Focus Dashboard & Zero-File Onboarding]  TodayView.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 当尚未导入任何课程或计划时，展示极简「零文件开箱引导」：
 *      - 选择本地课程文件夹自动扫描排期
 *      - 打开通用 AI 侧栏定制专属计划
 *      - 一键载入 7 天示例日程立即体验
 *   2. 有日程时展示当日专注总览、计时器、分段进度条、主焦点任务卡及子视频快捷入口。
 * 改造指南：调整任务类型名称或配色可修改 BLOCK_TYPE_META。
 * ============================================================================
 */

import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileUp,
  FolderPlus,
  Layers,
  Pause,
  Play,
  Sparkles,
  Tv,
  Wand2,
} from 'lucide-react';
import type {
  CatalogData,
  CourseUnit,
  FocusTarget,
  ProgressData,
  ScheduleData,
  StudioConfig,
  StudySubTab,
  TaskBlock,
  TaskBlockType,
  VideoItem,
} from '../types/studio';
import {
  STAGE_META,
  daysBetween,
  formatDateShort,
  formatDurationLabel,
  formatMinLabel,
  formatTimecode,
  todayIso,
} from '../lib/format';
import { getSceneMeta } from '../lib/scenes';
import { EASE_OUT_STRONG, getStaggerDelay } from '../lib/motion';

export interface TodayViewProps {
  schedule: ScheduleData;
  catalog: CatalogData;
  progress: ProgressData;
  config: StudioConfig;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onToggleBlock: (date: string, blockId: string, done: boolean) => void;
  onOpenFocus: (target: FocusTarget) => void;
  onAskAiCustomizePlan: () => void;
  onPickPlanFile: () => void;
  onOpenOnboarding: () => void;
  onOpenAddTab: () => void;
  onOpenReschedule: () => void;
  onOpenBiliImport: () => void;
  onPickFolders: () => void;
  onLoadSampleSchedule: () => void;
  focusTimerRunning: boolean;
  focusSecondsToday: number;
  onToggleFocusTimer: () => void;
}

const BLOCK_TYPE_META: Record<
  TaskBlockType,
  { colorVar: string }
> = {
  lecture: { colorVar: 'var(--m3-seg-lecture)' },
  exercise: { colorVar: 'var(--tone-ochre)' },
  drill: { colorVar: 'var(--tone-sage)' },
  review: { colorVar: 'var(--tone-terracotta)' },
};

function blockTypeToSubTab(type: TaskBlockType): StudySubTab {
  switch (type) {
    case 'exercise':
      return 'workbook';
    case 'drill':
      return 'drill';
    case 'review':
      return 'reference';
    case 'lecture':
    default:
      return 'textbook';
  }
}

export const TodayView: React.FC<TodayViewProps> = ({
  schedule,
  catalog,
  progress,
  config,
  selectedDate,
  onSelectDate,
  onToggleBlock,
  onOpenFocus,
  onAskAiCustomizePlan,
  onPickPlanFile,
  onOpenOnboarding,
  onOpenAddTab,
  onOpenReschedule,
  onOpenBiliImport,
  onPickFolders,
  onLoadSampleSchedule,
  focusTimerRunning,
  focusSecondsToday,
  onToggleFocusTimer,
}) => {
  const reduceMotion = useReducedMotion();
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({});
  const sceneMeta = useMemo(() => getSceneMeta(config.scene), [config.scene]);

  const unitMap = useMemo(() => {
    const map = new Map<string, CourseUnit>();
    for (const u of catalog.units) map.set(u.id, u);
    return map;
  }, [catalog.units]);

  const videoMap = useMemo(() => {
    const map = new Map<string, VideoItem>();
    for (const v of catalog.videos) map.set(v.id, v);
    return map;
  }, [catalog.videos]);

  const dayIndex = useMemo(
    () => schedule.days.findIndex((d) => d.date === selectedDate),
    [schedule.days, selectedDate],
  );

  const dayPlan = dayIndex >= 0 ? schedule.days[dayIndex] : schedule.days[0];
  const prevDay = dayIndex > 0 ? schedule.days[dayIndex - 1] : undefined;
  const nextDay =
    dayIndex >= 0 && dayIndex < schedule.days.length - 1
      ? schedule.days[dayIndex + 1]
      : undefined;

  const firstDay = schedule.days[0];
  const today = todayIso();
  const isBeforeStart = Boolean(firstDay && today < firstDay.date);
  const daysUntilStart = firstDay ? daysBetween(today, firstDay.date) : 0;
  const daysToTarget = daysBetween(today, config.targetDate);

  // Zero-File Onboarding Empty State
  if (!dayPlan) {
    return (
      <div className="mx-auto flex h-full w-full max-w-[1120px] flex-col items-center justify-center px-8 py-12">
        <div className="glass-panel flex w-full max-w-[760px] flex-col items-center p-9 text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
            <Sparkles className="h-5 w-5" />
          </span>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            欢迎来到 {config.workspaceName || 'Study Studio'}
          </h1>
          <p className="mt-2 max-w-[560px] text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
            面向语言、编程、科研、考试与个人成长的通用 AI 学习工作台（当前场景：
            <strong className="font-semibold text-[var(--ink-primary)]">{sceneMeta.name}</strong>
            ）。支持豆包、WorkBuddy、DeepSeek、Kimi、通义千问等主流 AI，并可自由添加栏目或让 AI 定制专属窗口。
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="cta-pill pressable inline-flex h-11 cursor-pointer items-center justify-center gap-2 px-6 text-[13px]"
            >
              <Compass className="h-4 w-4" />
              <span>打开 5 步新手引导（推荐）</span>
            </button>

            <button
              type="button"
              onClick={onPickPlanFile}
              className="cta-secondary pressable inline-flex h-11 cursor-pointer items-center justify-center gap-2 px-4.5 text-[13px]"
            >
              <FileUp className="h-4 w-4" />
              <span>上传 AI 计划 (.json/.md)</span>
            </button>

            <button
              type="button"
              onClick={onOpenBiliImport}
              className="cta-secondary pressable inline-flex h-11 cursor-pointer items-center justify-center gap-2 px-4.5 text-[13px]"
            >
              <Tv className="h-4 w-4 text-[#FB7299]" />
              <span>导入 B 站 / YouTube 课</span>
            </button>

            <button
              type="button"
              onClick={onAskAiCustomizePlan}
              className="cta-secondary pressable inline-flex h-11 cursor-pointer items-center justify-center gap-2 px-4.5 text-[13px]"
            >
              <Wand2 className="h-4 w-4" />
              <span>让右侧 AI 生成计划</span>
            </button>
          </div>

          <div className="mt-4 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={onPickFolders}
              className="pressable soft-pill-inset flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-3 text-xs"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>导入本地视频/PDF 文件夹</span>
            </button>

            <button
              type="button"
              onClick={onLoadSampleSchedule}
              className="pressable soft-pill-inset flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-3 text-xs"
            >
              <Play className="h-3.5 w-3.5" />
              <span>载入 7 天示例（含演示视频）</span>
            </button>

            <button
              type="button"
              onClick={onOpenAddTab}
              className="pressable soft-pill-inset flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-3 text-xs"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>自定义添加侧栏栏目</span>
            </button>
          </div>

          <p className="mt-5 text-[11.5px] text-[var(--ink-muted)]">
            随时点击左下角指南针重开新手引导 · 按 Ctrl+, 打开悬浮外观与 AI 设置 · 左侧「+ 添加栏目」随时扩展工具
          </p>
        </div>
      </div>
    );
  }

  const stageMeta = STAGE_META[dayPlan.phase] ?? STAGE_META.foundation;
  const primaryUndoneBlockId = dayPlan.blocks.find((b) => !b.done)?.id;
  const totalEst = dayPlan.blocks.reduce((s, b) => s + b.estimatedMin, 0);
  const doneEst = dayPlan.blocks.filter((b) => b.done).reduce((s, b) => s + b.estimatedMin, 0);
  const overallPct = totalEst > 0 ? Math.round((doneEst / totalEst) * 100) : 0;

  const countdownText = isBeforeStart
    ? `距起跑 ${daysUntilStart} 天`
    : daysToTarget > 0
      ? `距${config.goalTitle} ${daysToTarget} 天`
      : daysToTarget === 0
        ? `今日 · ${config.goalTitle}`
        : `${config.goalTitle}后第 ${Math.abs(daysToTarget)} 天`;

  const buildPrimaryTarget = (block: TaskBlock, unit?: CourseUnit): FocusTarget => {
    if (block.webUrl) {
      return {
        mode: 'video',
        webUrl: block.webUrl,
        taskDate: dayPlan.date,
        taskBlockId: block.id,
      };
    }
    const firstVideo =
      block.videoIds?.find((id) => !progress.videoPositions[id]?.completed) ??
      block.videoIds?.[0];
    const subTab = blockTypeToSubTab(block.type);
    const primaryBookId =
      block.bookId ??
      (block.type === 'exercise'
        ? unit?.workbookId ?? unit?.textbookId
        : block.type === 'drill'
          ? unit?.drillBookId ?? unit?.textbookId
          : unit?.textbookId);

    if (block.type === 'lecture' && firstVideo) {
      return {
        mode: 'video',
        unitId: block.unitId,
        videoId: firstVideo,
        primaryBookId,
        studySubTab: subTab,
        taskDate: dayPlan.date,
        taskBlockId: block.id,
      };
    }
    return {
      mode: primaryBookId || !firstVideo ? 'pdf' : 'video',
      unitId: block.unitId,
      videoId: firstVideo,
      primaryBookId,
      secondaryBookId: block.secondaryBookId ?? unit?.answerBookId,
      studySubTab: subTab,
      taskDate: dayPlan.date,
      taskBlockId: block.id,
    };
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-8 py-8 pb-14">
      {/* Top Minimal Overview Glass Card */}
      <section aria-label="今日学习概览" className="glass-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="tabular-nums text-[25px] font-semibold leading-tight tracking-[-0.025em] text-[var(--ink-primary)]">
                {formatDateShort(dayPlan.date)} · {dayPlan.weekday}
              </h1>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!prevDay}
                  onClick={() => prevDay && onSelectDate(prevDay.date)}
                  className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-30"
                  title="前一天"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!nextDay}
                  onClick={() => nextDay && onSelectDate(nextDay.date)}
                  className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-30"
                  title="后一天"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

            </div>

            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--ink-secondary)]">
              <span className="font-medium text-[var(--ink-primary)]">{stageMeta.shortLabel}</span>
              <span className="opacity-40">·</span>
              <span className="truncate">{dayPlan.title}</span>
              <span className="opacity-40">·</span>
              <span className="tabular-nums text-[var(--ink-muted)]">{countdownText}</span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={onOpenBiliImport}
              className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              title="粘贴 B 站 / YouTube 课程链接，自动拆解进「今日」与「计划」"
            >
              <Tv className="h-3.5 w-3.5 text-[#FB7299]" />
              <span>导入视频课</span>
            </button>

            <button
              type="button"
              onClick={onOpenReschedule}
              className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              title="修改今日任务、推后顺延未完成项或整体排期后移"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span>调整/顺延</span>
            </button>

            <button
              type="button"
              onClick={onToggleFocusTimer}
              className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-2 rounded-full px-3.5 text-[12.5px]"
              title={focusTimerRunning ? '暂停专注计时' : '开始专注计时'}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: focusTimerRunning ? 'var(--tone-sage)' : 'var(--ink-muted)',
                }}
              />
              {focusTimerRunning ? (
                <Pause className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
              ) : (
                <Play className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
              )}
              <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                {formatTimecode(focusSecondsToday)}
              </span>
            </button>

            <button
              type="button"
              onClick={onAskAiCustomizePlan}
              className="pressable link-royal inline-flex cursor-pointer items-center gap-1 text-[13px]"
            >
              <span>让 {config.ai.assistantName || 'AI'} 调计划</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Segmented Progress Bar */}
        <div className="mt-5 flex h-1.5 w-full gap-1.5 overflow-hidden rounded-full">
          {dayPlan.blocks.map((block) => {
            const meta = BLOCK_TYPE_META[block.type];
            const ratio = totalEst > 0 ? Math.max(8, (block.estimatedMin / totalEst) * 100) : 33;
            return (
              <div
                key={block.id}
                className="h-full overflow-hidden rounded-full bg-[var(--surface-subtle)]"
                style={{ width: `${ratio}%` }}
              >
                <div
                  className="liquid-fill h-full w-full rounded-full transition-transform duration-300"
                  style={{
                    backgroundColor: meta.colorVar,
                    transform: `scaleX(${block.done ? 1 : 0})`,
                  }}
                />
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-4">
            {dayPlan.blocks.map((b) => (
              <span key={b.id} className="tabular-nums">
                <strong className="font-medium text-[var(--ink-secondary)]">
                  {sceneMeta.blockLabels[b.type].label}
                </strong>{' '}
                {formatMinLabel(b.estimatedMin)}
              </span>
            ))}
          </div>
          <div className="tabular-nums">
            <span className="font-semibold text-[var(--ink-primary)]">{overallPct}%</span>{' '}
            <span>
              {formatMinLabel(doneEst)} / {formatMinLabel(totalEst)}
            </span>
          </div>
        </div>
      </section>

      {/* Task Block Cards */}
      <div className="space-y-4">
        {dayPlan.blocks.map((block, idx) => {
          const typeLabel = sceneMeta.blockLabels[block.type];
          const unit = block.unitId ? unitMap.get(block.unitId) : undefined;
          const isExpanded = Boolean(expandedBlockIds[block.id]);
          const isPrimaryFocus = !block.done && block.id === primaryUndoneBlockId;
          const videos = (block.videoIds ?? [])
            .map((id) => videoMap.get(id))
            .filter((v): v is VideoItem => Boolean(v));
          const primaryTarget = buildPrimaryTarget(block, unit);
          const isBookDirect = primaryTarget.mode === 'pdf';

          return (
            <motion.article
              key={block.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reduceMotion ? 0.12 : 0.22,
                delay: reduceMotion ? 0 : getStaggerDelay(idx),
                ease: EASE_OUT_STRONG,
              }}
              className={`glass-panel card-hover p-6 ${isPrimaryFocus ? 'card-focus-glow' : ''}`}
              style={{ opacity: block.done ? 0.72 : 1 }}
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onToggleBlock(dayPlan.date, block.id, !block.done)}
                    aria-label={block.done ? '取消完成' : '标记完成'}
                    className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors"
                    style={{
                      borderColor: block.done ? 'var(--tone-sage)' : 'var(--border-strong)',
                      backgroundColor: block.done ? 'var(--tone-sage)' : 'transparent',
                      color: block.done ? '#FFFFFF' : 'transparent',
                    }}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                  </button>

                  <div className="min-w-0 flex-1">
                    <h2
                      className={`truncate text-[16.5px] font-semibold leading-snug tracking-[-0.015em] ${
                        block.done
                          ? 'line-through text-[var(--ink-muted)]'
                          : 'text-[var(--ink-primary)]'
                      }`}
                    >
                      {block.title}
                    </h2>
                    <p className="mt-1 truncate tabular-nums text-[13px] font-normal text-[var(--ink-secondary)]">
                      {block.webUrl && (() => {
                        const isBili = /bilibili\.com|b23\.tv/i.test(block.webUrl);
                        const isYt = /youtube\.com|youtu\.be/i.test(block.webUrl);
                        return (
                          <span
                            className="mr-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
                            style={{
                              backgroundColor: isYt
                                ? 'rgba(255, 69, 58, 0.18)'
                                : isBili
                                  ? 'rgba(251, 114, 153, 0.18)'
                                  : 'var(--surface-subtle)',
                              color: isYt
                                ? '#FF453A'
                                : isBili
                                  ? '#FB7299'
                                  : 'var(--accent-primary)',
                            }}
                          >
                            {isYt ? 'YouTube 直达' : isBili ? 'B 站直达' : '网页直达'}
                          </span>
                        );
                      })()}
                      {typeLabel.label} · {formatMinLabel(block.estimatedMin)}
                      {block.subtitle ? ` · ${block.subtitle}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenFocus(primaryTarget)}
                    className={`pressable inline-flex h-10 cursor-pointer items-center gap-2 rounded-full px-4.5 text-[13px] ${
                      block.done
                        ? 'soft-pill-inset font-medium'
                        : isPrimaryFocus
                          ? 'cta-pill'
                          : 'cta-secondary'
                    }`}
                  >
                    {isBookDirect ? (
                      <BookOpen className="h-3.5 w-3.5" strokeWidth={2} />
                    ) : (
                      <Play className="h-3.5 w-3.5 translate-x-[0.5px]" strokeWidth={2.2} />
                    )}
                    <span>{block.webUrl ? '直达播放' : typeLabel.actionLabel}</span>
                  </button>

                  {videos.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedBlockIds((prev) => ({ ...prev, [block.id]: !prev[block.id] }))
                      }
                      className="pressable soft-pill-inset flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--ink-secondary)]"
                      title={isExpanded ? '收起视频清单' : '展开视频清单'}
                    >
                      <ChevronDown
                        className="h-4 w-4 transition-transform duration-200"
                        style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                      />
                    </button>
                  )}
                </div>
              </div>

              {isExpanded && videos.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-4">
                  {videos.map((video) => {
                    const vp = progress.videoPositions[video.id];
                    const pct =
                      vp && vp.durationSec > 0
                        ? Math.min(100, Math.round((vp.currentSec / vp.durationSec) * 100))
                        : 0;
                    return (
                      <button
                        key={video.id}
                        type="button"
                        onClick={() =>
                          onOpenFocus({
                            mode: 'video',
                            unitId: block.unitId,
                            videoId: video.id,
                          })
                        }
                        className="pressable soft-pill-inset soft-row-lift flex w-full cursor-pointer items-center justify-between gap-4 rounded-[14px] px-4.5 py-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-[var(--ink-primary)]">
                            {video.title}
                          </p>
                          <p className="mt-0.5 tabular-nums text-[12px] text-[var(--ink-muted)]">
                            {video.durationSec > 0 ? formatDurationLabel(video.durationSec) : '本地视频'}
                            {pct > 0 ? ` · 已看 ${pct}%` : ''}
                          </p>
                        </div>
                        <span className="soft-pill-raised flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-primary)]">
                          <Play className="h-3.5 w-3.5 translate-x-[0.5px]" strokeWidth={2.2} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </motion.article>
          );
        })}
      </div>

      {/* Bottom Summary Strip */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-1 pt-2 text-[12px] tabular-nums text-[var(--ink-muted)]">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            总进度{' '}
            <strong className="font-medium text-[var(--ink-secondary)]">
              {schedule.summary.completedBlocks}/{schedule.summary.totalBlocks}
            </strong>{' '}
            块
          </span>
          <span>预计收官 {schedule.summary.estimatedFinishDate}</span>
          <span>
            余量{' '}
            <strong
              className="font-medium"
              style={{
                color:
                  schedule.summary.daysBeforeTarget >= 0
                    ? 'var(--tone-sage)'
                    : 'var(--tone-terracotta)',
              }}
            >
              {schedule.summary.daysBeforeTarget >= 0
                ? `${schedule.summary.daysBeforeTarget} 天`
                : `超期 ${Math.abs(schedule.summary.daysBeforeTarget)} 天`}
            </strong>
          </span>
        </div>

        <span>
          默认 {config.playbackSpeed}x · 已索引 {catalog.stats.videoCount} 节视频（约{' '}
          {catalog.stats.totalVideoHours}h）
        </span>
      </footer>
    </div>
  );
};
