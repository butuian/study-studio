/**
 * ============================================================================
 * [PART P10g · App & View-Level Resilience ErrorBoundary]
 * File: src/components/common/ErrorBoundary.tsx
 * ----------------------------------------------------------------------------
 * 职责：捕获任意渲染异常，防止整窗白屏，提供一键重试局部视图或返回首页。
 * ============================================================================
 */

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  scopeLabel?: string;
  onResetToSafe?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || String(error) || 'Unknown rendering error',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[Study Studio ErrorBoundary:${this.props.scopeLabel || 'root'}]`, error, info);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex h-full min-h-[220px] w-full items-center justify-center p-6 text-center">
        <div className="glass-panel max-w-md space-y-3 rounded-[18px] p-6">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--m3-danger-soft)] text-[var(--m3-danger)]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[14px] font-semibold text-[var(--ink-primary)]">
              {this.props.scopeLabel ? `「${this.props.scopeLabel}」渲染遇到异常` : '界面遇到意外异常'}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-muted)]">
              你的本地数据已安全保留。可以点下方重试当前视图，不会影响其他栏目。
            </p>
          </div>
          <p className="selectable max-h-24 overflow-y-auto rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px] break-words text-[var(--ink-secondary)]">
            {this.state.message}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="cta-pill pressable inline-flex h-8.5 cursor-pointer items-center gap-1.5 px-4 text-[12px]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重试恢复</span>
            </button>
            {this.props.onResetToSafe && (
              <button
                type="button"
                onClick={() => {
                  this.handleRetry();
                  this.props.onResetToSafe?.();
                }}
                className="soft-pill-inset pressable inline-flex h-8.5 cursor-pointer items-center rounded-full px-3.5 text-[12px]"
              >
                返回计划首页
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
