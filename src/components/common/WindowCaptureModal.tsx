/**
 * ============================================================================
 * [PART P13m · Unified Window & Screen Capture Picker + Cropper]
 * File: src/components/common/WindowCaptureModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：把 Study Studio 的截屏升级为「桌面窗口选择器 + 高清二次裁剪 + 框选当前页」：
 *   1. 展示当前系统所有打开的窗口与屏幕实时缩略图（Electron desktopCapturer）；
 *   2. 点击任意窗口后进入高清裁剪预览，支持整窗直接使用或鼠标拖拽精裁一道题/公式；
 *   3. 三出口直通学习闭环：发给 AI 解答 / 直接贴入当前笔记 / 收入 FSRS 错题复盘；
 *   4. 顶部一键切回「直接框选 Study Studio 当前画面」（不遮挡原页）。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AppWindow,
  ArrowLeft,
  BookmarkPlus,
  Crop,
  Loader2,
  Monitor,
  NotebookPen,
  RefreshCw,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
import type { CaptureSourceItem } from '../../types/studio';
import { POPOVER_ENTER } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';

export type CaptureDeliveryAction = 'ask' | 'note' | 'mistake';

export interface WindowCaptureModalProps {
  open: boolean;
  onClose: () => void;
  /** 切到在 Study Studio 当前画面上直接框选 */
  onSwitchToRegionSelect: () => void;
  /** 输出最终截好的 PNG dataUrl（整窗或精裁区域）及去向 */
  onDeliverImage: (dataUrl: string, action: CaptureDeliveryAction, sourceLabel: string) => void;
}

