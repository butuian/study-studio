/**
 * ============================================================================
 * [PART P12b · Collapsible Navigation Sidebar]  src/components/SidebarRail.tsx
 * ----------------------------------------------------------------------------
 * 职责：左侧可折叠主导航（展开 164px / 折叠 50px，全图标严格中轴对齐），底部提供
 *       纯图标的「低电量保底模式」和「悬浮设置弹窗」入口。
 * 改造指南：增删侧栏页面只需修改 NAV_ITEMS，并在 App.tsx 中挂载对应视图组件。
 * ============================================================================
 */

import React from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Bookmark,
  CalendarDays,
  CheckSquare,
  Code2,
  Compass,
  Feather,
  Globe,
  Languages,
  Layers,
  ListChecks,
  Map,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Plus,
  Settings,
  Sparkles,
} from 'lucide-react';
import type {
  CoreNavTab,
  CustomTabIconId,
  CustomTabItem,
  NavTab,
  StudySceneId,
} from '../types/studio';
import { getSceneMeta } from '../lib/scenes';
import { SPRING_PILL } from '../lib/motion';

export const SIDEBAR_WIDTH_EXPANDED = 164;
export const SIDEBAR_WIDTH_COLLAPSED = 50;

export interface SidebarRailProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  scene: StudySceneId;
  customTabs: CustomTabItem[];
  onOpenAddTab: () => void;
  onOpenOnboarding: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  isLowEnergyToday: boolean;
  onToggleLowEnergyToday: () => void;
  mistakeDueCount: number;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}

const CORE_NAV_ICONS: Array<{
  id: CoreNavTab;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', icon: CheckSquare },
  { id: 'video', icon: PlayCircle },
  { id: 'study', icon: BookOpen },
  { id: 'roadmap', icon: Map },
  { id: 'mistakes', icon: CalendarDays },
];

const CUSTOM_ICON_MAP: Record<CustomTabIconId, React.ComponentType<{ className?: string }>> = {
  bookmark: Bookmark,
  languages: Languages,
  code: Code2,
  notebook: NotebookPen,
  globe: Globe,
  sparkles: Sparkles,
  checklist: ListChecks,
  layers: Layers,
};

