/**
 * ============================================================================
 * [PART P12a · Custom Frameless TitleBar]  src/components/TitleBar.tsx
 * ----------------------------------------------------------------------------
 * 职责：顶部 36px 可拖拽窗口栏。左侧为与侧边栏对齐的品牌锚点，中间为当前页面标题或
 *       子标签切换，右侧提供明暗快速切换、通用 AI 侧栏开关与原生窗口最小化/最大化/关闭。
 * 改造指南：想换顶部品牌名可在「设置 -> 排期与目标 -> 工作空间名称」直接改，无需改代码。
 * ============================================================================
 */

import React from 'react';
import { motion } from 'motion/react';
import { Camera, Minus, Moon, PanelRight, Search, Square, Sun, X } from 'lucide-react';
import type { TopBarTabItem } from '../types/studio';
import { SPRING_PILL } from '../lib/motion';
import { useI18n } from '../lib/i18n';

const CJK_PATTERN = /[\u3400-\u9fff]/;

export interface TitleBarProps {
  brandName: string;
  title: string;
  tabs?: TopBarTabItem[];
  activeTabId?: string;
  onSelectTabId?: (id: string) => void;
  resolvedTheme: 'paper' | 'ink';
  onCycleTheme: () => void;
  aiOpen: boolean;
  assistantName: string;
  onToggleAi: () => void;
  onOpenCommandPalette?: () => void;
  onOpenCapture?: () => void;
  sidebarWidth: number;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  brandName,
  title,
  tabs,
  activeTabId,
  onSelectTabId,
  resolvedTheme,
  onCycleTheme,
  aiOpen,
  assistantName,
  onToggleAi,
  onOpenCommandPalette,
  onOpenCapture,
  sidebarWidth,
}) => {
  const { isEn, t } = useI18n();
  const hasTabs = Boolean(tabs && tabs.length > 0);
  const isExpanded = sidebarWidth > 80;
  // Keep the default (Chinese) assistant name from leaking into English tooltips
  const displayAssistantName =
    isEn && CJK_PATTERN.test(assistantName) ? 'AI Tutor' : assistantName;
  const themeToggleLabel =
    resolvedTheme === 'paper'
      ? t('切换到深色模式', 'Switch to dark mode')
      : t('切换到浅色模式', 'Switch to light mode');
  const aiToggleLabel = aiOpen
    ? t(`收起 ${displayAssistantName} 侧栏`, `Collapse ${displayAssistantName} sidebar`)
    : t(`展开 ${displayAssistantName} 侧栏`, `Expand ${displayAssistantName} sidebar`);
  const minimizeLabel = t('最小化', 'Minimize');
  const maximizeLabel = t('最大化 / 还原', 'Maximize / Restore');
  const closeLabel = t('关闭', 'Close');

  return (
    <header
      className="titlebar-drag relative z-30 flex h-[36px] shrink-0 select-none items-center justify-between pr-2.5"
      style={{ backgroundColor: 'transparent' }}
    >
      {/* Left Brand Anchor aligned seamlessly above SidebarRail */}
      <div
        className={`flex h-full shrink-0 items-center ${
          isExpanded ? 'justify-start gap-2 px-[17px]' : 'justify-center px-0'
        }`}
        style={{
          width: `${sidebarWidth}px`,
          transition: 'width 240ms cubic-bezier(0.23, 1, 0.32, 1)',
        }}
      >
        {/* Minimalist Signature Circle Emblem */}
        <span
          className="flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full"
          style={{
            backgroundColor: resolvedTheme === 'paper' ? '#181B21' : '#ECEEF3',
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: resolvedTheme === 'paper' ? '#FFFFFF' : '#090A0D',
            }}
          />
        </span>
        {isExpanded && (
          <span
            className="truncate text-[13.5px] font-medium tracking-[-0.015em]"
            style={{ color: 'var(--ink-primary)' }}
          >
            {brandName || 'Study Studio'}
          </span>
        )}
      </div>

      {/* Center-Left Typography + Sub-Tabs */}
      <div className="titlebar-no-drag flex h-full min-w-0 flex-1 items-center px-3.5">
        {hasTabs && tabs ? (
          <nav aria-label={title} className="flex h-full items-center gap-5">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTabId?.(tab.id)}
                  className="relative flex h-full cursor-pointer items-center text-[13px] tracking-[-0.01em] transition-[color] duration-150"
                  style={{
                    fontWeight: isActive ? 500 : 400,
                    color: isActive ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  }}
                >
                  <span>{tab.label}</span>
                  {isActive && (
                    <motion.span
                      layoutId="topbar-underline"
                      transition={SPRING_PILL}
                      className="tab-indicator absolute right-0 bottom-[3px] left-0 h-[2px] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        ) : (
          <div className="flex h-full items-center">
            <span
              className="text-[13px] font-medium tracking-[-0.01em]"
              style={{ color: 'var(--ink-primary)' }}
            >
              {title}
            </span>
          </div>
        )}
      </div>

      {/* Far Right: Clean Frameless Controls */}
      <div className="titlebar-no-drag flex shrink-0 items-center gap-0.5">
        {onOpenCapture && (
          <button
            type="button"
            onClick={onOpenCapture}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('选择窗口 / 框选截屏 (Ctrl+Shift+S)', 'Capture Window / Region (Ctrl+Shift+S)')}
            aria-label={t('截屏', 'Capture screenshot')}
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
        )}

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('全局极速跳转 (Ctrl+K)', 'Quick Jump (Ctrl+K)')}
            aria-label={t('全局极速跳转', 'Quick Jump')}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onCycleTheme}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={themeToggleLabel}
          aria-label={themeToggleLabel}
        >
          {resolvedTheme === 'paper' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleAi}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)]"
          style={{
            color: aiOpen ? 'var(--ink-primary)' : 'var(--ink-secondary)',
            backgroundColor: aiOpen ? 'var(--surface-subtle)' : 'transparent',
          }}
          title={aiToggleLabel}
          aria-label={aiToggleLabel}
          aria-pressed={aiOpen}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>

        <span
          className="mx-1 h-3.5 w-[1px]"
          style={{ backgroundColor: 'var(--border-subtle)' }}
        />

        <button
          type="button"
          onClick={() => void window.study.windowControl('minimize')}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={minimizeLabel}
          aria-label={minimizeLabel}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void window.study.windowControl('maximize')}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={maximizeLabel}
          aria-label={maximizeLabel}
        >
          <Square className="h-[11px] w-[11px]" />
        </button>
        <button
          type="button"
          onClick={() => void window.study.windowControl('close')}
          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] transition-[background-color,color] duration-150 hover:bg-[#DC2626]/12 hover:text-[#DC2626]"
          title={closeLabel}
          aria-label={closeLabel}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