interface NormalizedCrop {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export const WindowCaptureModal: React.FC<WindowCaptureModalProps> = ({
  open,
  onClose,
  onSwitchToRegionSelect,
  onDeliverImage,
}) => {
  const { t } = useI18n();
  const [sources, setSources] = useState<CaptureSourceItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<{
    name: string;
    dataUrl: string;
  } | null>(null);
  const [crop, setCrop] = useState<NormalizedCrop | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const loadSources = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await window.study.listCaptureSources();
      setSources(Array.isArray(list) ? list : []);
    } catch {
      setSources([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setSelectedSource(null);
      setCrop(null);
      setDragging(false);
      setCapturingId(null);
      return;
    }
    void loadSources();
  }, [loadSources, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (selectedSource) {
          setSelectedSource(null);
          setCrop(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, open, selectedSource]);

  const handlePickSource = async (src: CaptureSourceItem) => {
    if (capturingId) return;
    setCapturingId(src.id);
    try {
      const fullDataUrl = await window.study.captureSourceImage(src.id);
      setSelectedSource({
        name: src.name,
        dataUrl: fullDataUrl || src.thumbnailDataUrl,
      });
      setCrop(null);
    } finally {
      setCapturingId(null);
    }
  };

  const getRelPoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const img = imgRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handleCropDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const pt = getRelPoint(e.clientX, e.clientY);
    if (!pt) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = pt;
    setDragging(true);
    setCrop({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleCropMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragOriginRef.current) return;
    const pt = getRelPoint(e.clientX, e.clientY);
    if (!pt) return;
    const o = dragOriginRef.current;
    setCrop({
      x: Math.min(o.x, pt.x),
      y: Math.min(o.y, pt.y),
      w: Math.abs(pt.x - o.x),
      h: Math.abs(pt.y - o.y),
    });
  };

  const handleCropUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    dragOriginRef.current = null;
    setCrop((prev) => (prev && prev.w >= 0.025 && prev.h >= 0.025 ? prev : null));
  };

  const buildFinalDataUrl = (): string => {
    if (!selectedSource) return '';
    const img = imgRef.current;
    if (!crop || !img || img.naturalWidth < 2 || img.naturalHeight < 2) {
      return selectedSource.dataUrl;
    }
    const sx = Math.round(crop.x * img.naturalWidth);
    const sy = Math.round(crop.y * img.naturalHeight);
    const sw = Math.max(8, Math.round(crop.w * img.naturalWidth));
    const sh = Math.max(8, Math.round(crop.h * img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return selectedSource.dataUrl;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvas.toDataURL('image/png');
  };

  const deliver = (action: CaptureDeliveryAction) => {
    if (!selectedSource) return;
    const finalUrl = buildFinalDataUrl();
    const label = selectedSource.name;
    onClose();
    onDeliverImage(finalUrl, action, label);
  };

  if (!open) return null;

  const screens = sources.filter((s) => s.kind === 'screen');
  const windows = sources.filter((s) => s.kind === 'window');

  return (
    <div
      className="fixed inset-0 z-[58] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={POPOVER_ENTER}
        className="surface-float flex max-h-[86vh] w-full max-w-[820px] flex-col overflow-hidden rounded-[20px] border border-[var(--border-subtle)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            {selectedSource ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedSource(null);
                  setCrop(null);
                }}
                className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('重选窗口', 'Back')}</span>
              </button>
            ) : (
              <AppWindow className="h-4 w-4 text-[var(--accent-primary)]" />
            )}
            <span className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
              {selectedSource
                ? t(`裁剪或发送 · ${selectedSource.name}`, `Crop or Send · ${selectedSource.name}`)
                : t('选择截屏窗口或框选当前画面', 'Select Window or Snip Current View')}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!selectedSource && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSwitchToRegionSelect();
                  }}
                  className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-[11.5px]"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>{t('框选本软件当前画面', 'Snip Current View')}</span>
                </button>
                <button
                  type="button"
                  disabled={loadingList}
                  onClick={() => void loadSources()}
                  className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  title={t('刷新窗口列表', 'Refresh windows')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              aria-label={t('关闭', 'Close')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {selectedSource ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden bg-[var(--surface-base)] p-4">
              <div className="mb-2 flex items-center gap-2 text-[11.5px] text-[var(--ink-muted)]">
                <Crop className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>
                  {crop
                    ? t('已框选局部区域（重新拖动可改框，点按钮直接发送裁剪图）', 'Cropped region selected — drag again to adjust')
                    : t('可直接点下方按钮发送整张窗口图，或在图上拖动鼠标精裁局部区域', 'Send full window below, or drag on the preview to crop a region')}
                </span>
                {crop && (
                  <button
                    type="button"
                    onClick={() => setCrop(null)}
                    className="cursor-pointer rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--ink-primary)] hover:opacity-80"
                  >
                    {t('还原整窗', 'Reset')}
                  </button>
                )}
              </div>

              <div
                onPointerDown={handleCropDown}
                onPointerMove={handleCropMove}
                onPointerUp={handleCropUp}
                className="relative inline-flex max-h-[58vh] max-w-full cursor-crosshair select-none touch-none items-center justify-center overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-black/80"
              >
                <img
                  ref={imgRef}
                  src={selectedSource.dataUrl}
                  alt={selectedSource.name}
                  draggable={false}
                  className="block max-h-[58vh] max-w-full object-contain"
                />
                {crop && crop.w > 0.005 && crop.h > 0.005 && (
                  <div
                    className="pointer-events-none absolute border-2 border-[var(--accent-primary)] bg-[var(--accent-primary)]/12"
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.w * 100}%`,
                      height: `${crop.h * 100}%`,
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.45)',
                    }}
                  />
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-solid)] px-5 py-3">
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                {crop ? t('将发送裁剪选区', 'Will send cropped region') : t('将发送完整窗口截图', 'Will send full window')}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => deliver('note')}
                  className="soft-pill-raised pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-[var(--ink-primary)]"
                >
                  <NotebookPen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{t('直接贴入当前笔记', 'Paste into Note')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deliver('mistake')}
                  className="soft-pill-inset pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] text-[var(--ink-primary)]"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-[var(--tone-ochre)]" />
                  <span>{t('收入复盘并问 AI', 'Save to Review + AI')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deliver('ask')}
                  className="cta-pill pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 px-4 text-[12px]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('发给 AI 解答', 'Ask AI')}</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="scroll-thin flex-1 space-y-5 overflow-y-auto p-5">
            {loadingList && sources.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-[var(--ink-muted)]">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="mt-2.5 text-[12.5px]">{t('正在读取当前桌面窗口…', 'Scanning open windows…')}</p>
              </div>
            ) : (
              <>
                {windows.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ink-secondary)]">
                      <AppWindow className="h-3.5 w-3.5" />
                      <span>{t(`应用窗口（${windows.length}）`, `Application Windows (${windows.length})`)}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {windows.map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          disabled={capturingId !== null}
                          onClick={() => void handlePickSource(src)}
                          className="notion-surface card-hover group flex cursor-pointer flex-col overflow-hidden rounded-[12px] p-2 text-left transition-colors hover:border-[var(--accent-primary)] disabled:opacity-55"
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[8px] bg-black/70">
                            <img
                              src={src.thumbnailDataUrl}
                              alt={src.name}
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                            />
                            {capturingId === src.id && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                                <Loader2 className="h-5 w-5 animate-spin" />
                              </div>
                            )}
                          </div>
                          <div className="mt-2 flex items-center gap-1.5 px-0.5">
                            {src.appIconDataUrl && (
                              <img
                                src={src.appIconDataUrl}
                                alt=""
                                className="h-3.5 w-3.5 shrink-0 rounded-[3px]"
                              />
                            )}
                            <span className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                              {src.name}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {screens.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ink-secondary)]">
                      <Monitor className="h-3.5 w-3.5" />
                      <span>{t(`整个屏幕（${screens.length}）`, `Full Screens (${screens.length})`)}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {screens.map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          disabled={capturingId !== null}
                          onClick={() => void handlePickSource(src)}
                          className="notion-surface card-hover group flex cursor-pointer flex-col overflow-hidden rounded-[12px] p-2 text-left transition-colors hover:border-[var(--accent-primary)] disabled:opacity-55"
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[8px] bg-black/70">
                            <img
                              src={src.thumbnailDataUrl}
                              alt={src.name}
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                            />
                            {capturingId === src.id && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                                <Loader2 className="h-5 w-5 animate-spin" />
                              </div>
                            )}
                          </div>
                          <span className="mt-2 truncate px-0.5 text-[12px] font-medium text-[var(--ink-primary)]">
                            {src.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {sources.length === 0 && !loadingList && (
                  <div className="py-10 text-center text-[12.5px] text-[var(--ink-muted)]">
                    {t(
                      '未读取到可截取的外部窗口，可直接点右上角「框选本软件当前画面」。',
                      'No external windows found — use "Snip Current View" above.',
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
};