export const SidebarRail: React.FC<SidebarRailProps> = ({
  activeTab,
  onSelectTab,
  scene,
  customTabs,
  onOpenAddTab,
  onOpenOnboarding,
  expanded,
  onToggleExpanded,
  isLowEnergyToday,
  onToggleLowEnergyToday,
  mistakeDueCount,
  settingsOpen,
  onToggleSettings,
}) => {
  const width = expanded ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_COLLAPSED;
  const sceneMeta = getSceneMeta(scene);

  return (
    <aside
      aria-label="主导航"
      className="relative z-10 flex h-full shrink-0 flex-col justify-between pb-3 pt-1 select-none"
      style={{
        width: `${width}px`,
        backgroundColor: 'transparent',
        transition: 'width 240ms cubic-bezier(0.23, 1, 0.32, 1)',
      }}
    >
      {/* Top Group Label + Collapse Control */}
      <div className={`flex flex-col ${expanded ? 'px-2' : 'items-center px-0'}`}>
        <div
          className={`mb-1.5 flex items-center ${
            expanded ? 'h-[30px] justify-between px-2.5' : 'w-full justify-center px-0'
          }`}
        >
          {expanded && (
            <span
              className="truncate text-[11.5px] font-normal"
              style={{ color: 'var(--ink-muted)' }}
            >
              学习空间
            </span>
          )}
          <button
            type="button"
            onClick={onToggleExpanded}
            className={`pressable flex cursor-pointer items-center justify-center rounded-[9px] text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)] ${
              expanded ? 'h-[26px] w-[26px]' : 'h-[34px] w-[34px]'
            }`}
            title={expanded ? '收起侧边栏' : '展开侧边栏'}
          >
            {expanded ? (
              <PanelLeftClose className="h-[14px] w-[14px]" />
            ) : (
              <PanelLeftOpen className="h-[15px] w-[15px]" />
            )}
          </button>
        </div>

        {/* Core + Custom Nav Rows */}
        <nav className={`flex w-full flex-col gap-1 ${expanded ? '' : 'items-center'}`}>
          {CORE_NAV_ICONS.map((item) => {
            const Icon = item.icon;
            const label = sceneMeta.navLabels[item.id];
            const isActive = activeTab === item.id;
            const showDueBadge = item.id === 'mistakes' && mistakeDueCount > 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`pressable relative flex cursor-pointer items-center rounded-[9px] transition-[color,background-color] duration-150 hover:bg-[var(--sidebar-hover)] ${
                  expanded
                    ? 'h-[34px] w-full justify-start px-2.5 text-left'
                    : 'h-[34px] w-[34px] justify-center px-0'
                }`}
                style={{
                  color: isActive ? 'var(--ink-primary)' : 'var(--ink-nav)',
                }}
                title={!expanded ? label : undefined}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 rounded-[9px]"
                    style={{ backgroundColor: 'var(--sidebar-active)' }}
                  />
                )}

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
                      <span
                        className="truncate text-[13px]"
                        style={{ fontWeight: isActive ? 500 : 400 }}
                      >
                        {label}
                      </span>
                      {showDueBadge && (
                        <span
                          className="tabular-nums ml-auto text-[11.5px] font-medium"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          +{mistakeDueCount}
                        </span>
                      )}
                    </>
                  )}
                </span>

                {!expanded && showDueBadge && (
                  <span
                    className="pointer-events-none absolute top-[6px] right-[6px] z-20 h-[5px] w-[5px] rounded-full"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  />
                )}
              </button>
            );
          })}

          {/* User-Added Custom Tabs */}
          {customTabs.length > 0 && (
            <div
              className={`my-1.5 h-px ${expanded ? 'mx-2' : 'w-5'}`}
              style={{ backgroundColor: 'var(--border-subtle)' }}
            />
          )}

          {customTabs.map((tab) => {
            const tabKey: NavTab = `custom:${tab.id}`;
            const Icon = CUSTOM_ICON_MAP[tab.icon] ?? NotebookPen;
            const isActive = activeTab === tabKey;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tabKey)}
                className={`pressable relative flex cursor-pointer items-center rounded-[9px] transition-[color,background-color] duration-150 hover:bg-[var(--sidebar-hover)] ${
                  expanded
                    ? 'h-[34px] w-full justify-start px-2.5 text-left'
                    : 'h-[34px] w-[34px] justify-center px-0'
                }`}
                style={{
                  color: isActive ? 'var(--ink-primary)' : 'var(--ink-nav)',
                }}
                title={!expanded ? tab.title : tab.description || tab.title}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 rounded-[9px]"
                    style={{ backgroundColor: 'var(--sidebar-active)' }}
                  />
                )}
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
                    <span
                      className="truncate text-[13px]"
                      style={{ fontWeight: isActive ? 500 : 400 }}
                    >
                      {tab.title}
                    </span>
                  )}
                </span>
              </button>
            );
          })}

          {/* Add Custom Tab Entry */}
          <button
            type="button"
            onClick={onOpenAddTab}
            className={`pressable mt-1 flex cursor-pointer items-center rounded-[9px] text-[var(--ink-muted)] transition-[color,background-color] duration-150 hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)] ${
              expanded
                ? 'h-[32px] w-full justify-start gap-2 px-2.5 text-left'
                : 'h-[34px] w-[34px] justify-center px-0'
            }`}
            title="添加自定义栏目（自由笔记板 / 内嵌网页工具 / AI 定制窗口）"
          >
            <Plus className="h-[14px] w-[14px] shrink-0" />
            {expanded && <span className="truncate text-[12.5px]">添加栏目</span>}
          </button>
        </nav>
      </div>

      {/* Bottom Icon-Only Controls: Onboarding + Low-Energy Toggle + Floating Settings */}
      <div
        className={`flex items-center gap-1.5 ${
          expanded ? 'flex-row justify-start px-2' : 'w-full flex-col justify-center px-0'
        }`}
      >
        <button
          type="button"
          onClick={onOpenOnboarding}
          className="pressable flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-[9px] text-[var(--ink-nav)] transition-[background-color,color] duration-150 hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]"
          title="新手引导与 AI 定制说明"
        >
          <Compass className="h-[15px] w-[15px] shrink-0 opacity-85" />
        </button>

        <button
          type="button"
          onClick={onToggleLowEnergyToday}
          className="pressable relative flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-[9px] transition-[background-color,color] duration-150 hover:bg-[var(--sidebar-hover)]"
          style={{
            color: isLowEnergyToday ? 'var(--ink-primary)' : 'var(--ink-nav)',
            backgroundColor: isLowEnergyToday ? 'var(--sidebar-active)' : 'transparent',
          }}
          title={
            isLowEnergyToday
              ? '低电量保底模式（已开启，点击恢复常规）'
              : '低电量保底模式'
          }
          aria-pressed={isLowEnergyToday}
        >
          <Feather
            className={`h-[15px] w-[15px] shrink-0 ${isLowEnergyToday ? 'opacity-100' : 'opacity-80'}`}
          />
        </button>

        <button
          type="button"
          onClick={onToggleSettings}
          className="pressable flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-[9px] transition-[background-color,color] duration-150 hover:bg-[var(--sidebar-hover)]"
          style={{
            color: settingsOpen ? 'var(--ink-primary)' : 'var(--ink-nav)',
            backgroundColor: settingsOpen ? 'var(--sidebar-active)' : 'transparent',
          }}
          title="外观与设置 (Ctrl+,)"
          aria-pressed={settingsOpen}
        >
          <Settings
            className={`h-[15px] w-[15px] shrink-0 ${settingsOpen ? 'opacity-100' : 'opacity-80'}`}
          />
        </button>
      </div>
    </aside>
  );
};
