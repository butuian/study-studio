/**
 * ============================================================================
 * [PART P10h · Global Ctrl+K Command & Quick-Jump Palette]
 * File: src/components/common/CommandPalette.tsx
 * ----------------------------------------------------------------------------
 * 职责：极速跨模块搜索与动作中枢（Ctrl+K 随时呼出）：
 *   - 秒搜 笔记页 / FSRS 闪卡错题 / PDF 资料 / 学习任务；
 *   - 常用动作一键直达（新建笔记 / 开始今日 FSRS 刷卡 / 展开 AI / 切换明暗）；
 *   - 全键盘流（↑/↓ 选择、Enter 执行、Esc 关闭），IME 组合态零误触。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  CalendarCheck,
  FilePlus2,
  FileText,
  Layers,
  Moon,
  PanelRight,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  MistakeItem,
  NotePage,
  PdfBook,
  ScheduleData,
} from '../../types/studio';
import { buildGlobalSearchItems, type GlobalSearchItem } from '../../lib/knowledgeGraph';
import { todayIso } from '../../lib/format';
import { POPOVER_ENTER } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  pages: NotePage[];
  books: PdfBook[];
  mistakes: MistakeItem[];
  schedule: ScheduleData | null;
  pdfPages?: Record<string, number>;
  dueCount: number;
  resolvedTheme: 'paper' | 'ink';
  onJumpToNote: (pageId: string) => void;
  onJumpToMistake: (mistakeId: string, startSession?: boolean) => void;
  onJumpToPdf: (bookId: string, page?: number) => void;
  onJumpToTask: (date: string, blockId: string) => void;
  onCreateNewNote: () => void;
  onStartDueReview: () => void;
  onToggleAi: () => void;
  onCycleTheme: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  pages,
  books,
  mistakes,
  schedule,
  pdfPages,
  dueCount,
  resolvedTheme,
  onJumpToNote,
  onJumpToMistake,
  onJumpToPdf,
  onJumpToTask,
  onCreateNewNote,
  onStartDueReview,
  onToggleAi,
  onCycleTheme,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const today = todayIso();

  const items = useMemo<GlobalSearchItem[]>(() => {
    const q = query.trim().toLowerCase();
    const allQuickActions: GlobalSearchItem[] = [
      {
        id: 'act:start-review',
        kind: 'action',
        title: dueCount > 0 ? t(`开始今日 FSRS 刷卡（${dueCount} 张待复习）`, `Start FSRS Review (${dueCount} due)`) : t('打开 FSRS 复盘库', 'Open FSRS Review Deck'),
        subtitle: t('主动回忆四档评分，动态排期', 'Active recall with 4-level FSRS scheduling'),
        badge: dueCount > 0 ? `${dueCount}` : undefined,
        keywords: 'fsrs review flashcard 刷卡 复盘 复习 错题',
        priority: 95,
        payload: { kind: 'action', actionId: 'start-review' },
      },
      {
        id: 'act:new-note',
        kind: 'action',
        title: t('新建空白笔记页', 'New Note Page'),
        subtitle: t('支持双链 [[页面]]、LaTeX 公式、Ctrl+V 贴图与折叠闪卡', 'Wiki-links, LaTeX, image paste & flashcards'),
        keywords: 'new note page 新建 笔记 页面',
        priority: 92,
        payload: { kind: 'action', actionId: 'new-note' },
      },
      {
        id: 'act:toggle-ai',
        kind: 'action',
        title: t('展开 / 收起右侧 AI 伴学', 'Toggle AI Companion Drawer'),
        subtitle: 'Ctrl + J',
        keywords: 'ai chat assistant 助手 伴学 对话',
        priority: 90,
        payload: { kind: 'action', actionId: 'toggle-ai' },
      },
      {
        id: 'act:toggle-theme',
        kind: 'action',
        title: resolvedTheme === 'paper' ? t('切换到深色模式', 'Switch to Dark Mode') : t('切换到浅色模式', 'Switch to Light Mode'),
        subtitle: t('全局外观即时切换', 'Instant theme switch'),
        keywords: 'theme dark light 主题 深色 浅色',
        priority: 85,
        payload: { kind: 'action', actionId: 'toggle-theme' },
      },
    ];
    const quickActions = allQuickActions.filter(
      (a) => !q || a.title.toLowerCase().includes(q) || a.keywords.includes(q),
    );

    const contentItems = buildGlobalSearchItems({
      pages,
      books,
      mistakes,
      schedule,
      pdfPages,
      todayIso: today,
      query,
    });

    return q ? [...contentItems, ...quickActions] : [...quickActions, ...contentItems];
  }, [books, dueCount, mistakes, pages, pdfPages, query, resolvedTheme, schedule, t, today]);

  useEffect(() => {
    setActiveIndex((idx) => (items.length === 0 ? 0 : Math.min(idx, items.length - 1)));
  }, [items.length]);

  const executeItem = (item: GlobalSearchItem | undefined) => {
    if (!item) return;
    onClose();
    switch (item.payload.kind) {
      case 'note':
        onJumpToNote(item.payload.pageId);
        break;
      case 'card':
        onJumpToMistake(item.payload.mistakeId);
        break;
      case 'pdf':
        onJumpToPdf(item.payload.bookId, item.payload.page);
        break;
      case 'task':
        onJumpToTask(item.payload.date, item.payload.blockId);
        break;
      case 'action':
        if (item.payload.actionId === 'new-note') onCreateNewNote();
        else if (item.payload.actionId === 'start-review') onStartDueReview();
        else if (item.payload.actionId === 'toggle-ai') onToggleAi();
        else if (item.payload.actionId === 'toggle-theme') onCycleTheme();
        break;
    }
  };

  if (!open) return null;

  const renderIcon = (item: GlobalSearchItem) => {
    if (item.kind === 'note') return <FileText className="h-4 w-4 text-[var(--ink-secondary)]" />;
    if (item.kind === 'card') return <Layers className="h-4 w-4 text-[var(--accent-primary)]" />;
    if (item.kind === 'pdf') return <BookOpen className="h-4 w-4 text-[var(--tone-ochre)]" />;
    if (item.kind === 'task') return <CalendarCheck className="h-4 w-4 text-[var(--tone-sage)]" />;
    if (item.payload.kind === 'action') {
      if (item.payload.actionId === 'new-note') return <FilePlus2 className="h-4 w-4 text-[var(--accent-primary)]" />;
      if (item.payload.actionId === 'start-review') return <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />;
      if (item.payload.actionId === 'toggle-ai') return <PanelRight className="h-4 w-4 text-[var(--ink-secondary)]" />;
      return resolvedTheme === 'paper' ? (
        <Moon className="h-4 w-4 text-[var(--ink-secondary)]" />
      ) : (
        <Sun className="h-4 w-4 text-[var(--ink-secondary)]" />
      );
    }
    return <Search className="h-4 w-4 text-[var(--ink-muted)]" />;
  };

  const kindTag = (kind: GlobalSearchItem['kind']) => {
    switch (kind) {
      case 'note':
        return t('笔记', 'Note');
      case 'card':
        return t('闪卡', 'Card');
      case 'pdf':
        return 'PDF';
      case 'task':
        return t('任务', 'Task');
      case 'action':
        return t('快捷', 'Action');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={POPOVER_ENTER}
        className="surface-float flex max-h-[68vh] w-full max-w-[580px] flex-col overflow-hidden rounded-[18px] border border-[var(--border-subtle)]"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => (items.length === 0 ? 0 : (i - 1 + items.length) % items.length));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            executeItem(items[activeIndex]);
          }
        }}
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={t(
              '搜索笔记页、FSRS 闪卡、PDF 资料、计划任务或快捷动作…',
              'Jump to notes, FSRS cards, PDFs, tasks, or actions…',
            )}
            className="selectable min-w-0 flex-1 bg-transparent text-[14px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/75"
          />
          <kbd className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ink-muted)]">
            ESC
          </kbd>
        </div>

        {/* Result List */}
        <div className="scroll-thin flex-1 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-[var(--ink-muted)]">
              {t('没有找到匹配项，换个关键词试试', 'No matching items found')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {items.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-[11px] px-3 py-2 text-left transition-colors ${
                      isActive ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-subtle)]/60'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-base)]">
                      {renderIcon(item)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                          {item.title}
                        </span>
                        {item.badge && (
                          <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--accent-primary)]">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <p className="truncate text-[11.5px] text-[var(--ink-muted)]">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-[5px] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                      {kindTag(item.kind)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2 text-[11px] text-[var(--ink-muted)]">
          <span>
            {t('↑↓ 切换 · Enter 跳转 · Ctrl+1~5 速切栏目', '↑↓ Navigate · Enter Open · Ctrl+1–5 Switch Tabs')}
          </span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </motion.div>
    </div>
  );
};
