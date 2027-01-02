/**
 * ============================================================================
 * [PART P13a · Notion-Style Plan Workspace: Today / Overview / Calendar]
 *                                                    PlanWorkspaceView.tsx
 * ----------------------------------------------------------------------------
 * 职责：旗舰 Notion Database 风格的任务计划工作台：
 *   - Notion Page Header：清爽文档头 + 属性条（目标倒计时 / 总进度 / 今日专注秒表）
 *     + 单色黑/白微影 `.tab-indicator` 视图切换栏；
 *   - 视图 1（today）   ：今日执行 Database（表格 / 看板切换、内联编辑标题/类型/时长、
 *                         底部 `+ 新建任务` 内联行、Database Footer 汇总计算）；
 *   - 视图 2（overview）：计划总览 Multi-View Database（表格 Table / 看板 Board /
 *                         课程分组 Grouped Toggle List + 实时搜索与多维筛选 + 本地单元快览）；
 *   - 视图 3（calendar）：计划月历 Database（单色今日徽章、最多 3 条任务胶囊直开 Side-Peek、
 *                         悬浮 `+` 内联快速加任务、底部极细完成进度条）；
 *   - 右侧半页详情抽屉 ：集成 `TaskSidePeek` 支持完整属性编辑、改期、关联媒体、笔记与问 AI。
 * 联动：
 *   - 勾选打卡发射 `studyEventBus.emit('task:toggled', ...)`；
 *   - 进入放映室/阅读器前调用 `useStudyContext().setActiveTask(...)`。
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderPlus,
  Kanban,
  Layers,
  NotebookPen,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Tv,
  Video,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  CatalogData,
  CourseUnit,
  DayPlan,
  FocusTarget,
  PdfBook,
  PlanSubTab,
  ProgressData,
  ScheduleData,
  ScheduleMutationAction,
  StageId,
  StudioConfig,
  StudySubTab,
  TaskBlock,
  TaskBlockType,
  VideoItem,
} from '../types/studio';
import {
  daysBetween,
  formatDateShort,
  formatDurationLabel,
  formatMinLabel,
  formatTimecode,
  getCategoryColor,
  getStageMetaMap,
  todayIso,
} from '../lib/format';
import { getSceneMeta, type SceneMeta } from '../lib/scenes';
import { EASE_OUT_STRONG, POPOVER_ENTER, POPOVER_EXIT, SPRING_PILL } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { studyEventBus } from '../core/eventBus';
import { useStudyContext } from '../core/studyContext';
import { TASK_TYPE_STYLE, TaskSidePeek } from './notion/TaskSidePeek';
import { CompanionSidebar } from './common/CompanionSidebar';

export interface PlanWorkspaceViewProps {
  schedule: ScheduleData;
  catalog: CatalogData;
  progress: ProgressData;
  config: StudioConfig;
  selectedDate: string;
  activeSubTab: PlanSubTab;
  onSelectSubTab: (sub: PlanSubTab) => void;
  onSelectDate: (date: string) => void;
  onToggleBlock: (date: string, blockId: string, done: boolean) => void;
  onOpenFocus: (target: FocusTarget) => void;
  onOpenUnifiedImport: (tab?: 'bilibili' | 'local' | 'text' | 'files') => void;
  onOpenReschedule: () => void;
  onOpenWorkshop?: () => void;
  onLoadSampleSchedule: () => void;
  focusTimerRunning: boolean;
  focusSecondsToday: number;
  onToggleFocusTimer: () => void;
  /** 新增：直接内联增删改/移动任务，走 window.study.mutateSchedule */
  onMutateSchedule?: (action: ScheduleMutationAction, toastLabel?: string) => Promise<void> | void;
  /** 新增：一键在 Notion 笔记中打开或创建该任务的专属笔记页 */
  onOpenTaskNote?: (day: DayPlan, block: TaskBlock) => void;
  /** 新增：把任务直接发给右侧 AI 助手提问 */
  onAskAi?: (prompt: string) => void;
}

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>;

type OverviewViewMode = 'table' | 'board' | 'grouped';
type StatusFilter = 'all' | 'pending' | 'done';

const OVERVIEW_VIEW_TABS: Array<{
  id: OverviewViewMode;
  zh: string;
  en: string;
  Icon: IconType;
}> = [
  { id: 'table', zh: '表格', en: 'Table', Icon: Table2 },
  { id: 'board', zh: '看板', en: 'Board', Icon: Kanban },
  { id: 'grouped', zh: '课程分组', en: 'By Course', Icon: Layers },
];

const BLOCK_TYPES: TaskBlockType[] = ['lecture', 'exercise', 'drill', 'review'];
const WEEKDAY_LABELS: Record<AppLanguage, string[]> = {
  'zh-CN': ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};
const EN_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const STAGE_ORDER: StageId[] = ['warmup', 'foundation', 'intensive', 'practice', 'review'];
const BILI_URL_RE = /bilibili\.com|b23\.tv/i;
const TABLE_PAGE_SIZE = 80;

function weekdayOfIso(iso: string, lang: AppLanguage): string {
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return '';
  return WEEKDAY_LABELS[lang][dt.getDay()] ?? '';
}

function addDaysToIso(iso: string, offset: number): string {
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setDate(dt.getDate() + offset);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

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

interface BlockBookLink {
  primaryBookId?: string;
  secondaryBookId?: string;
}

function resolveBlockBooks(block: TaskBlock, unit?: CourseUnit): BlockBookLink {
  const primaryBookId =
    block.bookId ??
    (block.type === 'exercise'
      ? unit?.workbookId ?? unit?.textbookId
      : block.type === 'drill'
        ? unit?.drillBookId ?? unit?.textbookId
        : unit?.textbookId);
  const secondaryBookId = block.secondaryBookId ?? unit?.answerBookId;
  return { primaryBookId, secondaryBookId };
}

function buildPrimaryTarget(
  day: DayPlan,
  block: TaskBlock,
  unit: CourseUnit | undefined,
  progress: ProgressData,
): FocusTarget {
  const base = { taskDate: day.date, taskBlockId: block.id };
  if (block.webUrl) {
    return { mode: 'video', webUrl: block.webUrl, ...base };
  }
  const firstVideo =
    block.videoIds?.find((id) => !progress.videoPositions[id]?.completed) ?? block.videoIds?.[0];
  const subTab = blockTypeToSubTab(block.type);
  const { primaryBookId, secondaryBookId } = resolveBlockBooks(block, unit);

  if (block.type === 'lecture' && firstVideo) {
    return {
      mode: 'video',
      unitId: block.unitId,
      videoId: firstVideo,
      primaryBookId,
      studySubTab: subTab,
      ...base,
    };
  }
  return {
    mode: primaryBookId || !firstVideo ? 'pdf' : 'video',
    unitId: block.unitId,
    videoId: firstVideo,
    primaryBookId,
    secondaryBookId,
    studySubTab: subTab,
    ...base,
  };
}

function buildTaskAskPrompt(
  day: DayPlan,
  block: TaskBlock,
  typeLabel: string,
  lang: AppLanguage,
): string {
  if (lang === 'en') {
    const lines = [
      `I'm working on the study task for ${day.date}: "${block.title}" (${typeLabel}, about ${block.estimatedMin} min).`,
    ];
    if (block.subtitle) lines.push(`Task notes: ${block.subtitle}`);
    if (block.webUrl) lines.push(`Course link: ${block.webUrl}`);
    lines.push(
      'Please help me distill the key points and execution steps for this task, and answer my questions along the way.',
    );
    return lines.join('\n');
  }
  const lines = [
    `我正在执行 ${day.date} 的学习任务：「${block.title}」（${typeLabel}，预计 ${block.estimatedMin} 分钟）。`,
  ];
  if (block.subtitle) lines.push(`任务说明：${block.subtitle}`);
  if (block.webUrl) lines.push(`课程链接：${block.webUrl}`);
  lines.push('请帮我提炼这项任务的关键要点与执行步骤，并随时解答我的疑问。');
  return lines.join('\n');
}

interface CourseGroup {
  key: string;
  title: string;
  meta: string;
  tone: string;
  items: Array<{ day: DayPlan; block: TaskBlock }>;
  totalCount: number;
  doneCount: number;
}

/* ============================================================================
 * Reusable Notion Database Cell Components
 * ============================================================================ */

/** 丝滑弹簧勾选框 */
const NotionCheckbox: React.FC<{
  checked: boolean;
  onChange: () => void;
  label: string;
  reduceMotion: boolean | null;
}> = ({ checked, onChange, label, reduceMotion }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={label}
    onClick={(e) => {
      e.stopPropagation();
      onChange();
    }}
    className="pressable relative flex h-[17px] w-[17px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border transition-[background-color,border-color,box-shadow] duration-150"
    style={
      checked
        ? {
            backgroundColor: 'var(--tone-sage)',
            borderColor: 'var(--tone-sage)',
            color: '#FFFFFF',
          }
        : {
            backgroundColor: 'transparent',
            borderColor: 'var(--border-strong)',
          }
    }
  >
    <AnimatePresence initial={false}>
      {checked && (
        <motion.span
          key="chk"
          initial={reduceMotion ? { opacity: 0 } : { scale: 0.45, opacity: 0 }}
          animate={reduceMotion ? { opacity: 1 } : { scale: 1, opacity: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { scale: 0.5, opacity: 0 }}
          transition={
            reduceMotion
              ? { duration: 0.1 }
              : { type: 'spring', visualDuration: 0.2, bounce: 0.22 }
          }
          className="flex items-center justify-center"
        >
          <Check className="h-[11px] w-[11px]" strokeWidth={3} />
        </motion.span>
      )}
    </AnimatePresence>
  </button>
);

/** 内联可编辑标题单元格 + 悬浮「打开」Side-Peek 胶囊 */
const InlineTitleCell: React.FC<{
  title: string;
  subtitle?: string;
  done: boolean;
  onSaveTitle: (nextTitle: string) => void;
  onOpenPeek: () => void;
}> = ({ title, subtitle, done, onSaveTitle, onOpenPeek }) => {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) setDraft(title);
  }, [title, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(title);
      return;
    }
    if (trimmed !== title) {
      onSaveTitle(trimmed);
    }
  };

  if (editing) {
    return (
      <div className="min-w-0 flex-1 pr-2">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(title);
              setEditing(false);
            }
          }}
          className="selectable h-7 w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-base)] px-2 text-[13px] font-medium text-[var(--ink-primary)] outline-none"
        />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => setEditing(true)}
          title={t('点击直接编辑标题', 'Click to edit title')}
          className={`block max-w-full cursor-text truncate text-left text-[13.5px] font-medium transition-[color,opacity] duration-150 ${
            done
              ? 'text-[var(--ink-muted)] line-through opacity-75'
              : 'text-[var(--ink-primary)] hover:text-[var(--ink-primary)]'
          }`}
        >
          {title}
        </button>
        {subtitle && (
          <p className="mt-0.5 truncate text-[11.5px] text-[var(--ink-muted)]">{subtitle}</p>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenPeek();
        }}
        className="pressable hidden shrink-0 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ink-secondary)] opacity-0 shadow-xs transition-[opacity,background-color,color,border-color] duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] sm:inline-flex"
        title={t('在右侧半页详情中打开', 'Open in the side peek panel')}
      >
        <PanelRightOpen className="h-3 w-3" />
        <span>{t('打开', 'Open')}</span>
      </button>
    </div>
  );
};

/** 内联可编辑预计时长单元格 */
const InlineDurationCell: React.FC<{
  minutes: number;
  onSaveMinutes: (nextMin: number) => void;
}> = ({ minutes, onSaveMinutes }) => {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(minutes));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) setDraft(String(minutes));
  }, [minutes, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(String(minutes));
      return;
    }
    const clamped = Math.max(5, Math.min(600, Math.round(parsed)));
    if (clamped !== minutes) {
      onSaveMinutes(clamped);
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="number"
        min={5}
        max={600}
        step={5}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(String(minutes));
            setEditing(false);
          }
        }}
        className="h-6.5 w-14 rounded-[5px] border border-[var(--border-strong)] bg-[var(--surface-base)] px-1.5 text-center tabular-nums text-[12px] text-[var(--ink-primary)] outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title={t('点击修改预计分钟数', 'Click to edit estimated minutes')}
      className="cursor-pointer rounded-[5px] px-1.5 py-0.5 tabular-nums text-[12px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
    >
      {formatMinLabel(minutes)}
    </button>
  );
};

/** Notion Property 类型胶囊 + 悬浮下拉选择器 */
const TypePropertyPicker: React.FC<{
  value: TaskBlockType;
  sceneMeta: SceneMeta;
  onChange: (next: TaskBlockType) => void;
  reduceMotion: boolean | null;
}> = ({ value, sceneMeta, onChange, reduceMotion }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const style = TASK_TYPE_STYLE[value];

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="pressable inline-flex h-[24px] cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] font-medium transition-[opacity,filter] duration-150 hover:opacity-90"
        style={{ backgroundColor: style.bg, color: style.color }}
        title={t('点击切换任务类型', 'Click to change task type')}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: style.dot }} />
        <span className="truncate">{sceneMeta.blockLabels[value].label}</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.98 }}
            transition={reduceMotion ? { duration: 0.1 } : POPOVER_ENTER}
            className="notion-popover absolute top-full left-0 z-40 mt-1.5 w-[144px] origin-top-left rounded-[10px] p-1"
          >
            <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
              {t('选择类型', 'Choose type')}
            </div>
            {BLOCK_TYPES.map((t) => {
              const s = TASK_TYPE_STYLE[t];
              const active = t === value;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    if (t !== value) onChange(t);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left transition-[background-color] duration-120 hover:bg-[var(--surface-subtle)]"
                >
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 text-[11.5px] font-medium"
                    style={{ backgroundColor: s.bg, color: s.color }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.dot }} />
                    {sceneMeta.blockLabels[t].label}
                  </span>
                  {active && <Check className="h-3 w-3 text-[var(--ink-primary)]" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

/** 关联资源微标：B 站 / 网页 / 本地视频 / 配套 PDF 直达 */
const ResourceBadges: React.FC<{
  day: DayPlan;
  block: TaskBlock;
  unit?: CourseUnit;
  videos: VideoItem[];
  hasBook: boolean;
  onOpenFocus: (day: DayPlan, block: TaskBlock, unit: CourseUnit | undefined, override?: FocusTarget) => void;
  onOpenPeek: () => void;
}> = ({ day, block, unit, videos, hasBook, onOpenFocus, onOpenPeek }) => {
  const { t } = useI18n();
  const hasWeb = Boolean(block.webUrl);
  const isBili = Boolean(block.webUrl && BILI_URL_RE.test(block.webUrl));
  const bookLink = resolveBlockBooks(block, unit);

  if (!hasWeb && videos.length === 0 && !hasBook) {
    return (
      <button
        type="button"
        onClick={onOpenPeek}
        className="cursor-pointer rounded-[5px] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)]/60 transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-secondary)]"
        title={t('点击添加课程或网页链接', 'Click to add a course or web link')}
      >
        —
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {hasWeb && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenFocus(day, block, unit, {
              mode: 'video',
              webUrl: block.webUrl,
              taskDate: day.date,
              taskBlockId: block.id,
            });
          }}
          className="pressable inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-[5px] px-1.5 text-[11px] font-medium transition-[opacity] duration-150 hover:opacity-85"
          style={
            isBili
              ? { backgroundColor: 'rgba(251, 114, 153, 0.14)', color: '#FB7299' }
              : { backgroundColor: 'var(--surface-subtle)', color: 'var(--ink-primary)' }
          }
          title={
            isBili
              ? t('直达 B 站放映室播放', 'Play in the Bilibili cinema')
              : t(`打开网页：${block.webUrl}`, `Open webpage: ${block.webUrl}`)
          }
        >
          {isBili ? <Tv className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
          <span>{isBili ? t('B 站', 'Bilibili') : t('网页', 'Web')}</span>
        </button>
      )}

      {videos.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenFocus(day, block, unit, {
              mode: 'video',
              unitId: block.unitId,
              videoId: videos[0].id,
              taskDate: day.date,
              taskBlockId: block.id,
            });
          }}
          className="pressable inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-[5px] bg-[var(--surface-subtle)] px-1.5 text-[11px] font-medium text-[var(--ink-primary)] transition-[background-color] duration-150 hover:bg-[var(--sidebar-active)]"
          title={t(
            `播放本地视频（共 ${videos.length} 节）`,
            `Play local video (${videos.length} episodes)`,
          )}
        >
          <Video className="h-3 w-3 text-[var(--ink-secondary)]" />
          <span className="tabular-nums">
            {t('视频', 'Video')}
            {videos.length > 1 ? ` ×${videos.length}` : ''}
          </span>
        </button>
      )}

      {hasBook && bookLink.primaryBookId && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenFocus(day, block, unit, {
              mode: 'pdf',
              unitId: block.unitId,
              primaryBookId: bookLink.primaryBookId,
              secondaryBookId: bookLink.secondaryBookId,
              studySubTab: blockTypeToSubTab(block.type),
              taskDate: day.date,
              taskBlockId: block.id,
            });
          }}
          className="pressable inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-[5px] bg-[var(--surface-subtle)] px-1.5 text-[11px] font-medium text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--sidebar-active)] hover:text-[var(--ink-primary)]"
          title={t('打开配套 PDF 讲义 / 资料', 'Open companion PDF handout / material')}
        >
          <FileText className="h-3 w-3" />
          <span>PDF</span>
        </button>
      )}
    </div>
  );
};

