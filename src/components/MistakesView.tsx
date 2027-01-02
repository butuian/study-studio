/**
 * ============================================================================
 * [PART P13e · FSRS Spaced Repetition & Mistake Review Deck]  MistakesView.tsx
 * ----------------------------------------------------------------------------
 * 职责：融合 FSRS 动态间隔重复、沉浸式主动回忆刷卡、Toggle 笔记闪卡双向联动
 *       与全向溯源跳转（原笔记块 / PDF 精准页码 / 视频秒数）的复盘中枢。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  FileText,
  Layers,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  FsrsRating,
  MistakeItem,
  MistakeJumpSignal,
  MistakeSource,
  MistakesFilterTab,
  ReviewCardKind,
  StageId,
  StudySceneId,
} from '../types/studio';
import type { NewMistakeInput } from '../hooks/useStudioData';
import {
  formatDateShort,
  formatTimecode,
  getStageMeta,
  mistakeImageUrl,
  todayIso,
} from '../lib/format';
import {
  applyFsrsReviewToMistake,
  computeCardRetentionPercent,
  formatFsrsInterval,
  getFsrsRatingMeta,
  isMistakeDue,
  previewFsrsIntervals,
} from '../lib/fsrs';
import { getSceneMeta } from '../lib/scenes';
import { POPOVER_ENTER, VIEW_SWAP_TRANSITION } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { InfoHint } from './common/InfoHint';
import { RichContent } from './common/RichContent';
import { CompanionSidebar } from './common/CompanionSidebar';
import { FsrsReviewModal } from './mistakes/FsrsReviewModal';

export interface MistakesViewProps {
  mediaOrigin: string;
  mistakes: MistakeItem[];
  filterTab: MistakesFilterTab;
  onSelectFilterTab?: (tab: MistakesFilterTab) => void;
  scene?: StudySceneId;
  fsrsTargetRetention?: number;
  onAddMistake: (item: NewMistakeInput) => void;
  onUpdateMistake: (id: string, patch: Partial<MistakeItem>) => void;
  onDeleteMistake: (id: string) => void;
  onDeleteMistakesBatch?: (ids: string[]) => void;
  onAskAi: (text: string) => void;
  onJumpToNote?: (pageId: string, blockId?: string) => void;
  onJumpToPdf?: (bookId: string, page?: number) => void;
  onJumpToVideo?: (target: { videoId?: string; webUrl?: string; seekSec?: number }) => void;
  onWikiLinkClick?: (title: string) => void;
  focusMistakeSignal?: MistakeJumpSignal | null;
}

const SOURCES: MistakeSource[] = ['课后练习', '专题刷题', '真题/模拟', '讲义例题', '其他'];

const SOURCE_LABELS_EN: Record<MistakeSource, string> = {
  '课后练习': 'Post-Class Practice',
  '专题刷题': 'Topic Drills',
  '真题/模拟': 'Past Exams / Mocks',
  '讲义例题': 'Lecture Examples',
  '其他': 'Other',
};

function sourceLabel(source: MistakeSource, isEn: boolean): string {
  return isEn ? SOURCE_LABELS_EN[source] ?? source : source;
}

export function MistakesView({
  mediaOrigin,
  mistakes,
  filterTab,
  onSelectFilterTab,
  scene = 'general',
  fsrsTargetRetention = 0.9,
  onAddMistake,
  onUpdateMistake,
  onDeleteMistake,
  onDeleteMistakesBatch,
  onAskAi,
  onJumpToNote,
  onJumpToPdf,
  onJumpToVideo,
  onWikiLinkClick,
  focusMistakeSignal,
}: MistakesViewProps) {
  const { isEn, lang, t } = useI18n();
  const sceneMeta = getSceneMeta(scene, lang);
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [originFilter, setOriginFilter] = useState<'all' | 'note' | 'video' | 'pdf' | 'manual'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const lastJumpNonceRef = useRef<number | null>(null);

  const [cardKind, setCardKind] = useState<ReviewCardKind>('flashcard');
  const [title, setTitle] = useState('');
  const [answer, setAnswer] = useState('');
  const [category, setCategory] = useState('综合');
  const [stage, setStage] = useState<StageId>('foundation');
  const [source, setSource] = useState<MistakeSource>('课后练习');
  const [tagsText, setTagsText] = useState('');
  const [note, setNote] = useState('');

  const today = todayIso();
  const ratingMeta = useMemo(() => getFsrsRatingMeta(lang), [lang]);

  const displayCategory = (value: string): string =>
    isEn && value === '综合' ? 'General' : value;

  const dueCards = useMemo(
    () => mistakes.filter((m) => isMistakeDue(m, today)),
    [mistakes, today],
  );

  const stats = useMemo(() => {
    const mastered = mistakes.filter((m) => m.mastered).length;
    const retentions = mistakes
      .map((m) => computeCardRetentionPercent(m, today))
      .filter((v): v is number => v !== null);
    const avgRetention =
      retentions.length > 0
        ? Math.round(retentions.reduce((a, b) => a + b, 0) / retentions.length)
        : null;
    return { total: mistakes.length, due: dueCards.length, mastered, avgRetention };
  }, [dueCards.length, mistakes, today]);

  // 响应从笔记 Toggle 块 / 反链 / Ctrl+K 跳转定位到某张卡（或直接开始今日刷卡）
  useEffect(() => {
    if (!focusMistakeSignal) return;
    if (lastJumpNonceRef.current === focusMistakeSignal.nonce) return;
    lastJumpNonceRef.current = focusMistakeSignal.nonce;

    if (focusMistakeSignal.startSession) {
      if (dueCards.length > 0 || mistakes.length > 0) {
        setReviewOpen(true);
      }
      return;
    }

    const exists = mistakes.some((m) => m.id === focusMistakeSignal.mistakeId);
    if (!exists) {
      toast(t('关联的复盘卡已不存在', 'Linked review card no longer exists'));
      return;
    }

    setHighlightedId(focusMistakeSignal.mistakeId);
    setRevealedIds((prev) => ({ ...prev, [focusMistakeSignal.mistakeId]: true }));
    window.setTimeout(() => {
      cardRefs.current
        .get(focusMistakeSignal.mistakeId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    window.setTimeout(() => {
      setHighlightedId((cur) => (cur === focusMistakeSignal.mistakeId ? null : cur));
    }, 1800);
  }, [dueCards.length, focusMistakeSignal, mistakes, t]);

  const sidebarCategories = useMemo(() => {
    const map = new Map<string, { name: string; total: number; due: number }>();
    for (const m of mistakes) {
      const name = m.category || '综合';
      const entry = map.get(name) ?? { name, total: 0, due: 0 };
      entry.total += 1;
      if (isMistakeDue(m, today)) entry.due += 1;
      map.set(name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [mistakes, today]);

  const sidebarTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of mistakes) {
      for (const tag of m.tags) {
        const clean = tag.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20);
  }, [mistakes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mistakes.filter((m) => {
      if (filterTab === 'due' && !isMistakeDue(m, today)) return false;
      if (filterTab === 'unmastered' && m.mastered) return false;
      if (filterTab === 'mastered' && !m.mastered) return false;
      if (selectedCategory !== 'all' && (m.category || '综合') !== selectedCategory) return false;
      if (selectedTag && !m.tags.includes(selectedTag)) return false;
      if (originFilter === 'note' && !m.sourceNotePageId) return false;
      if (originFilter === 'video' && !m.sourceVideoId && !m.imageFile) return false;
      if (originFilter === 'pdf' && !m.sourceBookId) return false;
      if (
        originFilter === 'manual' &&
        (m.sourceNotePageId || m.sourceVideoId || m.sourceBookId || m.imageFile)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.answer ?? '').toLowerCase().includes(q) ||
        m.note.toLowerCase().includes(q) ||
        m.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [mistakes, filterTab, selectedCategory, selectedTag, originFilter, query, today]);

  const handleRateMistake = (item: MistakeItem, rating: FsrsRating) => {
    const { patch, outcome } = applyFsrsReviewToMistake(item, rating, today, fsrsTargetRetention);
    onUpdateMistake(item.id, patch);
    if (!reviewOpen) {
      const intervalText = formatFsrsInterval(outcome.intervalDays, lang);
      toast.success(
        t(
          `已按 FSRS 排期：${intervalText}后复盘（${formatDateShort(outcome.nextReviewDate, lang)}）`,
          `Scheduled by FSRS: review in ${intervalText} (${formatDateShort(outcome.nextReviewDate, lang)})`,
        ),
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const trimmedCategory = category.trim();
    const resolvedCategory =
      !trimmedCategory || trimmedCategory === '综合'
        ? isEn
          ? 'General'
          : '综合'
        : trimmedCategory;
    onAddMistake({
      title: title.trim(),
      answer: answer.trim() || undefined,
      cardKind,
      stage,
      category: resolvedCategory,
      unitLabel: '',
      source,
      tags: tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      note: note.trim(),
    });
    setTitle('');
    setAnswer('');
    setTagsText('');
    setNote('');
    setCreateOpen(false);
  };

  const reviewQueue = dueCards.length > 0 ? dueCards : filtered.filter((m) => !m.mastered);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <CompanionSidebar
        storageKey="study-studio:mistakes-sidebar"
        title={t('复盘导航', 'Deck Explorer')}
        defaultWidth={228}
        headerActions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="pressable flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('新建闪卡 / 错题', 'New Card')}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        }
      >
        <div className="space-y-4">
          {/* Quick Review CTA */}
          {reviewQueue.length > 0 && (
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              className="cta-pill pressable flex w-full cursor-pointer items-center justify-center gap-1.5 py-2 text-[11.5px] font-medium"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>
                {dueCards.length > 0
                  ? t(`刷今日到期 (${dueCards.length})`, `Review Due (${dueCards.length})`)
                  : t(`自由刷卡 (${reviewQueue.length})`, `Practice (${reviewQueue.length})`)}
              </span>
            </button>
          )}

          {/* Status Filters */}
          {onSelectFilterTab && (
            <div className="space-y-0.5">
              <p className="px-2 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                {t('复盘状态', 'Status')}
              </p>
              {(
                [
                  { id: 'all', label: t('全部卡片', 'All Cards'), count: stats.total },
                  { id: 'due', label: t('今日到期', 'Due Today'), count: stats.due },
                  { id: 'unmastered', label: t('待巩固', 'Learning'), count: stats.total - stats.mastered },
                  { id: 'mastered', label: t('已掌握', 'Mastered'), count: stats.mastered },
                ] as const
              ).map((item) => {
                const active = filterTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectFilterTab(item.id)}
                    className={`pressable flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[12px] transition-colors ${
                      active
                        ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--ink-muted)]">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Subjects / Categories */}
          <div className="space-y-0.5">
            <div className="flex items-center justify-between px-2 pb-0.5">
              <span className="text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                {t('学科分类', 'Subjects')}
              </span>
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="cursor-pointer text-[10.5px] text-[var(--accent-primary)] hover:underline"
                >
                  {t('全部', 'All')}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`pressable flex w-full cursor-pointer items-center justify-between rounded-[8px] px-2.5 py-1.5 text-[12px] ${
                selectedCategory === 'all'
                  ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--sidebar-hover)]'
              }`}
            >
              <span>{t('全部学科', 'All Subjects')}</span>
              <span className="tabular-nums text-[10.5px] text-[var(--ink-muted)]">{stats.total}</span>
            </button>
            {sidebarCategories.map((cat) => {
              const active = selectedCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setSelectedCategory(active ? 'all' : cat.name)}
                  className={`pressable flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[12px] ${
                    active
                      ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-primary)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span className="truncate">{displayCategory(cat.name)}</span>
                  <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--ink-muted)]">
                    {cat.due > 0 ? `${cat.due}/${cat.total}` : cat.total}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Card Origins */}
          <div className="space-y-0.5">
            <p className="px-2 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
              {t('卡片来源', 'Origin')}
            </p>
            {(
              [
                { id: 'all', label: t('全部来源', 'All Origins') },
                { id: 'note', label: t('笔记回忆卡', 'Note Toggles') },
                { id: 'video', label: t('视频 / 截屏', 'Video & Snips') },
                { id: 'pdf', label: t('PDF 资料', 'PDF Materials') },
                { id: 'manual', label: t('手动录入', 'Manual Cards') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOriginFilter(opt.id)}
                className={`pressable flex w-full cursor-pointer items-center rounded-[8px] px-2.5 py-1.5 text-[12px] ${
                  originFilter === opt.id
                    ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
              </button>
            ))}
          </div>

          {/* Tags */}
          {sidebarTags.length > 0 && (
            <div className="space-y-1.5 px-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                  {t('标签', 'Tags')}
                </span>
                {selectedTag && (
                  <button
                    type="button"
                    onClick={() => setSelectedTag(null)}
                    className="cursor-pointer text-[10.5px] text-[var(--accent-primary)] hover:underline"
                  >
                    {t('清除', 'Clear')}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {sidebarTags.map(([tag, cnt]) => {
                  const active = selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedTag(active ? null : tag)}
                      className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-primary)]'
                          : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      #{tag} <span className="opacity-60">{cnt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </CompanionSidebar>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={VIEW_SWAP_TRANSITION}
          className="mx-auto w-full max-w-[1120px] space-y-6 px-7 py-7 pb-14"
        >
      {/* Header + FSRS Stats + Start Review CTA */}
      <section className="glass-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                {sceneMeta.reviewPageTitle}
              </h1>
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--accent-primary)]">
                FSRS
              </span>
              <InfoHint
                title={t('FSRS 动态间隔复盘说明', 'About FSRS Spaced Repetition')}
                text={t(
                  '采用 FSRS-4.5 记忆稳定性算法，根据你每次主动回忆的四档评分动态计算下次最佳复习时间，比固定 3/7/14 天更省力。',
                  'Uses the FSRS-4.5 memory model to schedule reviews dynamically from your 4-level recall ratings.',
                )}
                tips={[
                  t('笔记里的折叠块（Toggle）同步后会自动出现在这里，修改笔记内容时卡片自动保持同步', 'Synced Toggle blocks from Notes appear here and stay updated automatically'),
                  t('刷卡模式支持键盘 Space 翻面、1–4 打分、Esc 退出', 'Review mode shortcuts: Space to reveal, 1–4 to rate, Esc to exit'),
                ]}
              />
            </div>
            <p className="mt-1.5 text-[13px] tabular-nums text-[var(--ink-secondary)]">
              {t(`共 ${stats.total} 张 · 今日待复习`, `${stats.total} total · Due Today`)}{' '}
              <strong style={{ color: stats.due > 0 ? 'var(--m3-danger)' : 'var(--ink-primary)' }}>
                {stats.due}
              </strong>{' '}
              {t('· 已掌握', '· Mastered')}{' '}
              <strong style={{ color: 'var(--tone-sage)' }}>{stats.mastered}</strong>
              {stats.avgRetention !== null && (
                <>
                  {' '}
                  · {t('平均保持率', 'Avg Retention')}{' '}
                  <strong className="text-[var(--ink-primary)]">{stats.avgRetention}%</strong>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="soft-pill-inset flex h-9 min-w-[210px] items-center gap-2 rounded-full px-3.5">
              <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('搜索问题、答案或标签…', 'Search prompts, answers, or tags…')}
                className="w-full bg-transparent text-xs text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
              />
            </div>

            {reviewQueue.length > 0 && (
              <button
                type="button"
                onClick={() => setReviewOpen(true)}
                className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs font-medium"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>
                  {dueCards.length > 0
                    ? t(`开始今日刷卡（${dueCards.length}）`, `Start Review (${dueCards.length})`)
                    : t(`自由刷卡（${reviewQueue.length}）`, `Practice Deck (${reviewQueue.length})`)}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="soft-pill-raised pressable inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--ink-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('新建闪卡 / 错题', 'New Card')}</span>
            </button>

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setBatchMode((v) => !v);
                  setSelectedIds(new Set());
                  setConfirmBatchDelete(false);
                }}
                className={`pressable inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                  batchMode
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{batchMode ? t('完成管理', 'Done') : t('批量管理', 'Batch')}</span>
              </button>
            )}
          </div>
        </div>

        {batchMode && filtered.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)]/50 px-3.5 py-2 text-[12px]">
            <div className="flex items-center gap-2.5">
              <span className="font-medium text-[var(--ink-primary)] tabular-nums">
                {t(`已选 ${selectedIds.size} / ${filtered.length} 张`, `${selectedIds.size} / ${filtered.length} selected`)}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.size === filtered.length) setSelectedIds(new Set());
                  else setSelectedIds(new Set(filtered.map((m) => m.id)));
                }}
                className="cursor-pointer rounded-full bg-[var(--surface-solid)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-primary)]"
              >
                {selectedIds.size === filtered.length ? t('取消全选', 'Deselect all') : t('全选当前', 'Select all')}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => {
                  for (const id of selectedIds) {
                    onUpdateMistake(id, { mastered: true });
                  }
                  toast.success(t(`已批量标为掌握（${selectedIds.size} 张）`, `Marked ${selectedIds.size} mastered`));
                  setSelectedIds(new Set());
                }}
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-solid)] px-3 text-[11.5px] font-medium text-[var(--ink-primary)] disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5 text-[var(--tone-sage)]" />
                <span>{t('标为已掌握', 'Mark Mastered')}</span>
              </button>
              {confirmBatchDelete ? (
                <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--m3-danger-soft)] px-3 text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      const ids = [...selectedIds];
                      if (onDeleteMistakesBatch) onDeleteMistakesBatch(ids);
                      else ids.forEach((id) => onDeleteMistake(id));
                      toast.success(t(`已批量删除 ${ids.length} 张卡片`, `Deleted ${ids.length} cards`));
                      setSelectedIds(new Set());
                      setConfirmBatchDelete(false);
                    }}
                    className="cursor-pointer font-semibold text-[var(--m3-danger)] hover:underline"
                  >
                    {t(`确认删除 ${selectedIds.size} 张`, `Confirm delete (${selectedIds.size})`)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBatchDelete(false)}
                    className="cursor-pointer text-[var(--ink-secondary)]"
                  >
                    {t('取消', 'Cancel')}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmBatchDelete(true)}
                  className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--m3-danger-soft)] px-3 text-[11.5px] font-semibold text-[var(--m3-danger)] disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('批量删除', 'Delete')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {filtered.length === 0 ? (
        <section className="glass-panel flex flex-col items-center p-10 text-center">
          <p className="text-[15px] font-semibold text-[var(--ink-primary)]">
            {t('暂无符合条件的复盘卡片', 'No matching review cards')}
          </p>
          <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[var(--ink-muted)]">
            {t(
              '在笔记里点 Toggle 折叠卡的「+ 闪卡」、在 AI 侧栏点「存闪卡」或在 PDF 框选截题，都会自动进入这里按 FSRS 动态排期复习。',
              'Sync any Toggle card from Notes, click Flashcard in AI Drawer, or snip a PDF problem to schedule it here with FSRS.',
            )}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((item) => {
            const imgUrl = mistakeImageUrl(mediaOrigin, item.imageFile);
            const isDue = isMistakeDue(item, today);
            const retention = computeCardRetentionPercent(item, today);
            const intervals = previewFsrsIntervals(item, today, fsrsTargetRetention);
            const answerContent = [item.answer?.trim(), item.note?.trim()]
              .filter((s, i, arr) => Boolean(s) && arr.indexOf(s) === i)
              .join('\n\n');
            const isFlashcard = item.cardKind === 'flashcard';
            const isRevealed = !isFlashcard || Boolean(revealedIds[item.id]);
            const isHighlighted = highlightedId === item.id;
            const isSelected = selectedIds.has(item.id);

            return (
              <article
                key={item.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(item.id, el);
                  else cardRefs.current.delete(item.id);
                }}
                className={`glass-panel flex flex-col gap-3 p-5 transition-shadow duration-300 ${
                  isHighlighted || (batchMode && isSelected) ? 'ring-2 ring-[var(--accent-primary)]' : ''
                }`}
              >
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  {batchMode && (
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(item.id)) next.delete(item.id);
                          else next.add(item.id);
                          return next;
                        });
                      }}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
                      aria-label={t(`选择卡片：${item.title}`, `Select card: ${item.title}`)}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className="rounded-full px-2 py-0.5 font-medium"
                        style={{
                          backgroundColor: isFlashcard
                            ? 'var(--accent-soft)'
                            : 'var(--surface-subtle)',
                          color: isFlashcard ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                        }}
                      >
                        {isFlashcard ? t('闪卡', 'Flashcard') : t('错题', 'Mistake')}
                      </span>
                      <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-secondary)]">
                        {displayCategory(item.category)}
                      </span>
                      {isDue && (
                        <span
                          className="rounded-full px-2 py-0.5 font-medium"
                          style={{
                            backgroundColor: 'var(--m3-danger-soft)',
                            color: 'var(--m3-danger)',
                          }}
                        >
                          {t('今日待复习', 'Due Today')}
                        </span>
                      )}
                      {retention !== null && (
                        <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 tabular-nums text-[var(--ink-muted)]">
                          {t(`保持 ${retention}%`, `${retention}%`)}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 text-[14.5px] font-semibold leading-snug text-[var(--ink-primary)]">
                      <RichContent text={item.title} compact onWikiLinkClick={onWikiLinkClick} />
                    </div>
                  </div>

                  {armedDeleteId === item.id ? (
                    <div className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--m3-danger-soft)] px-2 py-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setArmedDeleteId(null);
                          onDeleteMistake(item.id);
                        }}
                        className="cursor-pointer font-semibold text-[var(--m3-danger)] hover:underline"
                      >
                        {t('确认删', 'Delete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setArmedDeleteId(null)}
                        className="cursor-pointer text-[var(--ink-secondary)]"
                      >
                        {t('取消', 'No')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setArmedDeleteId(item.id);
                        window.setTimeout(() => {
                          setArmedDeleteId((cur) => (cur === item.id ? null : cur));
                        }, 3200);
                      }}
                      className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--m3-danger)]"
                      title={t('删除卡片', 'Delete card')}
                      aria-label={t('删除卡片', 'Delete card')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Clickable Cross-Module Backlinks */}
                {(item.sourceNotePageId || item.sourceBookId || item.sourceVideoId || item.sourceWebUrl) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.sourceNotePageId && onJumpToNote && (
                      <button
                        type="button"
                        onClick={() => onJumpToNote(item.sourceNotePageId!, item.sourceNoteBlockId)}
                        className="pressable inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                      >
                        <FileText className="h-3 w-3" />
                        <span>{t('跳回原笔记', 'Source Note')}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    )}
                    {item.sourceBookId && onJumpToPdf && (
                      <button
                        type="button"
                        onClick={() => onJumpToPdf(item.sourceBookId!, item.sourcePdfPage ?? 1)}
                        className="pressable inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--tone-ochre)] hover:text-[var(--tone-ochre)]"
                      >
                        <BookOpen className="h-3 w-3 text-[var(--tone-ochre)]" />
                        <span>PDF · P.{item.sourcePdfPage ?? 1}</span>
                      </button>
                    )}
                    {(item.sourceVideoId || item.sourceWebUrl) && onJumpToVideo && (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToVideo({
                            videoId: item.sourceVideoId,
                            webUrl: item.sourceWebUrl,
                            seekSec: item.sourceVideoSec,
                          })
                        }
                        className="pressable inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                      >
                        <Play className="h-3 w-3" />
                        <span>
                          {typeof item.sourceVideoSec === 'number'
                            ? formatTimecode(item.sourceVideoSec)
                            : t('原视频', 'Video')}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {imgUrl && (
                  <img
                    src={imgUrl}
                    alt={item.title}
                    className="max-h-48 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] object-contain"
                  />
                )}

                {/* Answer / Note Body (Collapsible for flashcards to preserve active recall) */}
                {answerContent && (
                  <div>
                    {isFlashcard && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                        className="mb-1 inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-[var(--accent-primary)] hover:opacity-80"
                      >
                        <ChevronDown
                          className="h-3.5 w-3.5 transition-transform duration-150"
                          style={{ transform: isRevealed ? 'rotate(0deg)' : 'rotate(-90deg)' }}
                        />
                        <span>{isRevealed ? t('隐藏答案', 'Hide answer') : t('点击核对答案', 'Reveal answer')}</span>
                      </button>
                    )}
                    {isRevealed && (
                      <div className="rounded-[10px] bg-[var(--surface-base)]/70 px-3 py-2 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                        <RichContent text={answerContent} compact onWikiLinkClick={onWikiLinkClick} />
                      </div>
                    )}
                  </div>
                )}

                {/* Footer: FSRS 4-Level Quick Rating + Ask AI */}
                <div className="mt-auto space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] tabular-nums text-[var(--ink-muted)]">
                      {t(
                        `已复习 ${item.reviewCount} 次 · 下次 ${formatDateShort(item.nextReviewDate, lang)}`,
                        `Reviewed ${item.reviewCount}× · Next ${formatDateShort(item.nextReviewDate, lang)}`,
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi(
                          t(
                            `请帮我复盘这张卡片并出一道同类变式练习：\n问题：${item.title}\n学科：${item.category}\n参考：${answerContent || '无'}`,
                            `Please help me review this card and create a variation:\nPrompt: ${item.title}\nSubject: ${displayCategory(item.category)}\nNotes: ${answerContent || 'None'}`,
                          ),
                        )
                      }
                      className="pressable soft-pill-inset inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{t('问 AI', 'Ask AI')}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {ratingMeta.map((meta) => (
                      <button
                        key={meta.rating}
                        type="button"
                        onClick={() => handleRateMistake(item, meta.rating)}
                        className="pressable flex cursor-pointer flex-col items-center rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] py-1.5 text-[11px] transition-colors hover:border-[var(--accent-primary)]"
                      >
                        <span
                          className="font-medium"
                          style={{
                            color:
                              meta.tone === 'danger'
                                ? 'var(--m3-danger)'
                                : meta.tone === 'warn'
                                  ? 'var(--tone-ochre)'
                                  : meta.tone === 'good'
                                    ? 'var(--tone-sage)'
                                    : 'var(--accent-primary)',
                          }}
                        >
                          {meta.label}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
                          {formatFsrsInterval(intervals[meta.rating], lang)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Immersive FSRS Active-Recall Session Modal */}
      <FsrsReviewModal
        open={reviewOpen}
        cards={reviewQueue}
        mediaOrigin={mediaOrigin}
        targetRetention={fsrsTargetRetention}
        onRateCard={handleRateMistake}
        onAskAi={onAskAi}
        onJumpToNote={onJumpToNote}
        onJumpToPdf={onJumpToPdf}
        onJumpToVideo={onJumpToVideo}
        onWikiLinkClick={onWikiLinkClick}
        onClose={() => setReviewOpen(false)}
      />

      {/* Create Flashcard / Mistake Floating Dialog */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-5 backdrop-blur-[2px]"
          onClick={() => setCreateOpen(false)}
        >
          <motion.form
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={POPOVER_ENTER}
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="surface-float flex w-full max-w-lg flex-col gap-3.5 rounded-[20px] p-6"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  {t('新建 FSRS 闪卡 / 错题', 'New FSRS Flashcard / Mistake')}
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                  {t(
                    '支持 Markdown 与 LaTeX 公式（$...$），自动接入 FSRS 动态遗忘曲线',
                    'Supports Markdown & LaTeX ($...$), scheduled automatically with FSRS',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
                title={t('关闭', 'Close')}
                aria-label={t('关闭', 'Close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="inline-flex w-fit items-center gap-1 rounded-full bg-[var(--surface-subtle)] p-1 text-xs">
              <button
                type="button"
                onClick={() => setCardKind('flashcard')}
                className={`cursor-pointer rounded-full px-3 py-1 transition-colors ${
                  cardKind === 'flashcard'
                    ? 'bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {t('主动回忆闪卡', 'Flashcard')}
              </button>
              <button
                type="button"
                onClick={() => setCardKind('mistake')}
                className={`cursor-pointer rounded-full px-3 py-1 transition-colors ${
                  cardKind === 'mistake'
                    ? 'bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {t('错题复盘', 'Mistake')}
              </button>
            </div>

            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                cardKind === 'flashcard'
                  ? t('正面提问（例：CAPM 模型的核心假设有哪些？）', 'Front prompt / question…')
                  : t('错题标题或考点简述', 'Mistake title or concept summary…')
              }
              className="soft-pill-inset h-10 rounded-[12px] px-3.5 text-sm text-[var(--ink-primary)] outline-none"
            />

            <textarea
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder={
                cardKind === 'flashcard'
                  ? t('背面答案（支持 $公式$ 与要点列表，刷卡时先隐藏）…', 'Back answer (supports $LaTeX$ and bullets, hidden until flip)…')
                  : t('正确解法 / 错因要点…', 'Correct approach / key pitfall…')
              }
              className="soft-pill-inset rounded-[12px] p-3 text-xs text-[var(--ink-primary)] outline-none"
            />

            <div className="grid grid-cols-3 gap-2.5">
              <input
                value={displayCategory(category)}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={t('学科/分类', 'Subject')}
                className="soft-pill-inset h-9 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none"
              />
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as StageId)}
                className="soft-pill-inset h-9 cursor-pointer rounded-[10px] px-2.5 text-xs text-[var(--ink-primary)] outline-none"
              >
                {(['warmup', 'foundation', 'intensive', 'practice', 'review'] as StageId[]).map((s) => (
                  <option key={s} value={s}>
                    {getStageMeta(s, lang).shortLabel}
                  </option>
                ))}
              </select>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as MistakeSource)}
                className="soft-pill-inset h-9 cursor-pointer rounded-[10px] px-2.5 text-xs text-[var(--ink-primary)] outline-none"
              >
                {SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {sourceLabel(src, isEn)}
                  </option>
                ))}
              </select>
            </div>

            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder={t('标签（空格或逗号分隔，可选）', 'Tags (optional)')}
              className="soft-pill-inset h-9 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none"
            />

            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('补充备注或易错提醒（可选）…', 'Extra notes or pitfalls (optional)…')}
              className="soft-pill-inset rounded-[12px] p-3 text-xs text-[var(--ink-primary)] outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="pressable soft-pill-inset h-9 cursor-pointer rounded-full px-4 text-xs"
              >
                {t('取消', 'Cancel')}
              </button>
              <button type="submit" className="cta-pill pressable h-9 cursor-pointer px-5 text-xs">
                {t('保存卡片', 'Save Card')}
              </button>
            </div>
          </motion.form>
        </div>
      )}
        </motion.div>
      </div>
    </div>
  );
}
