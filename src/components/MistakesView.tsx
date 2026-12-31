/**
 * ============================================================================
 * [PART P13e · Ebbinghaus Mistake Bank]  MistakesView.tsx
 * ----------------------------------------------------------------------------
 * 职责：错题与薄弱知识点复盘库（支持截题预览、搜索、标签筛选、3->7->14 天复盘推进、
 *       以及一键发给右侧通用 AI 助手二次讲解）。
 * ============================================================================
 */

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MistakeItem,
  MistakeSource,
  MistakesFilterTab,
  StageId,
  StudySceneId,
} from '../types/studio';
import type { NewMistakeInput } from '../hooks/useStudioData';
import { formatDateShort, getStageMeta, mistakeImageUrl, todayIso } from '../lib/format';
import { getSceneMeta } from '../lib/scenes';
import { POPOVER_ENTER, VIEW_SWAP_TRANSITION } from '../lib/motion';
import { useI18n } from '../lib/i18n';

export interface MistakesViewProps {
  mediaOrigin: string;
  mistakes: MistakeItem[];
  filterTab: MistakesFilterTab;
  scene?: StudySceneId;
  onAddMistake: (item: NewMistakeInput) => void;
  onUpdateMistake: (id: string, patch: Partial<MistakeItem>) => void;
  onDeleteMistake: (id: string) => void;
  onAskAi: (text: string) => void;
}

const SOURCES: MistakeSource[] = ['课后练习', '专题刷题', '真题/模拟', '讲义例题', '其他'];

/** 内置错题来源的英文显示名（底层仍保存稳定的中文枚举值以兼容既有数据与 DSH 桥接） */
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

