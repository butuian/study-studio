/**
 * ============================================================================
 * [PART P13k · Note Backlinks, Flashcards & Connected Resources Panel]
 * File: src/components/notion/NoteConnectionsPanel.tsx
 * ----------------------------------------------------------------------------
 * 职责：展示当前笔记页底部「反向链接与知识关联」折叠区：
 *   1. 反向链接（其他引用了 [[本页]] 的笔记块，点击直跳源页并定位源块）；
 *   2. 关联 FSRS 闪卡与错题（展示记忆状态/待复习标识，点击直达复盘库）；
 *   3. 本页挂载的出站资料锚点（PDF 精准页码 / 视频秒数 / 双链目标页）。
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  ExternalLink,
  FileText,
  Layers,
  Link2,
  Play,
} from 'lucide-react';
import type { MistakeItem, NotePage } from '../../types/studio';
import { buildPageConnections } from '../../lib/knowledgeGraph';
import { isMistakeDue } from '../../lib/fsrs';
import { formatTimecode, todayIso } from '../../lib/format';
import { useI18n } from '../../lib/i18n';

export interface NoteConnectionsPanelProps {
  activePage: NotePage;
  allPages: NotePage[];
  mistakes: MistakeItem[];
  onJumpToPage: (pageId: string, blockId?: string) => void;
  onOpenOrCreateWikiPage: (title: string) => void;
  onJumpToMistake: (mistakeId: string) => void;
  onJumpToPdf: (bookId: string, page?: number) => void;
  onJumpToVideo: (target: { videoId?: string; webUrl?: string; seekSec?: number }) => void;
}

export const NoteConnectionsPanel: React.FC<NoteConnectionsPanelProps> = React.memo(({
  activePage,
  allPages,
  mistakes,
  onJumpToPage,
  onOpenOrCreateWikiPage,
  onJumpToMistake,
  onJumpToPdf,
  onJumpToVideo,
}) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(true);
  const today = todayIso();

  // 防抖延后全库反链图谱重算，确保快速打字时主线程零卡顿
  const [settled, setSettled] = useState(() => ({ activePage, allPages, mistakes }));
  useEffect(() => {
    if (settled.activePage.id !== activePage.id) {
      setSettled({ activePage, allPages, mistakes });
      return;
    }
    const timer = window.setTimeout(() => {
      setSettled({ activePage, allPages, mistakes });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [activePage, allPages, mistakes, settled.activePage.id]);

  const summary = useMemo(
    () => buildPageConnections(settled.activePage, settled.allPages, settled.mistakes),
    [settled],
  );

  const totalCount =
    summary.incomingBacklinks.length +
    summary.linkedMistakes.length +
    summary.outgoingResources.length;

  if (totalCount === 0) return null;

  return (
    <section className="mt-8 border-t border-[var(--border-subtle)] pt-4">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-1 py-1 text-left transition-colors hover:bg-[var(--surface-subtle)]/60"
      >
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
          <ChevronRight
            className="h-3.5 w-3.5 transition-transform duration-150"
            style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
          />
          <Link2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
          <span>{t('双向链接与知识关联', 'Backlinks & Connections')}</span>
          <span className="rounded-full bg-[var(--surface-subtle)] px-1.5 py-[1px] text-[10.5px] font-medium tabular-nums text-[var(--ink-muted)]">
            {totalCount}
          </span>
        </div>
        <span className="text-[11px] text-[var(--ink-muted)]">
          {expanded ? t('收起', 'Hide') : t('展开', 'Show')}
        </span>
      </button>

      {expanded && (
        <div className="mt-3 space-y-3.5">
          {/* 1. 反向链接（引用了本页的笔记） */}
          {summary.incomingBacklinks.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                <FileText className="h-3 w-3" />
                <span>
                  {t(
                    `反向链接 · ${summary.incomingBacklinks.length} 处笔记引用了本页`,
                    `Backlinks · ${summary.incomingBacklinks.length} note reference(s)`,
                  )}
                </span>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {summary.incomingBacklinks.map((item) => (
                  <button
                    key={`${item.sourcePageId}:${item.blockId}`}
                    type="button"
                    onClick={() => onJumpToPage(item.sourcePageId, item.blockId)}
                    className="notion-surface card-hover group flex cursor-pointer flex-col gap-1 rounded-[10px] p-2.5 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-[var(--ink-primary)]">
                        <span>{item.sourcePageIcon}</span>
                        <span className="truncate">{item.sourcePageTitle}</span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] opacity-60 transition-opacity group-hover:opacity-100" />
                    </div>
                    {item.snippet && (
                      <p className="line-clamp-2 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                        {item.snippet}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. 关联的 FSRS 闪卡与错题 */}
          {summary.linkedMistakes.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                <Layers className="h-3 w-3" />
                <span>
                  {t(
                    `关联 FSRS 复盘卡 · ${summary.linkedMistakes.length} 张`,
                    `Linked FSRS Cards · ${summary.linkedMistakes.length}`,
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {summary.linkedMistakes.map((card) => {
                  const due = isMistakeDue(card, today);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onJumpToMistake(card.id)}
                      className="pressable inline-flex max-w-[280px] cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11.5px] text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)]"
                    >
                      <Layers className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                      <span className="truncate font-medium">{card.title}</span>
                      <span
                        className="shrink-0 rounded-full px-1.5 py-[1px] text-[10px] font-medium"
                        style={{
                          backgroundColor: due
                            ? 'var(--m3-danger-soft)'
                            : card.mastered
                              ? 'color-mix(in srgb, var(--tone-sage) 16%, transparent)'
                              : 'var(--surface-subtle)',
                          color: due
                            ? 'var(--m3-danger)'
                            : card.mastered
                              ? 'var(--tone-sage)'
                              : 'var(--ink-muted)',
                        }}
                      >
                        {due
                          ? t('待复习', 'Due')
                          : card.mastered
                            ? t('已掌握', 'Mastered')
                            : card.nextReviewDate.slice(5)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. 出站资料与页面链接 */}
          {summary.outgoingResources.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                <BookOpen className="h-3 w-3" />
                <span>
                  {t(
                    `本页关联资料与双链 · ${summary.outgoingResources.length} 项`,
                    `Outgoing Links & Materials · ${summary.outgoingResources.length}`,
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {summary.outgoingResources.map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    onClick={() => {
                      if (res.kind === 'pdf' && res.bookId) {
                        onJumpToPdf(res.bookId, res.pdfPage);
                      } else if (res.kind === 'video') {
                        onJumpToVideo({
                          videoId: res.videoId,
                          webUrl: res.webUrl,
                          seekSec: res.timestampSec,
                        });
                      } else if (res.kind === 'page') {
                        if (res.targetPageId) onJumpToPage(res.targetPageId);
                        else if (res.targetPageTitle) onOpenOrCreateWikiPage(res.targetPageTitle);
                      } else if (res.webUrl) {
                        void window.study.openExternalFile(res.webUrl);
                      }
                    }}
                    className="pressable inline-flex max-w-[260px] cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-1 text-[11.5px] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  >
                    {res.kind === 'pdf' ? (
                      <BookOpen className="h-3 w-3 shrink-0 text-[var(--tone-ochre)]" />
                    ) : res.kind === 'video' ? (
                      <Play className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                    ) : res.kind === 'page' ? (
                      <Link2 className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                    ) : (
                      <ExternalLink className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />
                    )}
                    <span className="truncate">{res.label}</span>
                    {res.kind === 'video' && typeof res.timestampSec === 'number' && (
                      <span className="shrink-0 font-mono text-[10px] text-[var(--ink-muted)]">
                        {formatTimecode(res.timestampSec)}
                      </span>
                    )}
                    {res.sublabel && (
                      <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                        {res.sublabel}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
});
