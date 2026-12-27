/**
 * ============================================================================
 * [PART P13c · Dual-Pane PDF Study Reader & Region Capture]  StudyReaderView.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 按分类（讲义 / 习题 / 题库 / 解析 / 速查 / 全部）浏览本地 PDF 资料；
 *   2. 支持单栏 / 双栏对照（例如左侧做题 + 右侧看解析或公式速查）；
 *   3. 支持框选区域截题直接发给右侧 AI 助手答疑，并可顺手收入错题本。
 * ============================================================================
 */

import { useMemo, useState } from 'react';
import {
  BookOpen,
  Cloud,
  Columns2,
  ExternalLink,
  FolderPlus,
  PlayCircle,
  Scissors,
  Square,
} from 'lucide-react';
import type {
  AskAiPayload,
  BookCategory,
  CatalogData,
  FocusTarget,
  PdfBook,
  ProgressData,
  ResourceLinkItem,
  StudySubTab,
} from '../types/studio';
import { pdfFileUrl } from '../lib/format';
import { RegionCaptureOverlay } from './RegionCaptureOverlay';
import { ResourceHubPanel } from './ResourceHubPanel';

export interface StudyReaderViewProps {
  isVisible: boolean;
  mediaOrigin: string;
  catalog: CatalogData;
  progress: ProgressData;
  resources: ResourceLinkItem[];
  target: FocusTarget | null;
  activeSubTab: StudySubTab;
  onChangeTarget: (next: FocusTarget) => void;
  onSelectSubTab: (sub: StudySubTab) => void;
  onSaveResources: (next: ResourceLinkItem[]) => void;
  onJumpToVideo: (unitId: string) => void;
  onAskAi: (payload: AskAiPayload) => void;
  onOpenExternal: (filePath: string) => void;
  onPickFolders: () => void;
}

const SUBTAB_TO_CAT: Record<Exclude<StudySubTab, 'resources'>, BookCategory | 'all'> = {
  textbook: 'textbook',
  workbook: 'workbook',
  drill: 'drill_book',
  answer: 'answer',
  reference: 'reference',
  all: 'all',
};

