/**
 * ============================================================================
 * [PART P13b-1 · Unified Fullscreen Study HUD]
 * File: src/components/cinema/CinemaFullscreenHud.tsx
 * ----------------------------------------------------------------------------
 * 职责：本地视频全屏与 B 站网页全屏 / 沉浸全屏共用的悬浮交互胶囊：
 *   - 顶边悬停滑出（应用全屏）或右上轻浮半透明（网页全屏），不挡画面；
 *   - 统一提供「框选截屏」「随看随记」「AI 助手」「一步退出全屏」。
 * ============================================================================
 */

import React from 'react';
import { Camera, Minimize2, NotebookPen, PanelRight } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

export interface CinemaFullscreenHudProps {
  /** 是否处于应用级沉浸全屏（顶部中央悬停滑出）；false 时为网页全屏右上轻浮 */
  isAppFullScreen: boolean;
  onSnip: () => void;
  onToggleQuickNote?: () => void;
  onToggleAiDrawer?: () => void;
  onExitFullScreen: () => void;
}

export const CinemaFullscreenHud: React.FC<CinemaFullscreenHudProps> = ({
  isAppFullScreen,
  onSnip,
  onToggleQuickNote,
  onToggleAiDrawer,
  onExitFullScreen,
}) => {
  const { t } = useI18n();

  return (
    <div
      className={`group/fshud pointer-events-none z-40 flex items-start ${
        isAppFullScreen
          ? 'fixed top-0 left-1/2 h-12 -translate-x-1/2 justify-center'
          : 'absolute top-2 right-3 justify-end'
      }`}
    >
      {isAppFullScreen && <div className="pointer-events-auto absolute top-0 h-3 w-72" />}
      <div
        className={`surface-float pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2 py-1 shadow-xl backdrop-blur-md transition-[opacity,transform] duration-200 ${
          isAppFullScreen
            ? 'mt-2 -translate-y-12 opacity-0 group-hover/fshud:translate-y-0 group-hover/fshud:opacity-100'
            : 'opacity-45 hover:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={onSnip}
          className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-medium text-[var(--accent-primary)] hover:opacity-85"
          title="Ctrl+Shift+S"
        >
          <Camera className="h-3.5 w-3.5" />
          <span>{t('框选截屏', 'Snip')}</span>
        </button>

        {onToggleQuickNote && (
          <button
            type="button"
            onClick={onToggleQuickNote}
            className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--ink-primary)] hover:opacity-85"
            title="Alt+N"
          >
            <NotebookPen className="h-3.5 w-3.5" />
            <span>{t('随看随记', 'Quick Note')}</span>
          </button>
        )}

        {onToggleAiDrawer && (
          <button
            type="button"
            onClick={onToggleAiDrawer}
            className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11.5px] text-[var(--ink-primary)] hover:opacity-85"
            title="Ctrl+J"
          >
            <PanelRight className="h-3.5 w-3.5" />
            <span>{t('AI', 'AI')}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onExitFullScreen}
          className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          title={t('一步退出全屏 (Esc)', 'Exit fullscreen (Esc)')}
        >
          <Minimize2 className="h-3.5 w-3.5" />
          <span>{t('退出', 'Exit')}</span>
        </button>
      </div>
    </div>
  );
};
