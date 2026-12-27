/**
 * ============================================================================
 * [PART P13d · Course Roadmap & Schedule Calendar]  RoadmapView.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 课程地图（subView='map'）：按阶段/分类浏览扫描出的所有课程单元并一键进入放映室或资料；
 *   2. 排期月历（subView='calendar'）：按月直观查看每日排期、打卡进度，点任意一天跳回今日页。
 * ============================================================================
 */

import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Play,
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
} from '../types/studio';
import {
  STAGE_META,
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
}

const WEEK_HEADERS = ['日', '一', '二', '三', '四', '五', '六'];
const STAGE_ORDER: StageId[] = ['warmup', 'foundation', 'intensive', 'practice', 'review'];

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
}: RoadmapViewProps) {
  const [stageFilter, setStageFilter] = useState<StageId | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const initialDate = schedule.days[0]?.date ?? todayIso();
  const [monthCursor, setMonthCursor] = useState(() => {
    const [y, m] = initialDate.split('-').map(Number);
    return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
  });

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

  const today = todayIso();

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-8 py-8 pb-14">
      {subView === 'map' && (
        <div className="space-y-6">
          <section className="glass-panel p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                  课程路线图
                </h1>
                <p className="tabular-nums mt-1.5 text-[13px] text-[var(--ink-secondary)]">
                  共 <strong className="font-semibold text-[var(--ink-primary)]">{catalog.stats.unitCount}</strong>{' '}
                  个单元 · {catalog.stats.videoCount} 节视频（约 {catalog.stats.totalVideoHours}h）· {catalog.stats.bookCount} 份文档
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onPickFolders}
                  className="soft-pill-inset pressable inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--ink-primary)]"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>导入课程目录</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAskAiCustomizePlan()}
                  className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>AI 定制路线</span>
                </button>
              </div>
            </div>

            {catalog.units.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStageFilter('all')}
                  className={`pressable h-7.5 cursor-pointer rounded-full px-3 text-xs ${
                    stageFilter === 'all' ? 'soft-pill-raised font-medium' : 'soft-pill-inset'
                  }`}
                >
                  全部阶段
                </button>
                {STAGE_ORDER.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStageFilter(s)}
                    className={`pressable h-7.5 cursor-pointer rounded-full px-3 text-xs ${
                      stageFilter === s ? 'soft-pill-raised font-medium' : 'soft-pill-inset'
                    }`}
                  >
                    {STAGE_META[s].shortLabel}
                  </button>
                ))}

                {categories.length > 1 && (
                  <>
                    <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('all')}
                      className={`pressable h-7.5 cursor-pointer rounded-full px-3 text-xs ${
                        categoryFilter === 'all' ? 'soft-pill-raised font-medium' : 'soft-pill-inset'
                      }`}
                    >
                      全部学科
                    </button>
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`pressable h-7.5 cursor-pointer rounded-full px-3 text-xs ${
                          categoryFilter === cat ? 'soft-pill-raised font-medium' : 'soft-pill-inset'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </section>

          {groupedUnits.length === 0 ? (
            <section className="glass-panel flex flex-col items-center p-10 text-center">
              <p className="text-[15px] font-semibold text-[var(--ink-primary)]">尚未导入本地课程目录</p>
              <p className="mt-1.5 text-[13px] text-[var(--ink-muted)]">
                点击右上角「导入课程目录」扫描视频与 PDF，这里会自动按阶段与目录结构展开课程地图。
              </p>
            </section>
          ) : (
            groupedUnits.map((group) => (
              <section key={group.stage} className="glass-panel space-y-4 p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: group.meta.accent }}
                      />
                      <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                        {group.meta.label}
                      </h2>
                    </div>
                    <p className="mt-1 text-[12.5px] text-[var(--ink-secondary)]">
                      {group.meta.description}
                    </p>
                  </div>
                  <span className="tabular-nums text-xs text-[var(--ink-muted)]">
                    {group.units.length} 个单元
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {group.units.map((unit) => {
                    const allVids = [
                      ...unit.lectureVideoIds,
                      ...unit.exerciseVideoIds,
                      ...unit.drillVideoIds,
                    ];
                    const doneVids = allVids.filter(
                      (id) => progress.videoPositions[id]?.completed,
                    ).length;
                    const firstVid = allVids.find((id) => !progress.videoPositions[id]?.completed) ?? allVids[0];
                    return (
                      <div
                        key={unit.id}
                        className="soft-pill-inset flex items-center justify-between gap-3 rounded-[14px] p-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: getCategoryColor(unit.category) }}
                            />
                            <span className="truncate text-[11.5px] text-[var(--ink-muted)]">
                              {unit.category}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-[14px] font-medium text-[var(--ink-primary)]">
                            {unit.title}
                          </p>
                          <p className="tabular-nums mt-0.5 text-[12px] text-[var(--ink-muted)]">
                            {doneVids}/{allVids.length} 节 · {formatDurationLabel(unit.totalVideoSec)}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {firstVid && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenFocus({ mode: 'video', unitId: unit.id, videoId: firstVid })
                              }
                              className="pressable soft-pill-raised flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                              title="进入放映室"
                            >
                              <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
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
                                  studySubTab: 'textbook',
                                })
                              }
                              className="pressable soft-pill-raised flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                              title="打开配套资料"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {subView === 'calendar' && (
        <section className="glass-panel space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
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
