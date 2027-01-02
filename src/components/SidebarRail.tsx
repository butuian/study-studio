/**
 * ============================================================================
 * [PART P12b · Collapsible & Drag-Reorderable Navigation Sidebar]
 *                                                src/components/SidebarRail.tsx
 * ----------------------------------------------------------------------------
 * 职责：左侧可折叠主导航（展开 164px / 折叠 50px，全图标严格中轴对齐）。
 *   - 核心导航：计划 / 笔记 / 放映室 / 资料与文档 / 复盘库；
 *   - 自定义栏目（自由笔记板 / 常驻网页）由内置插件 custom-boards / web-embeds 开关决定；
 *   - 已启用的用户插件（sidebar 插槽）直接出现在侧栏，点击切换到 plugin:<id>；
 *   - 底部收口为「工作台工坊 / 顺延与调整 / 设置」三个入口；
 *   - 全项支持上下拖动自由更改顺序（带单色微影插入指示线），顺序持久化至 config.sidebarOrder。
 * ============================================================================
 */

import React, { useCallback, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Bookmark,
  Bot,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Clock,
  Code2,
  FileText,
  Globe,
  GripVertical,
  Languages,
  Layers,
  ListChecks,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Puzzle,
  Settings,
  Sparkles,
  Terminal,
  Tv,
} from 'lucide-react';
import type {
  CoreNavTab,
  CustomTabIconId,
  CustomTabItem,
  NavTab,
  PluginIconId,
  StudySceneId,
} from '../types/studio';
import type { RegisteredPlugin } from '../core/pluginRegistry';
import { getSceneMeta } from '../lib/scenes';
import { SPRING_PILL } from '../lib/motion';
import { useI18n } from '../lib/i18n';

export const SIDEBAR_WIDTH_EXPANDED = 164;
export const SIDEBAR_WIDTH_COLLAPSED = 50;

const SIDEBAR_DRAG_MIME = 'application/x-study-sidebar-item';

/** 内置 custom-boards / web-embeds 插件开关对应的自定义栏目可见性 */
export interface CustomTabVisibility {
  boards: boolean;
  webEmbeds: boolean;
}

export interface SidebarRailProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  scene: StudySceneId;
  /** 用户自定义栏目（受 enabledCustomTabs 过滤后决定是否显示） */
  customTabs: CustomTabItem[];
  enabledCustomTabs: CustomTabVisibility;
  /** 已启用且挂载到 sidebar 插槽的用户插件（origin === 'user'） */
  userSidebarPlugins: RegisteredPlugin[];
  /** 用户自定义的侧栏顺序（包含主导航与底部工具项 ID） */
  sidebarOrder?: string[];
  /** 用户自定义的侧栏显示名称（支持双击原地改名或由 AI 定制） */
  sidebarLabels?: Record<string, string>;
  /** 拖拽排序完成后回写顺序 */
  onReorderSidebar?: (nextOrder: string[]) => void;
  /** 原地重命名任意侧栏栏目（空串表示恢复默认名称） */
  onRenameSidebarItem?: (key: string, nextLabel: string) => void;
  /** 打开工作台工坊（插件 / 自定义栏目 / 可选扩展） */
  onOpenWorkshop: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  rescheduleOpen: boolean;
  onToggleReschedule: () => void;
  mistakeDueCount: number;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  /** @deprecated 兼容保留，主侧栏不再渲染外部桥接入口 */
  dshEnabled?: boolean;
  /** @deprecated 兼容保留 */
  dshOnline?: boolean;
  /** @deprecated 兼容保留 */
  aiOpen?: boolean;
  /** @deprecated 兼容保留 */
  onToggleDshChat?: () => void;
}

type IconComp = React.ComponentType<{ className?: string }>;

interface UnifiedNavEntry {
  key: NavTab;
  group: 'core' | 'secondary';
  label: string;
  title?: string;
  icon: IconComp;
  badgeCount?: number;
}

type BottomControlId = 'bottom:workshop' | 'bottom:reschedule' | 'bottom:settings';

interface BottomControlEntry {
  id: BottomControlId;
  label: string;
  title: string;
  icon: IconComp;
  active: boolean;
  onClick: () => void;
}

interface DragIndicator {
  zone: 'nav' | 'bottom';
  targetKey: string;
  position: 'before' | 'after';
}

