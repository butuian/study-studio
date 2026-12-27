/**
 * ============================================================================
 * [PART P02b · Electron Webview Declarations]  src/types/webview.d.ts
 * ----------------------------------------------------------------------------
 * 职责：为 JSX 中的 Electron <webview> 标签提供完整 TypeScript 类型定义。
 * ============================================================================
 */

import type React from 'react';

export interface ElectronWebviewElement extends HTMLElement {
  src: string;
  partition: string;
  reload(): void;
  goBack(): void;
  goForward(): void;
  getURL(): string;
  loadURL(url: string): Promise<void>;
  focus(): void;
  paste(): void;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  insertCSS(css: string): Promise<string>;
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<ElectronWebviewElement>,
        ElectronWebviewElement
      > & {
        src?: string;
        partition?: string;
        allowpopups?: boolean | string;
        webpreferences?: string;
      };
    }
  }
}

declare module 'react/jsx-runtime' {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<ElectronWebviewElement>,
        ElectronWebviewElement
      > & {
        src?: string;
        partition?: string;
        allowpopups?: boolean | string;
        webpreferences?: string;
      };
    }
  }
}
