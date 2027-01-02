/**
 * ============================================================================
 * [PART P13-S · Collapsible & Resizable Companion Sidebar]
 * File: src/components/common/CompanionSidebar.tsx
 * ----------------------------------------------------------------------------
 * 职责：为计划工作台、复盘库等核心视图提供与 Notion 笔记页风格一致的可折叠、
 *       可拖拽调宽的附属侧边导航栏（宽度与折叠状态按 storageKey 本地记忆）。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

export interface CompanionSidebarProps {
  /** localStorage 键名前缀（用于持久化宽度与折叠态） */
  storageKey: string;
  /** 侧栏顶部标题 */
  title: string;
  /** 默认展开宽度（px） */
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  /** 默认是否展开 */
  defaultOpen?: boolean;
  /** 顶部右侧可选小操作按钮 */
  headerActions?: React.ReactNode;
  /** 受控展开状态（可选；不传则由组件自管） */
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  children: React.ReactNode;
}

export const CompanionSidebar: React.FC<CompanionSidebarProps> = ({
  storageKey,
  title,
  defaultWidth = 236,
  minWidth = 188,
  maxWidth = 340,
  defaultOpen = true,
  headerActions,
  open: controlledOpen,
  onOpenChange,
  children,
}) => {
  const { t } = useI18n();
  const widthKey = `${storageKey}:width`;
  const openKey = `${storageKey}:open`;

  const [internalOpen, setInternalOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(openKey);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch {
      // ignore
    }
    return defaultOpen;
  });

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
      try {
        window.localStorage.setItem(openKey, next ? '1' : '0');
      } catch {
        // ignore
      }
    },
    [controlledOpen, onOpenChange, openKey],
  );

  const [width, setWidth] = useState<number>(() => {
    try {
      const raw = Number(window.localStorage.getItem(widthKey));
      if (Number.isFinite(raw) && raw >= minWidth && raw <= maxWidth) {
        return Math.round(raw);
      }
    } catch {
      // ignore
    }
    return defaultWidth;
  });

  const resizingRef = useRef<{ startX: number; startW: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const cur = resizingRef.current;
      if (!cur) return;
      const next = Math.max(minWidth, Math.min(maxWidth, Math.round(cur.startW + (e.clientX - cur.startX))));
      setWidth(next);
    };
    const onUp = () => {
      resizingRef.current = null;
      setDragging(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, maxWidth, minWidth]);

  useEffect(() => {
    try {
      window.localStorage.setItem(widthKey, String(width));
    } catch {
      // ignore
    }
  }, [width, widthKey]);

  if (!isOpen) {
    return (
      <div className="flex h-full w-9 shrink-0 flex-col items-center border-r border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 py-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={t(`展开${title}`, `Expand ${title}`)}
          aria-label={t(`展开${title}`, `Expand ${title}`)}
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <aside
      className="relative flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 select-none"
      style={{ width: `${width}px` }}
    >
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)]/70 px-3">
        <span className="min-w-0 truncate text-[12px] font-semibold text-[var(--ink-secondary)]">
          {title}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {headerActions}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="pressable flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t(`收起${title}`, `Collapse ${title}`)}
            aria-label={t(`收起${title}`, `Collapse ${title}`)}
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        {children}
      </div>

      {/* Right Edge Drag Resize Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        onMouseDown={(e) => {
          e.preventDefault();
          resizingRef.current = { startX: e.clientX, startW: width };
          setDragging(true);
        }}
        className={`absolute top-0 right-0 bottom-0 z-10 w-1.5 cursor-col-resize transition-colors ${
          dragging ? 'bg-[var(--accent-primary)]/45' : 'hover:bg-[var(--accent-primary)]/25'
        }`}
        title={t('拖动调整侧栏宽度', 'Drag to resize sidebar')}
      />
    </aside>
  );
};
