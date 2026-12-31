/**
 * ============================================================================
 * [PART IMP-6 · Unified Modular Import Modal]  src/components/UnifiedImportModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：Study Studio v2.0 的统一导入入口。四个干净的 Tab——
 *   「B 站课程」「本地课程」「清单 / JSON」「导入资料文件」——
 *   前三个 Tab 最终都会解析出标准 TaskImportDraft，共用同一套底部排期确认区：
 *   勾选 / 全选 / 反选条目，设置开始日期、每天学习时长、追加或替换方式，
 *   点击主按钮一键写入排期，成功后广播 plan:imported 并关闭弹窗。
 * 设计：沿用磨砂玻璃变量（surface-float / surface-solid / accent-primary / cta-pill），
 *       不硬编码任何底色；select / input 均走 soft-pill-inset，深浅色自动适配。
 * 约定：selectedIndices 传 draft.items 的 0 基下标；若草稿携带 rawSchedule，
 *       则由主进程 importTaskDraft 负责按原始日程归一化落盘。
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  FileJson,
  FileText,
  FolderOpen,
  Layers,
  Link2,
  ListChecks,
  Loader2,
  PlusCircle,
  RefreshCw,
  Sparkles,
  Tv,
  UploadCloud,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  BiliCoursePreview,
  CatalogData,
  StudioConfig,
} from '../types/studio';
import type {
  FileImportSummary,
  TaskImportCommitOptions,
  TaskImportDraft,
} from '../types/plugin';
import { todayIso } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { EASE_OUT_STRONG, POPOVER_ENTER } from '../lib/motion';
import { studyEventBus } from '../core/eventBus';
import {
  bilibiliTaskImporter,
  buildDraftFromBiliPreview,
} from '../importers/tasks/bilibiliImporter';
import {
  buildDraftFromCatalog,
  localCourseTaskImporter,
} from '../importers/tasks/localCourseImporter';
import {
  buildDraftFromTextPlan,
  filterRawScheduleBySelectedItems,
  textPlanTaskImporter,
} from '../importers/tasks/textPlanImporter';

/** 弹窗顶部的四个 Tab */
export type UnifiedImportTabId = 'bilibili' | 'local' | 'text' | 'files';
type SourceTabId = 'bilibili' | 'local' | 'text';
type FilePickKind = 'any' | 'pdf' | 'plan' | 'image';
type PickingKind = 'folder' | FilePickKind | null;
type ImportMode = 'append' | 'replace';

export interface UnifiedImportModalProps {
  open: boolean;
  initialTab?: 'bilibili' | 'local' | 'text' | 'files';
  initialUrl?: string;
  initialPreview?: BiliCoursePreview | null;
  config: StudioConfig;
  catalog: CatalogData;
  onClose: () => void;
  onCommitDraft: (options: TaskImportCommitOptions) => Promise<boolean>;
  onPickFolders: () => Promise<CatalogData | null>;
  onPickFiles: (filterKind?: 'any' | 'pdf' | 'plan' | 'image') => Promise<FileImportSummary | null>;
}

const EMPTY_SELECTION: ReadonlySet<number> = new Set<number>();
const NO_DRAFT: Record<SourceTabId, TaskImportDraft | null> = { bilibili: null, local: null, text: null };

const IMPORT_TABS: Array<{ id: UnifiedImportTabId; labelZh: string; labelEn: string; icon: LucideIcon }> = [
  { id: 'bilibili', labelZh: 'B 站课程', labelEn: 'Bilibili Course', icon: Tv },
  { id: 'local', labelZh: '本地课程', labelEn: 'Local Course', icon: FolderOpen },
  { id: 'text', labelZh: '清单 / JSON', labelEn: 'List / JSON', icon: ListChecks },
  { id: 'files', labelZh: '导入资料文件', labelEn: 'Import Files', icon: Layers },
];

const IMPORT_MODES: Array<{
  id: ImportMode;
  labelZh: string;
  labelEn: string;
  hintZh: string;
  hintEn: string;
  icon: LucideIcon;
}> = [
  {
    id: 'append',
    labelZh: '追加到现有计划',
    labelEn: 'Append to Current Plan',
    hintZh: '保留原有任务，只把本次勾选的内容排进每天剩余时间。',
    hintEn: 'Keep existing tasks and schedule only the selected items into each day\'s remaining time.',
    icon: PlusCircle,
  },
  {
    id: 'replace',
    labelZh: '替换生成新计划',
    labelEn: 'Replace with New Plan',
    hintZh: '替换模式会以本次勾选的内容重新生成整份排期，原有计划将被覆盖。',
    hintEn: 'Replace mode rebuilds the entire schedule from the selected items and overwrites the existing plan.',
    icon: RefreshCw,
  },
];

const LOCAL_GUIDE_STEPS: Array<{
  step: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
}> = [
  {
    step: '01',
    titleZh: '选择课程文件夹',
    titleEn: 'Choose a course folder',
    descZh: '支持多级目录，自动按文件夹拆成课程单元',
    descEn: 'Nested folders are supported and split into course units automatically',
  },
  {
    step: '02',
    titleZh: '关联 PDF 讲义',
    titleEn: 'Link PDF handouts',
    descZh: '同名教材 / 练习册会自动挂到对应单元',
    descEn: 'Textbooks and workbooks with matching names are attached to their units',
  },
  {
    step: '03',
    titleZh: '勾选并排入计划',
    titleEn: 'Select and add to plan',
    descZh: '每个视频都带本地播放地址与预计时长',
    descEn: 'Every video comes with a local playback path and estimated duration',
  },
];

/** 每天学习时长约束在 15–480 分钟 */
function clampDailyMinutes(value: number): number {
  const numeric = Number.isFinite(value) ? value : 120;
  return Math.min(480, Math.max(15, Math.round(numeric)));
}

