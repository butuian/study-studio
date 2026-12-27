/**
 * ============================================================================
 * [PART P13d · Unified Plan Overview & Schedule Calendar]  RoadmapView.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 计划总览（subView='map'）：
 *      - 实时同步全部排期（包括 B 站多 P/合集、YouTube 播放列表/章节、AI 定制计划、手动任务），
 *        按天列出完整计划时间线，支持直接点击「直达播放」空降该集或「去当天打卡」；
 *      - 当已导入本地课程文件夹时，同时展示本地课程单元地图。
 *   2. 计划月历（subView='calendar'）：
 *      - 按月直观查看每日排期、打卡进度，点任意一天跳回今日页。
 * ============================================================================
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Play,
  Tv,
  Wand2,
} from 'lucide-react';
import type {
  CatalogData,
  DayPlan,
  FocusTarget,
  ProgressData,
  RoadmapSubTab,
  ScheduleData,
  StageId,
  TaskBlock,
} from '../types/studio';
import {
  STAGE_META,
  formatDateShort,
  formatDurationLabel,
  formatMinLabel,
  getCategoryColor,
  todayIso,
} from '../lib/format';

export interface RoadmapViewProps {
  catalog: CatalogData;
  schedule: ScheduleData;
  progress: ProgressData;
  selectedDate: string;
  subView: RoadmapSubTab;
  onSelectDateAndGoToday: (date: string) => void;
  onOpenFocus: (target: FocusTarget) => void;
  onAskAiCustomizePlan: (focusDay?: string) => void;
  onPickFolders: () => void;
  onOpenCourseImport?: () => void;
}

const WEEK_HEADERS = ['日', '一', '二', '三', '四', '五', '六'];
const STAGE_ORDER: StageId[] = ['warmup', 'foundation', 'intensive', 'practice', 'review'];

function detectBlockWebBadge(webUrl?: string): { label: string; color: string; bg: string } | null {
  if (!webUrl) return null;
  if (/bilibili\.com|b23\.tv/i.test(webUrl)) {
    return { label: 'B 站直达', color: '#FB7299', bg: 'rgba(251, 114, 153, 0.16)' };
  }
  if (/youtube\.com|youtu\.be/i.test(webUrl)) {
    return { label: 'YouTube 直达', color: '#FF453A', bg: 'rgba(255, 69, 58, 0.16)' };
  }
  return { label: '网页直达', color: 'var(--accent-primary)', bg: 'var(--surface-solid)' };
}

export function RoadmapView({
  catalog,
  schedule,
  progress,
  selectedDate,
  subView,
  onSelectDateAndGoToday,
  onOpenFocus,
  onAskAiCustomizePlan,
  onPickFolders,
  onOpenCourseImport,
}: RoadmapViewProps) {
  const [stageFilter, setStageFilter] = useState<StageId | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const initialDate = schedule.days[0]?.date ?? todayIso();
  const [monthCursor, setMonthCursor] = useState(() => {
    const [y, m] = initialDate.split('-').map(Number);
    return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
  });

  useEffect(() => {
    const first = schedule.days[0]?.date;
    if (!first) return;
    const [y, m] = first.split('-').map(Number);
    if (y && m) {
      setMonthCursor({ year: y, month: m - 1 });
    }
  }, [schedule.days[0]?.date]);

  const categories = useMemo(
    () => Array.from(new Set(catalog.units.map((u) => u.category))),
    [catalog.units],
  );

  const groupedUnits = useMemo(() => {
    const filtered = catalog.units.filter((u) => {
      if (stageFilter !== 'all' && u.stage !== stageFilter) return false;
      if (categoryFilter !== 'all' && u.category !== categoryFilter) return false;
      return true;
    });
    return STAGE_ORDER.map((stage) => ({
      stage,
      meta: STAGE_META[stage],
      units: filtered.filter((u) => u.stage === stage),
    })).filter((g) => g.units.length > 0);
  }, [catalog.units, stageFilter, categoryFilter]);

  // Summarize online video courses (Bilibili / YouTube / Web) synced inside schedule.days
  const onlineCourseStats = useMemo(() => {
    let biliTotal = 0;
    let biliDone = 0;
    let ytTotal = 0;
    let ytDone = 0;
    let webTotal = 0;
    let webDone = 0;
    for (const d of schedule.days) {
      for (const b of d.blocks) {
        if (!b.webUrl) continue;
        if (/bilibili\.com|b23\.tv/i.test(b.webUrl)) {
          biliTotal += 1;
          if (b.done) biliDone += 1;
        } else if (/youtube\.com|youtu\.be/i.test(b.webUrl)) {
          ytTotal += 1;
          if (b.done) ytDone += 1;
        } else {
          webTotal += 1;
          if (b.done) webDone += 1;
        }
      }
    }
    return { biliTotal, biliDone, ytTotal, ytDone, webTotal, webDone };
  }, [schedule.days]);

  const dayMap = useMemo(() => {
    const map = new Map<string, DayPlan>();
    for (const d of schedule.days) map.set(d.date, d);
    return map;
  }, [schedule.days]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(monthCursor.year, monthCursor.month, 1);
    const startOffset = firstOfMonth.getDay();
    const daysInMonth = new Date(monthCursor.year, monthCursor.month + 1, 0).getDate();
    const cells: Array<{ iso?: string; dayNum?: number }> = [];
    for (let i = 0; i < startOffset; i += 1) cells.push({});
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d });
    }
    return cells;
  }, [monthCursor]);

  const navigateMonth = (delta: number) => {
    setMonthCursor((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const handleOpenBlock = (day: DayPlan, block: TaskBlock) => {
    if (block.webUrl) {
      onOpenFocus({
        mode: 'video',
        webUrl: block.webUrl,
        taskDate: day.date,
        taskBlockId: block.id,
      });
      return;
    }
    if (block.videoIds && block.videoIds.length > 0) {
      onOpenFocus({
        mode: 'video',
        unitId: block.unitId,
        videoId: block.videoIds[0],
        taskDate: day.date,
        taskBlockId: block.id,
      });
      return;
    }
    onSelectDateAndGoToday(day.date);
  };

  const today = todayIso();
  const hasScheduleDays = schedule.days.length > 0;
  const hasLocalUnits = catalog.units.length > 0;

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-8 py-8 pb-14">
      {subView === 'map' && (
        <div className="space-y-6">
          {/* Unified Plan Overview Header */}
          <section className="glass-panel p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                  学习计划总览
                </h1>
                <p className="mt-1.5 tabular-nums text-[13px] text-[var(--ink-secondary)]">
                  共排期 {schedule.days.length} 天 · 已完成 {schedule.summary.completedBlocks}/
                  {schedule.summary.totalBlocks} 项任务
                  {schedule.summary.estimatedFinishDate
                    ? ` · 预计收官 ${schedule.summary.estimatedFinishDate}`
                    : ''}
                </p>

                {(onlineCourseStats.biliTotal > 0 ||
                  onlineCourseStats.ytTotal > 0 ||
                  onlineCourseStats.webTotal > 0 ||
                  hasLocalUnits) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px]">
                    {onlineCourseStats.biliTotal > 0 && (
                      <span
                        className="tabular-nums rounded-full px-2.5 py-0.5 font-medium"
                        style={{ backgroundColor: 'rgba(251, 114, 153, 0.16)', color: '#FB7299' }}
                      >
                        B 站课程任务 {onlineCourseStats.biliDone}/{onlineCourseStats.biliTotal}
                      </span>
                    )}
                    {onlineCourseStats.ytTotal > 0 && (
                      <span
                        className="tabular-nums rounded-full px-2.5 py-0.5 font-medium"
                        style={{ backgroundColor: 'rgba(255, 69, 58, 0.16)', color: '#FF453A' }}
                      >
                        YouTube 课程任务 {onlineCourseStats.ytDone}/{onlineCourseStats.ytTotal}
                      </span>
                    )}
                    {onlineCourseStats.webTotal > 0 && (
                      <span className="soft-pill-inset tabular-nums rounded-full px-2.5 py-0.5 text-[var(--ink-secondary)]">
                        在线视频任务 {onlineCourseStats.webDone}/{onlineCourseStats.webTotal}
                      </span>
                    )}
                    {hasLocalUnits && (
                      <span className="soft-pill-inset tabular-nums rounded-full px-2.5 py-0.5 text-[var(--ink-secondary)]">
                        本地单元 {catalog.units.length} 个 · {catalog.stats.videoCount} 节视频
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onOpenCourseImport && (
                  <button
                    type="button"
                    onClick={onOpenCourseImport}
                    className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs"
                  >
                    <Tv className="h-3.5 w-3.5" />
                    <span>导入 B 站 / YouTube 课</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onAskAiCustomizePlan(selectedDate)}
                  className="cta-secondary pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>让 AI 定制计划</span>
                </button>
                <button
                  type="button"
                  onClick={onPickFolders}
                  className="soft-pill-inset pressable inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>导入本地文件夹</span>
                </button>
              </div>
            </div>
          </section>

          {/* Empty state only when NEITHER schedule NOR local units exist */}
          {!hasScheduleDays && !hasLocalUnits && (
            <section className="glass-panel flex flex-col items-center p-10 text-center">
              <p className="text-[15px] font-semibold text-[var(--ink-primary)]">
                还没有学习计划
              </p>
              <p className="mt-1.5 max-w-md text-[13px] text-[var(--ink-muted)]">
                粘贴一个 B 站 / YouTube 课程链接自动拆解排期、让右侧 AI 生成计划，或导入本地视频文件夹，都会实时同步显示在这里。
              </p>
            </section>
          )}

          {/* Section 1: Synced Schedule Timeline (Bilibili / YouTube / AI / Manual Plans) */}
          {hasScheduleDays && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                  每日计划清单（已同步 B 站 / YouTube / AI 排期）
                </h2>
                <span className="tabular-nums text-xs text-[var(--ink-muted)]">
                  共 {schedule.days.length} 天
                </span>
              </div>

              <div className="space-y-3">
                {schedule.days.map((day) => {
                  const doneCount = day.blocks.filter((b) => b.done).length;
                  const totalCount = day.blocks.length;
                  const allDone = totalCount > 0 && doneCount === totalCount;
                  const isToday = day.date === today;

                  return (
                    <article
                      key={day.date}
                      className="glass-panel p-5 space-y-3"
                      style={{
                        boxShadow: isToday
                          ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                          : undefined,
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="tabular-nums text-[15px] font-semibold text-[var(--ink-primary)]">
                            {formatDateShort(day.date)} · {day.weekday}
                          </span>
                          {isToday && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold text-white"
                              style={{ backgroundColor: 'var(--accent-primary)' }}
                            >
                              今日
                            </span>
                          )}
                          <span className="text-xs text-[var(--ink-secondary)]">{day.title}</span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span
                            className="tabular-nums text-xs font-medium"
                            style={{ color: allDone ? 'var(--tone-sage)' : 'var(--ink-muted)' }}
                          >
                            {doneCount}/{totalCount} 项 · {formatMinLabel(day.totalEstMin)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onSelectDateAndGoToday(day.date)}
                            className="pressable soft-pill-inset inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-3 text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                          >
                            <span>去当天</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                        {day.blocks.map((block) => {
                          const badge = detectBlockWebBadge(block.webUrl);
                          return (
                            <div
                              key={block.id}
                              className="soft-pill-inset flex items-center justify-between gap-3 rounded-[12px] px-3.5 py-2.5"
                              style={{ opacity: block.done ? 0.65 : 1 }}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  {block.done && (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--tone-sage)]" />
                                  )}
                                  {badge && (
                                    <span
                                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                                      style={{ backgroundColor: badge.bg, color: badge.color }}
                                    >
                                      {badge.label}
                                    </span>
                                  )}
                                  <p
                                    className={`truncate text-[12.5px] font-medium ${
                                      block.done
                                        ? 'line-through text-[var(--ink-muted)]'
                                        : 'text-[var(--ink-primary)]'
                                    }`}
                                  >
                                    {block.title}
                                  </p>
                                </div>
                                <p className="mt-0.5 truncate tabular-nums text-[11px] text-[var(--ink-muted)]">
                                  {formatMinLabel(block.estimatedMin)}
                                  {block.subtitle ? ` · ${block.subtitle}` : ''}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleOpenBlock(day, block)}
                                className="pressable soft-pill-raised inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--ink-primary)]"
                              >
                                <Play className="h-3 w-3" />
                                <span>{block.webUrl ? '直达播放' : '开始'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 2: Local Scanned Course Units (shown when local folders exist) */}
          {hasLocalUnits && (
            <section className="space-y-4 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">
                  本地课程单元地图（{catalog.units.length} 单元）
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStageFilter('all')}
                    className={`pressable h-7 cursor-pointer rounded-full px-2.5 text-[11.5px] ${
                      stageFilter === 'all'
                        ? 'soft-pill-raised font-semibold text-[var(--ink-primary)]'
                        : 'soft-pill-inset text-[var(--ink-secondary)]'
                    }`}
                  >
                    全部阶段
                  </button>
                  {STAGE_ORDER.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStageFilter(st)}
                      className={`pressable h-7 cursor-pointer rounded-full px-2.5 text-[11.5px] ${
                        stageFilter === st
                          ? 'soft-pill-raised font-semibold text-[var(--ink-primary)]'
                          : 'soft-pill-inset text-[var(--ink-secondary)]'
                      }`}
                    >
                      {STAGE_META[st].shortLabel}
                    </button>
                  ))}

                  {categories.length > 1 && (
                    <select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="soft-pill-inset h-7 cursor-pointer rounded-full px-2.5 text-[11.5px] text-[var(--ink-primary)] outline-none"
                    >
                      <option value="all">全部分类</option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {groupedUnits.map((group) => (
                <div key={group.stage} className="space-y-3">
                  <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink-primary)]">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: group.meta.accent }}
                    />
                    <span>{group.meta.label}</span>
                    <span className="text-xs font-normal text-[var(--ink-muted)]">
                      {group.units.length} 个单元
                    </span>
                  </h3>

                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                    {group.units.map((unit) => {
                      const allVidIds = [
                        ...unit.lectureVideoIds,
                        ...unit.exerciseVideoIds,
                        ...unit.drillVideoIds,
                      ];
                      const completedCount = allVidIds.filter(
                        (id) => progress.videoPositions[id]?.completed,
                      ).length;
                      const pct =
                        allVidIds.length > 0 ? Math.round((completedCount / allVidIds.length) * 100) : 0;

                      return (
                        <article
                          key={unit.id}
                          className="glass-panel card-hover flex flex-col justify-between gap-3 p-5"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 text-[11.5px]">
                              <span
                                className="rounded-full px-2.5 py-0.5 font-medium"
                                style={{
                                  backgroundColor: 'var(--surface-subtle)',
                                  color: getCategoryColor(unit.category),
                                }}
                              >
                                {unit.category}
                              </span>
                              <span className="tabular-nums text-[var(--ink-muted)]">
                                {allVidIds.length} 节 · {formatDurationLabel(unit.totalVideoSec)}
                              </span>
                            </div>

                            <h4 className="mt-2 truncate text-[15px] font-semibold text-[var(--ink-primary)]">
                              {unit.title}
                            </h4>

                            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: 'var(--tone-sage)',
                                }}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <span className="tabular-nums text-xs text-[var(--ink-muted)]">
                              已完成 {completedCount}/{allVidIds.length} ({pct}%)
                            </span>
                            <div className="flex items-center gap-1.5">
                              {allVidIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenFocus({
                                      mode: 'video',
                                      unitId: unit.id,
                                      videoId: allVidIds[0],
                                    })
                                  }
                                  className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1 px-3 text-xs"
                                >
                                  <Play className="h-3 w-3" />
                                  <span>放映室</span>
                                </button>
                              )}
                              {unit.textbookId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenFocus({
                                      mode: 'pdf',
                                      unitId: unit.id,
                                      primaryBookId: unit.textbookId,
                                    })
                                  }
                                  className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-xs"
                                >
                                  <BookOpen className="h-3 w-3" />
                                  <span>资料</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {subView === 'calendar' && (
        <section className="glass-panel space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigateMonth(-1)}
                className="pressable soft-pill-inset flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                aria-label="上一个月"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <h2 className="tabular-nums min-w-[132px] text-center text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                {monthCursor.year} 年 {monthCursor.month + 1} 月
              </h2>
              <button
                type="button"
                onClick={() => navigateMonth(1)}
                className="pressable soft-pill-inset flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                aria-label="下一个月"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onAskAiCustomizePlan(selectedDate)}
              className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs text-[var(--ink-primary)]"
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>让 AI 重排月度日程</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-2 text-center text-[12px] text-[var(--ink-muted)]">
            {WEEK_HEADERS.map((w) => (
              <div key={w} className="py-1">
                周{w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {calendarCells.map((cell, idx) => {
              if (!cell.iso) return <div key={`empty_${idx}`} className="min-h-[82px]" />;
              const plan = dayMap.get(cell.iso);
              const isToday = cell.iso === today;
              const isSelected = cell.iso === selectedDate;
              const doneCount = plan ? plan.blocks.filter((b) => b.done).length : 0;
              const totalCount = plan ? plan.blocks.length : 0;
              const allDone = Boolean(plan && totalCount > 0 && doneCount === totalCount);

              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={!plan}
                  onClick={() => plan && onSelectDateAndGoToday(plan.date)}
                  className="pressable flex min-h-[84px] flex-col justify-between rounded-[12px] p-2.5 text-left disabled:cursor-default disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--sidebar-active)'
                      : plan
                        ? 'var(--surface-subtle)'
                        : 'transparent',
                    boxShadow: isSelected
                      ? '0 0 0 1.5px var(--accent-primary)'
                      : 'inset 0 0 0 1px var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`tabular-nums text-[12px] ${
                        isToday
                          ? 'rounded-full bg-[var(--cta-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cta-fg)]'
                          : 'font-medium text-[var(--ink-primary)]'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {plan && (
                      <span
                        className="tabular-nums text-[10.5px]"
                        style={{ color: allDone ? 'var(--tone-sage)' : 'var(--ink-muted)' }}
                      >
                        {doneCount}/{totalCount}
                      </span>
                    )}
                  </div>

                  {plan && (
                    <div className="space-y-0.5">
                      <p className="truncate text-[11px] font-medium text-[var(--ink-primary)]">
                        {plan.title}
                      </p>
                      <p className="tabular-nums text-[10px] text-[var(--ink-muted)]">
                        {formatMinLabel(plan.totalEstMin)}
                      </p>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