const CORE_NAV_ICONS: Array<{
  id: CoreNavTab;
  icon: IconComp;
}> = [
  { id: 'plan', icon: CalendarCheck },
  { id: 'notes', icon: NotebookPen },
  { id: 'video', icon: PlayCircle },
  { id: 'study', icon: BookOpen },
  { id: 'mistakes', icon: CalendarDays },
];

const CUSTOM_ICON_MAP: Record<CustomTabIconId, IconComp> = {
  bookmark: Bookmark,
  languages: Languages,
  code: Code2,
  notebook: NotebookPen,
  globe: Globe,
  sparkles: Sparkles,
  checklist: ListChecks,
  layers: Layers,
};

function resolvePluginIcon(icon?: PluginIconId): IconComp {
  switch (icon) {
    case 'bookmark':
      return Bookmark;
    case 'languages':
      return Languages;
    case 'code':
      return Code2;
    case 'notebook':
      return NotebookPen;
    case 'globe':
      return Globe;
    case 'sparkles':
      return Sparkles;
    case 'checklist':
      return ListChecks;
    case 'layers':
      return Layers;
    case 'bot':
      return Bot;
    case 'terminal':
      return Terminal;
    case 'clock':
      return Clock;
    case 'video':
      return Tv;
    case 'file-text':
      return FileText;
    case 'puzzle':
    default:
      return Puzzle;
  }
}

/** 按保存的顺序排列条目，未出现在保存序列中的新项保序追加在末尾 */
function applySavedOrder<T>(
  items: T[],
  getKey: (item: T) => string,
  savedOrder?: string[],
): T[] {
  if (!savedOrder || savedOrder.length === 0) return items;
  const orderMap = new Map<string, number>();
  savedOrder.forEach((key, idx) => {
    if (!orderMap.has(key)) orderMap.set(key, idx);
  });
  return [...items].sort((a, b) => {
    const ia = orderMap.get(getKey(a));
    const ib = orderMap.get(getKey(b));
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return 0;
  });
}

/** 计算拖拽重排后的新顺序，并保留不在当前可见列表里的历史项位置 */
function computeReorderedKeys(
  visibleKeys: string[],
  sourceKey: string,
  targetKey: string,
  position: 'before' | 'after',
): string[] | null {
  if (sourceKey === targetKey) return null;
  const fromIdx = visibleKeys.indexOf(sourceKey);
  const targetIdx = visibleKeys.indexOf(targetKey);
  if (fromIdx < 0 || targetIdx < 0) return null;

  const next = [...visibleKeys];
  next.splice(fromIdx, 1);
  const adjustedTargetIdx = next.indexOf(targetKey);
  if (adjustedTargetIdx < 0) return null;
  const insertAt = position === 'before' ? adjustedTargetIdx : adjustedTargetIdx + 1;
  next.splice(insertAt, 0, sourceKey);

  if (next.every((k, i) => k === visibleKeys[i])) return null;
  return next;
}

