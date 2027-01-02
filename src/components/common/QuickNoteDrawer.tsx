/**
 * ============================================================================
 * [PART P13n · Floating Quick-Note Drawer for Cinema / Fullscreen Study]
 * File: src/components/common/QuickNoteDrawer.tsx
 * ----------------------------------------------------------------------------
 * 职责：看 B 站 / 本地网课（尤其在「网页全屏」与「全屏」模式下）随时滑出记笔记：
 *   - 直接读写你当前的 Notion 块级笔记页（不再是旧版碎片视频时间戳）；
 *   - 支持随时切页、查看近期笔记块与截图预览、写入正文/要点/Toggle 主动回忆闪卡；
 *   - 支持 Ctrl+V 直接贴图，或一键触发「框选视频截屏贴进来」；
 *   - 写入支持勾选同步进 FSRS 闪卡队列，真正做到全屏看课不断学习闭环。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Camera,
  Clock3,
  Layers,
  List,
  NotebookPen,
  Plus,
  Type,
  X,
} from 'lucide-react';
import type { NoteBlock, NotePage } from '../../types/studio';
import { formatTimecode, noteImageUrl } from '../../lib/format';
import { SPRING_DRAWER } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { RichContent } from './RichContent';

export interface QuickNoteLessonInfo {
  date?: string;
  blockId?: string;
  title: string;
  subtitle?: string;
  webUrl?: string;
  videoId?: string;
}

export interface QuickNoteDrawerProps {
  open: boolean;
  onClose: () => void;
  pages: NotePage[];
  activePageId?: string;
  mediaOrigin: string;
  linkedLesson?: QuickNoteLessonInfo | null;
  onCreateLessonNote?: (lesson: QuickNoteLessonInfo) => Promise<void> | void;
  /** 当前正在播放的视频秒数（存在时支持一键插入可回跳时间点书签） */
  currentVideoTimeSec?: number;
  onSelectPage: (pageId: string) => void;
  onAppendBlock: (
    pageId: string,
    block: NoteBlock,
    options?: { alsoSyncFlashcard?: boolean },
  ) => Promise<void> | void;
  onSaveNoteImage: (dataUrl: string) => Promise<string | null>;
  onTriggerVideoSnip: () => void;
  onOpenFullNotes: (pageId: string) => void;
}

type DraftKind = 'paragraph' | 'bullet' | 'toggle';

