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

import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Columns2,
  ExternalLink,
  FilePlus2,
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
  StudySubTab,
} from '../types/studio';
import { pdfFileUrl } from '../lib/format';
import { useStudyContext } from '../core/studyContext';
import { RegionCaptureOverlay } from './RegionCaptureOverlay';

export interface StudyReaderViewProps {
  isVisible: boolean;
  mediaOrigin: string;
  catalog: CatalogData;
  progress: ProgressData;
  target: FocusTarget | null;
  activeSubTab: StudySubTab;
  onChangeTarget: (next: FocusTarget) => void;
  /** 打开统一导入 / 直接选择 PDF 资料文件 */
  onOpenImportFiles: () => void;
  onJumpToVideo: (unitId: string) => void;
  onSavePdfPage?: (bookId: string, page: number) => void;
  onAskAi: (payload: AskAiPayload) => void;
  onOpenExternal: (filePath: string) => void;
  onPickFolders: () => void;
}

const SUBTAB_TO_CAT: Record<StudySubTab, BookCategory | 'all'> = {
  textbook: 'textbook',
  workbook: 'workbook',
  drill: 'drill_book',
  answer: 'answer',
  reference: 'reference',
  all: 'all',
};

export function StudyReaderView({
  isVisible,
  mediaOrigin,
  catalog,
  progress,
  target,
  activeSubTab,
  onChangeTarget,
  onOpenImportFiles,
  onJumpToVideo,
  onSavePdfPage,
  onAskAi,
  onOpenExternal,
  onPickFolders,
}: StudyReaderViewProps) {
  const { setActivePdf } = useStudyContext();
  const [splitMode, setSplitMode] = useState(false);
  const [captureActive, setCaptureActive] = useState(false);
  const [pageInput, setPageInput] = useState('1');
  const [jumpSeq, setJumpSeq] = useState(0);

  const filteredBooks = useMemo(() => {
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

  useEffect(() => {
    if (!primaryBook) return;
    const saved = progress.pdfPages[primaryBook.id] ?? 1;
    setPageInput(String(saved));
  }, [primaryBook?.id, progress.pdfPages]);

  /** 把「此刻在读哪本书、第几页」上报给全局学习上下文（供插件与 DSH 联动感知） */
  const primaryPage = primaryBook ? (progress.pdfPages[primaryBook.id] ?? 1) : 1;
  useEffect(() => {
    if (!isVisible || !primaryBook) return;
    setActivePdf({
      bookId: primaryBook.id,
      title: primaryBook.title,
      page: primaryPage,
    });
  }, [isVisible, primaryBook, primaryPage, setActivePdf]);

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

  if (catalog.books.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
        <div className="glass-panel flex max-w-lg flex-col items-center p-8">
          <BookOpen className="mb-3 h-8 w-8 text-[var(--ink-muted)]" />
          <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">暂无本地 PDF 资料</h2>
          <p className="mt-1.5 text-[13px] text-[var(--ink-secondary)]">
            你可以直接导入 PDF 文件或选择本地资料文件夹，开启双栏对照与框选截题；导入的资料只保存在本机。
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenImportFiles}
              className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[13px]"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>导入 PDF</span>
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
          {primaryBook && onSavePdfPage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const pg = Math.max(1, Math.floor(Number(pageInput) || 1));
                setPageInput(String(pg));
                onSavePdfPage(primaryBook.id, pg);
                setJumpSeq((s) => s + 1);
              }}
              className="soft-pill-inset inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs"
              title="输入页码按回车可跳页并自动记住断点，下次打开直接续读"
            >
              <Bookmark className="h-3 w-3 text-[var(--ink-muted)]" />
              <span className="text-[11px] text-[var(--ink-muted)]">第</span>
              <input
                type="number"
                min={1}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                className="w-11 bg-transparent text-center font-mono text-xs text-[var(--ink-primary)] outline-none"
              />
              <span className="text-[11px] text-[var(--ink-muted)]">页</span>
              <button
                type="submit"
                className="pressable ml-0.5 cursor-pointer rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-primary)]"
              >
                记页
              </button>
            </form>
          )}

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
            onClick={onOpenImportFiles}
            className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs"
            title="导入 PDF / 计划 / 图片等学习资料"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>导入 PDF</span>
          </button>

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
              key={`${primaryBook.id}_${jumpSeq}`}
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