export const SidebarRail: React.FC<SidebarRailProps> = ({
  activeTab,
  onSelectTab,
  scene,
  customTabs,
  enabledCustomTabs,
  userSidebarPlugins,
  sidebarOrder,
  sidebarLabels,
  onReorderSidebar,
  onRenameSidebarItem,
  onOpenWorkshop,
  expanded,
  onToggleExpanded,
  rescheduleOpen,
  onToggleReschedule,
  mistakeDueCount,
  settingsOpen,
  onToggleSettings,
}) => {
  const { lang, t } = useI18n();
  const width = expanded ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_COLLAPSED;
  const sceneMeta = getSceneMeta(scene, lang);

  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [draggingZone, setDraggingZone] = useState<'nav' | 'bottom' | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DragIndicator | null>(null);
  const [editingNavKey, setEditingNavKey] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  const commitRename = useCallback(
    (key: string) => {
      setEditingNavKey(null);
      onRenameSidebarItem?.(key, editingDraft.trim());
    },
    [editingDraft, onRenameSidebarItem],
  );

  const visibleCustomTabs = useMemo(
    () =>
      customTabs.filter((tab) =>
        tab.kind === 'board' ? enabledCustomTabs.boards : enabledCustomTabs.webEmbeds,
      ),
    [customTabs, enabledCustomTabs.boards, enabledCustomTabs.webEmbeds],
  );

  const visibleUserPlugins = useMemo(
    () =>
      userSidebarPlugins.filter(
        (entry) => entry.origin === 'user' && entry.enabled && entry.record?.valid !== false,
      ),
    [userSidebarPlugins],
  );

  const defaultNavEntries = useMemo<UnifiedNavEntry[]>(() => {
    const core: UnifiedNavEntry[] = CORE_NAV_ICONS.map((item) => ({
      key: item.id,
      group: 'core',
      label: sidebarLabels?.[item.id]?.trim() || sceneMeta.navLabels[item.id],
      icon: item.icon,
      badgeCount: item.id === 'mistakes' && mistakeDueCount > 0 ? mistakeDueCount : undefined,
    }));

    const custom: UnifiedNavEntry[] = visibleCustomTabs.map((tab) => ({
      key: `custom:${tab.id}`,
      group: 'secondary',
      label: sidebarLabels?.[`custom:${tab.id}`]?.trim() || tab.title,
      title: tab.description || tab.title,
      icon: CUSTOM_ICON_MAP[tab.icon] ?? NotebookPen,
    }));

    const plugins: UnifiedNavEntry[] = visibleUserPlugins.map((entry) => {
      const pluginId = entry.manifest.id;
      const label =
        sidebarLabels?.[`plugin:${pluginId}`]?.trim() ||
        entry.manifest.sidebarTitle ||
        entry.manifest.name ||
        pluginId;
      return {
        key: `plugin:${pluginId}`,
        group: 'secondary',
        label,
        title: entry.manifest.description || label,
        icon: resolvePluginIcon(entry.manifest.icon),
      };
    });

    return [...core, ...custom, ...plugins];
  }, [mistakeDueCount, sceneMeta.navLabels, sidebarLabels, visibleCustomTabs, visibleUserPlugins]);

  const savedNavOrder = useMemo(
    () => (sidebarOrder ?? []).filter((k) => !k.startsWith('bottom:')),
    [sidebarOrder],
  );
  const savedBottomOrder = useMemo(
    () => (sidebarOrder ?? []).filter((k) => k.startsWith('bottom:')),
    [sidebarOrder],
  );

  const orderedNavEntries = useMemo(
    () => applySavedOrder(defaultNavEntries, (e) => e.key, savedNavOrder),
    [defaultNavEntries, savedNavOrder],
  );

  /** 若核心项与自定义项尚未交错混排，保留清爽的一条分组发丝分隔线 */
  const separatorBeforeIndex = useMemo(() => {
    const firstSecondary = orderedNavEntries.findIndex((e) => e.group === 'secondary');
    if (firstSecondary <= 0) return -1;
    const allCoreBefore = orderedNavEntries
      .slice(0, firstSecondary)
      .every((e) => e.group === 'core');
    const allSecondaryAfter = orderedNavEntries
      .slice(firstSecondary)
      .every((e) => e.group === 'secondary');
    return allCoreBefore && allSecondaryAfter ? firstSecondary : -1;
  }, [orderedNavEntries]);

  const orderedBottomEntries = useMemo<BottomControlEntry[]>(() => {
    const defaults: BottomControlEntry[] = [
      {
        id: 'bottom:workshop',
        label: t('工作台工坊', 'Workshop'),
        title: t(
          '工作台工坊：管理插件 / 自定义栏目 / 可选扩展（可上下拖动排序）',
          'Workshop: manage plugins / custom tabs / optional extensions (drag to reorder)',
        ),
        icon: Puzzle,
        active: false,
        onClick: onOpenWorkshop,
      },
      {
        id: 'bottom:reschedule',
        label: t('顺延与调整', 'Reschedule'),
        title: t(
          '顺延与调整：任务修改与推后（可上下拖动排序）',
          'Reschedule: edit or postpone tasks (drag to reorder)',
        ),
        icon: CalendarClock,
        active: rescheduleOpen,
        onClick: onToggleReschedule,
      },
      {
        id: 'bottom:settings',
        label: t('设置', 'Settings'),
        title: t(
          '设置 (Ctrl+,)（可上下拖动排序）',
          'Settings (Ctrl+,) (drag to reorder)',
        ),
        icon: Settings,
        active: settingsOpen,
        onClick: onToggleSettings,
      },
    ];
    return applySavedOrder(defaults, (e) => e.id, savedBottomOrder);
  }, [
    onOpenWorkshop,
    onToggleReschedule,
    onToggleSettings,
    rescheduleOpen,
    savedBottomOrder,
    settingsOpen,
    t,
  ]);

  const clearDragState = useCallback(() => {
    setDraggingKey(null);
    setDraggingZone(null);
    setDropIndicator(null);
  }, []);

  const commitZoneOrder = useCallback(
    (zone: 'nav' | 'bottom', nextVisibleKeys: string[]) => {
      if (!onReorderSidebar) return;
      const visibleSet = new Set(nextVisibleKeys);
      const preservedNav =
        zone === 'nav'
          ? [...nextVisibleKeys, ...savedNavOrder.filter((k) => !visibleSet.has(k))]
          : orderedNavEntries.map((e) => e.key);
      const preservedBottom =
        zone === 'bottom'
          ? [...nextVisibleKeys, ...savedBottomOrder.filter((k) => !visibleSet.has(k))]
          : orderedBottomEntries.map((e) => e.id);
      onReorderSidebar([...preservedNav, ...preservedBottom]);
    },
    [
      onReorderSidebar,
      orderedBottomEntries,
      orderedNavEntries,
      savedBottomOrder,
      savedNavOrder,
    ],
  );

  const handleDragStart = useCallback(
    (e: React.DragEvent<HTMLElement>, zone: 'nav' | 'bottom', key: string) => {
      e.stopPropagation();
      setDraggingKey(key);
      setDraggingZone(zone);
      setDropIndicator(null);
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(SIDEBAR_DRAG_MIME, `${zone}|${key}`);
        e.dataTransfer.setData('text/plain', key);
      } catch {
        // ignore synthetic event issues
      }
    },
    [],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLElement>, zone: 'nav' | 'bottom', targetKey: string) => {
      if (draggingZone !== zone || !draggingKey) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';

      if (draggingKey === targetKey) {
        setDropIndicator(null);
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

      setDropIndicator((prev) =>
        prev && prev.zone === zone && prev.targetKey === targetKey && prev.position === position
          ? prev
          : { zone, targetKey, position },
      );
    },
    [draggingKey, draggingZone],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLElement>, zone: 'nav' | 'bottom', targetKey: string) => {
      e.preventDefault();
      e.stopPropagation();
      if (draggingZone !== zone || !draggingKey) {
        clearDragState();
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

      const visibleKeys =
        zone === 'nav'
          ? orderedNavEntries.map((item) => item.key)
          : orderedBottomEntries.map((item) => item.id);

      const nextKeys = computeReorderedKeys(visibleKeys, draggingKey, targetKey, position);
      if (nextKeys) {
        commitZoneOrder(zone, nextKeys);
      }
      clearDragState();
    },
    [
      clearDragState,
      commitZoneOrder,
      draggingKey,
      draggingZone,
      orderedBottomEntries,
      orderedNavEntries,
    ],
  );

  const itemBaseClass = `group pressable relative flex cursor-pointer items-center rounded-[9px] transition-[color,background-color,opacity,transform] duration-150 hover:bg-[var(--sidebar-hover)] ${
    expanded
      ? 'h-[34px] w-full justify-start px-2.5 text-left'
      : 'h-[34px] w-[34px] justify-center px-0'
  }`;

  const renderActivePill = (isActive: boolean) =>
    isActive ? (
      <motion.span
        layoutId={draggingKey ? undefined : 'sidebar-active-pill'}
        transition={SPRING_PILL}
        className="absolute inset-0 rounded-[9px]"
        style={{
          backgroundColor: 'var(--sidebar-active)',
          boxShadow: 'var(--shadow-sidebar-pill)',
        }}
      />
    ) : null;

  const renderDropLine = (zone: 'nav' | 'bottom', key: string, position: 'before' | 'after') => {
    const visible =
      dropIndicator &&
      dropIndicator.zone === zone &&
      dropIndicator.targetKey === key &&
      dropIndicator.position === position;
    if (!visible) return null;
    return (
      <span
        aria-hidden="true"
        className={`tab-indicator pointer-events-none absolute right-1.5 left-1.5 z-30 h-[2px] rounded-full ${
          position === 'before' ? '-top-[3px]' : '-bottom-[3px]'
        }`}
      />
    );
  };

  return (
    <aside
      aria-label={t('主导航', 'Primary navigation')}
      className="relative z-10 flex h-full shrink-0 flex-col justify-between pb-3 pt-1 select-none"
      style={{
        width: `${width}px`,
        backgroundColor: 'transparent',
        transition: 'width 240ms cubic-bezier(0.23, 1, 0.32, 1)',
      }}
    >
      {/* Top Group Label + Collapse Control + Drag-Reorderable Nav List */}
      <div className={`flex min-h-0 flex-1 flex-col ${expanded ? 'px-2' : 'items-center px-0'}`}>
        <div
          className={`mb-1.5 flex shrink-0 items-center ${
            expanded ? 'h-[30px] justify-between px-2.5' : 'w-full justify-center px-0'
          }`}
        >
          {expanded && (
            <span
              className="truncate text-[11.5px] font-normal"
              style={{ color: 'var(--ink-muted)' }}
              title={t(
                '按住任意侧栏项上下拖动即可自由调整顺序',
                'Drag any sidebar item up or down to reorder',
              )}
            >
              {t('学习空间', 'WORKSPACE')}
            </span>
          )}
          <button
            type="button"
            onClick={onToggleExpanded}
            className={`pressable flex cursor-pointer items-center justify-center rounded-[9px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)] ${
              expanded ? 'h-[26px] w-[26px]' : 'h-[34px] w-[34px]'
            }`}
            title={expanded ? t('收起侧边栏', 'Collapse sidebar') : t('展开侧边栏', 'Expand sidebar')}
            aria-label={expanded ? t('收起侧边栏', 'Collapse sidebar') : t('展开侧边栏', 'Expand sidebar')}
          >
            {expanded ? (
              <PanelLeftClose className="h-[14px] w-[14px]" />
            ) : (
              <PanelLeftOpen className="h-[15px] w-[15px]" />
            )}
          </button>
        </div>

        {/* All Nav Rows (Core + Custom + User Plugins) — Every Item Drag-Reorderable */}
        <nav
          className={`scroll-thin flex w-full flex-1 flex-col gap-1 overflow-y-auto py-0.5 ${
            expanded ? '' : 'items-center'
          }`}
        >
          {orderedNavEntries.map((entry, idx) => {
            const Icon = entry.icon;
            const isActive = activeTab === entry.key;
            const isDragging = draggingZone === 'nav' && draggingKey === entry.key;
            const showDueBadge = Boolean(entry.badgeCount && entry.badgeCount > 0);
            const showSeparator = idx === separatorBeforeIndex;

            return (
              <React.Fragment key={entry.key}>
                {showSeparator && (
                  <div
                    className={`my-1 h-px shrink-0 ${expanded ? 'mx-2' : 'w-5'}`}
                    style={{ backgroundColor: 'var(--border-subtle)' }}
                  />
                )}
                <div
                  draggable
                  onDragStart={(e) => handleDragStart(e, 'nav', entry.key)}
                  onDragOver={(e) => handleDragOver(e, 'nav', entry.key)}
                  onDrop={(e) => handleDrop(e, 'nav', entry.key)}
                  onDragEnd={clearDragState}
                  className={`relative shrink-0 ${expanded ? 'w-full' : ''}`}
                >
                  {renderDropLine('nav', entry.key, 'before')}
                  <button
                    type="button"
                    onClick={() => onSelectTab(entry.key)}
                    onDoubleClick={(e) => {
                      if (!expanded || !onRenameSidebarItem) return;
                      e.stopPropagation();
                      setEditingNavKey(entry.key);
                      setEditingDraft(entry.label);
                    }}
                    className={`${itemBaseClass} ${isDragging ? 'scale-[0.98] opacity-40' : ''}`}
                    style={{
                      color: isActive ? 'var(--ink-primary)' : 'var(--ink-nav)',
                    }}
                    title={
                      expanded
                        ? `${entry.title || entry.label}${t('（拖动排序 · 双击改名）', ' (drag to reorder · double-click to rename)')}`
                        : `${entry.label}${t('（可上下拖动排序）', ' (drag to reorder)')}`
                    }
                  >
                    {renderActivePill(isActive)}

                    <span
                      className={`relative z-10 flex items-center ${
                        expanded ? 'w-full gap-2' : 'justify-center'
                      }`}
                    >
                      <Icon
                        className={`h-[15px] w-[15px] shrink-0 ${
                          isActive ? 'opacity-100' : 'opacity-80'
                        }`}
                      />
                      {expanded && (
                        <>
                          {editingNavKey === entry.key ? (
                            <input
                              autoFocus
                              value={editingDraft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setEditingDraft(e.target.value)}
                              onBlur={() => commitRename(entry.key)}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing) return;
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitRename(entry.key);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingNavKey(null);
                                }
                              }}
                              placeholder={t('留空恢复默认', 'Empty = default')}
                              className="selectable min-w-0 flex-1 rounded-[5px] border border-[var(--accent-primary)] bg-[var(--surface-solid)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--ink-primary)] outline-none"
                            />
                          ) : (
                            <span
                              className="min-w-0 flex-1 truncate text-[13px]"
                              style={{ fontWeight: isActive ? 500 : 400 }}
                            >
                              {entry.label}
                            </span>
                          )}
                          {showDueBadge ? (
                            <span
                              className="tabular-nums shrink-0 text-[11.5px] font-medium"
                              style={{ color: 'var(--ink-primary)' }}
                            >
                              +{entry.badgeCount}
                            </span>
                          ) : (
                            <GripVertical
                              aria-hidden="true"
                              className="h-3 w-3 shrink-0 text-[var(--ink-muted)] opacity-0 transition-[opacity] duration-150 group-hover:opacity-45"
                            />
                          )}
                        </>
                      )}
                    </span>

                    {!expanded && showDueBadge && (
                      <span
                        className="pointer-events-none absolute top-[6px] right-[6px] z-20 h-[5px] w-[5px] rounded-full"
                        style={{ backgroundColor: 'var(--ink-primary)' }}
                      />
                    )}
                  </button>
                  {renderDropLine('nav', entry.key, 'after')}
                </div>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Bottom Controls: Drag-Reorderable System Actions */}
      <div
        className={`flex shrink-0 gap-0.5 pt-1.5 ${
          expanded ? 'flex-col items-stretch px-2' : 'w-full flex-col items-center px-0'
        }`}
      >
        {orderedBottomEntries.map((ctrl) => {
          const Icon = ctrl.icon;
          const isDragging = draggingZone === 'bottom' && draggingKey === ctrl.id;
          return (
            <div
              key={ctrl.id}
              draggable
              onDragStart={(e) => handleDragStart(e, 'bottom', ctrl.id)}
              onDragOver={(e) => handleDragOver(e, 'bottom', ctrl.id)}
              onDrop={(e) => handleDrop(e, 'bottom', ctrl.id)}
              onDragEnd={clearDragState}
              className={`relative ${expanded ? 'w-full' : ''}`}
            >
              {renderDropLine('bottom', ctrl.id, 'before')}
              <button
                type="button"
                onClick={ctrl.onClick}
                className={`group pressable relative flex cursor-pointer items-center rounded-[9px] transition-[background-color,color,opacity,transform] duration-150 hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)] ${
                  expanded
                    ? 'h-[34px] w-full justify-start gap-2 px-2.5 text-left'
                    : 'h-[34px] w-[34px] justify-center px-0'
                } ${isDragging ? 'scale-[0.98] opacity-40' : ''}`}
                style={{
                  color: ctrl.active ? 'var(--ink-primary)' : 'var(--ink-nav)',
                  backgroundColor: ctrl.active ? 'var(--sidebar-active)' : 'transparent',
                  boxShadow: ctrl.active ? 'var(--shadow-sidebar-pill)' : 'none',
                }}
                title={ctrl.title}
                aria-pressed={ctrl.id === 'bottom:workshop' ? undefined : ctrl.active}
              >
                <Icon
                  className={`h-[15px] w-[15px] shrink-0 ${
                    ctrl.active ? 'opacity-100' : 'opacity-80'
                  }`}
                />
                {expanded && (
                  <>
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{ctrl.label}</span>
                    <GripVertical
                      aria-hidden="true"
                      className="h-3 w-3 shrink-0 text-[var(--ink-muted)] opacity-0 transition-[opacity] duration-150 group-hover:opacity-45"
                    />
                  </>
                )}
              </button>
              {renderDropLine('bottom', ctrl.id, 'after')}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
