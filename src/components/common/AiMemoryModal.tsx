/**
 * ============================================================================
 * [PART P14b · AI Study Memory Manager Modal]
 * File: src/components/common/AiMemoryModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：官方内置插件 `ai-memory` 的独立记忆管理面板：
 *   - 按类别（学习画像 / 易错薄弱点 / 讲解偏好 / 阶段目标 / 重要沉淀）筛选与检索；
 *   - 手动添加、编辑、置顶（高优注入）、删除与安全清空；
 *   - 顶部内置隐藏式 InfoHint 说明其预算注入与本地隐私机制。
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Brain,
  Check,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AiMemoryCategory, AiMemoryData, AiMemoryItem } from '../../types/studio';
import {
  AI_MEMORY_CATEGORIES,
  removeAiMemoryItem,
  togglePinAiMemoryItem,
  upsertAiMemoryItem,
} from '../../lib/aiMemory';
import { POPOVER_ENTER } from '../../lib/motion';
import { useI18n } from '../../lib/i18n';
import { InfoHint } from './InfoHint';

export interface AiMemoryModalProps {
  open: boolean;
  onClose: () => void;
  memory: AiMemoryData;
  onSaveMemory: (next: AiMemoryData) => Promise<void> | void;
  pluginEnabled: boolean;
  onTogglePlugin?: (enabled: boolean) => Promise<void> | void;
}

export const AiMemoryModal: React.FC<AiMemoryModalProps> = ({
  open,
  onClose,
  memory,
  onSaveMemory,
  pluginEnabled,
  onTogglePlugin,
}) => {
  const { t, isEn } = useI18n();
  const [filterCat, setFilterCat] = useState<AiMemoryCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const [newCategory, setNewCategory] = useState<AiMemoryCategory>('preference');
  const [newContent, setNewContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editCategory, setEditCategory] = useState<AiMemoryCategory>('knowledge');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setConfirmClear(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingId, onClose, open]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...memory.items]
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      })
      .filter((item) => {
        if (filterCat !== 'all' && item.category !== filterCat) return false;
        if (!q) return true;
        return item.content.toLowerCase().includes(q);
      });
  }, [filterCat, memory.items, query]);

  const catLabelMap = useMemo(() => {
    const m = new Map<AiMemoryCategory, string>();
    for (const c of AI_MEMORY_CATEGORIES) {
      m.set(c.id, isEn ? c.labelEn : c.label);
    }
    return m;
  }, [isEn]);

  const handleAdd = async () => {
    const clean = newContent.trim();
    if (!clean) return;
    const { data } = upsertAiMemoryItem(memory, {
      category: newCategory,
      content: clean,
      source: 'user',
    });
    setNewContent('');
    await onSaveMemory(data);
  };

  const handleStartEdit = (item: AiMemoryItem) => {
    setEditingId(item.id);
    setEditDraft(item.content);
    setEditCategory(item.category);
  };

  const handleCommitEdit = async () => {
    if (!editingId || !editDraft.trim()) return;
    const { data } = upsertAiMemoryItem(memory, {
      id: editingId,
      category: editCategory,
      content: editDraft.trim(),
    });
    setEditingId(null);
    await onSaveMemory(data);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[3px]"
        >
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={POPOVER_ENTER}
            onClick={(e) => e.stopPropagation()}
            className="surface-float flex max-h-[82vh] w-full max-w-[660px] flex-col overflow-hidden rounded-[20px] border border-[var(--border-subtle)] shadow-2xl"
            style={{ backgroundColor: 'var(--surface-solid)' }}
          >
            {/* Header */}
            <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                  <Brain className="h-4 w-4" />
                </span>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[14.5px] font-semibold text-[var(--ink-primary)]">
                      {t('AI 伴学记忆', 'AI Study Memory')}
                    </h2>
                    <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-[var(--ink-muted)]">
                      {memory.items.length}
                    </span>
                    <InfoHint
                      title={t('AI 记忆插件说明', 'How AI Study Memory Works')}
                      text={t(
                        '所有记忆仅保存在本机 data/ai-memory.json。每次提问时按置顶优先 + 关键词相关度精选注入，严格控字不拖慢速度。',
                        'Stored locally in data/ai-memory.json. Only pinned and query-relevant items are injected within a strict character budget.',
                      )}
                      tips={[
                        t('置顶条目每次提问都会稳定携带（适合放专业背景、讲解偏好）', 'Pinned items are always included (great for profile & preferences)'),
                        t('可在工作台工坊随时关闭插件，关闭后零注入、零消耗', 'Disable anytime in Workshop for zero prompt overhead'),
                      ]}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    {pluginEnabled
                      ? t('插件已启用 · 对话与笔记内联 AI 自动参考以下记忆', 'Plugin active · Injected into AI Drawer & inline note AI')
                      : t('插件已暂停 · 启用后才会在提问时注入这些记忆', 'Plugin paused · Enable to inject memories during AI calls')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {onTogglePlugin && (
                  <button
                    type="button"
                    onClick={() => void onTogglePlugin(!pluginEnabled)}
                    className={`pressable cursor-pointer rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                      pluginEnabled
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {pluginEnabled ? t('已启用', 'Enabled') : t('点击启用', 'Enable')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* Quick Add Bar */}
            <div className="space-y-2 border-b border-[var(--border-subtle)] bg-[var(--surface-base)]/60 px-5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {AI_MEMORY_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setNewCategory(cat.id)}
                    className={`pressable cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      newCategory === cat.id
                        ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                        : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                    title={isEn ? cat.hintEn : cat.hint}
                  >
                    {isEn ? cat.labelEn : cat.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAdd();
                    }
                  }}
                  placeholder={t(
                    '记一条希望 AI 一直记住的事（如：金融考研 431，讲题先给直觉再给公式推导）…',
                    'Add a durable fact or preference for AI to remember…',
                  )}
                  className="selectable h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 text-[12.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                />
                <button
                  type="button"
                  disabled={!newContent.trim()}
                  onClick={() => void handleAdd()}
                  className="cta-pill pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 px-3.5 text-[12px] disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('记入', 'Save')}</span>
                </button>
              </div>
            </div>

            {/* Filter & Search Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFilterCat('all')}
                  className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    filterCat === 'all'
                      ? 'bg-[var(--surface-subtle)] text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {t('全部', 'All')}
                </button>
                {AI_MEMORY_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFilterCat(cat.id)}
                    className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      filterCat === cat.id
                        ? 'bg-[var(--surface-subtle)] text-[var(--ink-primary)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {isEn ? cat.labelEn : cat.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-1">
                <Search className="h-3 w-3 text-[var(--ink-muted)]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('筛选记忆…', 'Filter…')}
                  className="selectable w-[110px] bg-transparent text-[11.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/70"
                />
              </div>
            </div>

            {/* Memory List */}
            <div className="scroll-thin min-h-[200px] flex-1 space-y-2 overflow-y-auto px-5 py-3.5">
              {filteredItems.length === 0 ? (
                <div className="py-10 text-center text-[12.5px] text-[var(--ink-muted)]">
                  {memory.items.length === 0
                    ? t(
                        '还没有长期记忆。你可以在上方直接记几条学习偏好/薄弱点，或在 AI 对话气泡上点「记入记忆」。',
                        'No study memories yet. Add preferences above or click "Remember" on any AI chat message.',
                      )
                    : t('当前筛选下没有匹配的记忆条目', 'No memories match this filter')}
                </div>
              ) : (
                filteredItems.map((item) => {
                  const isEditing = editingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="group rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-base)]/75 px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)]"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1">
                            {AI_MEMORY_CATEGORIES.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => setEditCategory(c.id)}
                                className={`cursor-pointer rounded-full px-2 py-0.5 text-[10.5px] ${
                                  editCategory === c.id
                                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-primary)]'
                                    : 'bg-[var(--surface-solid)] text-[var(--ink-muted)]'
                                }`}
                              >
                                {isEn ? c.labelEn : c.label}
                              </button>
                            ))}
                          </div>
                          <textarea
                            rows={2}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            className="selectable w-full resize-none rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface-solid)] p-2 text-[12.5px] text-[var(--ink-primary)] outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="cursor-pointer rounded-[7px] px-2.5 py-1 text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
                            >
                              {t('取消', 'Cancel')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCommitEdit()}
                              className="cta-pill inline-flex cursor-pointer items-center gap-1 px-3 py-1 text-[11.5px]"
                            >
                              <Check className="h-3 w-3" />
                              <span>{t('保存', 'Save')}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[var(--surface-solid)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-secondary)]">
                                {catLabelMap.get(item.category) ?? item.category}
                              </span>
                              {item.pinned && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]">
                                  <Pin className="h-2.5 w-2.5" />
                                  {t('置顶', 'Pinned')}
                                </span>
                              )}
                              {item.source === 'chat' && (
                                <span className="text-[10px] text-[var(--ink-muted)]">
                                  {t('来自对话', 'From chat')}
                                </span>
                              )}
                            </div>
                            <p className="selectable text-[12.5px] leading-relaxed text-[var(--ink-primary)]">
                              {item.content}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5 opacity-65 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => void onSaveMemory(togglePinAiMemoryItem(memory, item.id))}
                              className={`pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] hover:bg-[var(--surface-solid)] ${
                                item.pinned ? 'text-[var(--accent-primary)]' : 'text-[var(--ink-muted)]'
                              }`}
                              title={item.pinned ? t('取消置顶', 'Unpin') : t('置顶（每次提问必带）', 'Pin (always include)')}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(item)}
                              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                              title={t('编辑', 'Edit')}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onSaveMemory(removeAiMemoryItem(memory, item.id))}
                              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--tone-terracotta)]"
                              title={t('删除', 'Delete')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <footer className="flex items-center justify-between border-t border-[var(--border-subtle)] px-5 py-2.5 text-[11px] text-[var(--ink-muted)]">
              <span>{t('仅保存在本地 data/ai-memory.json，支持完整备份恢复', 'Stored locally in data/ai-memory.json & included in backups')}</span>
              {memory.items.length > 0 &&
                (confirmClear ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="cursor-pointer rounded px-2 py-0.5 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClear(false);
                        void onSaveMemory({ version: 1, items: [] });
                      }}
                      className="cursor-pointer rounded bg-[var(--m3-danger-soft)] px-2 py-0.5 font-medium text-[var(--m3-danger)]"
                    >
                      {t('确认清空', 'Confirm clear')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="cursor-pointer text-[var(--ink-muted)] hover:text-[var(--tone-terracotta)]"
                  >
                    {t('清空全部', 'Clear all')}
                  </button>
                ))}
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