export function StudyReaderView({
  mediaOrigin,
  catalog,
  progress,
  resources,
  target,
  activeSubTab,
  onChangeTarget,
  onSelectSubTab,
  onSaveResources,
  onJumpToVideo,
  onAskAi,
  onOpenExternal,
  onPickFolders,
}: StudyReaderViewProps) {
  const [splitMode, setSplitMode] = useState(false);
  const [captureActive, setCaptureActive] = useState(false);

  const filteredBooks = useMemo(() => {
    if (activeSubTab === 'resources') return catalog.books;
    const cat = SUBTAB_TO_CAT[activeSubTab];
    if (cat === 'all') return catalog.books;
    const matched = catalog.books.filter((b) => b.category === cat);
    return matched.length > 0 ? matched : catalog.books;
  }, [catalog.books, activeSubTab]);

  const primaryBook: PdfBook | undefined = useMemo(() => {
    if (target?.primaryBookId) {
      const exact = catalog.books.find((b) => b.id === target.primaryBookId);
      if (exact) return exact;
    }
    return filteredBooks[0] ?? catalog.books[0];
  }, [catalog.books, filteredBooks, target?.primaryBookId]);

  const secondaryBook: PdfBook | undefined = useMemo(() => {
    if (target?.secondaryBookId) {
      const exact = catalog.books.find((b) => b.id === target.secondaryBookId);
      if (exact) return exact;
    }
    return (
      catalog.books.find((b) => b.category === 'answer' && b.id !== primaryBook?.id) ??
      catalog.books.find((b) => b.id !== primaryBook?.id)
    );
  }, [catalog.books, primaryBook?.id, target?.secondaryBookId]);

  if (activeSubTab === 'resources') {
    return (
      <ResourceHubPanel
        books={catalog.books}
        resources={resources}
        onSaveResources={onSaveResources}
        onOpenLocalBook={(book) => {
          onChangeTarget({ ...target, mode: 'pdf', primaryBookId: book.id });
          onSelectSubTab('all');
        }}
        onPickFolders={onPickFolders}
        onAskAi={(text) => onAskAi({ contextText: text })}
      />
    );
  }

  if (catalog.books.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
        <div className="glass-panel flex max-w-lg flex-col items-center p-8">
          <BookOpen className="mb-3 h-8 w-8 text-[var(--ink-muted)]" />
          <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">暂无本地 PDF 资料</h2>
          <p className="mt-1.5 text-[13px] text-[var(--ink-secondary)]">
            你可以导入本地 PDF 文件夹开启双栏对照与框选截题，也可以直接搜索全网资料或粘贴百度/夸克/阿里云盘分享链接入库。
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onSelectSubTab('resources')}
              className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[13px]"
            >
              <Cloud className="h-4 w-4" />
              <span>搜索资料 / 导入网盘链接</span>
            </button>
            <button
              type="button"
              onClick={onPickFolders}
              className="cta-secondary pressable inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[13px]"
            >
              <FolderPlus className="h-4 w-4" />
              <span>选择本地 PDF 文件夹</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
      {/* Slim Reader Header */}
      <header className="glass-panel flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-[14px] px-3.5 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            value={primaryBook?.id ?? ''}
            onChange={(e) =>
              onChangeTarget({ ...target, mode: 'pdf', primaryBookId: e.target.value })
            }
            className="soft-pill-inset max-w-[280px] cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium outline-none"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-primary)' }}
          >
            {filteredBooks.map((b) => (
              <option key={b.id} value={b.id}>
                [{b.categoryName}] {b.title}
              </option>
            ))}
          </select>

          {splitMode && secondaryBook && (
            <select
              value={secondaryBook.id}
              onChange={(e) =>
                onChangeTarget({ ...target, mode: 'pdf', secondaryBookId: e.target.value })
              }
              className="soft-pill-inset max-w-[240px] cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium outline-none"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-primary)' }}
            >
              {catalog.books.map((b) => (
                <option key={b.id} value={b.id}>
                  右栏 · {b.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          {target?.unitId && (
            <button
              type="button"
              onClick={() => onJumpToVideo(target.unitId!)}
              className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>回放映室</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSplitMode((v) => !v)}
            className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
            title={splitMode ? '切回单栏' : '开启双栏对照'}
          >
            {splitMode ? <Square className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
            <span>{splitMode ? '单栏' : '双栏对照'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCaptureActive(true)}
            className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-xs"
            title="框选页面局部截图发给 AI 助手"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>框选截题问 AI</span>
          </button>

          {primaryBook && (
            <button
              type="button"
              onClick={() => onOpenExternal(primaryBook.path)}
              className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="用系统默认阅读器打开"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* PDF Stage */}
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        {primaryBook && (
          <div className="glass-panel flex min-w-0 flex-1 overflow-hidden rounded-[16px]">
            <iframe
              key={primaryBook.id}
              title={primaryBook.title}
              src={pdfFileUrl(mediaOrigin, primaryBook.path, progress.pdfPages[primaryBook.id])}
              className="h-full w-full border-0"
            />
          </div>
        )}

        {splitMode && secondaryBook && (
          <div className="glass-panel flex min-w-0 flex-1 overflow-hidden rounded-[16px]">
            <iframe
              key={secondaryBook.id}
              title={secondaryBook.title}
              src={pdfFileUrl(mediaOrigin, secondaryBook.path, progress.pdfPages[secondaryBook.id])}
              className="h-full w-full border-0"
            />
          </div>
        )}
      </div>

      {/* Interactive Region Capture Overlay */}
      <RegionCaptureOverlay
        active={captureActive}
        onCancel={() => setCaptureActive(false)}
        onConfirm={(rect, action) => {
          setCaptureActive(false);
          onAskAi({
            contextText:
              action === 'mistake'
                ? `请帮我复盘这道错题并总结易错点：\n文档：${primaryBook?.title ?? '本地资料'}\n我的疑问：`
                : `请帮我解析这道题/这段资料：\n文档：${primaryBook?.title ?? '本地资料'}\n我的疑问：`,
            captureRect: rect,
            saveToMistake: {
              title: primaryBook ? `${primaryBook.title} · 截题` : '截题笔记',
              stage: primaryBook?.stage ?? 'foundation',
              category: primaryBook?.categoryName ?? '综合',
              unitLabel: primaryBook?.title ?? '',
              source: '讲义例题',
              tags: [primaryBook?.categoryName ?? '截题'],
              note: '来自资料阅读器框选截题',
            },
          });
        }}
      />
    </div>
  );
}