/** 悬浮行尾优雅操作组：详情 / 笔记 / 问 AI / 删除 */
const RowQuickActions: React.FC<{
  day: DayPlan;
  block: TaskBlock;
  sceneMeta: SceneMeta;
  onOpenPeek: () => void;
  onOpenTaskNote?: (day: DayPlan, block: TaskBlock) => void;
  onAskAi?: (prompt: string) => void;
  onDelete: () => void;
}> = ({ day, block, sceneMeta, onOpenPeek, onOpenTaskNote, onAskAi, onDelete }) => {
  const { t, lang } = useI18n();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const t = window.setTimeout(() => setConfirming(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirming]);

  return (
    <div
      className={`flex items-center justify-end gap-0.5 transition-[opacity] duration-150 ${
        confirming
          ? 'opacity-100'
          : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
      }`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenPeek();
        }}
        className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
        title={t('详情（侧栏打开）', 'Details (open in sidebar)')}
        aria-label={t('打开任务详情', 'Open task details')}
      >
        <PanelRightOpen className="h-3.5 w-3.5" />
      </button>

      {onOpenTaskNote && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenTaskNote(day, block);
          }}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={t('打开或创建该任务的 Notion 笔记', 'Open or create the task Notion note')}
          aria-label={t('打开任务笔记', 'Open task note')}
        >
          <NotebookPen className="h-3.5 w-3.5" />
        </button>
      )}

      {onAskAi && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAskAi(buildTaskAskPrompt(day, block, sceneMeta.blockLabels[block.type].label, lang));
          }}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={t('发给 AI 助手', 'Send to AI assistant')}
          aria-label={t('问 AI', 'Ask AI')}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>
      )}

      {confirming ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setConfirming(false);
            onDelete();
          }}
          className="pressable h-6.5 cursor-pointer rounded-[5px] px-1.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--m3-danger-soft)',
            color: 'var(--tone-terracotta)',
          }}
          title={t('再次点击确认删除', 'Click again to confirm deletion')}
        >
          {t('删除?', 'Delete?')}
        </button>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setConfirming(true);
          }}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--m3-danger-soft)] hover:text-[var(--tone-terracotta)]"
          title={t('删除任务', 'Delete task')}
          aria-label={t('删除任务', 'Delete task')}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

/** 经典 Notion `+ 新建任务` 内联行 */
const InlineNewTaskRow: React.FC<{
  targetDate: string;
  sceneMeta: SceneMeta;
  expanded: boolean;
  onExpandChange: (open: boolean) => void;
  onAdd: (block: Pick<TaskBlock, 'type' | 'title' | 'subtitle' | 'estimatedMin' | 'webUrl'>) => Promise<void> | void;
  placeholder?: string;
}> = ({ targetDate, sceneMeta, expanded, onExpandChange, onAdd, placeholder }) => {
  const { lang, t } = useI18n();
  const [title, setTitle] = useState('');
  const [type, setType] = useState<TaskBlockType>('lecture');
  const [minutes, setMinutes] = useState('30');
  const [webUrl, setWebUrl] = useState('');
  const [showUrl, setShowUrl] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (expanded) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [expanded]);

  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const parsedMin = Math.max(5, Math.min(600, Math.round(Number(minutes) || 30)));
    await onAdd({
      type,
      title: trimmed,
      subtitle: '',
      estimatedMin: parsedMin,
      webUrl: webUrl.trim() || undefined,
    });
    setTitle('');
    setWebUrl('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => onExpandChange(true)}
        className="flex h-[40px] w-full cursor-pointer items-center gap-2 px-4 text-left text-[12.5px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)]/75 hover:text-[var(--ink-primary)]"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>{t('新建任务', 'New task')}</span>
        <span className="ml-auto hidden text-[11px] opacity-60 sm:inline">
          {t(`添加到 ${formatDateShort(targetDate, lang)}`, `Add to ${formatDateShort(targetDate, lang)}`)}
        </span>
      </button>
    );
  }

  const style = TASK_TYPE_STYLE[type];

  return (
    <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[5px] border border-dashed border-[var(--border-strong)] text-[var(--ink-muted)]">
          <Plus className="h-2.5 w-2.5" />
        </span>

        <input
          ref={inputRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onExpandChange(false);
            }
          }}
          placeholder={
            placeholder ??
            t('输入任务标题，回车即刻添加并继续录入…', 'Enter a task title, press Enter to add and keep going…')
          }
          className="selectable h-7.5 min-w-[200px] flex-1 rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-solid)] px-2.5 text-[13px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/65"
        />

        {/* Cycle Type Pill */}
        <button
          type="button"
          onClick={() => {
            const nextIdx = (BLOCK_TYPES.indexOf(type) + 1) % BLOCK_TYPES.length;
            setType(BLOCK_TYPES[nextIdx]);
          }}
          className="pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-medium"
          style={{ backgroundColor: style.bg, color: style.color }}
          title={t('点击循环切换任务类型', 'Click to cycle task type')}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: style.dot }} />
          <span>{sceneMeta.blockLabels[type].label}</span>
        </button>

        {/* Minutes Input */}
        <div className="flex h-7.5 shrink-0 items-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 focus-within:border-[var(--border-strong)]">
          <input
            type="number"
            min={5}
            max={600}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void submit();
              }
            }}
            className="w-10 bg-transparent text-center tabular-nums text-[12px] text-[var(--ink-primary)] outline-none"
          />
          <span className="text-[11px] text-[var(--ink-muted)]">m</span>
        </div>

        {/* Toggle Optional URL */}
        <button
          type="button"
          onClick={() => setShowUrl((v) => !v)}
          className={`pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] border px-2 text-[11.5px] transition-[background-color,border-color,color] duration-150 ${
            showUrl || webUrl
              ? 'border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--ink-primary)]'
              : 'border-[var(--border-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          }`}
          title={t('附加课程或 B 站链接（可选）', 'Attach a course or Bilibili link (optional)')}
        >
          <Tv className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{t('链接', 'Link')}</span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!title.trim()}
            onClick={() => void submit()}
            className="pressable inline-flex h-7.5 cursor-pointer items-center rounded-[6px] bg-[var(--cta-bg)] px-3 text-[12px] font-medium text-[var(--cta-fg)] disabled:opacity-40"
          >
            {t('添加', 'Add')}
          </button>
          <button
            type="button"
            onClick={() => onExpandChange(false)}
            className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('取消 (Esc)', 'Cancel (Esc)')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showUrl && (
        <div className="mt-2 pl-[25px]">
          <input
            type="url"
            value={webUrl}
            onChange={(e) => setWebUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void submit();
              } else if (e.key === 'Escape') {
                onExpandChange(false);
              }
            }}
            placeholder={t('可选：粘贴 B 站分集链接或网页课程 URL…', 'Optional: paste a Bilibili episode or web course URL…')}
            className="selectable h-7 w-full max-w-[460px] rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--border-strong)]"
          />
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * Main Component: PlanWorkspaceView
 * ============================================================================ */

