/**
 * ============================================================================
 * [PART P13o · Quiet Contextual Info Hint]  src/components/common/InfoHint.tsx
 * ----------------------------------------------------------------------------
 * 职责：极低调的隐藏式功能/设置补充说明气泡：
 *   - 常态仅呈现 15px 低饱和 `?` 圆标，绝不撑开界面或制造视觉噪音；
 *   - 悬停（带轻量防误触延迟）或点击展开说明气泡，支持标题、正文、要点与快捷键徽章；
 *   - 通过 Portal 渲染到 document.body 并自动贴边防溢出，在弹窗/抽屉/工具栏内永不被裁切。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';

export interface InfoHintProps {
  /** 可选短标题 */
  title?: string;
  /** 1–2 句人话说明 */
  text: string;
  /** 可选补充要点（每条一句话） */
  tips?: string[];
  /** 可选快捷键标签，如 "Alt+N" */
  shortcut?: string;
  /** 额外样式类 */
  className?: string;
  /** 辅助阅读标签 */
  ariaLabel?: string;
}

export const InfoHint: React.FC<InfoHintProps> = ({
  title,
  text,
  tips,
  shortcut,
  className = '',
  ariaLabel,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; above: boolean } | null>(null);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 268;
    const estH = 120 + (tips?.length ?? 0) * 20;
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < estH + 16 && rect.top > estH + 16;
    const top = above ? Math.max(12, rect.top - 8) : Math.min(window.innerHeight - 24, rect.bottom + 8);
    const rawLeft = rect.left + rect.width / 2 - popW / 2;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rawLeft));
    setCoords({ top, left, above });
  }, [tips?.length]);

  const show = useCallback(() => {
    updatePosition();
    setOpen(true);
  }, [updatePosition]);

  const close = useCallback(() => {
    clearHoverTimer();
    setOpen(false);
    setPinned(false);
  }, [clearHoverTimer]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onScrollOrResize = () => updatePosition();

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [close, open, updatePosition]);

  useEffect(() => () => clearHoverTimer(), [clearHoverTimer]);

  return (
    <span
      className={`inline-flex items-center align-middle ${className}`}
      onMouseEnter={() => {
        if (pinned) return;
        clearHoverTimer();
        hoverTimerRef.current = window.setTimeout(() => show(), 140);
      }}
      onMouseLeave={() => {
        if (pinned) return;
        clearHoverTimer();
        hoverTimerRef.current = window.setTimeout(() => setOpen(false), 120);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel || title || '查看说明'}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          clearHoverTimer();
          if (open && pinned) {
            close();
          } else {
            setPinned(true);
            show();
          }
        }}
        className="inline-flex h-4.5 w-4.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] opacity-60 transition-all hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            onMouseEnter={() => clearHoverTimer()}
            onMouseLeave={() => {
              if (!pinned) {
                clearHoverTimer();
                hoverTimerRef.current = window.setTimeout(() => setOpen(false), 120);
              }
            }}
            className="surface-float fixed z-[75] w-[268px] rounded-[12px] border border-[var(--border-subtle)] px-3 py-2.5 text-left shadow-xl"
            style={{
              top: coords.top,
              left: coords.left,
              transform: coords.above ? 'translateY(-100%)' : undefined,
              backgroundColor: 'var(--surface-solid)',
            }}
          >
            {(title || shortcut) && (
              <div className="mb-1 flex items-center justify-between gap-2">
                {title && (
                  <span className="text-[11.5px] font-semibold text-[var(--ink-primary)]">
                    {title}
                  </span>
                )}
                {shortcut && (
                  <kbd className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                    {shortcut}
                  </kbd>
                )}
              </div>
            )}
            <p className="text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">{text}</p>
            {tips && tips.length > 0 && (
              <ul className="mt-1.5 space-y-1 border-t border-[var(--border-subtle)] pt-1.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                {tips.map((tip, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-[var(--accent-primary)]/70" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
};
