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
  CalendarDays,
  CheckSquare,
  Feather,
  Map,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Settings,
} from 'lucide-react';
import type { NavTab } from '../types/studio';
import { SPRING_PILL } from '../lib/motion';

export const SIDEBAR_WIDTH_EXPANDED = 164;
export const SIDEBAR_WIDTH_COLLAPSED = 50;

export interface SidebarRailProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  isLowEnergyToday: boolean;
  onToggleLowEnergyToday: () => void;
  mistakeDueCount: number;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: '今日', icon: CheckSquare },
  { id: 'video', label: '放映室', icon: PlayCircle },
  { id: 'study', label: '资料与文档', icon: BookOpen },
  { id: 'roadmap', label: '排期', icon: Map },
  { id: 'mistakes', label: '错题', icon: CalendarDays },
];

export const SidebarRail: React.FC<SidebarRailProps> = ({
  activeTab,
  onSelectTab,
  expanded,
  onToggleExpanded,
  isLowEnergyToday,
  onToggleLowEnergyToday,
  mistakeDueCount,
  settingsOpen,
  onToggleSettings,
}) => {
  const width = expanded ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_COLLAPSED;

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

        {/* 5 Clean Borderless Nav Rows */}
        <nav className={`flex w-full flex-col gap-1 ${expanded ? '' : 'items-center'}`}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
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
                title={!expanded ? item.label : undefined}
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
                        {item.label}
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
        </nav>
      </div>

      {/* Bottom Icon-Only Controls: Low-Energy Toggle + Floating Settings Trigger */}
      <div
        className={`flex items-center gap-1.5 ${
          expanded ? 'flex-row justify-start px-2' : 'w-full flex-col justify-center px-0'
        }`}
      >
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