export const PlanWorkspaceView: React.FC<PlanWorkspaceViewProps> = ({
  schedule,
  catalog,
  progress,
  config,
  selectedDate,
  activeSubTab,
  onSelectSubTab,
  onSelectDate,
  onToggleBlock,
  onOpenFocus,
  onOpenUnifiedImport,
  onOpenReschedule,
  onLoadSampleSchedule,
  focusTimerRunning,
  focusSecondsToday,
  onToggleFocusTimer,
  onMutateSchedule,
  onOpenTaskNote,
  onAskAi,
}) => {
  const reduceMotion = useReducedMotion();
  const { setActiveTask } = useStudyContext();
  const { lang, isEn, t } = useI18n();

  // ---------------------------------------------------------------------------
  // Shared derived maps
  // ---------------------------------------------------------------------------
  const sceneMeta = useMemo(() => getSceneMeta(config.scene, lang), [config.scene, lang]);
  const stageMetaMap = useMemo(() => getStageMetaMap(lang), [lang]);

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

  const bookMap = useMemo(() => {
    const map = new Map<string, PdfBook>();
    for (const b of catalog.books) map.set(b.id, b);
    return map;
  }, [catalog.books]);

  const dayMap = useMemo(() => {
    const map = new Map<string, DayPlan>();
    for (const d of schedule.days) map.set(d.date, d);
    return map;
  }, [schedule.days]);

  const today = todayIso();
  const hasScheduleDays = schedule.days.length > 0;
  const hasLocalUnits = catalog.units.length > 0;

  // ---------------------------------------------------------------------------
  // Local UI state
  // ---------------------------------------------------------------------------
  const [allowUnscheduledDate, setAllowUnscheduledDate] = useState(false);
  const [todayTypeFilter, setTodayTypeFilter] = useState<TaskBlockType | 'all'>('all');
  const [todayLayout, setTodayLayout] = useState<'table' | 'board'>('table');
  const [todayNewOpen, setTodayNewOpen] = useState(false);

  const [overviewMode, setOverviewMode] = useState<OverviewViewMode>('table');
  const [overviewBoardBy, setOverviewBoardBy] = useState<'status' | 'stage'>('status');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [stageFilter, setStageFilter] = useState<StageId | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sidebarCourseKey, setSidebarCourseKey] = useState<string | null>(null);
  const [armedSidebarDeleteCourseKey, setArmedSidebarDeleteCourseKey] = useState<string | null>(null);
  const [overviewNewOpen, setOverviewNewOpen] = useState(false);
  // 批量管理（支持多选批量删 / 批量标完成 / 删整门课 / 清空计划，全部带撤销快照）
  const [batchMode, setBatchMode] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(() => new Set());
  const [confirmClearPlan, setConfirmClearPlan] = useState(false);
  const [armedDeleteGroupKey, setArmedDeleteGroupKey] = useState<string | null>(null);
  const [confirmClearToday, setConfirmClearToday] = useState(false);

  const toggleSelectRow = useCallback((key: string) => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const clearBatchSelection = useCallback(() => {
    setSelectedRowKeys(new Set());
  }, []);
  const [overviewTableLimit, setOverviewTableLimit] = useState(TABLE_PAGE_SIZE);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [boardQuickAddCol, setBoardQuickAddCol] = useState<string | null>(null);
  const [boardQuickAddTitle, setBoardQuickAddTitle] = useState('');

  // Calendar state
  const [monthCursor, setMonthCursor] = useState<{ year: number; month: number }>(() => {
    const base = selectedDate || schedule.days[0]?.date || todayIso();
    const [y, m] = base.split('-').map(Number);
    return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
  });
  const [calendarAddDate, setCalendarAddDate] = useState<string | null>(null);
  const [calendarAddTitle, setCalendarAddTitle] = useState('');
  const [calendarAddType, setCalendarAddType] = useState<TaskBlockType>('lecture');
  const [calendarAddMin, setCalendarAddMin] = useState('30');

  // Empty state quick task input
  const [emptyQuickTitle, setEmptyQuickTitle] = useState('');
  const emptyQuickInputRef = useRef<HTMLInputElement | null>(null);
  const calendarPopoverRef = useRef<HTMLDivElement | null>(null);

  // Side Peek state (tracked live by date + blockId so mutations stay synced)
  const [peekTarget, setPeekTarget] = useState<{ date: string; blockId: string } | null>(null);

  useEffect(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    if (!y || !m) return;
    setMonthCursor((prev) =>
      prev.year === y && prev.month === m - 1 ? prev : { year: y, month: m - 1 },
    );
  }, [selectedDate]);

  // Close calendar popover on Escape or outside click
  useEffect(() => {
    if (!calendarAddDate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCalendarAddDate(null);
    };
    const onDocDown = (e: MouseEvent) => {
      if (calendarPopoverRef.current && !calendarPopoverRef.current.contains(e.target as Node)) {
        setCalendarAddDate(null);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDocDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDocDown);
    };
  }, [calendarAddDate]);

  // Active Day resolution
  const dayIndex = useMemo(
    () => schedule.days.findIndex((d) => d.date === selectedDate),
    [schedule.days, selectedDate],
  );
  const todayIndex = useMemo(
    () => schedule.days.findIndex((d) => d.date === today),
    [schedule.days, today],
  );
  const effectiveDayIndex =
    dayIndex >= 0
      ? dayIndex
      : allowUnscheduledDate
        ? -1
        : todayIndex >= 0
          ? todayIndex
          : schedule.days.length > 0
            ? 0
            : -1;
  const dayPlan = effectiveDayIndex >= 0 ? schedule.days[effectiveDayIndex] : undefined;
  const activeDate = dayPlan?.date ?? selectedDate ?? today;

  // Live Side Peek resolution
  const peekResolved = useMemo(() => {
    if (!peekTarget) return null;
    const d = dayMap.get(peekTarget.date);
    if (!d) return null;
    const b = d.blocks.find((item) => item.id === peekTarget.blockId);
    if (!b) return null;
    const unit = b.unitId ? unitMap.get(b.unitId) : undefined;
    const videos = (b.videoIds ?? [])
      .map((id) => videoMap.get(id))
      .filter((v): v is VideoItem => Boolean(v));
    const bookLink = resolveBlockBooks(b, unit);
    const primaryBook = bookLink.primaryBookId ? bookMap.get(bookLink.primaryBookId) : undefined;
    const secondaryBook = bookLink.secondaryBookId
      ? bookMap.get(bookLink.secondaryBookId)
      : undefined;
    return { day: d, block: b, unit, videos, primaryBook, secondaryBook };
  }, [peekTarget, dayMap, unitMap, videoMap, bookMap]);

  // ---------------------------------------------------------------------------
  // Mutation + EventBus + StudyContext Handlers
  // ---------------------------------------------------------------------------
  const runMutation = useCallback(
    async (action: ScheduleMutationAction, toastLabel?: string) => {
      if (onMutateSchedule) {
        await onMutateSchedule(action, toastLabel);
      } else {
        await window.study.mutateSchedule(action);
      }
    },
    [onMutateSchedule],
  );

  const reportActiveTask = useCallback(
    (day: DayPlan, block: TaskBlock, unit?: CourseUnit) => {
      setActiveTask({
        date: day.date,
        blockId: block.id,
        title: block.title,
        subtitle: block.subtitle || undefined,
        webUrl: block.webUrl,
        videoIds: block.videoIds,
        bookId: block.bookId ?? unit?.textbookId,
      });
    },
    [setActiveTask],
  );

  const openBlock = useCallback(
    (day: DayPlan, block: TaskBlock, unit: CourseUnit | undefined, override?: FocusTarget) => {
      reportActiveTask(day, block, unit);
      onOpenFocus(override ?? buildPrimaryTarget(day, block, unit, progress));
    },
    [onOpenFocus, progress, reportActiveTask],
  );

  const handleToggleBlock = useCallback(
    (date: string, block: TaskBlock) => {
      const done = !block.done;
      studyEventBus.emit('task:toggled', { date, blockId: block.id, done });
      onToggleBlock(date, block.id, done);
    },
    [onToggleBlock],
  );

  const handleUpdateBlock = useCallback(
    async (
      date: string,
      blockId: string,
      patch: Partial<Pick<TaskBlock, 'title' | 'subtitle' | 'estimatedMin' | 'type' | 'webUrl'>>,
      toastLabel?: string,
    ) => {
      await runMutation({ kind: 'update_block', date, blockId, patch }, toastLabel);
    },
    [runMutation],
  );

  const handleMoveBlock = useCallback(
    async (fromDate: string, blockId: string, targetDate: string) => {
      if (fromDate === targetDate) return;
      await runMutation(
        { kind: 'move_block', fromDate, blockId, targetDate },
        t(`已改期至 ${formatDateShort(targetDate, lang)}`, `Rescheduled to ${formatDateShort(targetDate, lang)}`),
      );
      setPeekTarget((prev) =>
        prev && prev.date === fromDate && prev.blockId === blockId
          ? { date: targetDate, blockId }
          : prev,
      );
    },
    [runMutation, t, lang],
  );

  const handleDeleteBlock = useCallback(
    async (date: string, blockId: string) => {
      await runMutation({ kind: 'delete_block', date, blockId }, t('已删除任务', 'Task deleted'));
      setPeekTarget((prev) =>
        prev && prev.date === date && prev.blockId === blockId ? null : prev,
      );
    },
    [runMutation, t],
  );

  const handleAddBlock = useCallback(
    async (
      date: string,
      block: Pick<TaskBlock, 'type' | 'title' | 'subtitle' | 'estimatedMin' | 'webUrl'>,
    ) => {
      await runMutation({ kind: 'add_block', date, block }, t('已添加新任务', 'New task added'));
    },
    [runMutation, t],
  );

  const locateDay = useCallback(
    (date: string, allowEmpty = true) => {
      setAllowUnscheduledDate(allowEmpty);
      onSelectDate(date);
      onSelectSubTab('today');
    },
    [onSelectDate, onSelectSubTab],
  );

  const handleHeaderQuickCreate = useCallback(() => {
    if (!hasScheduleDays) {
      emptyQuickInputRef.current?.focus();
      return;
    }
    if (activeSubTab === 'overview') {
      setOverviewMode('table');
      setOverviewNewOpen(true);
    } else if (activeSubTab === 'calendar') {
      setCalendarAddDate(activeDate);
      setCalendarAddTitle('');
    } else {
      setTodayLayout('table');
      setTodayNewOpen(true);
    }
  }, [hasScheduleDays, activeSubTab, activeDate]);

  // ---------------------------------------------------------------------------
  // Derived metrics
  // ---------------------------------------------------------------------------
  const daysLeftToTarget = useMemo(() => {
    if (!config.targetDate) return null;
    return daysBetween(today, config.targetDate);
  }, [today, config.targetDate]);

  const totalCompletionPct = useMemo(() => {
    if (schedule.summary.totalBlocks <= 0) return 0;
    return Math.round((schedule.summary.completedBlocks / schedule.summary.totalBlocks) * 100);
  }, [schedule.summary.completedBlocks, schedule.summary.totalBlocks]);

  const onlineCourseStats = useMemo(() => {
    let biliTotal = 0;
    let biliDone = 0;
    let webTotal = 0;
    let webDone = 0;
    for (const d of schedule.days) {
      for (const b of d.blocks) {
        if (!b.webUrl) continue;
        if (BILI_URL_RE.test(b.webUrl)) {
          biliTotal += 1;
          if (b.done) biliDone += 1;
        } else {
          webTotal += 1;
          if (b.done) webDone += 1;
        }
      }
    }
    return { biliTotal, biliDone, webTotal, webDone };
  }, [schedule.days]);

  const categories = useMemo(
    () => Array.from(new Set(catalog.units.map((u) => u.category))),
    [catalog.units],
  );

  // Overview flattened + filtered tasks
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const resolveCourseMeta = useCallback(
    (block: TaskBlock, unit?: CourseUnit): { key: string; title: string; meta: string; tone: string } => {
      const bvidFromUrl = block.webUrl?.match(/\/video\/(BV[0-9A-Za-z]+)/i)?.[1];
      const bvid = block.biliBvid ?? bvidFromUrl;
      if (block.webUrl) {
        if (BILI_URL_RE.test(block.webUrl) || bvid) {
          return {
            key: `bili:${bvid ?? block.webUrl}`,
            title: bvid
              ? t(`B 站课程 · ${bvid}`, `Bilibili Course · ${bvid}`)
              : t('B 站课程', 'Bilibili Course'),
            meta: t('B 站分集', 'Bilibili Episodes'),
            tone: '#FB7299',
          };
        }
        let host = t('在线网页', 'Web Course');
        try {
          host = new URL(block.webUrl).hostname.replace(/^www\./, '') || host;
        } catch {
          // fallback
        }
        return {
          key: `web:${host}`,
          title: t(`网页课程 · ${host}`, `Web Course · ${host}`),
          meta: t('在线视频', 'Online Video'),
          tone: getCategoryColor(host),
        };
      }
      if (unit) {
        return {
          key: `unit:${unit.id}`,
          title: unit.title,
          meta: `${unit.category} · ${stageMetaMap[unit.stage].shortLabel}`,
          tone: getCategoryColor(unit.category),
        };
      }
      return {
        key: 'checklist',
        title: t('自主学习清单', 'Self-Study Checklist'),
        meta: t('自定义 / AI 规划', 'Custom / AI Planned'),
        tone: 'var(--ink-secondary)',
      };
    },
    [stageMetaMap, t],
  );

  /** 全量课程目录（供附属侧栏展示，不受搜索/筛选影响） */
  const allCourseGroups = useMemo<CourseGroup[]>(() => {
    const groups = new Map<string, CourseGroup>();
    for (const day of schedule.days) {
      for (const block of day.blocks) {
        const unit = block.unitId ? unitMap.get(block.unitId) : undefined;
        const info = resolveCourseMeta(block, unit);
        let group = groups.get(info.key);
        if (!group) {
          group = { ...info, items: [], totalCount: 0, doneCount: 0 };
          groups.set(info.key, group);
        }
        group.items.push({ day, block });
        group.totalCount += 1;
        if (block.done) group.doneCount += 1;
      }
    }
    return Array.from(groups.values());
  }, [resolveCourseMeta, schedule.days, unitMap]);

  /** 附属侧栏近期日程快跳列表（围绕今日/选中日前后最多 10 天） */
  const sidebarRecentDays = useMemo(() => {
    if (schedule.days.length === 0) return [];
    const anchorIdx = schedule.days.findIndex((d) => d.date >= today);
    const start = anchorIdx >= 0 ? Math.max(0, anchorIdx - 2) : Math.max(0, schedule.days.length - 8);
    return schedule.days.slice(start, start + 10);
  }, [schedule.days, today]);

  const overviewEntries = useMemo(() => {
    const entries: Array<{ day: DayPlan; block: TaskBlock; unit?: CourseUnit }> = [];
    for (const day of schedule.days) {
      if (stageFilter !== 'all' && day.phase !== stageFilter) continue;
      for (const block of day.blocks) {
        if (statusFilter === 'pending' && block.done) continue;
        if (statusFilter === 'done' && !block.done) continue;
        const unit = block.unitId ? unitMap.get(block.unitId) : undefined;
        if (sidebarCourseKey && resolveCourseMeta(block, unit).key !== sidebarCourseKey) {
          continue;
        }
        if (normalizedQuery) {
          const hay = `${block.title} ${block.subtitle} ${day.date} ${day.title}`.toLowerCase();
          if (!hay.includes(normalizedQuery)) continue;
        }
        entries.push({ day, block, unit });
      }
    }
    return entries;
  }, [schedule.days, stageFilter, statusFilter, sidebarCourseKey, resolveCourseMeta, normalizedQuery, unitMap]);

  const overviewSummary = useMemo(() => {
    let done = 0;
    let totalMin = 0;
    for (const e of overviewEntries) {
      if (e.block.done) done += 1;
      totalMin += e.block.estimatedMin;
    }
    return { total: overviewEntries.length, done, totalMin };
  }, [overviewEntries]);

  /** 按课程 / 来源聚合（响应搜索 + 状态 + 阶段筛选） */
  const courseGroups = useMemo<CourseGroup[]>(() => {
    const groups = new Map<string, CourseGroup>();
    for (const { day, block, unit } of overviewEntries) {
      const info = resolveCourseMeta(block, unit);
      let group = groups.get(info.key);
      if (!group) {
        group = { ...info, items: [], totalCount: 0, doneCount: 0 };
        groups.set(info.key, group);
      }
      group.items.push({ day, block });
      group.totalCount += 1;
      if (block.done) group.doneCount += 1;
    }
    return Array.from(groups.values());
  }, [overviewEntries, resolveCourseMeta]);

  const filteredUnits = useMemo(
    () =>
      catalog.units.filter((u) => {
        if (stageFilter !== 'all' && u.stage !== stageFilter) return false;
        if (categoryFilter !== 'all' && u.category !== categoryFilter) return false;
        return true;
      }),
    [catalog.units, stageFilter, categoryFilter],
  );

  const groupedUnits = useMemo(
    () =>
      STAGE_ORDER.map((stage) => ({
        stage,
        meta: stageMetaMap[stage],
        units: filteredUnits.filter((u) => u.stage === stage),
      })).filter((g) => g.units.length > 0),
    [filteredUnits, stageMetaMap],
  );

  // Calendar grid & monthly stats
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
    // Pad trailing cells so last row completes cleanly
    while (cells.length % 7 !== 0) cells.push({});
    return cells;
  }, [monthCursor]);

  const monthStats = useMemo(() => {
    const prefix = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, '0')}-`;
    let activeDays = 0;
    let totalTasks = 0;
    let doneTasks = 0;
    let totalMin = 0;
    for (const d of schedule.days) {
      if (!d.date.startsWith(prefix)) continue;
      if (d.blocks.length > 0) activeDays += 1;
      for (const b of d.blocks) {
        totalTasks += 1;
        if (b.done) doneTasks += 1;
        totalMin += b.estimatedMin;
      }
    }
    const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
    return { activeDays, totalTasks, doneTasks, totalMin, pct };
  }, [schedule.days, monthCursor]);

  const navigateMonth = (delta: number) => {
    setCalendarAddDate(null);
    setMonthCursor((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const navigateDay = (delta: -1 | 1) => {
    if (effectiveDayIndex >= 0) {
      const nextIdx = effectiveDayIndex + delta;
      if (nextIdx >= 0 && nextIdx < schedule.days.length) {
        setAllowUnscheduledDate(false);
        onSelectDate(schedule.days[nextIdx].date);
        return;
      }
    }
    // Fallback: step by 1 calendar day
    setAllowUnscheduledDate(true);
    onSelectDate(addDaysToIso(activeDate, delta));
  };

  // ---------------------------------------------------------------------------
  // Render: Notion Page Header & View Switcher
  // ---------------------------------------------------------------------------
  const renderPageHeader = () => (
    <header className="space-y-4">
      {/* Row 1: Title + Restrained Action Group */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-[26px] leading-[1.2] font-semibold tracking-[-0.028em] text-[var(--ink-primary)]">
              {config.workspaceName || t('学习计划', 'Study Plan')}
            </h1>
            {config.goalTitle && (
              <span className="hidden rounded-[6px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ink-secondary)] sm:inline-flex">
                {config.goalTitle}
              </span>
            )}
          </div>
          <p className="text-[12.5px] text-[var(--ink-muted)]">
            {sceneMeta.tagline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={handleHeaderQuickCreate}
            className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--cta-bg)] px-3 text-[12.5px] font-medium text-[var(--cta-fg)] shadow-xs transition-[opacity] duration-150 hover:opacity-92"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>{t('新建任务', 'New Task')}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenUnifiedImport()}
            className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12.5px] font-medium text-[var(--ink-primary)] shadow-2xs transition-[border-color,background-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]/50"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
            <span>{t('导入课程', 'Import Course')}</span>
          </button>

          <button
            type="button"
            onClick={onOpenReschedule}
            className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12.5px] font-medium text-[var(--ink-secondary)] shadow-2xs transition-[border-color,background-color,color] duration-150 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>{t('顺延调整', 'Postpone & Reschedule')}</span>
          </button>
        </div>
      </div>

      {/* Row 2: Compact Notion Properties Strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-[var(--ink-secondary)]">
        {/* Target Date & Countdown */}
        {config.targetDate && (
          <div className="flex items-center gap-1.5 tabular-nums">
            <CalendarDays className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <span className="text-[var(--ink-muted)]">{t('目标', 'Goal')}</span>
            <span className="font-medium text-[var(--ink-primary)]">{config.targetDate}</span>
            {daysLeftToTarget !== null && (
              <span
                className="rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor:
                    daysLeftToTarget >= 0
                      ? 'var(--surface-subtle)'
                      : 'var(--m3-danger-soft)',
                  color:
                    daysLeftToTarget >= 0
                      ? 'var(--ink-secondary)'
                      : 'var(--tone-terracotta)',
                }}
              >
                {daysLeftToTarget > 0
                  ? t(`余 ${daysLeftToTarget} 天`, `${daysLeftToTarget} days left`)
                  : daysLeftToTarget === 0
                    ? t('就是今天', 'Today')
                    : t(`已过 ${Math.abs(daysLeftToTarget)} 天`, `${Math.abs(daysLeftToTarget)} days past`)}
              </span>
            )}
          </div>
        )}

        {/* Total Completion Slim Progress Bar */}
        {hasScheduleDays && (
          <div className="flex items-center gap-2 tabular-nums">
            <span className="h-3 w-[1px] bg-[var(--border-subtle)]" aria-hidden="true" />
            <span className="text-[var(--ink-muted)]">{t('总进度', 'Overall Progress')}</span>
            <span className="h-1.5 w-[72px] overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <span
                className="liquid-fill block h-full rounded-full transition-transform duration-300"
                style={{
                  transform: `scaleX(${totalCompletionPct / 100})`,
                  backgroundColor:
                    totalCompletionPct >= 100 ? 'var(--tone-sage)' : 'var(--ink-primary)',
                }}
              />
            </span>
            <span className="font-medium text-[var(--ink-primary)]">
              {schedule.summary.completedBlocks}/{schedule.summary.totalBlocks}
            </span>
            <span className="text-[var(--ink-muted)]">({totalCompletionPct}%)</span>
          </div>
        )}

        {/* Focus Timer Stopwatch Button */}
        <div className="flex items-center gap-2">
          <span className="h-3 w-[1px] bg-[var(--border-subtle)]" aria-hidden="true" />
          <button
            type="button"
            onClick={onToggleFocusTimer}
            className="pressable inline-flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[7px] border px-2.5 tabular-nums text-[12px] font-medium transition-[background-color,border-color,color,box-shadow] duration-150"
            style={
              focusTimerRunning
                ? {
                    backgroundColor: 'var(--cta-bg)',
                    borderColor: 'var(--cta-bg)',
                    color: 'var(--cta-fg)',
                  }
                : {
                    backgroundColor: 'var(--surface-solid)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }
            }
            title={
              focusTimerRunning
                ? t('点击暂停今日专注计时', 'Click to pause today\'s focus timer')
                : t('点击开始今日专注计时', 'Click to start today\'s focus timer')
            }
          >
            {focusTimerRunning ? (
              <>
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--tone-sage)]" />
                <Pause className="h-3 w-3" />
              </>
            ) : (
              <Play className="h-3 w-3 text-[var(--ink-muted)]" />
            )}
            <span>{t(`今日专注 ${formatTimecode(focusSecondsToday)}`, `Focus Today ${formatTimecode(focusSecondsToday)}`)}</span>
          </button>
        </div>

        {/* Source summary tags */}
        {(onlineCourseStats.biliTotal > 0 || hasLocalUnits) && (
          <div className="hidden items-center gap-2 tabular-nums lg:flex">
            <span className="h-3 w-[1px] bg-[var(--border-subtle)]" aria-hidden="true" />
            {onlineCourseStats.biliTotal > 0 && (
              <span
                className="rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'rgba(251, 114, 153, 0.12)', color: '#FB7299' }}
              >
                {t('B 站', 'Bilibili')} {onlineCourseStats.biliDone}/{onlineCourseStats.biliTotal}
              </span>
            )}
            {hasLocalUnits && (
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                {t(
                  `本地 ${catalog.units.length} 单元 · ${catalog.stats.videoCount} 节视频`,
                  `${catalog.units.length} local units · ${catalog.stats.videoCount} videos`,
                )}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Subtle Notion Divider with Schedule Horizon */}
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-2 text-[11.5px] text-[var(--ink-muted)]">
        <span className="tabular-nums">
          {hasScheduleDays
            ? t(
                `${schedule.days.length} 天排期 · 预计 ${schedule.summary.estimatedFinishDate} 收官`,
                `${schedule.days.length}-day schedule · est. finish ${schedule.summary.estimatedFinishDate}`,
              )
            : t('Notion 数据库排期视图', 'Notion database schedule view')}
        </span>
      </div>
    </header>
  );

  // ---------------------------------------------------------------------------
  // Render: Empty State Guide
  // ---------------------------------------------------------------------------
  const renderEmptyGuide = () => (
    <div className="space-y-6 py-6">
      <div className="space-y-1.5">
        <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
          {t('还没有学习排期，从下面任选一种方式开始', 'No study schedule yet — pick a way to start below')}
        </h2>
        <p className="text-[13px] text-[var(--ink-secondary)]">
          {t(
            '导入 B 站或本地课程自动生成每日计划，或直接在下方输入第一条任务开始记录。',
            'Import Bilibili or local courses to auto-generate a daily plan, or type your first task below to start tracking.',
          )}
        </p>
      </div>

      {/* 3 Crisp Notion Surface Action Cards */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onOpenUnifiedImport('bilibili')}
          className="notion-surface card-hover pressable group flex min-h-[164px] cursor-pointer flex-col items-start gap-3 rounded-[12px] p-5 text-left"
        >
          <span
            className="flex h-9 w-9 items-center justify-center rounded-[9px]"
            style={{ backgroundColor: 'rgba(251, 114, 153, 0.14)', color: '#FB7299' }}
          >
            <Tv className="h-4.5 w-4.5" />
          </span>
          <div className="space-y-1">
            <p className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              {t('导入 B 站 / 网页课程', 'Import Bilibili / Web Courses')}
            </p>
            <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
              {t(
                '粘贴合集或分集链接，按每日学习时长自动拆分到每一天，点击即可直达放映室。',
                'Paste a playlist or episode link — tasks are split across days by your daily study time and open straight in Cinema.',
              )}
            </p>
          </div>
          <span className="mt-auto inline-flex items-center gap-1 text-[12px] font-medium text-[var(--ink-primary)]">
            <span>{t('去粘贴链接', 'Paste a link')}</span>
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenUnifiedImport('local')}
          className="notion-surface card-hover pressable group flex min-h-[164px] cursor-pointer flex-col items-start gap-3 rounded-[12px] p-5 text-left"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[9px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
            <FolderPlus className="h-4.5 w-4.5" />
          </span>
          <div className="space-y-1">
            <p className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              {t('扫描本地课程文件夹', 'Scan a Local Course Folder')}
            </p>
            <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
              {t(
                '自动识别本地视频与配套 PDF 讲义、习题集，并同步生成可勾选的每日学习表。',
                'Auto-detect local videos with companion PDF handouts and workbooks, then build a checkable daily study list.',
              )}
            </p>
          </div>
          <span className="mt-auto inline-flex items-center gap-1 text-[12px] font-medium text-[var(--ink-primary)]">
            <span>{t('选择文件夹', 'Choose folder')}</span>
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={onLoadSampleSchedule}
          className="notion-surface card-hover pressable group flex min-h-[164px] cursor-pointer flex-col items-start gap-3 rounded-[12px] p-5 text-left"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[9px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <div className="space-y-1">
            <p className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              {t('一键载入 7 天示例计划', 'Load a 7-Day Sample Plan')}
            </p>
            <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
              {t(
                '立即体验表格、看板、课程分组、月历与右侧详情抽屉的完整 Notion 计划工作流。',
                'Try the full Notion-style workflow: Table, Board, Course Groups, Calendar, and the side-peek drawer.',
              )}
            </p>
          </div>
          <span className="mt-auto inline-flex items-center gap-1 text-[12px] font-medium text-[var(--ink-primary)]">
            <span>{t('载入示例数据', 'Load sample data')}</span>
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
          </span>
        </button>
      </div>

      {/* Quick Inline Create First Task */}
      <div className="notion-surface flex flex-wrap items-center gap-2 rounded-[10px] p-2.5">
        <Plus className="ml-1.5 h-4 w-4 text-[var(--ink-muted)]" />
        <input
          ref={emptyQuickInputRef}
          type="text"
          value={emptyQuickTitle}
          onChange={(e) => setEmptyQuickTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && emptyQuickTitle.trim()) {
              e.preventDefault();
              void handleAddBlock(today, {
                type: 'lecture',
                title: emptyQuickTitle.trim(),
                subtitle: '',
                estimatedMin: 30,
              });
              setEmptyQuickTitle('');
              onSelectDate(today);
            }
          }}
          placeholder={t('或者直接在这里输入今天的第一项任务，回车创建…', 'Or type today\'s first task here and press Enter to create…')}
          className="selectable h-8 min-w-[220px] flex-1 bg-transparent px-1 text-[13px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/70"
        />
        <button
          type="button"
          disabled={!emptyQuickTitle.trim()}
          onClick={() => {
            if (!emptyQuickTitle.trim()) return;
            void handleAddBlock(today, {
              type: 'lecture',
              title: emptyQuickTitle.trim(),
              subtitle: '',
              estimatedMin: 30,
            });
            setEmptyQuickTitle('');
            onSelectDate(today);
          }}
          className="pressable inline-flex h-7.5 cursor-pointer items-center rounded-[7px] bg-[var(--cta-bg)] px-3 text-[12px] font-medium text-[var(--cta-fg)] disabled:opacity-40"
        >
          {t('添加到今天', 'Add to Today')}
        </button>
      </div>
    </div>
  );

  // ---------------------------------------------------------------------------
  // Shared Board Card Renderer (Today Board & Overview Board)
  // ---------------------------------------------------------------------------
  const renderBoardCard = (
    day: DayPlan,
    block: TaskBlock,
    options?: { showDateChip?: boolean; showMoveToday?: boolean },
  ) => {
    const unit = block.unitId ? unitMap.get(block.unitId) : undefined;
    const videos = (block.videoIds ?? [])
      .map((id) => videoMap.get(id))
      .filter((v): v is VideoItem => Boolean(v));
    const hasBook = Boolean(resolveBlockBooks(block, unit).primaryBookId);
    const typeStyle = TASK_TYPE_STYLE[block.type];

    return (
      <article
        key={`${day.date}_${block.id}`}
        onClick={() => setPeekTarget({ date: day.date, blockId: block.id })}
        className="notion-surface card-hover group cursor-pointer rounded-[10px] p-3.5 transition-[border-color,box-shadow,background-color] duration-150"
      >
        <div className="flex items-start gap-2.5">
          <div className="pt-0.5">
            <NotionCheckbox
              checked={block.done}
              onChange={() => handleToggleBlock(day.date, block)}
              label={
                block.done
                  ? t(`取消完成：${block.title}`, `Mark as not done: ${block.title}`)
                  : t(`标记完成：${block.title}`, `Mark as done: ${block.title}`)
              }
              reduceMotion={reduceMotion}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p
              className={`text-[13px] leading-snug font-medium ${
                block.done
                  ? 'text-[var(--ink-muted)] line-through opacity-75'
                  : 'text-[var(--ink-primary)]'
              }`}
            >
              {block.title}
            </p>
            {block.subtitle && (
              <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                {block.subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Meta Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium"
              style={{ backgroundColor: typeStyle.bg, color: typeStyle.color }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: typeStyle.dot }}
              />
              {sceneMeta.blockLabels[block.type].label}
            </span>

            <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
              {formatMinLabel(block.estimatedMin)}
            </span>

            {options?.showDateChip && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  locateDay(day.date);
                }}
                className={`cursor-pointer rounded-[5px] px-1.5 py-0.5 tabular-nums text-[10.5px] transition-[background-color,color] duration-150 ${
                  day.date === today
                    ? 'bg-[var(--cta-bg)] font-medium text-[var(--cta-fg)]'
                    : day.date < today && !block.done
                      ? 'bg-[var(--m3-danger-soft)] font-medium text-[var(--tone-terracotta)]'
                      : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {day.date === today ? t('今天', 'Today') : formatDateShort(day.date, lang)}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {onOpenTaskNote && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenTaskNote(day, block);
                }}
                className="pressable flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-muted)] opacity-0 transition-[opacity,background-color,color] duration-150 group-hover:opacity-100 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('打开专属笔记', 'Open task note')}
                aria-label={t('打开专属笔记', 'Open task note')}
              >
                <NotebookPen className="h-3 w-3" />
              </button>
            )}
            {onAskAi && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAskAi(buildTaskAskPrompt(day, block, sceneMeta.blockLabels[block.type].label, lang));
                }}
                className="pressable flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-muted)] opacity-0 transition-[opacity,background-color,color] duration-150 group-hover:opacity-100 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('问 AI', 'Ask AI')}
                aria-label={t('问 AI', 'Ask AI')}
              >
                <Sparkles className="h-3 w-3" />
              </button>
            )}
            {options?.showMoveToday && day.date !== today && !block.done && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleMoveBlock(day.date, block.id, today);
                }}
                className="pressable hidden cursor-pointer rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--ink-secondary)] opacity-0 transition-[opacity,color] duration-150 group-hover:opacity-100 hover:text-[var(--ink-primary)] sm:inline-flex"
                title={t('移到今天执行', 'Move to Today')}
              >
                {t('移到今天', 'Move to Today')}
              </button>
            )}

            <ResourceBadges
              day={day}
              block={block}
              unit={unit}
              videos={videos}
              hasBook={hasBook}
              onOpenFocus={openBlock}
              onOpenPeek={() => setPeekTarget({ date: day.date, blockId: block.id })}
            />
          </div>
        </div>
      </article>
    );
  };

  // ---------------------------------------------------------------------------
  // VIEW 1: TODAY — Notion Today Database
  // ---------------------------------------------------------------------------
  const renderToday = () => {
    const blocks = dayPlan?.blocks ?? [];
    const filteredBlocks =
      todayTypeFilter === 'all' ? blocks : blocks.filter((b) => b.type === todayTypeFilter);

    const totalCount = blocks.length;
    const doneCount = blocks.filter((b) => b.done).length;
    const totalMin = blocks.reduce((acc, b) => acc + b.estimatedMin, 0);
    const donePct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

    const filteredTotalMin = filteredBlocks.reduce((acc, b) => acc + b.estimatedMin, 0);
    const filteredDoneCount = filteredBlocks.filter((b) => b.done).length;

    const isToday = activeDate === today;
    const activeWeekday = weekdayOfIso(activeDate, lang);

    // Virtual DayPlan fallback when viewing an unscheduled date
    const effectiveDay: DayPlan = dayPlan ?? {
      date: activeDate,
      weekday: activeWeekday,
      phase: 'foundation',
      title: t('自主安排', 'Self-planned'),
      isBufferDay: false,
      isLowEnergy: false,
      totalEstMin: 0,
      blocks: [],
    };

    const pendingBlocks = filteredBlocks.filter((b) => !b.done);
    const completedBlocks = filteredBlocks.filter((b) => b.done);

    return (
      <div className="space-y-4">
        {/* Lightweight Date Switcher & Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Date Controls + Progress */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => navigateDay(-1)}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('前一天', 'Previous day')}
                aria-label={t('前一天', 'Previous day')}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-1.5 px-2.5 text-[13px] font-medium text-[var(--ink-primary)]">
                <span className="tabular-nums">{formatDateShort(activeDate, lang)}</span>
                {activeWeekday && (
                  <span className="text-[var(--ink-muted)]">· {activeWeekday}</span>
                )}
                {isToday && (
                  <span className="rounded-[5px] bg-[var(--cta-bg)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--cta-fg)]">
                    {t('今天', 'Today')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigateDay(1)}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('后一天', 'Next day')}
                aria-label={t('后一天', 'Next day')}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {!isToday && (
              <button
                type="button"
                onClick={() => {
                  setAllowUnscheduledDate(false);
                  onSelectDate(today);
                }}
                className="pressable inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[12px] text-[var(--ink-secondary)] transition-[border-color,color] duration-150 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t('回到今天', 'Back to Today')}</span>
              </button>
            )}

            {/* Today Slim Progress */}
            <div className="flex items-center gap-2 pl-1 text-[12px] tabular-nums text-[var(--ink-muted)]">
              <span className="font-medium text-[var(--ink-primary)]">
                {doneCount}/{totalCount}
              </span>
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                <span
                  className="liquid-fill block h-full rounded-full transition-transform duration-300"
                  style={{
                    transform: `scaleX(${donePct / 100})`,
                    backgroundColor:
                      donePct >= 100 && totalCount > 0
                        ? 'var(--tone-sage)'
                        : 'var(--ink-primary)',
                  }}
                />
              </span>
              {totalMin > 0 && <span>{formatMinLabel(totalMin)}</span>}
            </div>
          </div>

          {/* Type Filters + Table/Board Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTodayTypeFilter('all')}
                className={`pressable h-7 cursor-pointer rounded-[6px] px-2 text-[11.5px] transition-[background-color,color] duration-150 ${
                  todayTypeFilter === 'all'
                    ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t('全部', 'All')}
              </button>
              {BLOCK_TYPES.map((t) => {
                const active = todayTypeFilter === t;
                const s = TASK_TYPE_STYLE[t];
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTodayTypeFilter(active ? 'all' : t)}
                    className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] transition-[background-color,color,opacity] duration-150"
                    style={
                      active
                        ? { backgroundColor: s.bg, color: s.color, fontWeight: 500 }
                        : { color: 'var(--ink-muted)' }
                    }
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: s.dot, opacity: active ? 1 : 0.65 }}
                    />
                    <span>{sceneMeta.blockLabels[t].label}</span>
                  </button>
                );
              })}
            </div>

            <span className="h-4 w-[1px] bg-[var(--border-subtle)]" aria-hidden="true" />

            {/* Table / Board Toggle */}
            <div className="inline-flex items-center gap-0.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-0.5">
              {(
                [
                  { id: 'table', label: t('列表', 'List'), Icon: Table2 },
                  { id: 'board', label: t('看板', 'Board'), Icon: Kanban },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = todayLayout === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTodayLayout(id)}
                    className={`relative inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[11.5px] transition-[background-color,color] duration-150 ${
                      active
                        ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            {blocks.length > 0 &&
              (confirmClearToday ? (
                <span className="inline-flex h-7 items-center gap-1 rounded-[7px] bg-[var(--m3-danger-soft)] px-2 text-[11px]">
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmClearToday(false);
                      await runMutation(
                        { kind: 'delete_day', date: activeDate, onlyUndone: false },
                        t(`已清空 ${formatDateShort(activeDate, lang)} 的 ${blocks.length} 项任务`, `Cleared ${blocks.length} tasks on ${formatDateShort(activeDate, lang)}`),
                      );
                    }}
                    className="cursor-pointer font-semibold text-[var(--m3-danger)] hover:underline"
                  >
                    {t(`确认清空今日 (${blocks.length})？`, `Clear ${blocks.length}?`)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearToday(false)}
                    className="cursor-pointer text-[var(--ink-secondary)]"
                  >
                    {t('取消', 'Cancel')}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearToday(true)}
                  className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 text-[11px] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--m3-danger)]"
                  title={t('清空当前日期全部任务（自动保留撤销快照）', 'Clear all tasks on this day (undoable)')}
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{t('清空本日', 'Clear Day')}</span>
                </button>
              ))}
          </div>
        </div>

        {/* Today Table Mode */}
        {todayLayout === 'table' ? (
          <section className="notion-surface rounded-[12px]">
            {/* Table Header */}
            <div className="grid grid-cols-[36px_minmax(0,1fr)_104px_68px_138px_112px] items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 px-4 py-2 text-[11.5px] font-medium text-[var(--ink-muted)]">
              <span className="text-center">{t('状态', 'Status')}</span>
              <span>{t('任务名称', 'Task')}</span>
              <span>{t('类型', 'Type')}</span>
              <span>{t('时长', 'Duration')}</span>
              <span>{t('资源', 'Resources')}</span>
              <span className="text-right">{t('操作', 'Actions')}</span>
            </div>

            {/* Table Body */}
            {filteredBlocks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <p className="text-[13px] font-medium text-[var(--ink-secondary)]">
                  {totalCount === 0
                    ? t(
                        `${formatDateShort(activeDate, lang)} 还没有安排任务`,
                        `No tasks scheduled for ${formatDateShort(activeDate, lang)}`,
                      )
                    : t('当前筛选条件下没有匹配的任务', 'No tasks match the current filter')}
                </p>
                <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
                  {totalCount === 0
                    ? t(
                        '点击下方「+ 新建任务」即可直接录入，或导入新课程。',
                        'Click "+ New task" below to add one directly, or import a new course.',
                      )
                    : t('切换回「全部」查看今天所有任务。', 'Switch back to "All" to see all of today\'s tasks.')}
                </p>
                {totalCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setTodayTypeFilter('all')}
                    className="pressable mt-3 inline-flex h-7 cursor-pointer items-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12px] text-[var(--ink-primary)]"
                  >
                    {t('显示全部任务', 'Show all tasks')}
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {filteredBlocks.map((block) => {
                  const unit = block.unitId ? unitMap.get(block.unitId) : undefined;
                  const videos = (block.videoIds ?? [])
                    .map((id) => videoMap.get(id))
                    .filter((v): v is VideoItem => Boolean(v));
                  const hasBook = Boolean(resolveBlockBooks(block, unit).primaryBookId);

                  return (
                    <div
                      key={block.id}
                      className="group grid min-h-[46px] grid-cols-[36px_minmax(0,1fr)_104px_68px_138px_112px] items-center gap-2 px-4 py-2 transition-[background-color] duration-120 hover:bg-[var(--surface-subtle)]/55"
                    >
                      {/* Checkbox */}
                      <div className="flex justify-center">
                        <NotionCheckbox
                          checked={block.done}
                          onChange={() => handleToggleBlock(effectiveDay.date, block)}
                          label={
                            block.done
                              ? t(`取消完成：${block.title}`, `Mark as not done: ${block.title}`)
                              : t(`标记完成：${block.title}`, `Mark as done: ${block.title}`)
                          }
                          reduceMotion={reduceMotion}
                        />
                      </div>

                      {/* Inline Editable Title + Hover Open Peek */}
                      <InlineTitleCell
                        title={block.title}
                        subtitle={block.subtitle}
                        done={block.done}
                        onSaveTitle={(nextTitle) =>
                          void handleUpdateBlock(
                            effectiveDay.date,
                            block.id,
                            { title: nextTitle },
                            t('已更新任务标题', 'Task title updated'),
                          )
                        }
                        onOpenPeek={() =>
                          setPeekTarget({ date: effectiveDay.date, blockId: block.id })
                        }
                      />

                      {/* Type Property Dropdown */}
                      <div>
                        <TypePropertyPicker
                          value={block.type}
                          sceneMeta={sceneMeta}
                          reduceMotion={reduceMotion}
                          onChange={(nextType) =>
                            void handleUpdateBlock(
                              effectiveDay.date,
                              block.id,
                              { type: nextType },
                              t('已更改任务类型', 'Task type changed'),
                            )
                          }
                        />
                      </div>

                      {/* Inline Duration */}
                      <div>
                        <InlineDurationCell
                          minutes={block.estimatedMin}
                          onSaveMinutes={(nextMin) =>
                            void handleUpdateBlock(
                              effectiveDay.date,
                              block.id,
                              { estimatedMin: nextMin },
                              t('已更新预计时长', 'Estimated duration updated'),
                            )
                          }
                        />
                      </div>

                      {/* Resource Direct Links */}
                      <div className="min-w-0">
                        <ResourceBadges
                          day={effectiveDay}
                          block={block}
                          unit={unit}
                          videos={videos}
                          hasBook={hasBook}
                          onOpenFocus={openBlock}
                          onOpenPeek={() =>
                            setPeekTarget({ date: effectiveDay.date, blockId: block.id })
                          }
                        />
                      </div>

                      {/* Hover Quick Actions */}
                      <RowQuickActions
                        day={effectiveDay}
                        block={block}
                        sceneMeta={sceneMeta}
                        onOpenPeek={() =>
                          setPeekTarget({ date: effectiveDay.date, blockId: block.id })
                        }
                        onOpenTaskNote={onOpenTaskNote}
                        onAskAi={onAskAi}
                        onDelete={() => void handleDeleteBlock(effectiveDay.date, block.id)}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Classic Notion + New Task Row */}
            <div className="border-t border-[var(--border-subtle)]">
              <InlineNewTaskRow
                targetDate={activeDate}
                sceneMeta={sceneMeta}
                expanded={todayNewOpen}
                onExpandChange={setTodayNewOpen}
                onAdd={(block) => handleAddBlock(activeDate, block)}
              />
            </div>

            {/* Notion Database Footer Calculations */}
            <footer className="flex flex-wrap items-center justify-between gap-3 rounded-b-[12px] border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 px-4 py-2 text-[11.5px] tabular-nums text-[var(--ink-muted)]">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  <span className="mr-1 text-[10px] tracking-wider uppercase opacity-75">
                    COUNT
                  </span>
                  {t('共 ', 'Total ')}
                  <strong className="font-medium text-[var(--ink-secondary)]">{filteredBlocks.length}</strong>
                  {t(' 项', ' items')}
                </span>
                <span>
                  <span className="mr-1 text-[10px] tracking-wider uppercase opacity-75">DONE</span>
                  {t('已完成 ', 'Done ')}
                  <strong className="font-medium text-[var(--ink-secondary)]">
                    {filteredDoneCount}
                  </strong>{' '}
                  {t('项', 'items')}
                </span>
                <span>
                  <span className="mr-1 text-[10px] tracking-wider uppercase opacity-75">SUM</span>
                  {t('预计 ', 'Est. ')}
                  <strong className="font-medium text-[var(--ink-secondary)]">
                    {t(`${filteredTotalMin} 分钟`, `${filteredTotalMin} min`)}
                  </strong>
                  {filteredTotalMin >= 60 ? ` (${formatMinLabel(filteredTotalMin)})` : ''}
                </span>
              </div>
              {dayPlan?.title && (
                <span className="truncate text-[11px] opacity-80">{dayPlan.title}</span>
              )}
            </footer>
          </section>
        ) : (
          /* Today Board Mode (To Do / Done 2 Columns) */
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Column 1: To Do */}
            <div className="space-y-2.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 p-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[var(--ink-primary)]" />
                  <h3 className="text-[12.5px] font-semibold text-[var(--ink-primary)]">{t('待完成', 'To Do')}</h3>
                  <span className="rounded-full bg-[var(--surface-solid)] px-1.5 py-0.5 tabular-nums text-[11px] text-[var(--ink-muted)]">
                    {pendingBlocks.length}
                  </span>
                </div>
                <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                  {formatMinLabel(pendingBlocks.reduce((s, b) => s + b.estimatedMin, 0))}
                </span>
              </div>

              <div className="space-y-2">
                {pendingBlocks.map((block) => renderBoardCard(effectiveDay, block))}
              </div>

              {boardQuickAddCol === 'today_pending' ? (
                <div className="notion-surface rounded-[9px] p-2.5">
                  <input
                    autoFocus
                    type="text"
                    value={boardQuickAddTitle}
                    onChange={(e) => setBoardQuickAddTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && boardQuickAddTitle.trim()) {
                        e.preventDefault();
                        void handleAddBlock(activeDate, {
                          type: 'lecture',
                          title: boardQuickAddTitle.trim(),
                          subtitle: '',
                          estimatedMin: 30,
                        });
                        setBoardQuickAddTitle('');
                      } else if (e.key === 'Escape') {
                        setBoardQuickAddCol(null);
                      }
                    }}
                    placeholder={t('输入任务标题，回车添加…', 'Enter a task title, press Enter to add…')}
                    className="selectable w-full bg-transparent text-[12.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/70"
                  />
                  <div className="mt-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setBoardQuickAddCol(null)}
                      className="cursor-pointer rounded-[5px] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={!boardQuickAddTitle.trim()}
                      onClick={() => {
                        if (!boardQuickAddTitle.trim()) return;
                        void handleAddBlock(activeDate, {
                          type: 'lecture',
                          title: boardQuickAddTitle.trim(),
                          subtitle: '',
                          estimatedMin: 30,
                        });
                        setBoardQuickAddTitle('');
                      }}
                      className="cursor-pointer rounded-[5px] bg-[var(--cta-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cta-fg)] disabled:opacity-40"
                    >
                      {t('添加', 'Add')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBoardQuickAddCol('today_pending');
                    setBoardQuickAddTitle('');
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-[8px] px-2 text-[12px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('新建任务', 'New Task')}</span>
                </button>
              )}
            </div>

            {/* Column 2: Done */}
            <div className="space-y-2.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 p-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[var(--tone-sage)]" />
                  <h3 className="text-[12.5px] font-semibold text-[var(--ink-primary)]">{t('已完成', 'Done')}</h3>
                  <span className="rounded-full bg-[var(--surface-solid)] px-1.5 py-0.5 tabular-nums text-[11px] text-[var(--ink-muted)]">
                    {completedBlocks.length}
                  </span>
                </div>
                <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                  {formatMinLabel(completedBlocks.reduce((s, b) => s + b.estimatedMin, 0))}
                </span>
              </div>

              {completedBlocks.length === 0 ? (
                <p className="px-2 py-6 text-center text-[12px] text-[var(--ink-muted)]">
                  {t('勾选左侧任务后将自动归入此处', 'Check off tasks on the left and they will show up here.')}
                </p>
              ) : (
                <div className="space-y-2">
                  {completedBlocks.map((block) => renderBoardCard(effectiveDay, block))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // VIEW 2: OVERVIEW — Notion Multi-View Database (Table / Board / Grouped)
  // ---------------------------------------------------------------------------
  const renderOverview = () => {
    const visibleTableRows = overviewEntries.slice(0, overviewTableLimit);
    const hasMoreTableRows = overviewEntries.length > overviewTableLimit;

    // Board columns
    const boardStatusCols = [
      {
        id: 'upcoming',
        title: t('待开始', 'Upcoming'),
        dot: 'var(--ink-muted)',
        addDate: addDaysToIso(today, 1),
        items: overviewEntries.filter((e) => !e.block.done && e.day.date !== today),
      },
      {
        id: 'today',
        title: t('今日聚焦', "Today's Focus"),
        dot: 'var(--ink-primary)',
        addDate: today,
        items: overviewEntries.filter((e) => !e.block.done && e.day.date === today),
      },
      {
        id: 'done',
        title: t('已完成', 'Done'),
        dot: 'var(--tone-sage)',
        addDate: today,
        items: overviewEntries.filter((e) => e.block.done),
      },
    ];

    const boardStageCols = STAGE_ORDER.map((st) => ({
      id: st,
      title: stageMetaMap[st].shortLabel,
      subtitle: stageMetaMap[st].label,
      dot: stageMetaMap[st].accent,
      items: overviewEntries.filter((e) => e.day.phase === st),
    })).filter((c) => c.items.length > 0);

    return (
      <div className="space-y-4">
        {/* Top Notion Database Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-2.5">
          {/* Left: 3 View Switcher Tabs with .tab-indicator */}
          <div role="tablist" aria-label={t('总览数据视图', 'Overview data views')} className="flex items-center gap-1">
            {OVERVIEW_VIEW_TABS.map(({ id, zh, en, Icon }) => {
              const active = overviewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setOverviewMode(id)}
                  className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-[12.5px] transition-[color] duration-150 ${
                    active
                      ? 'font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t(zh, en)}</span>
                  {active && (
                    <motion.span
                      layoutId="overview-subview-underline"
                      transition={reduceMotion ? { duration: 0.1 } : SPRING_PILL}
                      className="tab-indicator absolute right-1.5 bottom-[-11px] left-1.5 h-[2px] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Real-time Search + Status + Stage Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="flex h-7.5 w-[200px] items-center gap-1.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 focus-within:border-[var(--border-strong)]">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setOverviewTableLimit(TABLE_PAGE_SIZE);
                }}
                placeholder={t('搜索任务、日期…', 'Search tasks, dates…')}
                className="selectable min-w-0 flex-1 bg-transparent text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/65"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  aria-label={t('清除搜索', 'Clear search')}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Status Filter */}
            <div className="inline-flex items-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-0.5 text-[11.5px]">
              {(
                [
                  { id: 'all', label: t('全部', 'All') },
                  { id: 'pending', label: t('未完成', 'Pending') },
                  { id: 'done', label: t('已完成', 'Done') },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`cursor-pointer rounded-[5px] px-2 py-0.5 transition-[background-color,color] duration-150 ${
                    statusFilter === opt.id
                      ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Stage Filter */}
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as StageId | 'all')}
              aria-label={t('按阶段筛选', 'Filter by stage')}
              className="h-7.5 cursor-pointer rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 text-[12px] text-[var(--ink-secondary)] outline-none transition-[border-color] duration-150 hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]"
            >
              <option value="all">{t('全部阶段', 'All stages')}</option>
              {STAGE_ORDER.map((s) => (
                <option key={s} value={s}>
                  {isEn
                    ? stageMetaMap[s].label
                    : `${stageMetaMap[s].shortLabel} · ${stageMetaMap[s].label.split('·')[1]?.trim() ?? ''}`}
                </option>
              ))}
            </select>

            {sidebarCourseKey && (
              <button
                type="button"
                onClick={() => setSidebarCourseKey(null)}
                className="pressable inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-medium text-[var(--accent-primary)]"
                title={t('点击清除课程筛选', 'Clear course filter')}
              >
                <span className="max-w-[140px] truncate">
                  {allCourseGroups.find((g) => g.key === sidebarCourseKey)?.title ?? sidebarCourseKey}
                </span>
                <X className="h-3 w-3" />
              </button>
            )}

            {overviewMode === 'table' && hasScheduleDays && (
              <button
                type="button"
                onClick={() => {
                  setBatchMode((v) => !v);
                  setSelectedRowKeys(new Set());
                  setConfirmClearPlan(false);
                }}
                className={`pressable inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-[7px] border px-2.5 text-[11.5px] font-medium transition-colors ${
                  batchMode
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{batchMode ? t('退出批量', 'Done') : t('批量管理', 'Batch')}</span>
              </button>
            )}

            {hasScheduleDays &&
              (confirmClearPlan ? (
                <div className="inline-flex h-7.5 items-center gap-1 rounded-[7px] border border-[var(--tone-terracotta)]/40 bg-[var(--m3-danger-soft)] px-2 text-[11.5px]">
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmClearPlan(false);
                      setBatchMode(false);
                      clearBatchSelection();
                      await runMutation(
                        { kind: 'clear_schedule', keepCompleted: false },
                        t('已清空全部排期（可点右侧撤销恢复）', 'Schedule cleared (click Undo to restore)'),
                      );
                    }}
                    className="cursor-pointer font-semibold text-[var(--m3-danger)] hover:underline"
                  >
                    {t('确认清空全部？', 'Clear all?')}
                  </button>
                  <span className="text-[var(--ink-muted)]">/</span>
                  <button
                    type="button"
                    onClick={() => setConfirmClearPlan(false)}
                    className="cursor-pointer text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    {t('取消', 'Cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearPlan(true)}
                  className="pressable inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 text-[11.5px] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--m3-danger)]"
                  title={t('清空当前全部排期（自动保留撤销快照）', 'Clear all scheduled tasks (with Undo snapshot)')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{t('清空计划', 'Clear Plan')}</span>
                </button>
              ))}
          </div>
        </div>

        {/* Batch Action Bar (Table Batch Mode) */}
        {overviewMode === 'table' && batchMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)]/55 px-3.5 py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-medium text-[var(--ink-primary)] tabular-nums">
                {t(`已勾选 ${selectedRowKeys.size} / ${overviewEntries.length} 项`, `${selectedRowKeys.size} / ${overviewEntries.length} selected`)}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (selectedRowKeys.size === overviewEntries.length) {
                    clearBatchSelection();
                  } else {
                    setSelectedRowKeys(
                      new Set(overviewEntries.map(({ day, block }) => `${day.date}::${block.id}`)),
                    );
                  }
                }}
                className="cursor-pointer rounded-[6px] bg-[var(--surface-solid)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ink-primary)] hover:opacity-85"
              >
                {selectedRowKeys.size === overviewEntries.length
                  ? t('取消全选', 'Deselect all')
                  : t(`全选当前筛选 (${overviewEntries.length})`, `Select all (${overviewEntries.length})`)}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={selectedRowKeys.size === 0}
                onClick={async () => {
                  const items = [...selectedRowKeys].map((k) => {
                    const [date, blockId] = k.split('::');
                    return { date, blockId };
                  });
                  await runMutation(
                    { kind: 'set_blocks_done', items, done: true },
                    t(`已批量完成 ${items.length} 项任务`, `Marked ${items.length} tasks done`),
                  );
                  clearBatchSelection();
                }}
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] bg-[var(--surface-solid)] px-2.5 text-[11.5px] font-medium text-[var(--ink-primary)] disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5 text-[var(--tone-sage)]" />
                <span>{t('批量完成', 'Mark Done')}</span>
              </button>
              <button
                type="button"
                disabled={selectedRowKeys.size === 0}
                onClick={async () => {
                  const items = [...selectedRowKeys].map((k) => {
                    const [date, blockId] = k.split('::');
                    return { date, blockId };
                  });
                  await runMutation(
                    { kind: 'delete_blocks', items },
                    t(`已批量删除 ${items.length} 项任务`, `Deleted ${items.length} tasks`),
                  );
                  clearBatchSelection();
                }}
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] bg-[var(--m3-danger-soft)] px-2.5 text-[11.5px] font-semibold text-[var(--m3-danger)] disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('批量删除', 'Delete Selected')}</span>
              </button>
            </div>
          </div>
        )}

        {/* SUB-VIEW A: Full-Cycle Table */}
        {overviewMode === 'table' && (
          <section className="notion-surface rounded-[12px]">
            <div className="grid grid-cols-[36px_minmax(0,1fr)_82px_62px_100px_64px_124px_104px] items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 px-4 py-2 text-[11.5px] font-medium text-[var(--ink-muted)]">
              <span className="text-center">{batchMode ? t('选中', 'Pick') : t('状态', 'Status')}</span>
              <span>{t('任务名称', 'Task')}</span>
              <span>{t('日期', 'Date')}</span>
              <span>{t('阶段', 'Stage')}</span>
              <span>{t('类型', 'Type')}</span>
              <span>{t('时长', 'Duration')}</span>
              <span>{t('资源', 'Resources')}</span>
              <span className="text-right">{t('操作', 'Actions')}</span>
            </div>

            {visibleTableRows.length === 0 ? (
              <div className="px-6 py-10 text-center text-[13px] text-[var(--ink-muted)]">
                {t('没有符合筛选条件的任务记录', 'No tasks match the current filters')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {visibleTableRows.map(({ day, block, unit }) => {
                  const videos = (block.videoIds ?? [])
                    .map((id) => videoMap.get(id))
                    .filter((v): v is VideoItem => Boolean(v));
                  const hasBook = Boolean(resolveBlockBooks(block, unit).primaryBookId);
                  const isRowToday = day.date === today;
                  const rowSelectKey = `${day.date}::${block.id}`;
                  const isRowSelected = selectedRowKeys.has(rowSelectKey);

                  return (
                    <div
                      key={`${day.date}_${block.id}`}
                      className={`group grid min-h-[44px] grid-cols-[36px_minmax(0,1fr)_82px_62px_100px_64px_124px_104px] items-center gap-2 px-4 py-1.5 transition-[background-color] duration-120 ${
                        batchMode && isRowSelected
                          ? 'bg-[var(--accent-soft)]/45'
                          : 'hover:bg-[var(--surface-subtle)]/55'
                      }`}
                    >
                      <div className="flex justify-center">
                        {batchMode ? (
                          <input
                            type="checkbox"
                            checked={isRowSelected}
                            onChange={() => toggleSelectRow(rowSelectKey)}
                            aria-label={t(`选择任务：${block.title}`, `Select task: ${block.title}`)}
                            className="h-4 w-4 cursor-pointer accent-[var(--accent-primary)]"
                          />
                        ) : (
                          <NotionCheckbox
                            checked={block.done}
                            onChange={() => handleToggleBlock(day.date, block)}
                            label={
                              block.done
                                ? t(`取消完成：${block.title}`, `Mark as not done: ${block.title}`)
                                : t(`标记完成：${block.title}`, `Mark as done: ${block.title}`)
                            }
                            reduceMotion={reduceMotion}
                          />
                        )}
                      </div>

                      <InlineTitleCell
                        title={block.title}
                        subtitle={block.subtitle}
                        done={block.done}
                        onSaveTitle={(nextTitle) =>
                          void handleUpdateBlock(
                            day.date,
                            block.id,
                            { title: nextTitle },
                            t('已更新任务标题', 'Task title updated'),
                          )
                        }
                        onOpenPeek={() => setPeekTarget({ date: day.date, blockId: block.id })}
                      />

                      {/* Clickable Date Chip */}
                      <div>
                        <button
                          type="button"
                          onClick={() => locateDay(day.date)}
                          title={t(`跳转到 ${day.date} 当天视图`, `Jump to ${day.date} in Today view`)}
                          className={`pressable cursor-pointer rounded-[5px] px-1.5 py-0.5 tabular-nums text-[11.5px] transition-[background-color,color] duration-150 ${
                            isRowToday
                              ? 'bg-[var(--cta-bg)] font-medium text-[var(--cta-fg)]'
                              : day.date < today && !block.done
                                ? 'bg-[var(--m3-danger-soft)] font-medium text-[var(--tone-terracotta)]'
                                : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {isRowToday ? t('今天', 'Today') : formatDateShort(day.date, lang)}
                        </button>
                      </div>

                      {/* Stage Tag */}
                      <div>
                        <span className="inline-flex items-center rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--ink-secondary)]">
                          {stageMetaMap[day.phase].shortLabel}
                        </span>
                      </div>

                      {/* Type Inline Picker */}
                      <div>
                        <TypePropertyPicker
                          value={block.type}
                          sceneMeta={sceneMeta}
                          reduceMotion={reduceMotion}
                          onChange={(nextType) =>
                            void handleUpdateBlock(
                              day.date,
                              block.id,
                              { type: nextType },
                              t('已更改任务类型', 'Task type changed'),
                            )
                          }
                        />
                      </div>

                      {/* Duration Inline */}
                      <div>
                        <InlineDurationCell
                          minutes={block.estimatedMin}
                          onSaveMinutes={(nextMin) =>
                            void handleUpdateBlock(
                              day.date,
                              block.id,
                              { estimatedMin: nextMin },
                              t('已更新预计时长', 'Estimated duration updated'),
                            )
                          }
                        />
                      </div>

                      {/* Resource Direct Launch */}
                      <div className="min-w-0">
                        <ResourceBadges
                          day={day}
                          block={block}
                          unit={unit}
                          videos={videos}
                          hasBook={hasBook}
                          onOpenFocus={openBlock}
                          onOpenPeek={() => setPeekTarget({ date: day.date, blockId: block.id })}
                        />
                      </div>

                      {/* Quick Actions */}
                      <RowQuickActions
                        day={day}
                        block={block}
                        sceneMeta={sceneMeta}
                        onOpenPeek={() => setPeekTarget({ date: day.date, blockId: block.id })}
                        onOpenTaskNote={onOpenTaskNote}
                        onAskAi={onAskAi}
                        onDelete={() => void handleDeleteBlock(day.date, block.id)}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {hasMoreTableRows && (
              <div className="flex justify-center border-t border-[var(--border-subtle)] py-2">
                <button
                  type="button"
                  onClick={() => setOverviewTableLimit((n) => n + TABLE_PAGE_SIZE)}
                  className="pressable cursor-pointer rounded-[6px] px-3 py-1 text-[12px] font-medium text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                >
                  {t(
                    `展开更多（还有 ${overviewEntries.length - visibleTableRows.length} 项）`,
                    `Show more (${overviewEntries.length - visibleTableRows.length} more)`,
                  )}
                </button>
              </div>
            )}

            <div className="border-t border-[var(--border-subtle)]">
              <InlineNewTaskRow
                targetDate={activeDate}
                sceneMeta={sceneMeta}
                expanded={overviewNewOpen}
                onExpandChange={setOverviewNewOpen}
                onAdd={(block) => handleAddBlock(activeDate, block)}
              />
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-3 rounded-b-[12px] border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 px-4 py-2 text-[11.5px] tabular-nums text-[var(--ink-muted)]">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  <span className="mr-1 text-[10px] tracking-wider uppercase opacity-75">COUNT</span>
                  {t('共 ', 'Total ')}
                  <strong className="font-medium text-[var(--ink-secondary)]">{overviewSummary.total}</strong>
                  {t(' 项', ' items')}
                </span>
                <span>
                  <span className="mr-1 text-[10px] tracking-wider uppercase opacity-75">DONE</span>
                  {t('已完成 ', 'Done ')}
                  <strong className="font-medium text-[var(--ink-secondary)]">{overviewSummary.done}</strong>
                  {t(' 项', ' items')}
                </span>
                <span>
                  <span className="mr-1 text-[10px] tracking-wider uppercase opacity-75">SUM</span>
                  {t('预计 ', 'Est. ')}
                  <strong className="font-medium text-[var(--ink-secondary)]">
                    {t(`${overviewSummary.totalMin} 分钟`, `${overviewSummary.totalMin} min`)}
                  </strong>{' '}
                  ({formatMinLabel(overviewSummary.totalMin)})
                </span>
              </div>
            </footer>
          </section>
        )}

        {/* SUB-VIEW B: Kanban Board */}
        {overviewMode === 'board' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--ink-muted)]">
                {t(
                  '点击卡片打开右侧详情抽屉，悬浮未完成卡片可一键移到今天。',
                  'Click a card to open the detail drawer; hover an unfinished card to move it to today in one click.',
                )}
              </span>
              <div className="inline-flex items-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-0.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setOverviewBoardBy('status')}
                  className={`cursor-pointer rounded-[5px] px-2 py-0.5 transition-[background-color,color] duration-150 ${
                    overviewBoardBy === 'status'
                      ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {t('按状态分列', 'By Status')}
                </button>
                <button
                  type="button"
                  onClick={() => setOverviewBoardBy('stage')}
                  className={`cursor-pointer rounded-[5px] px-2 py-0.5 transition-[background-color,color] duration-150 ${
                    overviewBoardBy === 'stage'
                      ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {t('按阶段分列', 'By Stage')}
                </button>
              </div>
            </div>

            {overviewBoardBy === 'status' ? (
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
                {boardStatusCols.map((col) => (
                  <div
                    key={col.id}
                    className="flex flex-col rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 p-3"
                  >
                    <div className="mb-2.5 flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: col.dot }}
                        />
                        <h3 className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                          {col.title}
                        </h3>
                        <span className="rounded-full bg-[var(--surface-solid)] px-1.5 py-0.5 tabular-nums text-[11px] text-[var(--ink-muted)]">
                          {col.items.length}
                        </span>
                      </div>
                      <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                        {formatMinLabel(col.items.reduce((s, e) => s + e.block.estimatedMin, 0))}
                      </span>
                    </div>

                    <div className="scroll-thin max-h-[540px] flex-1 space-y-2 pr-0.5">
                      {col.items.slice(0, 60).map(({ day, block }) =>
                        renderBoardCard(day, block, {
                          showDateChip: true,
                          showMoveToday: col.id === 'upcoming',
                        }),
                      )}
                      {col.items.length === 0 && (
                        <p className="py-6 text-center text-[12px] text-[var(--ink-muted)]">
                          {t('暂无任务', 'No tasks yet')}
                        </p>
                      )}
                    </div>

                    {col.id !== 'done' && (
                      <div className="mt-2.5 pt-1">
                        {boardQuickAddCol === col.id ? (
                          <div className="notion-surface rounded-[9px] p-2.5">
                            <input
                              autoFocus
                              type="text"
                              value={boardQuickAddTitle}
                              onChange={(e) => setBoardQuickAddTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && boardQuickAddTitle.trim()) {
                                  e.preventDefault();
                                  void handleAddBlock(col.addDate, {
                                    type: 'lecture',
                                    title: boardQuickAddTitle.trim(),
                                    subtitle: '',
                                    estimatedMin: 30,
                                  });
                                  setBoardQuickAddTitle('');
                                } else if (e.key === 'Escape') {
                                  setBoardQuickAddCol(null);
                                }
                              }}
                              placeholder={t(
                                `新建任务到 ${formatDateShort(col.addDate, lang)}…`,
                                `New task on ${formatDateShort(col.addDate, lang)}…`,
                              )}
                              className="selectable w-full bg-transparent text-[12.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/70"
                            />
                            <div className="mt-2 flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setBoardQuickAddCol(null)}
                                className="cursor-pointer rounded-[5px] px-2 py-1 text-[11px] text-[var(--ink-muted)]"
                              >
                                {t('取消', 'Cancel')}
                              </button>
                              <button
                                type="button"
                                disabled={!boardQuickAddTitle.trim()}
                                onClick={() => {
                                  if (!boardQuickAddTitle.trim()) return;
                                  void handleAddBlock(col.addDate, {
                                    type: 'lecture',
                                    title: boardQuickAddTitle.trim(),
                                    subtitle: '',
                                    estimatedMin: 30,
                                  });
                                  setBoardQuickAddTitle('');
                                }}
                                className="cursor-pointer rounded-[5px] bg-[var(--cta-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cta-fg)] disabled:opacity-40"
                              >
                                {t('添加', 'Add')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setBoardQuickAddCol(col.id);
                              setBoardQuickAddTitle('');
                            }}
                            className="flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-[8px] px-2 text-[12px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{t('新建', 'New')}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex gap-3.5 overflow-x-auto pb-2">
                {boardStageCols.map((col) => (
                  <div
                    key={col.id}
                    className="flex w-[310px] shrink-0 flex-col rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 p-3"
                  >
                    <div className="mb-2.5 flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: col.dot }}
                        />
                        <h3 className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                          {col.title}
                        </h3>
                        <span className="rounded-full bg-[var(--surface-solid)] px-1.5 py-0.5 tabular-nums text-[11px] text-[var(--ink-muted)]">
                          {col.items.length}
                        </span>
                      </div>
                    </div>
                    <div className="scroll-thin max-h-[540px] flex-1 space-y-2 pr-0.5">
                      {col.items.slice(0, 60).map(({ day, block }) =>
                        renderBoardCard(day, block, { showDateChip: true, showMoveToday: true }),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUB-VIEW C: Course Grouped Toggle List + Local Units Overview */}
        {overviewMode === 'grouped' && (
          <div className="space-y-6">
            {courseGroups.length === 0 ? (
              <div className="notion-surface rounded-[12px] px-6 py-10 text-center text-[13px] text-[var(--ink-muted)]">
                {t('当前筛选下暂无课程分组任务', 'No course-grouped tasks under the current filters')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {courseGroups.map((group) => {
                  const collapsed = Boolean(collapsedGroups[group.key]);
                  const pct =
                    group.totalCount > 0
                      ? Math.round((group.doneCount / group.totalCount) * 100)
                      : 0;
                  return (
                    <section key={group.key} className="notion-surface rounded-[12px]">
                      <div className="flex items-center justify-between gap-3 px-4 py-3 transition-[background-color] duration-150 hover:bg-[var(--surface-subtle)]/50">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                          }
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                        >
                          <ChevronRight
                            className="h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-150"
                            style={{ transform: collapsed ? 'rotate(0deg)' : 'rotate(90deg)' }}
                          />
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.tone }}
                          />
                          <span className="truncate text-[13.5px] font-semibold text-[var(--ink-primary)]">
                            {group.title}
                          </span>
                          <span className="hidden rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] sm:inline">
                            {group.meta}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-2.5 tabular-nums text-[12px] text-[var(--ink-muted)]">
                          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                            <span
                              className="liquid-fill block h-full rounded-full transition-transform duration-300"
                              style={{
                                transform: `scaleX(${pct / 100})`,
                                backgroundColor:
                                  pct >= 100 ? 'var(--tone-sage)' : 'var(--ink-primary)',
                              }}
                            />
                          </span>
                          <span className="font-medium text-[var(--ink-primary)]">
                            {group.doneCount}/{group.totalCount}
                          </span>
                          {armedDeleteGroupKey === group.key ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-danger-soft)] px-2 py-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={async () => {
                                  setArmedDeleteGroupKey(null);
                                  const items = group.items.map(({ day, block }) => ({
                                    date: day.date,
                                    blockId: block.id,
                                  }));
                                  await runMutation(
                                    { kind: 'delete_blocks', items },
                                    t(
                                      `已删除整门课《${group.title.slice(0, 14)}》（共 ${items.length} 项）`,
                                      `Deleted course "${group.title.slice(0, 14)}" (${items.length} tasks)`,
                                    ),
                                  );
                                }}
                                className="cursor-pointer font-semibold text-[var(--m3-danger)] hover:underline"
                              >
                                {t(`确认删 ${group.totalCount} 项`, `Delete ${group.totalCount}`)}
                              </button>
                              <button
                                type="button"
                                onClick={() => setArmedDeleteGroupKey(null)}
                                className="cursor-pointer text-[var(--ink-secondary)]"
                              >
                                {t('取消', 'Cancel')}
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setArmedDeleteGroupKey(group.key)}
                              className="pressable flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--m3-danger)]"
                              title={t('删除整门课的全部排期（可撤销）', 'Delete all tasks in this course (undoable)')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {!collapsed && (
                        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                          {group.items.map(({ day, block }) => {
                            const unit = block.unitId ? unitMap.get(block.unitId) : undefined;
                            const videos = (block.videoIds ?? [])
                              .map((id) => videoMap.get(id))
                              .filter((v): v is VideoItem => Boolean(v));
                            const hasBook = Boolean(resolveBlockBooks(block, unit).primaryBookId);
                            const typeStyle = TASK_TYPE_STYLE[block.type];
                            return (
                              <div
                                key={`${day.date}_${block.id}`}
                                className="group flex items-center justify-between gap-3 px-4 py-2 pl-10 transition-[background-color] duration-120 hover:bg-[var(--surface-subtle)]/50"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                  <NotionCheckbox
                                    checked={block.done}
                                    onChange={() => handleToggleBlock(day.date, block)}
                                    label={block.title}
                                    reduceMotion={reduceMotion}
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPeekTarget({ date: day.date, blockId: block.id })
                                    }
                                    className={`min-w-0 flex-1 cursor-pointer truncate text-left text-[13px] font-medium ${
                                      block.done
                                        ? 'text-[var(--ink-muted)] line-through opacity-75'
                                        : 'text-[var(--ink-primary)]'
                                    }`}
                                  >
                                    {block.title}
                                  </button>
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => locateDay(day.date)}
                                    className="cursor-pointer rounded-[5px] px-1.5 py-0.5 tabular-nums text-[11px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                                    title={t('定位到当天', 'Go to that day')}
                                  >
                                    {formatDateShort(day.date, lang)}
                                  </button>
                                  <span
                                    className="hidden rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium sm:inline-flex"
                                    style={{
                                      backgroundColor: typeStyle.bg,
                                      color: typeStyle.color,
                                    }}
                                  >
                                    {sceneMeta.blockLabels[block.type].label}
                                  </span>
                                  <span className="w-10 text-right tabular-nums text-[11.5px] text-[var(--ink-muted)]">
                                    {formatMinLabel(block.estimatedMin)}
                                  </span>
                                  <ResourceBadges
                                    day={day}
                                    block={block}
                                    unit={unit}
                                    videos={videos}
                                    hasBook={hasBook}
                                    onOpenFocus={openBlock}
                                    onOpenPeek={() =>
                                      setPeekTarget({ date: day.date, blockId: block.id })
                                    }
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPeekTarget({ date: day.date, blockId: block.id })
                                    }
                                    className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] opacity-0 transition-[opacity,background-color,color] duration-150 group-hover:opacity-100 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                                    title={t('打开详情', 'Open details')}
                                  >
                                    <PanelRightOpen className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}

            {/* Local Scanned Units Progress Gallery (preserved when catalog.units.length > 0) */}
            {hasLocalUnits && (
              <section className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[14.5px] font-semibold text-[var(--ink-primary)]">
                      {t('本地课程单元进度快览', 'Local Course Units Overview')}
                    </h2>
                    <p className="text-[12px] text-[var(--ink-muted)]">
                      {t(
                        `已索引 ${catalog.units.length} 个本地单元 · ${catalog.stats.videoCount} 节视频（约 ${catalog.stats.totalVideoHours}h）`,
                        `${catalog.units.length} local units indexed · ${catalog.stats.videoCount} videos (~${catalog.stats.totalVideoHours}h)`,
                      )}
                    </p>
                  </div>
                  {categories.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('all')}
                        className={`cursor-pointer rounded-[6px] px-2 py-1 text-[11.5px] transition-[background-color,color] duration-150 ${
                          categoryFilter === 'all'
                            ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {t('全部分类', 'All Categories')}
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`cursor-pointer rounded-[6px] px-2 py-1 text-[11.5px] transition-[background-color,color] duration-150 ${
                            categoryFilter === cat
                              ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {groupedUnits.map((group) => (
                  <div key={group.stage} className="space-y-2.5">
                    <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--ink-secondary)]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: group.meta.accent }}
                      />
                      <span>{group.meta.label}</span>
                      <span className="text-[var(--ink-muted)]">({group.units.length})</span>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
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
                          allVidIds.length > 0
                            ? Math.round((completedCount / allVidIds.length) * 100)
                            : 0;
                        const firstPlayableId =
                          allVidIds.find((id) => !progress.videoPositions[id]?.completed) ??
                          allVidIds[0];

                        return (
                          <article
                            key={unit.id}
                            className="notion-surface card-hover space-y-3 rounded-[10px] p-4"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="truncate text-[13.5px] font-semibold text-[var(--ink-primary)]">
                                  {unit.title}
                                </h3>
                                <p className="mt-0.5 tabular-nums text-[11.5px] text-[var(--ink-muted)]">
                                  {unit.category} · {t(`${allVidIds.length} 节视频`, `${allVidIds.length} videos`)} ·{' '}
                                  {formatDurationLabel(unit.totalVideoSec)}
                                </p>
                              </div>
                              <span className="shrink-0 tabular-nums text-[12px] font-medium text-[var(--ink-secondary)]">
                                {pct}%
                              </span>
                            </div>

                            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                              <div
                                className="liquid-fill h-full rounded-full transition-transform duration-300"
                                style={{
                                  transform: `scaleX(${pct / 100})`,
                                  backgroundColor:
                                    pct >= 100 ? 'var(--tone-sage)' : 'var(--ink-primary)',
                                }}
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="tabular-nums text-[11.5px] text-[var(--ink-muted)]">
                                {t(
                                  `已完成 ${completedCount}/${allVidIds.length}`,
                                  `Done ${completedCount}/${allVidIds.length}`,
                                )}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {firstPlayableId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenFocus({
                                        mode: 'video',
                                        unitId: unit.id,
                                        videoId: firstPlayableId,
                                      })
                                    }
                                    className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--cta-bg)] px-2.5 text-[11.5px] font-medium text-[var(--cta-fg)]"
                                  >
                                    <Play className="h-3 w-3" />
                                    <span>{t('放映室', 'Cinema')}</span>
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
                                    className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11.5px] text-[var(--ink-primary)]"
                                  >
                                    <BookOpen className="h-3 w-3" />
                                    <span>{t('讲义', 'Handout')}</span>
                                  </button>
                                )}
                                {unit.workbookId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenFocus({
                                        mode: 'pdf',
                                        unitId: unit.id,
                                        primaryBookId: unit.workbookId,
                                        studySubTab: 'workbook',
                                      })
                                    }
                                    className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11.5px] text-[var(--ink-primary)]"
                                  >
                                    <FileText className="h-3 w-3" />
                                    <span>{t('练习', 'Workbook')}</span>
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
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // VIEW 3: CALENDAR — Notion Calendar Database
  // ---------------------------------------------------------------------------
  const renderCalendar = () => {
    const submitCalendarQuickAdd = async (iso: string) => {
      const trimmed = calendarAddTitle.trim();
      if (!trimmed) return;
      const min = Math.max(5, Math.min(600, Math.round(Number(calendarAddMin) || 30)));
      await handleAddBlock(iso, {
        type: calendarAddType,
        title: trimmed,
        subtitle: '',
        estimatedMin: min,
      });
      setCalendarAddTitle('');
      setCalendarAddDate(null);
    };

    return (
      <div className="space-y-4">
        {/* Calendar Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => navigateMonth(-1)}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                aria-label={t('上个月', 'Previous month')}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-3 tabular-nums text-[14px] font-semibold text-[var(--ink-primary)]">
                {isEn
                  ? `${EN_MONTH_NAMES[monthCursor.month]} ${monthCursor.year}`
                  : `${monthCursor.year}年 ${monthCursor.month + 1}月`}
              </span>
              <button
                type="button"
                onClick={() => navigateMonth(1)}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                aria-label={t('下个月', 'Next month')}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const [y, m] = today.split('-').map(Number);
                setMonthCursor({ year: y, month: m - 1 });
                onSelectDate(today);
              }}
              className="pressable h-8 cursor-pointer rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12px] font-medium text-[var(--ink-secondary)] transition-[border-color,color] duration-150 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              {t('今天', 'Today')}
            </button>
          </div>

          {/* Monthly Completion Stats */}
          <div className="flex flex-wrap items-center gap-3 tabular-nums text-[12px] text-[var(--ink-muted)]">
            <span>
              {t(
                `本月 ${monthStats.activeDays} 天排期`,
                `${monthStats.activeDays} scheduled days this month`,
              )}
            </span>
            <span className="opacity-35">·</span>
            <span>
              {t('已完成 ', 'Done ')}
              <strong className="font-medium text-[var(--ink-primary)]">
                {monthStats.doneTasks}/{monthStats.totalTasks}
              </strong>{' '}
              {t('项', 'items')} ({monthStats.pct}%)
            </span>
            {monthStats.totalMin > 0 && (
              <>
                <span className="opacity-35">·</span>
                <span>{t(`共 ${formatMinLabel(monthStats.totalMin)}`, `Total ${formatMinLabel(monthStats.totalMin)}`)}</span>
              </>
            )}
          </div>
        </div>

        {/* Calendar Grid */}
        <section className="notion-surface rounded-[12px]">
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35">
            {WEEKDAY_LABELS[lang].map((w) => (
              <div
                key={w}
                className="py-2 text-center text-[11.5px] font-medium text-[var(--ink-muted)]"
              >
                {w}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="grid grid-cols-7">
            {calendarCells.map((cell, idx) => {
              const colIdx = idx % 7;
              const isLastRow = idx >= calendarCells.length - 7;
              const borderClasses = `${colIdx < 6 ? 'border-r' : ''} ${
                !isLastRow ? 'border-b' : ''
              } border-[var(--border-subtle)]`;

              if (!cell.iso) {
                return (
                  <div
                    key={`empty_${idx}`}
                    className={`min-h-[116px] bg-[var(--surface-subtle)]/20 ${borderClasses}`}
                  />
                );
              }

              const iso = cell.iso;
              const plan = dayMap.get(iso);
              const isTodayCell = iso === today;
              const isSelectedCell = iso === activeDate;
              const blocks = plan?.blocks ?? [];
              const doneCount = blocks.filter((b) => b.done).length;
              const totalCount = blocks.length;
              const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
              const visibleBlocks = blocks.slice(0, 3);
              const extraCount = Math.max(0, totalCount - 3);
              const isQuickAdding = calendarAddDate === iso;

              return (
                <div
                  key={iso}
                  className={`group relative flex min-h-[116px] flex-col justify-between p-2 transition-[background-color] duration-120 hover:bg-[var(--surface-subtle)]/40 ${borderClasses} ${
                    isSelectedCell ? 'bg-[var(--surface-subtle)]/55' : ''
                  }`}
                >
                  {/* Top: Day Number + Hover Quick-Add '+' */}
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => locateDay(iso, true)}
                      title={t(`切回今日执行查看 ${iso}`, `Switch to Today view for ${iso}`)}
                      className={`pressable flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-full px-1.5 tabular-nums text-[12px] transition-[background-color,color] duration-150 ${
                        isTodayCell
                          ? 'bg-[var(--cta-bg)] font-semibold text-[var(--cta-fg)]'
                          : 'font-medium text-[var(--ink-primary)] hover:bg-[var(--sidebar-active)]'
                      }`}
                    >
                      {cell.dayNum}
                    </button>

                    <div className="flex items-center gap-1">
                      {totalCount > 0 && (
                        <span
                          className="tabular-nums text-[10.5px] transition-[opacity] duration-120 group-hover:opacity-0"
                          style={{
                            color:
                              doneCount === totalCount ? 'var(--tone-sage)' : 'var(--ink-muted)',
                          }}
                        >
                          {doneCount}/{totalCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCalendarAddDate(isQuickAdding ? null : iso);
                          setCalendarAddTitle('');
                          setCalendarAddType('lecture');
                          setCalendarAddMin('30');
                        }}
                        className={`pressable absolute top-1.5 right-1.5 flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] shadow-2xs transition-[opacity,background-color,color] duration-120 hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] ${
                          isQuickAdding ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                        title={t(
                          `快速添加任务到 ${formatDateShort(iso, lang)}`,
                          `Quick add a task on ${formatDateShort(iso, lang)}`,
                        )}
                        aria-label={t(`添加任务到 ${iso}`, `Add task on ${iso}`)}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Task Pills (max 3, click opens Side Peek directly!) */}
                  <div className="flex-1 space-y-1">
                    {visibleBlocks.map((block) => {
                      const ts = TASK_TYPE_STYLE[block.type];
                      return (
                        <button
                          key={block.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPeekTarget({ date: iso, blockId: block.id });
                          }}
                          title={t(
                            `${block.title}（${formatMinLabel(block.estimatedMin)}）· 点击打开详情`,
                            `${block.title} (${formatMinLabel(block.estimatedMin)}) · Click to open details`,
                          )}
                          className="flex h-[22px] w-full cursor-pointer items-center gap-1.5 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-1.5 text-left text-[11px] shadow-2xs transition-[border-color,background-color,opacity] duration-120 hover:border-[var(--border-strong)]"
                          style={{ opacity: block.done ? 0.58 : 1 }}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: block.done ? 'var(--tone-sage)' : ts.dot,
                            }}
                          />
                          <span
                            className={`truncate ${
                              block.done
                                ? 'text-[var(--ink-muted)] line-through'
                                : 'font-medium text-[var(--ink-primary)]'
                            }`}
                          >
                            {block.title}
                          </span>
                        </button>
                      );
                    })}

                    {extraCount > 0 && (
                      <button
                        type="button"
                        onClick={() => locateDay(iso, false)}
                        className="w-full cursor-pointer rounded-[4px] px-1.5 py-0.5 text-left tabular-nums text-[10.5px] font-medium text-[var(--ink-muted)] transition-[background-color,color] duration-120 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      >
                        {t(`+${extraCount} 项`, `+${extraCount} more`)}
                      </button>
                    )}
                  </div>

                  {/* Ultra-thin Bottom Progress Bar */}
                  {totalCount > 0 && (
                    <div className="mt-1.5 h-[2.5px] w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                      <div
                        className="liquid-fill h-full rounded-full transition-transform duration-300"
                        style={{
                          transform: `scaleX(${pct / 100})`,
                          backgroundColor:
                            pct >= 100 ? 'var(--tone-sage)' : 'var(--ink-primary)',
                        }}
                      />
                    </div>
                  )}

                  {/* Lightweight Inline Quick-Add Popover */}
                  <AnimatePresence>
                    {isQuickAdding && (
                      <motion.div
                        ref={calendarPopoverRef}
                        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
                        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.98 }}
                        transition={reduceMotion ? { duration: 0.1 } : POPOVER_EXIT}
                        onClick={(e) => e.stopPropagation()}
                        className={`notion-popover absolute top-8 z-30 w-[232px] rounded-[10px] p-2.5 ${
                          colIdx >= 5 ? 'right-1.5' : 'left-1.5'
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--ink-muted)]">
                          <span>
                            {t(
                              `新增到 ${formatDateShort(iso, lang)}`,
                              `Add to ${formatDateShort(iso, lang)}`,
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setCalendarAddDate(null)}
                            className="cursor-pointer hover:text-[var(--ink-primary)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <input
                          autoFocus
                          type="text"
                          value={calendarAddTitle}
                          onChange={(e) => setCalendarAddTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void submitCalendarQuickAdd(iso);
                            } else if (e.key === 'Escape') {
                              setCalendarAddDate(null);
                            }
                          }}
                          placeholder={t('任务名称，回车添加…', 'Task name, press Enter to add…')}
                          className="selectable h-7.5 w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-base)] px-2 text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/65"
                        />
                        <div className="mt-2 flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const idxNext =
                                  (BLOCK_TYPES.indexOf(calendarAddType) + 1) % BLOCK_TYPES.length;
                                setCalendarAddType(BLOCK_TYPES[idxNext]);
                              }}
                              className="cursor-pointer rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium"
                              style={{
                                backgroundColor: TASK_TYPE_STYLE[calendarAddType].bg,
                                color: TASK_TYPE_STYLE[calendarAddType].color,
                              }}
                            >
                              {sceneMeta.blockLabels[calendarAddType].label}
                            </button>
                            <input
                              type="number"
                              min={5}
                              max={600}
                              step={5}
                              value={calendarAddMin}
                              onChange={(e) => setCalendarAddMin(e.target.value)}
                              className="h-6 w-11 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-1 text-center tabular-nums text-[11px] text-[var(--ink-primary)] outline-none"
                            />
                            <span className="text-[10.5px] text-[var(--ink-muted)]">m</span>
                          </div>
                          <button
                            type="button"
                            disabled={!calendarAddTitle.trim()}
                            onClick={() => void submitCalendarQuickAdd(iso)}
                            className="pressable h-6.5 cursor-pointer rounded-[6px] bg-[var(--cta-bg)] px-2.5 text-[11px] font-medium text-[var(--cta-fg)] disabled:opacity-40"
                          >
                            {t('添加', 'Add')}
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>

        <p className="px-0.5 text-[11.5px] text-[var(--ink-muted)]">
          {t(
            '点击任务胶囊打开右侧详情抽屉 · 点击日期数字切换至当天视图 · 悬浮日期格右上角「+」快速新增任务。',
            'Click a task pill to open the detail drawer · Click a date number to switch to that day · Hover a date cell and click "+" to quick-add a task.',
          )}
        </p>
      </div>
    );
  };

  const todayRemainingCount = useMemo(() => {
    const todayDay = dayMap.get(today) ?? dayMap.get(activeDate);
    if (!todayDay) return 0;
    return todayDay.blocks.filter((b) => !b.done).length;
  }, [activeDate, dayMap, today]);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <CompanionSidebar
        storageKey="study-studio:plan-sidebar"
        title={t('计划导航', 'Plan Explorer')}
        defaultWidth={240}
        headerActions={
          <button
            type="button"
            onClick={() => onOpenUnifiedImport()}
            className="pressable flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('导入新课程', 'Import Course')}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        }
      >
        <div className="space-y-4">
          {/* Section 1: Quick View Switcher */}
          <div className="space-y-0.5">
            <p className="px-2 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
              {t('视图', 'Views')}
            </p>
            {(
              [
                { id: 'today', label: t('今日执行', 'Today'), count: todayRemainingCount, Icon: CheckSquare },
                { id: 'overview', label: t('计划总览', 'Overview'), count: schedule.summary.totalBlocks, Icon: Layers },
                { id: 'calendar', label: t('月历视图', 'Calendar'), count: schedule.days.length, Icon: CalendarDays },
              ] as const
            ).map((item) => {
              const active = activeSubTab === item.id;
              const Icon = item.Icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSubTab(item.id)}
                  className={`pressable flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[12px] transition-colors ${
                    active
                      ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--ink-muted)]">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Section 2: Course Catalog with 1-Click Filter & Delete Whole Course */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2 pb-0.5">
              <span className="text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                {t(`课程列表 (${allCourseGroups.length})`, `Courses (${allCourseGroups.length})`)}
              </span>
              {sidebarCourseKey && (
                <button
                  type="button"
                  onClick={() => setSidebarCourseKey(null)}
                  className="cursor-pointer text-[10.5px] text-[var(--accent-primary)] hover:underline"
                >
                  {t('全部', 'All')}
                </button>
              )}
            </div>

            {allCourseGroups.length === 0 ? (
              <button
                type="button"
                onClick={() => onOpenUnifiedImport()}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border border-dashed border-[var(--border-subtle)] px-2.5 py-3 text-[11.5px] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('导入第一门课', 'Import first course')}</span>
              </button>
            ) : (
              <div className="space-y-1">
                {allCourseGroups.map((group) => {
                  const active = sidebarCourseKey === group.key;
                  const pct = group.totalCount > 0 ? Math.round((group.doneCount / group.totalCount) * 100) : 0;
                  const isArmed = armedSidebarDeleteCourseKey === group.key;
                  return (
                    <div
                      key={group.key}
                      className={`group/course rounded-[8px] px-2 py-1.5 transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)]'
                          : 'hover:bg-[var(--sidebar-hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (active) {
                              setSidebarCourseKey(null);
                            } else {
                              setSidebarCourseKey(group.key);
                              onSelectSubTab('overview');
                            }
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                          title={`${group.title} (${group.doneCount}/${group.totalCount})`}
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: group.tone }}
                          />
                          <span
                            className={`min-w-0 flex-1 truncate text-[12px] ${
                              active
                                ? 'font-medium text-[var(--accent-primary)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {group.title}
                          </span>
                        </button>

                        {onMutateSchedule && (
                          isArmed ? (
                            <span className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const items = group.items.map((it) => ({
                                    date: it.day.date,
                                    blockId: it.block.id,
                                  }));
                                  setArmedSidebarDeleteCourseKey(null);
                                  if (sidebarCourseKey === group.key) setSidebarCourseKey(null);
                                  void runMutation(
                                    { kind: 'delete_blocks', items },
                                    t(`已删除「${group.title}」（${items.length} 项）`, `Deleted ${group.title} (${items.length})`),
                                  );
                                }}
                                className="cursor-pointer rounded bg-[var(--m3-danger)] px-1.5 py-0.5 text-[10px] font-medium text-white"
                              >
                                {t('删', 'Del')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setArmedSidebarDeleteCourseKey(null)}
                                className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setArmedSidebarDeleteCourseKey(group.key)}
                              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--ink-muted)] opacity-0 transition-opacity group-hover/course:opacity-100 hover:bg-[var(--m3-danger-soft)] hover:text-[var(--m3-danger)]"
                              title={t('删除整门课程任务（可撤销）', 'Delete entire course (undoable)')}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-2 pl-4">
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: pct >= 100 ? 'var(--tone-sage)' : group.tone,
                            }}
                          />
                        </span>
                        <span className="shrink-0 tabular-nums text-[10px] text-[var(--ink-muted)]">
                          {group.doneCount}/{group.totalCount}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 3: Recent Schedule Quick-Jump Strip */}
          {sidebarRecentDays.length > 0 && (
            <div className="space-y-0.5">
              <p className="px-2 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                {t('近期日程', 'Recent Days')}
              </p>
              {sidebarRecentDays.map((day) => {
                const isSelected = activeSubTab === 'today' && activeDate === day.date;
                const isToday = day.date === today;
                const doneCnt = day.blocks.filter((b) => b.done).length;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => locateDay(day.date, false)}
                    className={`pressable flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[11.5px] transition-colors ${
                      isSelected
                        ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      <span className="tabular-nums">{formatDateShort(day.date, lang)}</span>
                      <span className="text-[10.5px] text-[var(--ink-muted)]">
                        {isToday ? t('今天', 'Today') : weekdayOfIso(day.date, lang)}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 tabular-nums text-[10.5px] ${
                        doneCnt === day.blocks.length && day.blocks.length > 0
                          ? 'text-[var(--tone-sage)]'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {doneCnt}/{day.blocks.length}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </CompanionSidebar>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1160px] space-y-5 px-7 py-7 pb-14">
          {renderPageHeader()}

          {!hasScheduleDays ? (
            renderEmptyGuide()
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeSubTab}
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -3 }}
                transition={{ duration: reduceMotion ? 0.08 : 0.16, ease: EASE_OUT_STRONG }}
              >
                {activeSubTab === 'today' && renderToday()}
                {activeSubTab === 'overview' && renderOverview()}
                {activeSubTab === 'calendar' && renderCalendar()}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>

      {/* Notion Right Side-Peek Drawer */}
      <TaskSidePeek
        open={Boolean(peekResolved)}
        day={peekResolved?.day ?? null}
        block={peekResolved?.block ?? null}
        unit={peekResolved?.unit}
        videos={peekResolved?.videos ?? []}
        primaryBook={peekResolved?.primaryBook}
        secondaryBook={peekResolved?.secondaryBook}
        progress={progress}
        sceneMeta={sceneMeta}
        onClose={() => setPeekTarget(null)}
        onToggleDone={handleToggleBlock}
        onUpdateBlock={handleUpdateBlock}
        onMoveBlock={handleMoveBlock}
        onDeleteBlock={handleDeleteBlock}
        onOpenFocus={(d, b, override) => openBlock(d, b, peekResolved?.unit, override)}
        onOpenTaskNote={onOpenTaskNote}
        onAskAi={onAskAi}
        onLocateDay={(date) => locateDay(date, false)}
      />
    </div>
  );
};

export default PlanWorkspaceView;
