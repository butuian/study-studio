/**
 * ============================================================================
 * [PART P13g · Custom Sidebar Tab Workspace]  src/components/CustomTabView.tsx
 * ----------------------------------------------------------------------------
 * 职责：渲染用户自己手动添加的自定义侧边栏栏目，支持两种通用形态：
 *   1. kind === 'board'：自由学习清单 / 单词卡片 / 灵感笔记工作台（持久化到 data/custom-tabs.json，
 *      支持新增/勾选/标签筛选/一键发给右侧 AI 助手展开讨论）；
 *   2. kind === 'web'：原生内嵌任意学习网页工具（词典 / Anki / 多邻国 / 白板 / 飞书 / Notion），
 *      自带简洁地址栏、前进后退与浏览器打开按钮。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CustomBoardCard, CustomTabItem } from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';
import { buildBiliAmbientScript } from '../lib/bilibiliAmbient';

export interface CustomTabViewProps {
  tab: CustomTabItem;
  cards: CustomBoardCard[];
  onSaveCards: (next: CustomBoardCard[]) => void;
  onAskAi: (text: string) => void;
  onRemoveTab: () => void;
}

export const CustomTabView: React.FC<CustomTabViewProps> = ({
  tab,
  cards,
  onSaveCards,
  onAskAi,
  onRemoveTab,
}) => {
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const initialSrcRef = useRef<string>(tab.url || 'https://excalidraw.com');
  const [urlDraft, setUrlDraft] = useState(tab.url || 'https://excalidraw.com');
  const [activeUrl, setActiveUrl] = useState(tab.url || 'https://excalidraw.com');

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
      if (!/(bilibili|youtube)\.com/i.test(u)) return;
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

  const [titleInput, setTitleInput] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [contentInput, setContentInput] = useState('');
  const [search, setSearch] = useState('');

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.content.toLowerCase().includes(q) ||
        c.tag.toLowerCase().includes(q),
    );
  }, [cards, search]);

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
              title="后退"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goForward()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="前进"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="刷新"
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
              title="在系统浏览器打开"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRemoveTab}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--tone-terracotta)]"
              title="移除此自定义栏目"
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

  // Board Mode: Free-form Study Cards, Checklists & Notes
  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) return;
    const nextCard: CustomBoardCard = {
      id: `card_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: titleInput.trim(),
      content: contentInput.trim(),
      tag: tagInput.trim() || '记录',
      done: false,
      createdAt: new Date().toISOString(),
    };
    onSaveCards([nextCard, ...cards]);
    setTitleInput('');
    setContentInput('');
    setTagInput('');
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6 px-8 py-8 pb-14">
      <section className="glass-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
              {tab.title}
            </h1>
            <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
              {tab.description || '自定义自由笔记与学习清单板 · 数据保存在本地 data/custom-tabs.json，支持 AI 协同读写'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="soft-pill-inset flex h-9 min-w-[200px] items-center gap-2 rounded-full px-3.5">
              <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选卡片或标签…"
                className="w-full bg-transparent text-xs text-[var(--ink-primary)] outline-none"
              />
            </div>

            <button
              type="button"
              onClick={onRemoveTab}
              className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs text-[var(--ink-muted)] hover:text-[var(--tone-terracotta)]"
              title="删除此栏目"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>移除栏目</span>
            </button>
          </div>
        </div>

        {/* Quick Add Card Bar */}
        <form onSubmit={handleAddCard} className="mt-5 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <input
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder={`添加一条「${tab.title}」条目（如生词、句型、知识点、待办或灵感）…`}
              className="soft-pill-inset h-10 min-w-[240px] flex-1 rounded-[12px] px-3.5 text-[13px] text-[var(--ink-primary)] outline-none"
            />
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="标签（可选）"
              className="soft-pill-inset h-10 w-[120px] rounded-[12px] px-3 text-xs text-[var(--ink-primary)] outline-none"
            />
            <button
              type="submit"
              disabled={!titleInput.trim()}
              className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-1.5 px-4.5 text-xs disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>添加</span>
            </button>
          </div>
          <textarea
            rows={2}
            value={contentInput}
            onChange={(e) => setContentInput(e.target.value)}
            placeholder="补充详细例句、推导步骤、链接或心得（可选）…"
            className="soft-pill-inset w-full rounded-[12px] p-3 text-xs text-[var(--ink-primary)] outline-none"
          />
        </form>
      </section>

      {filteredCards.length === 0 ? (
        <section className="glass-panel flex flex-col items-center p-10 text-center">
          <p className="text-[14.5px] font-semibold text-[var(--ink-primary)]">这里还是空的</p>
          <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
            在上方输入框随手记一条，或者让右侧 AI 助手帮你整理内容后直接归档进来。
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filteredCards.map((card) => (
            <article
              key={card.id}
              className="glass-panel flex flex-col gap-2.5 p-4.5"
              style={{ opacity: card.done ? 0.68 : 1 }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onSaveCards(
                        cards.map((c) => (c.id === card.id ? { ...c, done: !c.done } : c)),
                      )
                    }
                    className="pressable mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border"
                    style={{
                      borderColor: card.done ? 'var(--tone-sage)' : 'var(--border-strong)',
                      backgroundColor: card.done ? 'var(--tone-sage)' : 'transparent',
                      color: card.done ? '#FFFFFF' : 'transparent',
                    }}
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h3
                      className={`text-[14px] font-semibold ${
                        card.done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'
                      }`}
                    >
                      {card.title}
                    </h3>
                    {card.content && (
                      <p className="selectable mt-1 text-[12.5px] leading-relaxed whitespace-pre-wrap text-[var(--ink-secondary)]">
                        {card.content}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSaveCards(cards.filter((c) => c.id !== card.id))}
                  className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:text-[var(--tone-terracotta)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-auto flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                <span className="soft-pill-inset rounded-full px-2.5 py-0.5 text-[var(--ink-secondary)]">
                  {card.tag}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onAskAi(
                      `请围绕我「${tab.title}」里的这条笔记帮我延展讲解或出练习：\n标题：${card.title}\n内容：${card.content || '无'}`,
                    )
                  }
                  className="pressable inline-flex cursor-pointer items-center gap-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>问 AI 展开</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
