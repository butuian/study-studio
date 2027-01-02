/**
 * ============================================================================
 * [PART P13g · Custom Sidebar Tab Workspace]  src/components/CustomTabView.tsx
 * ----------------------------------------------------------------------------
 * 职责：渲染用户自己手动添加的自定义侧边栏栏目，支持两种通用形态：
 *   1. kind === 'board'：Notion 风格自由学习清单 / 单词卡片 / 灵感笔记工作台
 *      （持久化到 data/custom-tabs.json，支持内联快速新增、单卡展开编辑、
 *      标签筛选胶囊、状态过滤、勾选与一键「问 AI」直接提问）；
 *   2. kind === 'web'：原生内嵌任意学习网页工具（词典 / Anki / 多邻国 / 白板 / 飞书 / Notion），
 *      自带简洁地址栏、前进后退与浏览器打开按钮。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ExternalLink,
  Hash,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomBoardCard, CustomTabItem } from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';
import { buildBiliAmbientScript } from '../lib/bilibiliAmbient';
import { useI18n } from '../lib/i18n';
import { SPRING_PILL } from '../lib/motion';

export interface CustomTabViewProps {
  tab: CustomTabItem;
  cards: CustomBoardCard[];
  onSaveCards: (next: CustomBoardCard[]) => void;
  onAskAi: (text: string) => void;
  onRemoveTab: () => void;
}

type BoardStatusFilter = 'all' | 'active' | 'done';

export const CustomTabView: React.FC<CustomTabViewProps> = ({
  tab,
  cards,
  onSaveCards,
  onAskAi,
  onRemoveTab,
}) => {
  const { t } = useI18n();
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const initialSrcRef = useRef<string>(tab.url || 'https://excalidraw.com');
  const [urlDraft, setUrlDraft] = useState(tab.url || 'https://excalidraw.com');
  const [activeUrl, setActiveUrl] = useState(tab.url || 'https://excalidraw.com');
  const [confirmClearDone, setConfirmClearDone] = useState(false);

  useEffect(() => {
    const nextUrl = tab.url || 'https://excalidraw.com';
    setUrlDraft(nextUrl);
    setActiveUrl(nextUrl);
  }, [tab.id, tab.url]);

  useEffect(() => {
    if (tab.kind !== 'web') return;
    const el = webviewRef.current;
    if (!el) return;
    let ready = false;
    const applyIfBili = (urlHint?: string) => {
      if (!ready) return;
      const u = urlHint || activeUrl;
      if (!/bilibili\.com/i.test(u)) return;
      const script = buildBiliAmbientScript({
        ambient: true,
        focus: false,
        strength: 'standard',
      });
      try {
        void el.executeJavaScript(script, false).catch(() => {});
      } catch {
        // ignore
      }
    };
    const handleNav = (evt: Event) => {
      const url = (evt as Event & { url?: string }).url;
      if (url && /^https?:\/\//i.test(url)) {
        setUrlDraft(url);
        window.setTimeout(() => applyIfBili(url), 260);
      }
    };
    const handleReady = () => {
      ready = true;
      applyIfBili();
      window.setTimeout(() => applyIfBili(), 700);
    };
    el.addEventListener('dom-ready', handleReady);
    el.addEventListener('did-finish-load', handleReady);
    el.addEventListener('did-navigate', handleNav);
    el.addEventListener('did-navigate-in-page', handleNav);
    return () => {
      el.removeEventListener('dom-ready', handleReady);
      el.removeEventListener('did-finish-load', handleReady);
      el.removeEventListener('did-navigate', handleNav);
      el.removeEventListener('did-navigate-in-page', handleNav);
    };
  }, [tab.kind, tab.id, activeUrl]);

  // Board states
  const [titleInput, setTitleInput] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [contentInput, setContentInput] = useState('');
  const [showAddDetail, setShowAddDetail] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');

  // Inline card expand & editing
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTag, setEditTag] = useState('');
  const [editContent, setEditContent] = useState('');

  // Reset transient editing state when switching custom tabs
  useEffect(() => {
    setEditingCardId(null);
    setSelectedTag('all');
    setStatusFilter('all');
    setSearch('');
  }, [tab.id]);

  const defaultTag = t('记录', 'Notes');

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of cards) {
      const tagName = (c.tag || defaultTag).trim();
      counts.set(tagName, (counts.get(tagName) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [cards, defaultTag]);

  const statusCounts = useMemo(() => {
    let done = 0;
    for (const c of cards) {
      if (c.done) done += 1;
    }
    return {
      all: cards.length,
      active: cards.length - done,
      done,
    };
  }, [cards]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((c) => {
      if (statusFilter === 'active' && c.done) return false;
      if (statusFilter === 'done' && !c.done) return false;
      if (selectedTag !== 'all' && (c.tag || defaultTag).trim() !== selectedTag) {
        return false;
      }
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.content.toLowerCase().includes(q) ||
        c.tag.toLowerCase().includes(q)
      );
    });
  }, [cards, defaultTag, search, selectedTag, statusFilter]);

  if (tab.kind === 'web') {
    const handleNavigate = (e: React.FormEvent) => {
      e.preventDefault();
      let next = urlDraft.trim();
      if (!next) return;
      if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
      setUrlDraft(next);
      setActiveUrl(next);
      try {
        void webviewRef.current?.loadURL(next);
      } catch {
        // ignore
      }
    };

    return (
      <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
        <header className="glass-panel flex shrink-0 items-center justify-between gap-2 rounded-[14px] px-3 py-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => webviewRef.current?.goBack()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('后退', 'Back')}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goForward()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('前进', 'Forward')}
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('刷新', 'Reload')}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <form onSubmit={handleNavigate} className="flex min-w-0 flex-1 items-center gap-2">
            <input
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              className="soft-pill-inset h-7.5 min-w-0 flex-1 rounded-full px-3.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
            />
          </form>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void window.study.openExternalFile(activeUrl)}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('在系统浏览器打开', 'Open in system browser')}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRemoveTab}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--tone-terracotta)]"
              title={t('移除此自定义栏目', 'Remove this custom tab')}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <div className="glass-panel min-h-0 flex-1 overflow-hidden rounded-[16px]">
          <webview
            ref={webviewRef}
            src={initialSrcRef.current}
            partition="persist:study-web-tools"
            allowpopups={'true' as unknown as boolean}
            className="h-full w-full border-0"
          />
        </div>
      </div>
    );
  }

  // Board Mode: Notion-styled Minimalist Cards & Inline Quick-Edit Workspace
  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) return;
    const nextCard: CustomBoardCard = {
      id: `card_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: titleInput.trim(),
      content: contentInput.trim(),
      tag: tagInput.trim() || (selectedTag !== 'all' ? selectedTag : defaultTag),
      done: false,
      createdAt: new Date().toISOString(),
    };
    onSaveCards([nextCard, ...cards]);
    setTitleInput('');
    setContentInput('');
    setTagInput('');
    setShowAddDetail(false);
  };

  const startEditCard = (card: CustomBoardCard) => {
    setEditingCardId(card.id);
    setEditTitle(card.title);
    setEditTag(card.tag);
    setEditContent(card.content);
  };

  const commitEditCard = (cardId: string) => {
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setEditingCardId(null);
      return;
    }
    onSaveCards(
      cards.map((c) =>
        c.id === cardId
          ? {
              ...c,
              title: trimmedTitle,
              tag: editTag.trim() || defaultTag,
              content: editContent.trim(),
            }
          : c,
      ),
    );
    setEditingCardId(null);
  };

  const statusTabs: Array<{ id: BoardStatusFilter; label: string; count: number }> = [
    { id: 'all', label: t('全部', 'All'), count: statusCounts.all },
    { id: 'active', label: t('进行中', 'In Progress'), count: statusCounts.active },
    { id: 'done', label: t('已完成', 'Done'), count: statusCounts.done },
  ];

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5 px-8 py-7 pb-14">
      {/* Header: Minimalist Notion Page Title + Search + Remove */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.025em] text-[var(--ink-primary)]">
            {tab.title}
          </h1>
          <p className="mt-1 text-[12.5px] text-[var(--ink-secondary)]">
            {tab.description ||
              t(
                'Notion 风格自由卡片与快编清单板 · 本地持久化，支持随时展开编辑与一键问 AI',
                'Notion-style free-form cards and quick lists · Stored locally, expand to edit anytime, and ask AI in one click',
              )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="notion-surface flex h-8.5 w-[210px] items-center gap-2 rounded-[9px] px-3">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('搜索卡片或标签…', 'Search cards or tags…')}
              className="selectable w-full min-w-0 bg-transparent text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/75"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {statusCounts.done > 0 &&
            (confirmClearDone ? (
              <div className="inline-flex h-8.5 items-center gap-1.5 rounded-[9px] border border-[var(--tone-terracotta)]/40 bg-[var(--m3-danger-soft)] px-2.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearDone(false);
                    onSaveCards(cards.filter((c) => !c.done));
                  }}
                  className="cursor-pointer font-semibold text-[var(--m3-danger)] hover:underline"
                >
                  {t(`确认清理 ${statusCounts.done} 项？`, `Clear ${statusCounts.done} done?`)}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearDone(false)}
                  className="cursor-pointer text-[var(--ink-secondary)]"
                >
                  {t('取消', 'Cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearDone(true)}
                className="pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t(`清理已完成 (${statusCounts.done})`, `Clear Done (${statusCounts.done})`)}</span>
              </button>
            ))}

          <button
            type="button"
            onClick={onRemoveTab}
            className="pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12px] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--tone-terracotta)]"
            title={t('删除此栏目', 'Delete this tab')}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('移除栏目', 'Remove Tab')}</span>
          </button>
        </div>
      </header>

      {/* Monochrome Underline Status Tabs + Tag Filter Capsules */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-2">
        <div className="flex items-center gap-4">
          {statusTabs.map((item) => {
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`relative flex cursor-pointer items-center gap-1.5 pb-2 text-[13px] transition-colors ${
                  active
                    ? 'font-semibold text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]'
                }`}
              >
                <span>{item.label}</span>
                <span className="text-[11px] tabular-nums opacity-65">{item.count}</span>
                {active && (
                  <motion.span
                    layoutId={`custom-board-tab-${tab.id}`}
                    transition={SPRING_PILL}
                    className="tab-indicator absolute right-0 -bottom-[9px] left-0 h-[2px] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Tag Filter Pills */}
        {allTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedTag('all')}
              className={`pressable h-6.5 cursor-pointer rounded-[7px] px-2.5 text-[11.5px] transition-colors ${
                selectedTag === 'all'
                  ? 'font-semibold'
                  : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
              style={
                selectedTag === 'all'
                  ? {
                      backgroundColor: 'var(--tab-underline)',
                      color: 'var(--surface-solid)',
                    }
                  : undefined
              }
            >
              {t('全部标签', 'All Tags')}
            </button>
            {allTags.map(([tag, count]) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(active ? 'all' : tag)}
                  className={`pressable inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] transition-colors ${
                    active
                      ? 'font-semibold'
                      : 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
                  }`}
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--tab-underline)',
                          color: 'var(--surface-solid)',
                        }
                      : undefined
                  }
                >
                  <Hash className="h-2.5 w-2.5 opacity-65" />
                  <span>{tag}</span>
                  <span className="text-[10px] tabular-nums opacity-65">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Inline Notion Quick-Add Row */}
      <form
        onSubmit={handleAddCard}
        className="notion-surface rounded-[14px] p-3 transition-shadow"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[220px] flex-1 items-center gap-2 px-1">
            <Plus className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
            <input
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder={t(
                `快速新增一条「${tab.title}」卡片（回车立即保存）…`,
                `Quickly add a card to “${tab.title}” (Enter to save)…`,
              )}
              className="selectable h-8 w-full bg-transparent text-[13.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/70"
            />
          </div>

          <input
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder={t('标签', 'Tag')}
            className="selectable h-8 w-[104px] rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
          />

          <button
            type="button"
            onClick={() => setShowAddDetail((v) => !v)}
            className={`pressable inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-[11.5px] transition-colors ${
              showAddDetail || contentInput
                ? 'bg-[var(--surface-subtle)] font-medium text-[var(--ink-primary)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <span>{t('补充详情', 'Add Details')}</span>
            <ChevronDown
              className="h-3 w-3 transition-transform duration-150"
              style={{ transform: showAddDetail ? 'rotate(180deg)' : 'rotate(0deg)' }}
            />
          </button>

          <button
            type="submit"
            disabled={!titleInput.trim()}
            className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12px] font-semibold disabled:opacity-35"
            style={{
              backgroundColor: 'var(--tab-underline)',
              color: 'var(--surface-solid)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('新增', 'Add')}</span>
          </button>
        </div>

        <AnimatePresence initial={false}>
          {showAddDetail && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2.5">
                <textarea
                  rows={2}
                  value={contentInput}
                  onChange={(e) => setContentInput(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && titleInput.trim()) {
                      e.preventDefault();
                      handleAddCard(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder={t(
                    '补充详细例句、推导步骤、链接或灵感（Ctrl+Enter 快捷提交）…',
                    'Add examples, derivations, links, or ideas (Ctrl+Enter to submit)…',
                  )}
                  className="selectable w-full resize-none rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/75 p-2.5 text-[12.5px] leading-relaxed text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </form>

      {/* Cards Grid */}
      {filteredCards.length === 0 ? (
        <section className="notion-surface flex flex-col items-center rounded-[16px] p-10 text-center">
          <p className="text-[14.5px] font-semibold text-[var(--ink-primary)]">
            {cards.length === 0 ? t('这里还是空的', 'Nothing here yet') : t('当前筛选下没有匹配的卡片', 'No cards match the current filters')}
          </p>
          <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
            {cards.length === 0
              ? t(
                  '在上方快编行输入标题按回车即可记一条，点击任意卡片可展开原位编辑。',
                  'Type a title in the quick-add bar above and press Enter to save one. Click any card to edit it in place.',
                )
              : t(
                  '尝试清空搜索关键词或切换上方的状态与标签筛选。',
                  'Try clearing the search or switching the status and tag filters above.',
                )}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filteredCards.map((card) => {
            const isEditing = editingCardId === card.id;

            if (isEditing) {
              return (
                <article
                  key={card.id}
                  className="notion-surface flex flex-col gap-2.5 rounded-[14px] p-4 ring-1 ring-[var(--border-strong)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      autoFocus
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          commitEditCard(card.id);
                        } else if (e.key === 'Escape') {
                          setEditingCardId(null);
                        }
                      }}
                      placeholder={t('卡片标题', 'Card title')}
                      className="selectable min-w-0 flex-1 bg-transparent text-[14px] font-semibold text-[var(--ink-primary)] outline-none"
                    />
                    <input
                      value={editTag}
                      onChange={(e) => setEditTag(e.target.value)}
                      placeholder={t('标签', 'Tag')}
                      className="selectable h-6.5 w-[88px] rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2 text-[11px] text-[var(--ink-primary)] outline-none"
                    />
                  </div>

                  <textarea
                    rows={4}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        e.preventDefault();
                        commitEditCard(card.id);
                      } else if (e.key === 'Escape') {
                        setEditingCardId(null);
                      }
                    }}
                    placeholder={t(
                      '详细内容、例句、推导步骤或补充备注…',
                      'Details, examples, derivations, or notes…',
                    )}
                    className="selectable w-full resize-none rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/75 p-2.5 text-[12.5px] leading-relaxed text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                  />

                  <div className="flex items-center justify-between pt-1 text-[11px]">
                    <span className="text-[var(--ink-muted)]">
                      {t('Ctrl+Enter 保存 · Esc 取消', 'Ctrl+Enter to save · Esc to cancel')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingCardId(null)}
                        className="pressable h-7 cursor-pointer rounded-[7px] px-2.5 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
                      >
                        {t('取消', 'Cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => commitEditCard(card.id)}
                        className="pressable h-7 cursor-pointer rounded-[7px] px-3 font-semibold"
                        style={{
                          backgroundColor: 'var(--tab-underline)',
                          color: 'var(--surface-solid)',
                        }}
                      >
                        {t('保存修改', 'Save Changes')}
                      </button>
                    </div>
                  </div>
                </article>
              );
            }

            return (
              <article
                key={card.id}
                className="notion-surface card-hover group/card flex flex-col gap-2.5 rounded-[14px] p-4 transition-opacity duration-150"
                style={{ opacity: card.done ? 0.68 : 1 }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onSaveCards(
                          cards.map((c) =>
                            c.id === card.id ? { ...c, done: !c.done } : c,
                          ),
                        )
                      }
                      className="pressable mt-[3px] flex h-[17px] w-[17px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border transition-colors"
                      style={{
                        borderColor: card.done
                          ? 'var(--tab-underline)'
                          : 'var(--border-strong)',
                        backgroundColor: card.done
                          ? 'var(--tab-underline)'
                          : 'transparent',
                        color: card.done ? 'var(--surface-solid)' : 'transparent',
                      }}
                      aria-label={
                        card.done
                          ? t('标记未完成', 'Mark as not done')
                          : t('标记已完成', 'Mark as done')
                      }
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </button>

                    <div
                      onClick={() => startEditCard(card)}
                      className="min-w-0 flex-1 cursor-text"
                      title={t('点击展开原位编辑', 'Click to edit in place')}
                    >
                      <h3
                        className={`text-[14px] font-semibold leading-snug ${
                          card.done
                            ? 'line-through text-[var(--ink-muted)]'
                            : 'text-[var(--ink-primary)]'
                        }`}
                      >
                        {card.title}
                      </h3>
                      {card.content ? (
                        <p className="selectable mt-1.5 text-[12.5px] leading-relaxed whitespace-pre-wrap text-[var(--ink-secondary)]">
                          {card.content}
                        </p>
                      ) : (
                        <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]/60 opacity-0 transition-opacity group-hover/card:opacity-100">
                          {t('点击补充详细笔记…', 'Click to add details…')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/card:opacity-100">
                    <button
                      type="button"
                      onClick={() => startEditCard(card)}
                      className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      title={t('编辑卡片', 'Edit card')}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSaveCards(cards.filter((c) => c.id !== card.id))}
                      className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--tone-terracotta)]"
                      title={t('删除卡片', 'Delete card')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-auto flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTag(selectedTag === card.tag ? 'all' : card.tag)
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    <Hash className="h-2.5 w-2.5 opacity-60" />
                    <span>{card.tag}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onAskAi(
                        t(
                          `请围绕我「${tab.title}」里的这条笔记帮我延展讲解或出练习：\n标题：${card.title}\n内容：${card.content || '无'}`,
                          `Help me expand on this note in “${tab.title}” with an explanation or practice questions:\nTitle: ${card.title}\nContent: ${card.content || '(none)'}`,
                        ),
                      )
                    }
                    className="pressable inline-flex cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{t('问 AI', 'Ask AI')}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