/** 将分钟总数格式化为当前语言时长，例如「1 小时 30 分钟」/ "1 hr 30 min" */
function formatTotalMinutes(totalMin: number, isEn: boolean): string {
  const mins = Math.max(0, Math.round(Number.isFinite(totalMin) ? totalMin : 0));
  if (isEn) {
    if (mins < 60) return `${mins} min`;
    const hours = Math.floor(mins / 60);
    const rest = mins % 60;
    return rest > 0 ? `${hours} hr ${rest} min` : `${hours} hr`;
  }
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const CJK_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

/** 英文模式下屏蔽底层仍为中文的异常文案，避免中文泄漏 */
function localizedErrorMessage(error: unknown, isEn: boolean, fallbackEn: string): string {
  const raw = errorMessageOf(error);
  if (isEn && CJK_PATTERN.test(raw)) return fallbackEn;
  return raw;
}

/** 英文化主进程返回的文件导入摘要（当摘要仍为中文时按结构化字段重建） */
function englishFileSummary(summary: FileImportSummary): string {
  const parts: string[] = [];
  if (summary.importedCount > 0) {
    parts.push(`Imported ${summary.importedCount} item${summary.importedCount === 1 ? '' : 's'}`);
  } else {
    parts.push(summary.kind === 'unknown' ? 'No files were selected' : 'No files were imported');
  }
  if ((summary.addedFolders?.length ?? 0) > 0) {
    parts.push(`Added ${summary.addedFolders!.length} folder${summary.addedFolders!.length === 1 ? '' : 's'}`);
  }
  if ((summary.addedBooks?.length ?? 0) > 0) {
    parts.push(`Linked ${summary.addedBooks!.length} PDF${summary.addedBooks!.length === 1 ? '' : 's'}`);
  }
  if (summary.scheduleUpdated) parts.push('Study plan updated (can be undone)');
  if (summary.catalogUpdated) parts.push('Library refreshed');
  if (summary.mistakeImageDataUrl) parts.push('Screenshot ready — save it to your review book or send it to AI');
  return parts.join(' · ');
}

/** 由 initialPreview 直接生成 B 站草稿（用于首帧即进入预览勾选态，避免闪一下空态） */
function buildInitialBilibiliDraft(preview: BiliCoursePreview | null | undefined): TaskImportDraft | null {
  if (!preview) return null;
  const draft = buildDraftFromBiliPreview(preview);
  return draft.items.length > 0 ? draft : null;
}

/* -------------------------------------------------------------------------- */
/*  小型展示组件（仅本文件内复用）                                              */
/* -------------------------------------------------------------------------- */

const Notice: React.FC<{
  tone: 'danger' | 'success' | 'info';
  children: React.ReactNode;
}> = ({ tone, children }) => {
  const toneClass =
    tone === 'danger'
      ? 'border-[var(--tone-terracotta)]/40 bg-[var(--tone-terracotta)]/10 text-[var(--tone-terracotta)]'
      : tone === 'success'
        ? 'border-[var(--tone-sage)]/40 bg-[var(--tone-sage)]/10 text-[var(--tone-sage)]'
        : 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]';
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-[12px] border px-3.5 py-2.5 text-xs leading-relaxed ${toneClass}`}
    >
      <span className="mt-0.5 shrink-0">
        {tone === 'danger' ? (
          <AlertCircle className="h-4 w-4" />
        ) : tone === 'success' ? (
          <CheckCircle2 className="h-4 w-4" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
};

const DraftSummaryCard: React.FC<{
  badge: string;
  title: string;
  origin?: string;
  detail: string;
}> = ({ badge, title, origin, detail }) => (
  <div className="flex items-start justify-between gap-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span
          className="rounded-full px-2 py-0.5 font-medium"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-primary)' }}
        >
          {badge}
        </span>
        {origin && (
          <span className="max-w-[320px] truncate text-[var(--ink-muted)]" title={origin}>
            {origin}
          </span>
        )}
      </div>
      <h3 className="mt-1.5 text-[14.5px] font-semibold leading-snug text-[var(--ink-primary)] [overflow-wrap:anywhere]">
        {title}
      </h3>
      <p className="mt-1 text-[11.5px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">{detail}</p>
    </div>
    <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[var(--tone-sage)]" />
  </div>
);

/* -------------------------------------------------------------------------- */
/*  共用排期确认区（前三个 Tab 解析出 TaskImportDraft 后共用）                    */
/* -------------------------------------------------------------------------- */

interface DraftConfirmPanelProps {
  draft: TaskImportDraft;
  selected: ReadonlySet<number>;
  startDate: string;
  dailyMinutes: number;
  mode: ImportMode;
  onStartDateChange: (value: string) => void;
  onDailyMinutesChange: (value: number) => void;
  onModeChange: (mode: ImportMode) => void;
  onToggleItem: (index: number) => void;
  onSelectAll: () => void;
  onInvertSelection: () => void;
}

const DraftConfirmPanel: React.FC<DraftConfirmPanelProps> = ({
  draft,
  selected,
  startDate,
  dailyMinutes,
  mode,
  onStartDateChange,
  onDailyMinutesChange,
  onModeChange,
  onToggleItem,
  onSelectAll,
  onInvertSelection,
}) => {
  const { t } = useI18n();
  const selectedCount = useMemo(
    () => draft.items.reduce((count, _item, index) => count + (selected.has(index) ? 1 : 0), 0),
    [draft.items, selected],
  );
  const activeMode = IMPORT_MODES.find((option) => option.id === mode);
  const activeModeHint = activeMode ? t(activeMode.hintZh, activeMode.hintEn) : '';
  const isRawSchedule = useMemo(() => {
    const raw = draft.rawSchedule;
    return !!raw && typeof raw === 'object' && Array.isArray((raw as { days?: unknown }).days);
  }, [draft.rawSchedule]);

  return (
    <section
      aria-label={t('排期确认', 'Schedule Confirmation')}
      className="mt-4 rounded-[18px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4"
    >
      {/* 勾选工具条 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarPlus className="h-4 w-4 text-[var(--accent-primary)]" />
          <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
            {t('排期确认', 'Schedule Confirmation')}
          </h3>
          <span className="tabular-nums rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]">
            {t(
              `已选 ${selectedCount} / ${draft.items.length} 项`,
              `Selected ${selectedCount} / ${draft.items.length}`,
            )}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSelectAll}
            className="soft-pill-inset pressable h-7 cursor-pointer rounded-full px-2.5 text-[11px] hover:text-[var(--ink-primary)]"
          >
            {t('全选', 'Select All')}
          </button>
          <button
            type="button"
            onClick={onInvertSelection}
            className="soft-pill-inset pressable h-7 cursor-pointer rounded-full px-2.5 text-[11px] hover:text-[var(--ink-primary)]"
          >
            {t('反选', 'Invert')}
          </button>
        </div>
      </div>

      {/* 可勾选条目列表 */}
      <div className="mt-3 max-h-[196px] space-y-0.5 overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-1.5">
        {draft.items.map((item, index) => {
          const checked = selected.has(index);
          return (
            <button
              key={`${index}-${item.title}`}
              type="button"
              role="checkbox"
              aria-checked={checked}
              onClick={() => onToggleItem(index)}
              className="pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left hover:bg-[var(--surface-subtle)]"
            >
              <span
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px]"
                style={{
                  backgroundColor: checked ? 'var(--accent-primary)' : 'transparent',
                  boxShadow: checked ? 'none' : 'inset 0 0 0 1.5px var(--border-strong)',
                  color: 'var(--surface-solid)',
                }}
              >
                {checked && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block truncate text-xs ${
                    checked ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {item.title}
                </span>
                {item.subtitle && (
                  <span className="mt-0.5 block truncate text-[10.5px] text-[var(--ink-muted)]">
                    {item.subtitle}
                  </span>
                )}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 tabular-nums text-[11px] text-[var(--ink-muted)]">
                <Clock className="h-3 w-3" />
                {t(`${item.estimatedMin} 分钟`, `${item.estimatedMin} min`)}
              </span>
            </button>
          );
        })}
      </div>

      {/* 开始日期 / 每天时长 / 导入方式 */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="block text-[11.5px] font-medium text-[var(--ink-secondary)]">
            {t('开始日期', 'Start Date')}
          </span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => onStartDateChange(e.target.value)}
            aria-label={t('开始日期', 'Start Date')}
            className="soft-pill-inset h-9 w-full rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none"
          />
        </label>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-medium text-[var(--ink-secondary)]">
              {t('每天学习时长', 'Daily Study Time')}
            </span>
            <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
              {t(`${dailyMinutes} 分钟`, `${dailyMinutes} min`)}
            </span>
          </div>
          <div
            className="flex h-9 items-center gap-2.5 rounded-[10px] px-3"
            style={{ backgroundColor: 'var(--surface-subtle)', boxShadow: 'inset 0 0 0 1px var(--border-subtle)' }}
          >
            <input
              type="range"
              min={15}
              max={480}
              step={15}
              value={dailyMinutes}
              onChange={(e) => onDailyMinutesChange(Number(e.target.value))}
              aria-label={t('每天学习时长（分钟）', 'Daily study time (minutes)')}
              className="h-1.5 w-full cursor-pointer"
              style={{ accentColor: 'var(--accent-primary)' }}
            />
          </div>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <span className="block text-[11.5px] font-medium text-[var(--ink-secondary)]">
            {t('导入方式', 'Import Mode')}
          </span>
          <div
            className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
            role="radiogroup"
            aria-label={t('导入方式', 'Import Mode')}
          >
            {IMPORT_MODES.map((option) => {
              const active = mode === option.id;
              const ModeIcon = option.icon;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onModeChange(option.id)}
                  className="pressable flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] text-xs"
                  style={{
                    backgroundColor: active ? 'var(--surface-solid)' : 'transparent',
                    color: active ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    boxShadow: active
                      ? '0 0 0 1.5px var(--accent-primary)'
                      : 'inset 0 0 0 1px var(--border-subtle)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <ModeIcon className="h-3.5 w-3.5" />
                  <span>{t(option.labelZh, option.labelEn)}</span>
                </button>
              );
            })}
          </div>
          {activeModeHint && (
            <p className="pt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">{activeModeHint}</p>
          )}
          {isRawSchedule && (
            <p className="pt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {t(
                '这是一份完整计划 JSON：将按其中的日期与任务块排入，未勾选的任务块会被剔除；开始日期与每天时长仅在无法识别原始日程时兜底。',
                'This is a full plan JSON: it will be scheduled by its own dates and task blocks, and unchecked blocks are removed. Start date and daily time only serve as fallbacks when the original schedule cannot be recognized.',
              )}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/*  统一导入弹窗                                                                */
/* -------------------------------------------------------------------------- */

export const UnifiedImportModal: React.FC<UnifiedImportModalProps> = ({
  open,
  initialTab,
  initialUrl = '',
  initialPreview = null,
  config,
  catalog,
  onClose,
  onCommitDraft,
  onPickFolders,
  onPickFiles,
}) => {
  const { isEn, t } = useI18n();
  const [activeTab, setActiveTab] = useState<UnifiedImportTabId>(() =>
    initialPreview ? 'bilibili' : initialTab ?? 'bilibili',
  );

  // B 站课程
  const [urlInput, setUrlInput] = useState(() => (initialPreview ? '' : initialUrl));
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // 文本 / 清单 / JSON
  const [textInput, setTextInput] = useState('');
  const [textError, setTextError] = useState<string | null>(null);

  // 前三个 Tab 各自的草稿与勾选状态（互不串台）；initialPreview 在首帧即进入预览勾选态
  const [drafts, setDrafts] = useState<Record<SourceTabId, TaskImportDraft | null>>(() => ({
    ...NO_DRAFT,
    bilibili: buildInitialBilibiliDraft(initialPreview),
  }));
  const [selectedByTab, setSelectedByTab] = useState<Record<SourceTabId, Set<number>>>(() => {
    const initialDraft = buildInitialBilibiliDraft(initialPreview);
    return {
      bilibili: initialDraft
        ? new Set<number>(initialDraft.items.map((_item, index) => index))
        : new Set<number>(),
      local: new Set<number>(),
      text: new Set<number>(),
    };
  });

  // 共用排期设置
  const [startDate, setStartDate] = useState(() => todayIso());
  const [dailyMinutes, setDailyMinutes] = useState(() => clampDailyMinutes(config.dailyMinutes || 120));
  const [mode, setMode] = useState<ImportMode>('append');
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);

  // 本地课程
  const [localCatalog, setLocalCatalog] = useState<CatalogData>(catalog);
  const [localError, setLocalError] = useState<string | null>(null);

  // 资料文件
  const [pickingKind, setPickingKind] = useState<PickingKind>(null);
  const [fileResult, setFileResult] = useState<FileImportSummary | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const resolveSeqRef = useRef(0);
  const wasOpenRef = useRef(false);

  /** 为某个来源 Tab 写入草稿；新草稿默认全选，清空草稿则清空该 Tab 勾选 */
  const setDraftForTab = useCallback((tab: SourceTabId, next: TaskImportDraft | null) => {
    setDrafts((prev) => ({ ...prev, [tab]: next }));
    setSelectedByTab((prev) => ({
      ...prev,
      [tab]: next ? new Set<number>(next.items.map((_item, index) => index)) : new Set<number>(),
    }));
  }, []);

  /** 解析 B 站链接（带请求序号，晚到的旧响应不会覆盖新结果） */
  const resolveBilibiliUrl = useCallback(
    async (raw: string) => {
      const value = (raw ?? '').trim();
      if (!value) return;
      const seq = resolveSeqRef.current + 1;
      resolveSeqRef.current = seq;
      setResolving(true);
      setResolveError(null);
      setCommitError(null);
      try {
        if (!bilibiliTaskImporter.resolve) {
          throw new Error(t('B 站导入器暂不可用', 'The Bilibili importer is unavailable.'));
        }
        const next = await bilibiliTaskImporter.resolve(value);
        if (seq !== resolveSeqRef.current) return;
        if (next.items.length === 0) {
          throw new Error(
            t(
              '没有从该链接解析到可排期的课程分集',
              'No schedulable course episodes were found at this link.',
            ),
          );
        }
        setDraftForTab('bilibili', next);
      } catch (error) {
        if (seq !== resolveSeqRef.current) return;
        setDraftForTab('bilibili', null);
        setResolveError(
          localizedErrorMessage(
            error,
            isEn,
            'Could not resolve this Bilibili link. Please check the URL and try again.',
          ),
        );
      } finally {
        if (seq === resolveSeqRef.current) setResolving(false);
      }
    },
    [isEn, setDraftForTab, t],
  );

  // 打开弹窗（或 initial* 变化）时重置为初始状态；initialPreview 直接进入预览勾选态
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      resolveSeqRef.current += 1;
      return;
    }
    wasOpenRef.current = true;
    resolveSeqRef.current += 1;

    const tab: UnifiedImportTabId = initialPreview ? 'bilibili' : initialTab ?? 'bilibili';
    setActiveTab(tab);
    setUrlInput(initialPreview ? '' : initialUrl ?? '');
    setTextInput('');
    setResolveError(null);
    setTextError(null);
    setLocalError(null);
    setFileResult(null);
    setFileError(null);
    setCommitError(null);
    setPickingKind(null);
    setResolving(false);
    setCommitting(false);
    setDragActive(false);
    setLocalCatalog(catalog);
    setStartDate(todayIso());
    setDailyMinutes(clampDailyMinutes(config.dailyMinutes || 120));
    setMode('append');

    const initialDraft = buildInitialBilibiliDraft(initialPreview);
    setDrafts({
      bilibili: initialDraft,
      local: null,
      text: null,
    });
    setSelectedByTab({
      bilibili: initialDraft ? new Set<number>(initialDraft.items.map((_item, index) => index)) : new Set<number>(),
      local: new Set<number>(),
      text: new Set<number>(),
    });

    if (
      !initialPreview &&
      initialUrl &&
      initialUrl.trim() &&
      (bilibiliTaskImporter.canHandle ? bilibiliTaskImporter.canHandle(initialUrl) : false)
    ) {
      void resolveBilibiliUrl(initialUrl);
    }
    // 仅在打开状态或 initial* 入参变化时重新初始化；catalog / config 的后续刷新不应重置弹窗
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab, initialUrl, initialPreview]);

  // 父级资料库刷新时同步到本地课程 Tab（例如导入 PDF 后关联关系变化）
  useEffect(() => {
    setLocalCatalog(catalog);
  }, [catalog]);

  // 进入「本地课程」Tab 且尚未生成草稿时，自动用当前已扫描资料库生成预览
  useEffect(() => {
    if (!open || activeTab !== 'local') return;
    if (drafts.local) return;
    if (!localCatalog || localCatalog.videos.length === 0) return;
    const next = buildDraftFromCatalog(localCatalog);
    if (next.items.length > 0) setDraftForTab('local', next);
  }, [open, activeTab, drafts.local, localCatalog, setDraftForTab]);

  // Esc 关闭（写入排期过程中不响应）
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!committing) onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, committing, onClose]);

  /* ------------------------------ 派生状态 ------------------------------ */

  const activeSourceTab: SourceTabId | null = activeTab === 'files' ? null : activeTab;
  const activeDraft = activeSourceTab ? drafts[activeSourceTab] : null;
  const activeSelection: ReadonlySet<number> = activeSourceTab
    ? selectedByTab[activeSourceTab]
    : EMPTY_SELECTION;

  const selectedIndices = useMemo(() => {
    if (!activeDraft) return [];
    const indices: number[] = [];
    for (let index = 0; index < activeDraft.items.length; index += 1) {
      if (activeSelection.has(index)) indices.push(index);
    }
    return indices;
  }, [activeDraft, activeSelection]);

  const selectedCount = selectedIndices.length;
  const selectedMinutes = useMemo(() => {
    if (!activeDraft) return 0;
    return selectedIndices.reduce((sum, index) => {
      const value = activeDraft.items[index]?.estimatedMin ?? 0;
      return sum + (Number.isFinite(value) && value > 0 ? value : 0);
    }, 0);
  }, [activeDraft, selectedIndices]);
  const rawDayCount = useMemo(() => {
    const raw = activeDraft?.rawSchedule;
    if (!raw || typeof raw !== 'object') return 0;
    const days = (raw as { days?: unknown }).days;
    return Array.isArray(days) ? days.length : 0;
  }, [activeDraft]);

  // 完整计划 JSON 在当前勾选下实际会写入的天数（未勾选任务块所在且变空的天会被剔除）
  const effectiveRawDayCount = useMemo(() => {
    if (!activeDraft?.rawSchedule || selectedIndices.length === 0) return 0;
    const filtered = filterRawScheduleBySelectedItems(activeDraft.rawSchedule, selectedIndices) as {
      days?: unknown;
    } | null;
    return filtered && Array.isArray(filtered.days) ? filtered.days.length : 0;
  }, [activeDraft, selectedIndices]);

  const estimatedDays =
    selectedCount === 0
      ? 0
      : effectiveRawDayCount > 0
        ? effectiveRawDayCount
        : Math.max(1, Math.ceil(selectedMinutes / Math.max(15, dailyMinutes)));

  const fileSummarySucceeded =
    !!fileResult &&
    (fileResult.importedCount > 0 ||
      fileResult.scheduleUpdated === true ||
      fileResult.catalogUpdated === true ||
      !!fileResult.mistakeImageDataUrl ||
      (fileResult.addedBooks?.length ?? 0) > 0);

  const displayFileMessage =
    fileResult && isEn && CJK_PATTERN.test(fileResult.message)
      ? englishFileSummary(fileResult)
      : fileResult?.message ?? '';

  /* ------------------------------ 事件处理 ------------------------------ */

  const handleTabChange = (tab: UnifiedImportTabId) => {
    setActiveTab(tab);
    setCommitError(null);
    if (tab === 'files') setFileError(null);
  };

  const handleClose = () => {
    if (committing) return;
    onClose();
  };

  const handleClearUrl = () => {
    setUrlInput('');
    setResolveError(null);
    setCommitError(null);
    setDraftForTab('bilibili', null);
  };

  const handleParseText = () => {
    const value = textInput.trim();
    if (!value) return;
    setCommitError(null);
    try {
      const next = buildDraftFromTextPlan(value);
      setTextError(null);
      setDraftForTab('text', next);
    } catch (error) {
      setDraftForTab('text', null);
      setTextError(errorMessageOf(error));
    }
  };

  const handlePickFolders = async () => {
    if (pickingKind) return;
    setPickingKind('folder');
    setLocalError(null);
    setFileError(null);
    setCommitError(null);
    try {
      const nextCatalog = await onPickFolders();
      if (!nextCatalog) return;
      setLocalCatalog(nextCatalog);
      const nextDraft = buildDraftFromCatalog(nextCatalog);
      if (nextDraft.items.length === 0) {
        setDraftForTab('local', null);
        setLocalError(
          t(
            '所选文件夹里没有找到可排期的视频课程。请确认其中包含 .mp4 / .webm / .mkv / .mov 等视频文件，或换一个文件夹再试。',
            'No schedulable video courses were found in the selected folder. Make sure it contains .mp4 / .webm / .mkv / .mov files, or try another folder.',
          ),
        );
      } else {
        setDraftForTab('local', nextDraft);
      }
      setActiveTab('local');
    } catch (error) {
      setLocalError(
        localizedErrorMessage(error, isEn, 'Could not scan this folder. Please try again.'),
      );
    } finally {
      setPickingKind(null);
    }
  };

  const handlePickFiles = async (filterKind: FilePickKind) => {
    if (pickingKind) return;
    setPickingKind(filterKind);
    setFileError(null);
    setCommitError(null);
    try {
      const summary = await onPickFiles(filterKind);
      if (summary) {
        setFileResult(summary);
        setFileError(null);
      }
    } catch (error) {
      setFileError(
        localizedErrorMessage(error, isEn, 'Could not import the selected files. Please try again.'),
      );
    } finally {
      setPickingKind(null);
    }
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    if (pickingKind) return;

    const droppedFiles = Array.from(event.dataTransfer.files ?? []);
    const paths = droppedFiles
      .map((file) => (file as File & { path?: string }).path)
      .filter((path): path is string => typeof path === 'string' && path.trim().length > 0);

    if (paths.length === 0) {
      setFileResult(null);
      setFileError(
        t(
          '未能读取拖入内容的本地路径（文件夹请使用上方「导入本地课程文件夹」卡片选择）。',
          'Could not read local paths for the dropped items (for folders, use the "Import Local Course Folder" card above).',
        ),
      );
      return;
    }
    if (typeof window === 'undefined' || !window.study?.importFiles) {
      setFileResult(null);
      setFileError(
        t(
          '当前环境不支持直接导入拖入的文件，请使用上方快捷卡片。',
          'This environment does not support importing dropped files directly. Please use the cards above.',
        ),
      );
      return;
    }

    setPickingKind('any');
    setFileError(null);
    setFileResult(null);
    try {
      const summary = await window.study.importFiles(paths);
      setFileResult(summary);
      // 拖入的文件由弹窗直接调用主进程导入，需自行广播计划更新事件让宿主刷新
      if (summary.kind === 'plan-file' && summary.scheduleUpdated) {
        studyEventBus.emit('plan:imported', {
          sourceId: 'plan-file',
          itemCount: Math.max(1, summary.importedCount),
        });
      }
    } catch (error) {
      setFileError(
        localizedErrorMessage(error, isEn, 'Could not import the selected files. Please try again.'),
      );
    } finally {
      setPickingKind(null);
    }
  };

  const handleToggleItem = (index: number) => {
    const tab = activeSourceTab;
    if (!tab) return;
    setSelectedByTab((prev) => {
      const next = new Set(prev[tab]);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return { ...prev, [tab]: next };
    });
    setCommitError(null);
  };

  const handleSelectAll = () => {
    const tab = activeSourceTab;
    const current = tab ? drafts[tab] : null;
    if (!tab || !current) return;
    setSelectedByTab((prev) => ({
      ...prev,
      [tab]: new Set<number>(current.items.map((_item, index) => index)),
    }));
    setCommitError(null);
  };

  const handleInvertSelection = () => {
    const tab = activeSourceTab;
    const current = tab ? drafts[tab] : null;
    if (!tab || !current) return;
    setSelectedByTab((prev) => {
      const next = new Set<number>();
      for (let index = 0; index < current.items.length; index += 1) {
        if (!prev[tab].has(index)) next.add(index);
      }
      return { ...prev, [tab]: next };
    });
    setCommitError(null);
  };

  const handleCommit = async () => {
    if (!activeDraft || !activeSourceTab || committing) return;
    const indices = [...selectedIndices];
    if (indices.length === 0) return;
    setCommitting(true);
    setCommitError(null);
    try {
      // 完整计划 JSON：按当前勾选剔除未选中的任务块与变空的天；清单类草稿则原样交给主进程按 selectedIndices 排期
      const draftToCommit: TaskImportDraft =
        activeDraft.rawSchedule !== undefined && activeDraft.rawSchedule !== null
          ? {
              ...activeDraft,
              rawSchedule: filterRawScheduleBySelectedItems(activeDraft.rawSchedule, indices),
            }
          : activeDraft;
      const ok = await onCommitDraft({
        draft: draftToCommit,
        startDate: startDate || todayIso(),
        dailyMinutes: clampDailyMinutes(dailyMinutes),
        mode,
        selectedIndices: indices,
      });
      if (ok) {
        studyEventBus.emit('plan:imported', {
          sourceId: activeDraft.sourceId,
          itemCount: indices.length,
        });
        setCommitting(false);
        onClose();
        return;
      }
      setCommitError(t('未能写入学习计划，请稍后重试。', 'Could not save the study plan. Please try again later.'));
    } catch (error) {
      setCommitError(
        localizedErrorMessage(error, isEn, 'Could not save the study plan. Please try again later.'),
      );
    }
    setCommitting(false);
  };

  if (!open) return null;

  const filesTabContent = (
    <>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {/* 本地课程文件夹 */}
        <button
          type="button"
          onClick={() => void handlePickFolders()}
          disabled={pickingKind !== null}
          className="pressable flex min-h-[156px] cursor-pointer flex-col items-start gap-2 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] hover:bg-[var(--surface-solid)] disabled:cursor-default"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
            {pickingKind === 'folder' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FolderOpen className="h-4 w-4" />
            )}
          </span>
          <span className="text-[13px] font-semibold leading-snug text-[var(--ink-primary)]">
            {t('导入本地课程文件夹', 'Import Local Course Folder')}
          </span>
          <span className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {t(
              '自动扫描视频并拆成课程单元，顺带关联同名 PDF 讲义',
              'Scan videos, split them into course units, and link matching PDF handouts',
            )}
          </span>
          <span className="mt-auto inline-flex items-center gap-1 pt-1 text-[11px] font-medium text-[var(--accent-primary)]">
            <span>
              {pickingKind === 'folder' ? t('正在扫描…', 'Scanning…') : t('选择文件夹', 'Choose Folder')}
            </span>
            <ArrowRight className="h-3 w-3" />
          </span>
        </button>

        {/* PDF 讲义 */}
        <button
          type="button"
          onClick={() => void handlePickFiles('pdf')}
          disabled={pickingKind !== null}
          className="pressable flex min-h-[156px] cursor-pointer flex-col items-start gap-2 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] hover:bg-[var(--surface-solid)] disabled:cursor-default"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
            {pickingKind === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
          </span>
          <span className="text-[13px] font-semibold leading-snug text-[var(--ink-primary)]">
            {t('导入 PDF 讲义', 'Import PDF Handouts')}
          </span>
          <span className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {t(
              '加入教材 / 讲义资料库，在阅读器中双栏精读并关联课程单元',
              'Add to the textbook / handout library, read in a two-pane view, and link to course units',
            )}
          </span>
          <span className="mt-auto inline-flex items-center gap-1 pt-1 text-[11px] font-medium text-[var(--accent-primary)]">
            <span>
              {pickingKind === 'pdf' ? t('正在导入…', 'Importing…') : t('选择 PDF 文件', 'Choose PDF Files')}
            </span>
            <ArrowRight className="h-3 w-3" />
          </span>
        </button>

        {/* 计划文件 */}
        <button
          type="button"
          onClick={() => void handlePickFiles('plan')}
          disabled={pickingKind !== null}
          className="pressable flex min-h-[156px] cursor-pointer flex-col items-start gap-2 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 text-left hover:border-[var(--border-strong)] hover:bg-[var(--surface-solid)] disabled:cursor-default"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
            {pickingKind === 'plan' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileJson className="h-4 w-4" />}
          </span>
          <span className="text-[13px] font-semibold leading-snug text-[var(--ink-primary)]">
            {t('导入计划文件 (.json/.md/.txt)', 'Import Plan Files (.json/.md/.txt)')}
          </span>
          <span className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {t(
              '直接读取 AI 或外部生成的计划 JSON 与 Markdown / 文本清单',
              'Read plan JSON generated by AI or other tools, plus Markdown / plain-text lists',
            )}
          </span>
          <span className="mt-auto inline-flex items-center gap-1 pt-1 text-[11px] font-medium text-[var(--accent-primary)]">
            <span>
              {pickingKind === 'plan' ? t('正在读取…', 'Reading…') : t('选择计划文件', 'Choose Plan Files')}
            </span>
            <ArrowRight className="h-3 w-3" />
          </span>
        </button>
      </div>

      {fileError && <Notice tone="danger">{fileError}</Notice>}

      {fileResult && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-[14px] border px-4 py-3 text-xs leading-relaxed ${
            fileSummarySucceeded
              ? 'border-[var(--tone-sage)]/40 bg-[var(--tone-sage)]/10 text-[var(--tone-sage)]'
              : 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
          }`}
        >
          {fileSummarySucceeded ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-medium">{displayFileMessage}</p>
            {fileResult.addedBooks && fileResult.addedBooks.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {fileResult.addedBooks.map((book) => (
                  <span
                    key={book.id}
                    className="rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-[11px] font-normal text-[var(--ink-secondary)]"
                  >
                    {book.title}
                  </span>
                ))}
              </div>
            )}
            {(fileResult.catalogUpdated || fileResult.scheduleUpdated) && (
              <p className="mt-1 text-[11px] opacity-80">
                {[
                  fileResult.catalogUpdated ? t('资料库已刷新', 'Library refreshed') : '',
                  fileResult.scheduleUpdated ? t('学习计划已更新', 'Study plan updated') : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        </div>
      )}

      <div
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!pickingKind) setDragActive(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          if (!pickingKind) setDragActive(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
        }}
        onDrop={(e) => void handleDrop(e)}
        className="rounded-[16px] border border-dashed px-5 py-5 text-center transition-colors"
        style={{
          borderColor: dragActive ? 'var(--accent-primary)' : 'var(--border-strong)',
          backgroundColor: dragActive ? 'var(--accent-soft)' : 'transparent',
        }}
      >
        <UploadCloud
          className="mx-auto h-5 w-5"
          style={{ color: dragActive ? 'var(--accent-primary)' : 'var(--ink-muted)' }}
        />
        <p className="mt-1.5 text-[12px] font-medium text-[var(--ink-primary)]">
          {dragActive ? t('松开即可导入', 'Drop to import') : t('也可以把文件拖到这里', 'Or drag and drop files here')}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {t(
            '视频文件夹、PDF 讲义、计划文件（.json / .md / .txt）与错题截图（.png / .jpg / .webp）',
            'Video folders, PDF handouts, plan files (.json / .md / .txt), and mistake screenshots (.png / .jpg / .webp)',
          )}
        </p>
        <button
          type="button"
          onClick={() => void handlePickFiles('image')}
          disabled={pickingKind !== null}
          className="pressable mt-2 inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--ink-secondary)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)] disabled:cursor-default"
        >
          {pickingKind === 'image' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <FileText className="h-3 w-3" />
          )}
          <span>
            {pickingKind === 'image'
              ? t('正在读取截图…', 'Reading screenshot…')
              : t('或单独导入一张错题截图', 'or import a single mistake screenshot')}
          </span>
        </button>
      </div>
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-5"
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.36)',
        backdropFilter: 'blur(3px)',
        WebkitBackdropFilter: 'blur(3px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="unified-import-title"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="surface-float flex h-[min(730px,calc(100vh-44px))] w-[min(920px,calc(100vw-44px))] flex-col overflow-hidden rounded-[24px]"
      >
        {/* 头部 */}
        <header className="flex shrink-0 items-start justify-between gap-3 px-6 pb-3 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]">
              <Layers className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="unified-import-title"
                className="text-[15.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]"
              >
                {t('导入学习内容', 'Import Study Content')}
              </h2>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                {t(
                  '链接、文件夹、清单或资料文件，统一解析并一键拆进每日排期',
                  'Links, folders, lists, or files — parsed and split into your daily schedule in one step',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={committing}
            aria-label={t('关闭导入弹窗', 'Close import dialog')}
            className="pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* 四个 Tab */}
        <div className="shrink-0 px-6 pb-3">
          <div
            role="tablist"
            aria-label={t('导入方式', 'Import source')}
            className="soft-pill-inset grid grid-cols-2 gap-1 rounded-[14px] p-1 sm:grid-cols-4"
          >
            {IMPORT_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`unified-import-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`unified-import-panel-${tab.id}`}
                  onClick={() => handleTabChange(tab.id)}
                  className="pressable flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-2 text-xs"
                  style={{
                    backgroundColor: active ? 'var(--surface-solid)' : 'transparent',
                    color: active ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    fontWeight: active ? 600 : 400,
                    boxShadow: active
                      ? '0 1px 2px rgba(15, 23, 42, 0.10), inset 0 0 0 1px var(--border-subtle)'
                      : 'none',
                  }}
                >
                  <Icon
                    className="h-3.5 w-3.5 shrink-0"
                    style={active ? { color: 'var(--accent-primary)' } : undefined}
                  />
                  <span className="truncate">{t(tab.labelZh, tab.labelEn)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 主体（Tab 专属输入区 + 共用排期确认区） */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4">
          <motion.div
            key={activeTab}
            id={`unified-import-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`unified-import-tab-${activeTab}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT_STRONG }}
            className="space-y-3"
          >
            {/* ---------------- Tab 1：B 站课程 ---------------- */}
            {activeTab === 'bilibili' && (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void resolveBilibiliUrl(urlInput);
                  }}
                  className="space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="soft-pill-inset flex h-11 min-w-[240px] flex-1 items-center gap-2.5 rounded-[13px] px-3.5">
                      <Link2 className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                      <input
                        value={urlInput}
                        onChange={(e) => {
                          setUrlInput(e.target.value);
                          if (resolveError) setResolveError(null);
                          if (commitError) setCommitError(null);
                          if (drafts.bilibili) setDraftForTab('bilibili', null);
                        }}
                        placeholder={t(
                          '粘贴 B 站课程链接、BV 号或 b23.tv 短链',
                          'Paste a Bilibili course URL, BV ID, or b23.tv short link',
                        )}
                        aria-label={t(
                          'B 站课程链接、BV 号或 b23.tv 短链',
                          'Bilibili course URL, BV ID, or b23.tv short link',
                        )}
                        spellCheck={false}
                        autoComplete="off"
                        className="w-full min-w-0 bg-transparent font-mono text-xs text-[var(--ink-primary)] outline-none placeholder:font-sans placeholder:text-[var(--ink-muted)]"
                      />
                      {urlInput && (
                        <button
                          type="button"
                          onClick={handleClearUrl}
                          aria-label={t('清空链接', 'Clear link')}
                          className="pressable flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={resolving || !urlInput.trim()}
                      className="cta-pill pressable h-11 shrink-0 cursor-pointer px-5 text-xs disabled:cursor-not-allowed"
                    >
                      {resolving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {resolving
                          ? t('正在识别…', 'Resolving…')
                          : activeDraft
                            ? t('重新识别', 'Resolve Again')
                            : t('识别课程目录', 'Resolve Course')}
                      </span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                    <span>{t('支持', 'Supports')}</span>
                    {[
                      t('bilibili.com 视频 / 多 P', 'bilibili.com videos / multi-part'),
                      t('UP 主合集', 'Creator collections'),
                      t('b23.tv 短链', 'b23.tv short links'),
                      t('BV 号', 'BV IDs'),
                    ].map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-secondary)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </form>

                {resolving && !activeDraft && (
                  <div className="flex items-center justify-center gap-2 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-5 py-9 text-xs text-[var(--ink-muted)]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {t(
                        '正在抓取课程目录与每集时长，多 P / 合集可能需要几秒钟…',
                        'Fetching the course outline and episode durations — multi-part or collection links may take a few seconds…',
                      )}
                    </span>
                  </div>
                )}

                {resolveError && <Notice tone="danger">{resolveError}</Notice>}

                {!activeDraft && !resolving && !resolveError && (
                  <div
                    className="space-y-2 rounded-[16px] border border-dashed px-5 py-8 text-center"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--surface-subtle)' }}
                  >
                    <Tv className="mx-auto h-7 w-7 text-[var(--ink-muted)]" />
                    <p className="text-[13px] font-medium text-[var(--ink-primary)]">
                      {t(
                        '把 B 站好课变成每天可打卡的学习计划',
                        'Turn great Bilibili courses into a daily check-in study plan',
                      )}
                    </p>
                    <p className="mx-auto max-w-md text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                      {t(
                        '支持单视频、多 P 分集、UP 主合集与 b23.tv 短链。识别后可逐集勾选，每条任务都会直接绑定对应分 P 的直达链接。',
                        'Supports single videos, multi-part episodes, creator collections, and b23.tv short links. After resolving, pick episodes one by one — each task links directly to its part.',
                      )}
                    </p>
                  </div>
                )}

                {activeDraft && (
                  <>
                    <DraftSummaryCard
                      badge={t('多 P / 合集', 'Multi-part / Collection')}
                      title={activeDraft.courseTitle}
                      origin={activeDraft.ownerOrOrigin}
                      detail={t(
                        `共识别 ${activeDraft.items.length} 集 · 原片总时长约 ${formatTotalMinutes(
                          activeDraft.totalMinutes,
                          false,
                        )} · 请在下方勾选要排期的分集`,
                        `Found ${activeDraft.items.length} episodes · Total runtime about ${formatTotalMinutes(
                          activeDraft.totalMinutes,
                          true,
                        )} · Select the episodes to schedule below`,
                      )}
                    />
                    {resolving && (
                      <p className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {t('正在重新识别链接…', 'Re-resolving the link…')}
                      </p>
                    )}
                  </>
                )}
              </>
            )}

            {/* ---------------- Tab 2：本地课程 ---------------- */}
            {activeTab === 'local' && (
              <>
                <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--surface-solid)] text-[var(--ink-secondary)]">
                        <FolderOpen className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
                          {t('本地视频课程文件夹', 'Local Video Course Folders')}
                        </h3>
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                          {localCatalog.videos.length > 0
                            ? t(
                                `当前资料库已扫描 ${localCatalog.units.length} 个单元 · ${localCatalog.videos.length} 个视频${
                                  localCatalog.stats?.excludedVideoCount
                                    ? `（另有 ${localCatalog.stats.excludedVideoCount} 个已排除）`
                                    : ''
                                }。${
                                  localCatalog.books.length > 0
                                    ? `已关联 ${localCatalog.books.length} 份 PDF 讲义。`
                                    : ''
                                }`,
                                `Library scan: ${localCatalog.units.length} units · ${localCatalog.videos.length} videos${
                                  localCatalog.stats?.excludedVideoCount
                                    ? ` (${localCatalog.stats.excludedVideoCount} more excluded)`
                                    : ''
                                }.${localCatalog.books.length > 0 ? ` ${localCatalog.books.length} PDF handouts linked.` : ''}`,
                              )
                            : t(
                                '还没有本地视频课程。选择一个视频文件夹后会自动扫描，并按目录拆成课程单元。',
                                'No local video courses yet. Choose a video folder to scan it automatically and split it into course units by folder.',
                              )}
                        </p>
                        {localCatalog.roots.length > 0 && (
                          <p
                            className="mt-1.5 truncate font-mono text-[10.5px] text-[var(--ink-muted)]"
                            title={localCatalog.roots.join('\n')}
                          >
                            {localCatalog.roots.join('  ·  ')}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePickFolders()}
                      disabled={pickingKind !== null}
                      className="cta-pill pressable h-9 shrink-0 cursor-pointer px-4 text-xs disabled:cursor-not-allowed"
                    >
                      {pickingKind === 'folder' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {pickingKind === 'folder'
                          ? t('正在扫描…', 'Scanning…')
                          : localCatalog.videos.length > 0
                            ? t('选择文件夹重新扫描', 'Choose Folder to Rescan')
                            : t('选择课程文件夹', 'Choose Course Folder')}
                      </span>
                    </button>
                  </div>
                </div>

                {localError && <Notice tone="danger">{localError}</Notice>}

                {!activeDraft && !localError && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {LOCAL_GUIDE_STEPS.map((step) => (
                      <div
                        key={step.step}
                        className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-3"
                      >
                        <span className="font-mono text-[10.5px] font-semibold text-[var(--accent-primary)]">
                          {step.step}
                        </span>
                        <p className="mt-1 text-xs font-semibold text-[var(--ink-primary)]">
                          {t(step.titleZh, step.titleEn)}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          {t(step.descZh, step.descEn)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {activeDraft && (
                  <DraftSummaryCard
                    badge={t('视频文件夹', 'Video Folder')}
                    title={activeDraft.courseTitle}
                    origin={activeDraft.ownerOrOrigin}
                    detail={t(
                      `共 ${activeDraft.items.length} 个视频 · 预计学习 ${formatTotalMinutes(
                        activeDraft.totalMinutes,
                        false,
                      )} · 请在下方勾选要排期的视频`,
                      `${activeDraft.items.length} videos · Estimated ${formatTotalMinutes(
                        activeDraft.totalMinutes,
                        true,
                      )} · Select the videos to schedule below`,
                    )}
                  />
                )}
              </>
            )}

            {/* ---------------- Tab 3：清单 / JSON ---------------- */}
            {activeTab === 'text' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="unified-import-text"
                      className="text-[12px] font-medium text-[var(--ink-secondary)]"
                    >
                      {t('粘贴大纲清单或学习计划 JSON', 'Paste an outline list or study plan JSON')}
                    </label>
                    <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
                      {t('Ctrl / ⌘ + Enter 快速解析', 'Ctrl / ⌘ + Enter to parse')}
                    </span>
                  </div>
                  <textarea
                    id="unified-import-text"
                    value={textInput}
                    onChange={(e) => {
                      setTextInput(e.target.value);
                      if (textError) setTextError(null);
                      if (commitError) setCommitError(null);
                      if (drafts.text) setDraftForTab('text', null);
                    }}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleParseText();
                      }
                    }}
                    rows={7}
                    spellCheck={false}
                    placeholder={t(
                      '每行写一个学习任务，例如：\n- 第1讲 极限与连续 45分钟\n1. 听力精听 30min\n2. 阅读理解 2 篇\n\n也可以粘贴 AI 生成的 ```study-plan-json 代码块或完整计划 JSON。',
                      'One study task per line, for example:\n- Lecture 1: Limits & Continuity 45min\n1. Intensive listening 30min\n2. Two reading comprehension passages\n\nYou can also paste an AI-generated ```study-plan-json block or a full plan JSON.',
                    )}
                    className="soft-pill-inset w-full resize-none rounded-[14px] px-4 py-3 text-xs leading-relaxed text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {t(
                        '未标注时长默认按 35 分钟计算，支持「45分钟」「30min」「1.5h」「1小时30分」等写法；Markdown 标题会作为分组备注。',
                        'Tasks without a duration default to 35 minutes. Accepted formats include "45min", "1.5h", "45m", and "1h 30m"; Markdown headings become group notes.',
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={handleParseText}
                      disabled={!textInput.trim()}
                      className="cta-pill pressable h-9 shrink-0 cursor-pointer px-4 text-xs disabled:cursor-not-allowed"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {activeDraft ? t('重新解析', 'Parse Again') : t('解析为排期草稿', 'Parse into Draft')}
                      </span>
                    </button>
                  </div>
                </div>

                {textError && <Notice tone="danger">{textError}</Notice>}

                {activeDraft && (
                  <DraftSummaryCard
                    badge={t('Markdown / AI', 'Markdown / AI')}
                    title={activeDraft.courseTitle}
                    origin={activeDraft.ownerOrOrigin}
                    detail={
                      rawDayCount > 0
                        ? t(
                            `共 ${activeDraft.items.length} 条任务 · 计划 JSON 含 ${rawDayCount} 天日程 · 约 ${formatTotalMinutes(
                              activeDraft.totalMinutes,
                              false,
                            )}`,
                            `${activeDraft.items.length} tasks · Plan JSON includes ${rawDayCount} days · About ${formatTotalMinutes(
                              activeDraft.totalMinutes,
                              true,
                            )}`,
                          )
                        : t(
                            `共 ${activeDraft.items.length} 条任务 · 约 ${formatTotalMinutes(
                              activeDraft.totalMinutes,
                              false,
                            )} · 未写时长的条目默认 35 分钟`,
                            `${activeDraft.items.length} tasks · About ${formatTotalMinutes(
                              activeDraft.totalMinutes,
                              true,
                            )} · Items without a duration default to 35 minutes`,
                          )
                    }
                  />
                )}
              </>
            )}

            {/* ---------------- Tab 4：导入资料文件 ---------------- */}
            {activeTab === 'files' && filesTabContent}
          </motion.div>

          {/* 共用排期确认区（前三个 Tab 解析出草稿后出现） */}
          {activeTab !== 'files' && activeDraft && (
            <DraftConfirmPanel
              draft={activeDraft}
              selected={activeSelection}
              startDate={startDate}
              dailyMinutes={dailyMinutes}
              mode={mode}
              onStartDateChange={(value) => {
                setStartDate(value);
                setCommitError(null);
              }}
              onDailyMinutesChange={(value) => {
                setDailyMinutes(clampDailyMinutes(value));
                setCommitError(null);
              }}
              onModeChange={(nextMode) => {
                setMode(nextMode);
                setCommitError(null);
              }}
              onToggleItem={handleToggleItem}
              onSelectAll={handleSelectAll}
              onInvertSelection={handleInvertSelection}
            />
          )}
        </div>

        {/* 底部操作栏 */}
        <footer
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-6 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
            {activeDraft ? (
              selectedCount > 0 ? (
                effectiveRawDayCount > 0 ? (
                  <span className="tabular-nums text-[var(--ink-secondary)]">
                    {isEn ? (
                      <>
                        Selected{' '}
                        <b className="font-semibold text-[var(--ink-primary)]">{selectedCount}</b> /{' '}
                        {activeDraft.items.length} · About {formatTotalMinutes(selectedMinutes, true)} total ·
                        Will write{' '}
                        <b className="font-semibold text-[var(--ink-primary)]">{effectiveRawDayCount}</b> days
                        from the JSON schedule
                      </>
                    ) : (
                      <>
                        已选 <b className="font-semibold text-[var(--ink-primary)]">{selectedCount}</b> /{' '}
                        {activeDraft.items.length} 项 · 合计约 {formatTotalMinutes(selectedMinutes, false)} ·
                        将按 JSON 日程写入{' '}
                        <b className="font-semibold text-[var(--ink-primary)]">{effectiveRawDayCount}</b> 天
                      </>
                    )}
                  </span>
                ) : (
                  <span className="tabular-nums text-[var(--ink-secondary)]">
                    {isEn ? (
                      <>
                        Selected{' '}
                        <b className="font-semibold text-[var(--ink-primary)]">{selectedCount}</b> /{' '}
                        {activeDraft.items.length} · About {formatTotalMinutes(selectedMinutes, true)} total ·
                        Estimated{' '}
                        <b className="font-semibold text-[var(--ink-primary)]">{estimatedDays}</b> days at{' '}
                        {dailyMinutes} min/day
                      </>
                    ) : (
                      <>
                        已选 <b className="font-semibold text-[var(--ink-primary)]">{selectedCount}</b> /{' '}
                        {activeDraft.items.length} 项 · 合计约 {formatTotalMinutes(selectedMinutes, false)} ·
                        按每天 {dailyMinutes} 分钟预计{' '}
                        <b className="font-semibold text-[var(--ink-primary)]">{estimatedDays}</b> 天
                      </>
                    )}
                  </span>
                )
              ) : (
                t('请至少勾选 1 个条目后再写入计划', 'Select at least one item to add to your plan')
              )
            ) : activeTab === 'files' ? (
              t(
                '选择文件后会自动加入资料库或更新计划，并在这里显示结果',
                'Selected files are added to the library or applied to the plan automatically, and results appear here',
              )
            ) : (
              t(
                '解析出学习内容后，在这里统一确认排期并一键写入',
                'Once content is parsed, confirm the schedule here and apply it in one click',
              )
            )}
            {commitError && (
              <span role="alert" className="mt-0.5 block text-[var(--tone-terracotta)]">
                {commitError}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={committing}
              className="soft-pill-inset pressable h-9 cursor-pointer rounded-full px-4 text-xs disabled:cursor-default"
            >
              {t('取消', 'Cancel')}
            </button>
            {activeTab !== 'files' && (
              <button
                type="button"
                onClick={() => void handleCommit()}
                disabled={!activeDraft || selectedCount === 0 || committing}
                className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-5 text-xs disabled:cursor-not-allowed"
              >
                {committing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CalendarPlus className="h-3.5 w-3.5" />
                )}
                <span>
                  {committing
                    ? t('正在写入排期…', 'Saving schedule…')
                    : mode === 'append'
                      ? t('加入学习计划', 'Add to Study Plan')
                      : t('替换并生成新计划', 'Replace & Create New Plan')}
                </span>
              </button>
            )}
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
};