function nextReviewIso(reviewCount: number): string {
  const intervals = [3, 7, 14, 30];
  const days = intervals[Math.min(reviewCount, intervals.length - 1)];
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function MistakesView({
  mediaOrigin,
  mistakes,
  filterTab,
  scene = 'general',
  onAddMistake,
  onUpdateMistake,
  onDeleteMistake,
  onAskAi,
}: MistakesViewProps) {
  const { isEn, lang, t } = useI18n();
  const sceneMeta = getSceneMeta(scene, lang);
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('综合');
  const [stage, setStage] = useState<StageId>('foundation');
  const [source, setSource] = useState<MistakeSource>('课后练习');
  const [tagsText, setTagsText] = useState('');
  const [note, setNote] = useState('');

  const today = todayIso();

  /** 内置默认学科「综合」在英文模式下显示 / 保存为 General，其余自定义分类原样保留 */
  const displayCategory = (value: string): string =>
    isEn && value === '综合' ? 'General' : value;

  const stats = useMemo(() => {
    const due = mistakes.filter((m) => !m.mastered && m.nextReviewDate <= today).length;
    const mastered = mistakes.filter((m) => m.mastered).length;
    return { total: mistakes.length, due, mastered };
  }, [mistakes, today]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mistakes.filter((m) => {
      if (filterTab === 'due' && (m.mastered || m.nextReviewDate > today)) return false;
      if (filterTab === 'unmastered' && m.mastered) return false;
      if (filterTab === 'mastered' && !m.mastered) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.note.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [mistakes, filterTab, query, today]);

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
    setTagsText('');
    setNote('');
    setCreateOpen(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={VIEW_SWAP_TRANSITION}
      className="mx-auto w-full max-w-[1120px] space-y-6 px-8 py-8 pb-14"
    >
      <section className="glass-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
              {sceneMeta.reviewPageTitle}
            </h1>
            <p className="tabular-nums mt-1.5 text-[13px] text-[var(--ink-secondary)]">
              {t(
                `共 ${stats.total} 条 · 今日待复盘`,
                `${stats.total} total · Due Today`,
              )}{' '}
              <strong style={{ color: stats.due > 0 ? 'var(--tone-terracotta)' : 'var(--ink-primary)' }}>
                {stats.due}
              </strong>{' '}
              {t('· 已掌握', '· Mastered')}{' '}
              <strong style={{ color: 'var(--tone-sage)' }}>{stats.mastered}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="soft-pill-inset flex h-9 min-w-[220px] items-center gap-2 rounded-full px-3.5">
              <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('搜索题干、学科或标签…', 'Search titles, subjects, or tags…')}
                className="w-full bg-transparent text-xs text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
              />
            </div>

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="cta-pill pressable inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('录入错题', 'Add Entry')}</span>
            </button>
          </div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="glass-panel flex flex-col items-center p-10 text-center">
          <p className="text-[15px] font-semibold text-[var(--ink-primary)]">
            {t('暂无符合条件的记录', 'No matching entries')}
          </p>
          <p className="mt-1.5 text-[13px] text-[var(--ink-muted)]">
            {sceneMeta.reviewEmptyHint}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((item) => {
            const imgUrl = mistakeImageUrl(mediaOrigin, item.imageFile);
            const isDue = !item.mastered && item.nextReviewDate <= today;
            return (
              <article key={item.id} className="glass-panel flex flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="soft-pill-inset rounded-full px-2 py-0.5 text-[var(--ink-secondary)]">
                        {displayCategory(item.category)}
                      </span>
                      <span className="soft-pill-inset rounded-full px-2 py-0.5 text-[var(--ink-muted)]">
                        {getStageMeta(item.stage, lang)?.shortLabel ?? t('基础', 'Foundation')} ·{' '}
                        {sourceLabel(item.source, isEn)}
                      </span>
                      {isDue && (
                        <span
                          className="rounded-full px-2 py-0.5 font-medium"
                          style={{
                            backgroundColor: 'var(--m3-danger-soft)',
                            color: 'var(--tone-terracotta)',
                          }}
                        >
                          {t('今日待复盘', 'Due Today')}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                      {item.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const confirmed = window.confirm(
                        t(
                          `确定删除「${item.title}」吗？此操作不可撤销。`,
                          `Delete "${item.title}"? This cannot be undone.`,
                        ),
                      );
                      if (confirmed) onDeleteMistake(item.id);
                    }}
                    className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--tone-terracotta)]"
                    title={t('删除', 'Delete')}
                    aria-label={t('删除', 'Delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {imgUrl && (
                  <img
                    src={imgUrl}
                    alt={item.title}
                    className="max-h-48 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] object-contain"
                  />
                )}

                {item.note && (
                  <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)] whitespace-pre-wrap">
                    {item.note}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <span className="tabular-nums text-[11.5px] text-[var(--ink-muted)]">
                    {t(
                      `已复盘 ${item.reviewCount} 次 · 下次 ${formatDateShort(item.nextReviewDate, lang)}`,
                      `Reviewed ${item.reviewCount} ${item.reviewCount === 1 ? 'time' : 'times'} · Next ${formatDateShort(item.nextReviewDate, lang)}`,
                    )}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi(
                          t(
                            `请帮我复盘这道错题并出一道同类变式练习：\n标题：${item.title}\n学科：${item.category}\n笔记：${item.note || '无'}`,
                            `Please help me review this mistake and create a similar practice problem:\nTitle: ${item.title}\nSubject: ${displayCategory(item.category)}\nNotes: ${item.note || 'None'}`,
                          ),
                        )
                      }
                      className="pressable soft-pill-inset inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{t('问 AI', 'Ask AI')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMistake(item.id, {
                          reviewCount: item.reviewCount + 1,
                          nextReviewDate: nextReviewIso(item.reviewCount + 1),
                          mastered: item.reviewCount + 1 >= 3,
                        })
                      }
                      className="pressable soft-pill-raised inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-3 text-[11.5px] font-medium"
                    >
                      <CheckCircle2 className="h-3 w-3 text-[var(--tone-sage)]" />
                      <span>
                        {item.mastered
                          ? t('已掌握', 'Mastered')
                          : t('完成一次复盘', 'Mark Reviewed')}
                      </span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create Mistake Floating Dialog */}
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
            className="surface-float flex w-full max-w-lg flex-col gap-4 rounded-[20px] p-6"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                  {t('手动录入错题', 'Add Mistake Entry')}
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                  {t(
                    '自动排入 3 天 → 7 天 → 14 天艾宾浩斯复盘节奏',
                    'Automatically scheduled on a 3 → 7 → 14 day Ebbinghaus review rhythm',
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

            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('错题标题或考点简述', 'Mistake title or a short summary of the concept')}
              className="soft-pill-inset h-10 rounded-[12px] px-3.5 text-sm text-[var(--ink-primary)] outline-none"
            />

            <div className="grid grid-cols-3 gap-2.5">
              <input
                value={displayCategory(category)}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={t('学科/分类', 'Subject / Category')}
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
              placeholder={t('标签（空格或逗号分隔，可选）', 'Tags (space or comma separated, optional)')}
              className="soft-pill-inset h-9 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none"
            />

            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t(
                '错因复盘、正确思路或易错提醒…',
                'What went wrong, the correct approach, or pitfalls to remember…',
              )}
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
                {t('保存错题', 'Save Mistake')}
              </button>
            </div>
          </motion.form>
        </div>
      )}
    </motion.div>
  );
}
