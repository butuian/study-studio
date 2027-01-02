/**
 * ============================================================================
 * [PART P13f · Interactive Region Screenshot Overlay]  RegionCaptureOverlay.tsx
 * ----------------------------------------------------------------------------
 * 职责：在 PDF 阅读器上方绘制半透明遮罩与矩形框选，返回逻辑像素坐标给主进程 capturePage。
 * ============================================================================
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AppWindow, BookmarkPlus, Film, NotebookPen, RotateCcw, Sparkles, X } from 'lucide-react';
import type { CaptureRect } from '../types/studio';
import { POPOVER_ENTER, POPOVER_EXIT } from '../lib/motion';
import { useI18n } from '../lib/i18n';

export interface RegionCaptureOverlayProps {
  active: boolean;
  onCancel: () => void;
  onConfirm: (rect: CaptureRect, action: 'ask' | 'mistake' | 'note') => void;
  onSwitchToWindowPicker?: () => void;
  /** 可选：放映室自动探测到的纯视频画面矩形，点一下直接套框只截纯视频帧 */
  presetVideoRect?: CaptureRect | null;
}

const MIN_SELECTION_PX = 16;
const TOOLBAR_EST_WIDTH = 496;
const TOOLBAR_EST_HEIGHT = 48;

export function RegionCaptureOverlay({
  active,
  onCancel,
  onConfirm,
  onSwitchToWindowPicker,
  presetVideoRect,
}: RegionCaptureOverlayProps) {
  const { t } = useI18n();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [rect, setRect] = useState<CaptureRect | null>(null);

  const resetSelection = useCallback(() => {
    startPointRef.current = null;
    setDragging(false);
    setRect(null);
  }, []);

  useEffect(() => {
    if (!active) {
      resetSelection();
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        resetSelection();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [active, onCancel, resetSelection]);

  const computeRect = useCallback(
    (startX: number, startY: number, currentX: number, currentY: number): CaptureRect => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cx = Math.max(0, Math.min(vw, currentX));
      const cy = Math.max(0, Math.min(vh, currentY));
      const x = Math.round(Math.min(startX, cx));
      const y = Math.round(Math.min(startY, cy));
      const width = Math.round(Math.abs(cx - startX));
      const height = Math.round(Math.abs(cy - startY));
      return { x, y, width, height };
    },
    [],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('[data-capture-toolbar="true"]')) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const startX = Math.max(0, Math.min(window.innerWidth, event.clientX));
    const startY = Math.max(0, Math.min(window.innerHeight, event.clientY));
    startPointRef.current = { x: startX, y: startY };
    setDragging(true);
    setRect({ x: Math.round(startX), y: Math.round(startY), width: 0, height: 0 });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !startPointRef.current) return;
    const next = computeRect(
      startPointRef.current.x,
      startPointRef.current.y,
      event.clientX,
      event.clientY,
    );
    setRect(next);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !startPointRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finalRect = computeRect(
      startPointRef.current.x,
      startPointRef.current.y,
      event.clientX,
      event.clientY,
    );
    startPointRef.current = null;
    setDragging(false);
    if (finalRect.width < MIN_SELECTION_PX || finalRect.height < MIN_SELECTION_PX) {
      setRect(null);
      return;
    }
    setRect(finalRect);
  };

  const hasValidRect = Boolean(
    rect && !dragging && rect.width >= MIN_SELECTION_PX && rect.height >= MIN_SELECTION_PX,
  );

  let toolbarLeft = 16;
  let toolbarTop = 16;
  let originX = 'right';
  let originY = 'top';

  if (rect && hasValidRect) {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const rightEdge = rect.x + rect.width;
    toolbarLeft = rightEdge - TOOLBAR_EST_WIDTH;
    if (toolbarLeft < 12) {
      toolbarLeft = Math.max(12, rect.x);
      originX = 'left';
    }
    if (toolbarLeft + TOOLBAR_EST_WIDTH > vw - 12) {
      toolbarLeft = Math.max(12, vw - TOOLBAR_EST_WIDTH - 12);
    }

    const belowTop = rect.y + rect.height + 10;
    if (belowTop + TOOLBAR_EST_HEIGHT <= vh - 12) {
      toolbarTop = belowTop;
      originY = 'top';
    } else if (rect.y - TOOLBAR_EST_HEIGHT - 10 >= 12) {
      toolbarTop = rect.y - TOOLBAR_EST_HEIGHT - 10;
      originY = 'bottom';
    } else {
      toolbarTop = Math.max(12, vh - TOOLBAR_EST_HEIGHT - 16);
      originY = 'bottom';
    }
  }

  return (
    <AnimatePresence>
      {active && (
        <motion.div
          ref={overlayRef}
          key="region-capture-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={POPOVER_EXIT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="fixed inset-0 z-50 select-none touch-none"
          style={{ cursor: hasValidRect ? 'default' : 'crosshair' }}
          role="dialog"
          aria-modal="true"
          aria-label={t('框选截题', 'Region snipper')}
        >
          {/* Dim mask: single light backdrop when idle, 4-panel cutout while selecting */}
          {!rect || rect.width === 0 || rect.height === 0 ? (
            <>
              <div className="pointer-events-none absolute inset-0 bg-black/28" />
              <div
                data-capture-toolbar="true"
                className="fixed top-5 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border px-4 py-1.5 text-xs shadow-xl backdrop-blur-md"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <span>{t('拖动鼠标框选任意区域 · Esc 取消', 'Drag to select any region · Esc to cancel')}</span>
                {presetVideoRect &&
                  presetVideoRect.width >= MIN_SELECTION_PX &&
                  presetVideoRect.height >= MIN_SELECTION_PX && (
                    <button
                      type="button"
                      onClick={() => setRect(presetVideoRect)}
                      className="pressable inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-primary)] px-2.5 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
                    >
                      <Film className="h-3 w-3" />
                      <span>{t('一键框住纯视频画面', 'Snap to Video')}</span>
                    </button>
                  )}
                {onSwitchToWindowPicker && (
                  <button
                    type="button"
                    onClick={() => {
                      resetSelection();
                      onSwitchToWindowPicker();
                    }}
                    className="pressable inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    <AppWindow className="h-3 w-3" />
                    <span>{t('选择其他桌面窗口', 'Other Window')}</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div
                className="pointer-events-none fixed left-0 right-0 top-0 bg-black/32"
                style={{ height: `${rect.y}px` }}
              />
              <div
                className="pointer-events-none fixed left-0 bg-black/32"
                style={{
                  top: `${rect.y}px`,
                  width: `${rect.x}px`,
                  height: `${rect.height}px`,
                }}
              />
              <div
                className="pointer-events-none fixed right-0 bg-black/32"
                style={{
                  top: `${rect.y}px`,
                  left: `${rect.x + rect.width}px`,
                  height: `${rect.height}px`,
                }}
              />
              <div
                className="pointer-events-none fixed bottom-0 left-0 right-0 bg-black/32"
                style={{ top: `${rect.y + rect.height}px` }}
              />
            </>
          )}

          {/* Top guide capsule */}
          <div className="pointer-events-none fixed left-1/2 top-4 -translate-x-1/2">
            <div
              className="glass-chrome flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs shadow-lg"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-primary)',
              }}
            >
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              />
              <span className="font-medium">
                {hasValidRect
                  ? t('已框选题目区域，选择下一步操作', 'Area selected — choose an action below')
                  : t(
                      '按住鼠标左键拖拽框选题目区域',
                      'Drag to select an area',
                    )}
              </span>
              {' '}
              <span
                className="rounded px-1.5 py-0.5 text-[11px] tabular-nums"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                {t('Esc 取消', '· Esc to cancel')}
              </span>
            </div>
          </div>

          {/* Selection cutout border & corner handles */}
          {rect && rect.width > 0 && rect.height > 0 && (
            <div
              className="pointer-events-none fixed"
              style={{
                left: `${rect.x}px`,
                top: `${rect.y}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
                border: '1.5px solid var(--accent-primary)',
                boxShadow: '0 0 0 1px rgba(255,255,255,0.65), 0 12px 36px rgba(0,0,0,0.2)',
                borderRadius: '6px',
              }}
            >
              {/* Corner accents */}
              {[
                'left-[-3px] top-[-3px]',
                'right-[-3px] top-[-3px]',
                'left-[-3px] bottom-[-3px]',
                'right-[-3px] bottom-[-3px]',
              ].map((pos) => (
                <span
                  key={pos}
                  className={`absolute h-2.5 w-2.5 rounded-full border-2 border-white ${pos}`}
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                />
              ))}

              {/* Live pixel size badge */}
              <div
                className="absolute -top-7 left-0 flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium text-white shadow tabular-nums"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <span>
                  {rect.width} × {rect.height} px
                </span>
              </div>
            </div>
          )}

          {/* Anchored micro-action toolbar after pointer release */}
          <AnimatePresence>
            {hasValidRect && rect && (
              <motion.div
                key="capture-toolbar"
                data-capture-toolbar="true"
                initial={{ opacity: 0, scale: 0.96, y: 2 }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: POPOVER_ENTER }}
                exit={{ opacity: 0, scale: 0.96, y: 2, transition: POPOVER_EXIT }}
                style={{
                  left: `${toolbarLeft}px`,
                  top: `${toolbarTop}px`,
                  transformOrigin: `${originX} ${originY}`,
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
                className="fixed flex items-center gap-1.5 rounded-xl border p-1.5 shadow-2xl backdrop-blur-md"
              >
                <button
                  type="button"
                  onClick={() => onConfirm(rect, 'ask')}
                  className="pressable inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-92"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('问 AI', 'Ask AI')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onConfirm(rect, 'note')}
                  className="pressable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <NotebookPen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{t('贴入当前笔记', 'Paste to Note')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onConfirm(rect, 'mistake')}
                  className="pressable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <BookmarkPlus className="h-3.5 w-3.5" style={{ color: 'var(--tone-ochre)' }} />
                  <span>{t('存复盘', 'Save Review')}</span>
                </button>
                <div className="mx-0.5 h-5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                <button
                  type="button"
                  onClick={resetSelection}
                  title={t('重选区域', 'Reselect area')}
                  className="pressable inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition-colors"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('重选', 'Reselect')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetSelection();
                    onCancel();
                  }}
                  title={t('取消 (Esc)', 'Cancel (Esc)')}
                  aria-label={t('取消 (Esc)', 'Cancel (Esc)')}
                  className="pressable inline-flex items-center rounded-lg p-1.5 transition-colors"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
