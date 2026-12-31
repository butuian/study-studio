/**
 * ============================================================================
 * [PART P24 · Plugin Error Boundary]  src/core/PluginErrorBoundary.tsx
 * ----------------------------------------------------------------------------
 * 职责：隔离插件渲染异常，渲染克制的玻璃降级卡片（插件名 / 报错摘要 / 重试 /
 *       禁用此插件），确保任意插件崩溃都不会拖垮 Study Studio 主程序。
 * ============================================================================
 */

import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { Power, RefreshCw, TriangleAlert } from 'lucide-react';

export interface PluginErrorBoundaryProps {
  pluginId: string;
  pluginName: string;
  /** 点击「禁用此插件」时由宿主写回插件开关（如持久化 enabledPlugins[id] = false） */
  onDisable?: (pluginId: string) => void;
  /** 点击「重试」时通知宿主（可选） */
  onReset?: () => void;
  children: ReactNode;
}

interface PluginErrorBoundaryState {
  hasError: boolean;
  errorSummary: string;
  /** 每次重试递增，用作子树的 key 以强制干净重挂载 */
  retryKey: number;
}

function summarizeError(error: unknown): string {
  let raw: string;
  if (error instanceof Error) {
    raw = error.message || error.name;
  } else if (typeof error === 'string') {
    raw = error;
  } else if (typeof error === 'object' && error !== null) {
    try {
      raw = JSON.stringify(error) ?? String(error);
    } catch {
      raw = String(error);
    }
  } else {
    raw = String(error);
  }
  const text = raw.trim() || '未知渲染错误';
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}

export class PluginErrorBoundary extends Component<PluginErrorBoundaryProps, PluginErrorBoundaryState> {
  state: PluginErrorBoundaryState = { hasError: false, errorSummary: '', retryKey: 0 };

  static getDerivedStateFromError(error: unknown): Partial<PluginErrorBoundaryState> {
    return { hasError: true, errorSummary: summarizeError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      `[PluginErrorBoundary] 插件「${this.props.pluginName}」(${this.props.pluginId}) 渲染异常：`,
      error,
      info.componentStack,
    );
  }

  componentDidUpdate(prevProps: PluginErrorBoundaryProps): void {
    // 同一插槽切换到另一个插件时，自动清除上一个插件的错误态
    if (this.state.hasError && prevProps.pluginId !== this.props.pluginId) {
      this.setState((prev) => ({ hasError: false, errorSummary: '', retryKey: prev.retryKey + 1 }));
    }
  }

  private handleRetry = (): void => {
    this.props.onReset?.();
    this.setState((prev) => ({ hasError: false, errorSummary: '', retryKey: prev.retryKey + 1 }));
  };

  private handleDisable = (): void => {
    this.props.onDisable?.(this.props.pluginId);
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return <Fragment key={this.state.retryKey}>{this.props.children}</Fragment>;
    }

    const { pluginId, pluginName, onDisable } = this.props;

    return (
      <div className="flex h-full w-full items-center justify-center p-5" role="alert">
        <div className="glass-panel flex w-full max-w-[420px] flex-col gap-4 p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m3-danger-soft)] text-[var(--m3-danger)]">
              <TriangleAlert className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-medium tracking-[0.14em] text-[var(--ink-muted)]">
                插件暂时不可用 · {pluginId}
              </p>
              <h3
                className="mt-1 truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]"
                title={pluginName}
              >
                {pluginName}
              </h3>
            </div>
          </div>

          <p className="selectable max-h-28 overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2.5 text-[12px] leading-relaxed break-words text-[var(--ink-secondary)]">
            {this.state.errorSummary}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              错误已隔离，其它功能不受影响。
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                重试
              </button>
              <button
                type="button"
                onClick={this.handleDisable}
                disabled={!onDisable}
                className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--m3-danger)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Power className="h-3 w-3" aria-hidden="true" />
                禁用此插件
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export default PluginErrorBoundary;
