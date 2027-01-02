/**
 * ============================================================================
 * [PART P13f · Immersive FSRS Active-Recall Flashcard Session]
 * File: src/components/mistakes/FsrsReviewModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：沉浸式单卡主动回忆刷卡界面：
 *   - 正面只显示问题/题干、截图与溯源胶囊，隐藏答案强制主动提取；
 *   - Space 键或点击翻面揭示答案（支持 Markdown + KaTeX 公式 + [[双链]]）；
 *   - 1/2/3/4 键或点击四档 FSRS 评分（忘了 / 模糊 / 掌握 / 秒答），实时预告下次间隔；
 *   - 随时可一键回跳原笔记块、原 PDF 精准页码或原视频秒数。
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Eye,
  FileText,
  Layers,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import type { FsrsRating, MistakeItem } from '../../types/studio';
import {
  computeCardRetentionPercent,
  formatFsrsInterval,
  getFsrsRatingMeta,
  previewFsrsIntervals,
} from '../../lib/fsrs';
import { formatTimecode, mistakeImageUrl, todayIso } from '../../lib/format';
import { POPOVER_ENTER } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { RichContent } from '../common/RichContent';

export interface FsrsReviewModalProps {
  open: boolean;
  cards: MistakeItem[];
  mediaOrigin: string;
  targetRetention?: number;
  onRateCard: (item: MistakeItem, rating: FsrsRating) => void;
  onAskAi: (text: string) => void;
  onJumpToNote?: (pageId: string, blockId?: string) => void;
  onJumpToPdf?: (bookId: string, page?: number) => void;
  onJumpToVideo?: (target: { videoId?: string; webUrl?: string; seekSec?: number }) => void;
  onWikiLinkClick?: (title: string) => void;
  onClose: () => void;
}

const TONE_STYLE: Record<
  'danger' | 'warn' | 'good' | 'easy',
  { bg: string; color: string; border: string }
> = {
  danger: {
    bg: 'var(--m3-danger-soft)',
    color: 'var(--m3-danger)',
    border: 'color-mix(in srgb, var(--m3-danger) 28%, transparent)',
  },
  warn: {
    bg: 'color-mix(in srgb, var(--tone-ochre) 14%, transparent)',
    color: 'var(--tone-ochre)',
    border: 'color-mix(in srgb, var(--tone-ochre) 28%, transparent)',
  },
  good: {
    bg: 'color-mix(in srgb, var(--tone-sage) 15%, transparent)',
    color: 'var(--tone-sage)',
    border: 'color-mix(in srgb, var(--tone-sage) 30%, transparent)',
  },
  easy: {
    bg: 'var(--accent-soft)',
    color: 'var(--accent-primary)',
    border: 'color-mix(in srgb, var(--accent-primary) 28%, transparent)',
  },
};

export const FsrsReviewModal: React.FC<FsrsReviewModalProps> = ({
  open,
  cards,
  mediaOrigin,
  targetRetention = 0.9,
  onRateCard,
  onAskAi,
  onJumpToNote,
  onJumpToPdf,
  onJumpToVideo,
  onWikiLinkClick,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);

  // 打开会话时锁定本次刷卡队列，避免打分后列表动态重排导致跳卡
  useEffect(() => {
    if (!open) return;
    setQueueIds(cards.map((c) => c.id));
    setIndex(0);
    setRevealed(false);
    setCompletedCount(0);
  }, [open]);

  const cardMap = useMemo(() => {
    const m = new Map<string, MistakeItem>();
    for (const c of cards) m.set(c.id, c);
    return m;
  }, [cards]);

  const activeCard = queueIds[index] ? cardMap.get(queueIds[index]) : undefined;
  const isFinished = open && (queueIds.length === 0 || index >= queueIds.length || !activeCard);
  const today = todayIso();

  const intervals = useMemo(
    () => (activeCard ? previewFsrsIntervals(activeCard, today, targetRetention) : null),
    [activeCard, targetRetention, today],
  );
  const ratingMeta = useMemo(() => getFsrsRatingMeta(lang), [lang]);

  const handleRate = (rating: FsrsRating) => {
    if (!activeCard) return;
    onRateCard(activeCard, rating);
    setCompletedCount((n) => n + 1);
    setRevealed(false);
    setIndex((i) => i + 1);
  };

  // 刷卡键盘流：Space 翻面、1/2/3/4 打分、Esc 退出
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || targetEl?.isContentEditable) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (isFinished || !activeCard) return;

      if (e.code === 'Space' && !revealed) {
        e.preventDefault();
        setRevealed(true);
        return;
      }
      if (revealed && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        handleRate(Number(e.key) as FsrsRating);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, isFinished, onClose, open, revealed]);

  if (!open) return null;

  const progressPct =
    queueIds.length > 0 ? Math.min(100, Math.round((completedCount / queueIds.length) * 100)) : 100;
  const imgUrl = activeCard ? mistakeImageUrl(mediaOrigin, activeCard.imageFile) : undefined;
  const retention = activeCard ? computeCardRetentionPercent(activeCard, today) : null;
  const answerBody = activeCard
    ? [activeCard.answer?.trim(), activeCard.note?.trim()]
        .filter((s, i, arr) => Boolean(s) && arr.indexOf(s) === i)
        .join('\n\n')
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={POPOVER_ENTER}
        className="surface-float flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[22px] border border-[var(--border-subtle)]"
      >
        {/* Top Progress Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
            <span className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
              {t('FSRS 主动回忆刷卡', 'FSRS Active Recall')}
            </span>
            {queueIds.length > 0 && (
              <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                {Math.min(completedCount + (isFinished ? 0 : 1), queueIds.length)} / {queueIds.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            aria-label={t('退出刷卡', 'Exit review')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hairline Progress Bar */}
        <div className="h-[2px] w-full bg-[var(--surface-subtle)]">
          <div
            className="h-full bg-[var(--accent-primary)] transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Card Stage */}
        <div className="scroll-thin flex-1 overflow-y-auto px-6 py-6">
          {isFinished || !activeCard ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div
                className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--tone-sage) 18%, transparent)',
                  color: 'var(--tone-sage)',
                }}
              >
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                {completedCount > 0
                  ? t(`本轮 ${completedCount} 张卡全部复习完毕`, `Completed ${completedCount} card(s)`)
                  : t('今日待复习队列已清空', 'All caught up for today')}
              </h3>
              <p className="mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-[var(--ink-muted)]">
                {t(
                  'FSRS 已根据你刚才的回忆流畅度动态重排下次复习日，越熟拉得越远、忘了的明天会再巩固。',
                  'FSRS has dynamically scheduled each card based on your recall rating.',
                )}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="cta-pill pressable mt-5 h-9 cursor-pointer px-5 text-[12.5px]"
              >
                {t('返回复盘库', 'Back to Review Deck')}
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Metadata & Clickable Source Backlinks */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent-primary)]">
                    {activeCard.cardKind === 'flashcard'
                      ? t('主动回忆闪卡', 'Flashcard')
                      : t('错题复盘', 'Mistake')}
                  </span>
                  <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-secondary)]">
                    {activeCard.category}
                  </span>
                  {retention !== null && (
                    <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 tabular-nums text-[var(--ink-muted)]">
                      {t(`当前保持率 ${retention}%`, `Retention ${retention}%`)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {activeCard.sourceNotePageId && onJumpToNote && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onJumpToNote(activeCard.sourceNotePageId!, activeCard.sourceNoteBlockId);
                      }}
                      className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                    >
                      <FileText className="h-3 w-3" />
                      <span>{t('原笔记', 'Source Note')}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                  {activeCard.sourceBookId && onJumpToPdf && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onJumpToPdf(activeCard.sourceBookId!, activeCard.sourcePdfPage ?? 1);
                      }}
                      className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--tone-ochre)] hover:text-[var(--tone-ochre)]"
                    >
                      <BookOpen className="h-3 w-3" />
                      <span>PDF · P.{activeCard.sourcePdfPage ?? 1}</span>
                    </button>
                  )}
                  {(activeCard.sourceVideoId || activeCard.sourceWebUrl) && onJumpToVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onJumpToVideo({
                          videoId: activeCard.sourceVideoId,
                          webUrl: activeCard.sourceWebUrl,
                          seekSec: activeCard.sourceVideoSec,
                        });
                      }}
                      className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-[11px] text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                    >
                      <Play className="h-3 w-3" />
                      <span>
                        {typeof activeCard.sourceVideoSec === 'number'
                          ? formatTimecode(activeCard.sourceVideoSec)
                          : t('原视频', 'Video')}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Front: Question / Title */}
              <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5">
                <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                  {t('题面 / 提问', 'Prompt')}
                </div>
                <div className="text-[16px] font-semibold leading-relaxed text-[var(--ink-primary)]">
                  <RichContent
                    text={activeCard.title}
                    onWikiLinkClick={(title) => {
                      onClose();
                      onWikiLinkClick?.(title);
                    }}
                  />
                </div>

                {imgUrl && (
                  <img
                    src={imgUrl}
                    alt={activeCard.title}
                    className="mt-3.5 max-h-60 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] object-contain"
                  />
                )}
              </div>

              {/* Back: Answer (Hidden until Space / Click) */}
              {revealed ? (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  className="rounded-[16px] border border-[var(--border-strong)] bg-[var(--surface-base)] p-5"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                      {t('答案与复盘思路', 'Answer & Takeaway')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi(
                          t(
                            `请再帮我深入讲透这张复盘卡并举一个反例/变式：\n问题：${activeCard.title}\n参考记录：${answerBody || '无'}`,
                            `Explain this flashcard deeper and give a variation:\nPrompt: ${activeCard.title}\nReference: ${answerBody || 'None'}`,
                          ),
                        )
                      }
                      className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{t('让 AI 再讲一遍', 'Ask AI')}</span>
                    </button>
                  </div>
                  <div className="text-[13.5px] leading-relaxed text-[var(--ink-primary)]">
                    <RichContent
                      text={
                        answerBody ||
                        t(
                          '（这张卡暂未填写背面答案，可先凭记忆复述后打分，或点右上角回原笔记补充）',
                          '(No answer recorded yet — recall mentally and rate, or jump back to the source note.)',
                        )
                      }
                      onWikiLinkClick={(title) => {
                        onClose();
                        onWikiLinkClick?.(title);
                      }}
                    />
                  </div>
                </motion.div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="pressable flex w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)]/50 py-5 text-[13.5px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  <Eye className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>{t('先在脑中回想，按 Space 或点击查看答案', 'Recall first, then press Space or click to reveal')}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bottom Rating Bar */}
        {!isFinished && activeCard && intervals && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-solid)] px-5 py-3.5">
            {revealed ? (
              <div className="grid grid-cols-4 gap-2">
                {ratingMeta.map((meta) => {
                  const st = TONE_STYLE[meta.tone];
                  return (
                    <button
                      key={meta.rating}
                      type="button"
                      onClick={() => handleRate(meta.rating)}
                      className="pressable flex cursor-pointer flex-col items-center gap-0.5 rounded-[12px] border py-2.5 transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: st.bg,
                        color: st.color,
                        borderColor: st.border,
                      }}
                    >
                      <span className="text-[13px] font-semibold">
                        <span className="mr-1 font-mono text-[10.5px] opacity-70">
                          {meta.keyHint}
                        </span>
                        {meta.label}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums opacity-85">
                        {formatFsrsInterval(intervals[meta.rating], lang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center justify-between text-[11.5px] text-[var(--ink-muted)]">
                <span>{t('快捷键：Space 翻面 · 1–4 评分 · Esc 退出', 'Keys: Space flip · 1–4 rate · Esc exit')}</span>
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="cta-pill pressable h-8 cursor-pointer px-4 text-[12px]"
                >
                  {t('显示答案', 'Show Answer')}
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
};
