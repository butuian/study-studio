/**
 * ============================================================================
 * [PART P10c-core · Pure Non-JSX Language State]  src/lib/langState.ts
 * ----------------------------------------------------------------------------
 * 职责：纯 TypeScript（零 React/JSX 依赖）的语言状态存储，供 Electron 主进程与
 *       前端纯函数模块（scenes / format / notionAi / builtinPlugins）共同安全引用。
 * ============================================================================
 */

import type { AppLanguage } from '../types/studio';

export type { AppLanguage };

export function normalizeAppLanguage(value: unknown): AppLanguage {
  return value === 'en' ? 'en' : 'zh-CN';
}

let activeLanguage: AppLanguage = 'zh-CN';

export function getCurrentLanguage(): AppLanguage {
  return activeLanguage;
}

export function setCurrentLanguage(lang: AppLanguage): void {
  activeLanguage = normalizeAppLanguage(lang);
}

export function pickLang(
  zh: string,
  en: string,
  lang: AppLanguage = activeLanguage,
): string {
  return lang === 'en' ? en : zh;
}
