/**
 * ============================================================================
 * [PART P10c · Zero-Pollution Bilingual i18n Engine]  src/lib/i18n.tsx
 * ----------------------------------------------------------------------------
 * 职责：为 Study Studio 提供严格隔离的「简体中文 / English」双语运行时：
 *   - `I18nProvider` 绑定至 `config.language`（持久化在本地 data/config.json）；
 *   - 同步更新 `document.documentElement.lang` 与窗口标题；
 *   - 导出 `useI18n()`（供 React 组件实时响应语言切换）与 `getCurrentLanguage()`
 *     （供纯函数 helper 如 scenes / format / notionAi / builtinPlugins 零侵入读取）；
 *   - 英文模式下所有内置文案均提供独立地道英文，杜绝任何中文字符泄漏。
 * ============================================================================
 */

import React, { createContext, useContext, useEffect, useMemo } from 'react';
import type { AppLanguage } from '../types/studio';
import {
  getCurrentLanguage,
  normalizeAppLanguage,
  pickLang,
  setCurrentLanguage,
} from './langState';

export type { AppLanguage };
export { getCurrentLanguage, normalizeAppLanguage, pickLang, setCurrentLanguage };

export interface I18nContextValue {
  lang: AppLanguage;
  isEn: boolean;
  t: (zh: string, en: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'zh-CN',
  isEn: false,
  t: (zh) => zh,
});

export const I18nProvider: React.FC<{
  language?: AppLanguage;
  children: React.ReactNode;
}> = ({ language, children }) => {
  const normalized = normalizeAppLanguage(language);

  // Sync module-level language immediately during render so child render helpers stay in lockstep
  setCurrentLanguage(normalized);

  useEffect(() => {
    setCurrentLanguage(normalized);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = normalized === 'en' ? 'en' : 'zh-CN';
      document.title =
        normalized === 'en'
          ? 'Study Studio · Local-First Study Workbench'
          : 'Study Studio · AI 自驱学习工作台';
    }
  }, [normalized]);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang: normalized,
      isEn: normalized === 'en',
      t: (zh: string, en: string) => (normalized === 'en' ? en : zh),
    }),
    [normalized],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