function makeQuickBlockId(): string {
  return `blk_qn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const QuickNoteDrawer: React.FC<QuickNoteDrawerProps> = ({
  open,
  onClose,
  pages,
  activePageId,
  mediaOrigin,
  linkedLesson,
  onCreateLessonNote,
  currentVideoTimeSec,
  onSelectPage,
  onAppendBlock,
  onSaveNoteImage,
  onTriggerVideoSnip,
  onOpenFullNotes,
}) => {
  const { t } = useI18n();
  const [kind, setKind] = useState<DraftKind>('bullet');
  const [text, setText] = useState('');
  const [toggleAnswer, setToggleAnswer] = useState('');
  const [syncFlashcard, setSyncFlashcard] = useState(true);
  const [saving, setSaving] = useState(false);
  const autoMatchedLessonKeyRef = useRef<string>('');

  const matchedLessonPage = useMemo(() => {
    if (!linkedLesson?.date || !linkedLesson?.blockId) return null;
    return (
      pages.find(
        (p) =>
          p.linkedTaskDate === linkedLesson.date &&
          p.linkedTaskBlockId === linkedLesson.blockId,
      ) ?? null
    );
  }, [linkedLesson?.blockId, linkedLesson?.date, pages]);

  // 打开随看随记时，若当前正在看的课已有专属笔记页，自动贴心切到那一页（不强锁，用户仍可手动切走）
  useEffect(() => {
    if (!open) {
      autoMatchedLessonKeyRef.current = '';
      return;
    }
    if (!matchedLessonPage) return;
    const key = `${linkedLesson?.date ?? ''}:${linkedLesson?.blockId ?? ''}`;
    if (autoMatchedLessonKeyRef.current === key) return;
    autoMatchedLessonKeyRef.current = key;
    if (activePageId !== matchedLessonPage.id) {
      onSelectPage(matchedLessonPage.id);
    }
  }, [activePageId, linkedLesson?.blockId, linkedLesson?.date, matchedLessonPage, onSelectPage, open]);

  const activePage = useMemo(() => {
    if (pages.length === 0) return null;
    if (activePageId) {
      const found = pages.find((p) => p.id === activePageId);
      if (found) return found;
    }
    return pages[0];
  }, [activePageId, pages]);

  const recentBlocks = useMemo(() => {
    if (!activePage) return [];
    return activePage.blocks
      .filter((b) => b.type === 'image' || b.content.trim().length > 0)
      .slice(-8);
  }, [activePage]);

  const handleSubmit = async () => {
    if (!activePage || saving) return;
    const clean = text.trim();
    if (!clean) return;
    setSaving(true);
    try {
      const block: NoteBlock =
        kind === 'toggle'
          ? {
              id: makeQuickBlockId(),
              type: 'toggle',
              collapsed: true,
              content: clean,
              childrenText: toggleAnswer.trim(),
              origin: 'user',
            }
          : {
              id: makeQuickBlockId(),
              type: kind,
              content: clean,
              origin: 'user',
            };
      await onAppendBlock(activePage.id, block, {
        alsoSyncFlashcard: kind === 'toggle' && syncFlashcard,
      });
      setText('');
      setToggleAnswer('');
    } finally {
      setSaving(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (!activePage) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      void onSaveNoteImage(dataUrl).then((savedFile) => {
        if (!savedFile) return;
        const imgBlock: NoteBlock = {
          id: makeQuickBlockId(),
          type: 'image',
          content: '',
          imageFile: savedFile,
          imageCaption: '',
          origin: 'user',
        };
        void onAppendBlock(activePage.id, imgBlock);
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ x: 400, opacity: 0.9 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 400, opacity: 0.9 }}
          transition={SPRING_DRAWER}
          onPaste={handlePaste}
          className="notion-peek fixed top-3 right-3 bottom-3 z-[45] flex w-[336px] max-w-[90vw] flex-col overflow-hidden rounded-[18px] border border-[var(--border-subtle)] shadow-2xl"
          style={{ backgroundColor: 'var(--surface-solid)' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <NotebookPen className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <select
                value={activePage?.id ?? ''}
                onChange={(e) => onSelectPage(e.target.value)}
                className="soft-pill-inset min-w-0 flex-1 cursor-pointer truncate rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink-primary)] outline-none"
                title={t('切换写入目标笔记页', 'Switch target note page')}
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.icon || '📝'} {p.title || t('无标题页面', 'Untitled')}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {activePage && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFullNotes(activePage.id);
                  }}
                  className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  title={t('打开完整笔记页', 'Open full note page')}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('收起随看随记 (Alt+N)', 'Close Quick Notes (Alt+N)')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Lesson Auto-Link Bar (感知当前正在看的课程，1 键建专属笔记或回切本课笔记) */}
          {linkedLesson && (
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/55 px-3.5 py-1.5 text-[11px]">
              <span className="min-w-0 truncate text-[var(--ink-secondary)]">
                {t('当前课：', 'Lesson: ')}
                <strong className="font-medium text-[var(--ink-primary)]">
                  {linkedLesson.title}
                </strong>
              </span>
              {matchedLessonPage ? (
                activePage?.id !== matchedLessonPage.id ? (
                  <button
                    type="button"
                    onClick={() => onSelectPage(matchedLessonPage.id)}
                    className="shrink-0 cursor-pointer rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-primary)] hover:opacity-85"
                  >
                    {t('切回本课笔记', 'Switch to lesson note')}
                  </button>
                ) : (
                  <span className="shrink-0 text-[10.5px] text-[var(--tone-sage)]">
                    {t('已关联本课', 'Linked')}
                  </span>
                )
              ) : (
                onCreateLessonNote && (
                  <button
                    type="button"
                    onClick={() => void onCreateLessonNote(linkedLesson)}
                    className="shrink-0 cursor-pointer rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-primary)] hover:opacity-85"
                  >
                    {t('+ 建本课笔记', '+ New lesson note')}
                  </button>
                )
              )}
            </div>
          )}

          {/* Recent Blocks Preview */}
          <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto bg-[var(--surface-base)] p-3">
            {recentBlocks.length === 0 ? (
              <div className="py-10 text-center text-[12px] text-[var(--ink-muted)]">
                {t(
                  '当前笔记页还是空的，看课时随时在下方记要点、贴截图或建回忆闪卡。',
                  'This page is empty — jot takeaways, paste screenshots, or add recall cards below.',
                )}
              </div>
            ) : (
              recentBlocks.map((b) => {
                const imgUrl = b.type === 'image' ? noteImageUrl(mediaOrigin, b.imageFile) : undefined;
                return (
                  <div
                    key={b.id}
                    className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[12px] text-[var(--ink-primary)]"
                  >
                    {imgUrl ? (
                      <div className="space-y-1">
                        <img
                          src={imgUrl}
                          alt={b.imageCaption || ''}
                          className="max-h-36 w-full rounded-[7px] object-contain"
                        />
                        {b.imageCaption && (
                          <p className="truncate text-[10.5px] text-[var(--ink-muted)]">
                            {b.imageCaption}
                          </p>
                        )}
                      </div>
                    ) : b.type === 'toggle' ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)]">
                          <Layers className="h-3 w-3" />
                          <span>{b.content}</span>
                        </div>
                        {b.childrenText && (
                          <div className="text-[11.5px] text-[var(--ink-secondary)]">
                            <RichContent text={b.childrenText} compact />
                          </div>
                        )}
                      </div>
                    ) : b.type === 'bookmark' ? (
                      <div className="flex items-center gap-1.5 text-[11.5px]">
                        <Clock3 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                        {typeof b.timestampSec === 'number' && (
                          <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
                            {formatTimecode(b.timestampSec)}
                          </span>
                        )}
                        <span className="min-w-0 truncate text-[var(--ink-primary)]">
                          {b.content || b.url || t('视频时间点', 'Video timestamp')}
                        </span>
                      </div>
                    ) : (
                      <RichContent text={b.content} compact />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Composer */}
          <div className="shrink-0 space-y-2 border-t border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3">
            <div className="flex items-center justify-between gap-1.5">
              <div className="inline-flex items-center gap-0.5 rounded-full bg-[var(--surface-subtle)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setKind('bullet')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 ${
                    kind === 'bullet'
                      ? 'bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <List className="h-3 w-3" />
                  <span>{t('要点', 'Bullet')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setKind('paragraph')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 ${
                    kind === 'paragraph'
                      ? 'bg-[var(--surface-solid)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <Type className="h-3 w-3" />
                  <span>{t('正文', 'Text')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setKind('toggle')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 ${
                    kind === 'toggle'
                      ? 'bg-[var(--surface-solid)] font-medium text-[var(--accent-primary)]'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  <span>{t('回忆卡', 'Flashcard')}</span>
                </button>
              </div>

              <div className="flex items-center gap-1">
                {linkedLesson &&
                  (linkedLesson.webUrl || linkedLesson.videoId) &&
                  typeof currentVideoTimeSec === 'number' &&
                  activePage && (
                    <button
                      type="button"
                      onClick={() => {
                        const stampBlock: NoteBlock = {
                          id: makeQuickBlockId(),
                          type: 'bookmark',
                          content: text.trim() || linkedLesson.title,
                          url: linkedLesson.webUrl,
                          videoId: linkedLesson.webUrl ? undefined : linkedLesson.videoId,
                          timestampSec: Math.max(0, Math.floor(currentVideoTimeSec)),
                          origin: 'video',
                        };
                        setText('');
                        void onAppendBlock(activePage.id, stampBlock);
                      }}
                      className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 text-[10.5px] font-mono font-medium text-[var(--ink-primary)] hover:opacity-85"
                      title={t(
                        '把当前视频播放秒数作为可点击回跳书签写入笔记',
                        'Insert clickable timestamp bookmark into this note',
                      )}
                    >
                      <Clock3 className="h-3 w-3 text-[var(--accent-primary)]" />
                      <span>{formatTimecode(currentVideoTimeSec)}</span>
                    </button>
                  )}
                <button
                  type="button"
                  onClick={onTriggerVideoSnip}
                  className="pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 text-[11px] font-medium text-[var(--accent-primary)] hover:opacity-85"
                  title={t('框选视频画面直接贴进当前笔记 (Ctrl+Shift+S)', 'Snip video directly into this note')}
                >
                  <Camera className="h-3 w-3" />
                  <span>{t('贴图', 'Snip')}</span>
                </button>
              </div>
            </div>

            <textarea
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!e.shiftKey && kind !== 'toggle'))) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                kind === 'toggle'
                  ? t('输入回忆提问（支持 $公式$ 和 [[双链]]）…', 'Prompt question (supports $LaTeX$ & [[links]])…')
                  : t('随手记一条要点，Enter 直接写入，Ctrl+V 可贴图…', 'Jot a takeaway — Enter to save, Ctrl+V to paste image…')
              }
              className="selectable w-full resize-none rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5 text-[12.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
            />

            {kind === 'toggle' && (
              <textarea
                rows={2}
                value={toggleAnswer}
                onChange={(e) => setToggleAnswer(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={t('输入折叠背面答案（Ctrl+Enter 写入）…', 'Hidden answer (Ctrl+Enter to save)…')}
                className="selectable w-full resize-none rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5 text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
              />
            )}

            <div className="flex items-center justify-between gap-2">
              {kind === 'toggle' ? (
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink-secondary)]">
                  <input
                    type="checkbox"
                    checked={syncFlashcard}
                    onChange={(e) => setSyncFlashcard(e.target.checked)}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{t('同步加入 FSRS 闪卡复盘', 'Sync to FSRS Review Deck')}</span>
                </label>
              ) : (
                <span className="text-[10.5px] text-[var(--ink-muted)]">
                  {t('支持 $公式$ · [[双链]] · Ctrl+V 贴图', '$LaTeX$ · [[links]] · Ctrl+V image')}
                </span>
              )}

              <button
                type="button"
                disabled={!text.trim() || saving || !activePage}
                onClick={() => void handleSubmit()}
                className="cta-pill pressable inline-flex h-7.5 cursor-pointer items-center gap-1 px-3 text-[11.5px] disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('写入笔记', 'Add to Note')}</span>
              </button>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};
