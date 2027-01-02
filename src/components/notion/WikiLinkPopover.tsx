/**
 * ============================================================================
 * [PART P13l · Floating [[Wiki-Link]] Page Autocomplete Popover]
 * File: src/components/notion/WikiLinkPopover.tsx
 * ----------------------------------------------------------------------------
 * 职责：在块编辑器输入 `[[` 时弹出极简双链页面联想框：
 *   - 模糊匹配现有笔记页；
 *   - 无精确匹配时提供「新建并链接 [[xxx]]」一项，回车一键插入。
 * ============================================================================
 */

import React from 'react';
import { motion } from 'motion/react';
import { Link2, Plus } from 'lucide-react';
import { POPOVER_ENTER } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';

export interface WikiCandidate {
  id: string;
  title: string;
  icon: string;
  isCreate?: boolean;
}

export interface WikiLinkPopoverProps {
  top: number;
  left: number;
  query: string;
  candidates: WikiCandidate[];
  activeIndex: number;
  onHoverIndex: (idx: number) => void;
  onSelect: (candidate: WikiCandidate) => void;
}

export const WikiLinkPopover: React.FC<WikiLinkPopoverProps> = ({
  top,
  left,
  query,
  candidates,
  activeIndex,
  onHoverIndex,
  onSelect,
}) => {
  const { t } = useI18n();

  return (
    <motion.div
      data-notion-wikilink-menu
      initial={{ opacity: 0, y: 4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={POPOVER_ENTER}
      className="notion-popover fixed z-40 w-[268px] overflow-hidden rounded-[12px] p-1.5"
      style={{ top, left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
        <span className="inline-flex items-center gap-1">
          <Link2 className="h-3 w-3 text-[var(--accent-primary)]" />
          <span>{t('插入双链页面', 'Link a Note Page')}</span>
        </span>
        {query && <span className="max-w-[110px] truncate font-mono">[[{query}</span>}
      </div>

      <div className="scroll-thin max-h-[220px] space-y-0.5 overflow-y-auto">
        {candidates.length === 0 ? (
          <div className="px-2.5 py-3 text-center text-[11.5px] text-[var(--ink-muted)]">
            {t('输入页面名以搜索或创建双链', 'Type a page name to link or create')}
          </div>
        ) : (
          candidates.map((item, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelect(item)}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[var(--surface-subtle)] font-medium text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]/70'
                }`}
              >
                {item.isCreate ? (
                  <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                ) : (
                  <span className="shrink-0 text-[13px]">{item.icon || '📝'}</span>
                )}
                <span className="min-w-0 flex-1 truncate">
                  {item.isCreate
                    ? t(`新建并链接「${item.title}」`, `Create & link "${item.title}"`)
                    : item.title}
                </span>
              </button>
            );
          })
        )}
      </div>
    </motion.div>
  );
};
