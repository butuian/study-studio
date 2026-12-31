/**
 * ============================================================================
 * [PART P26 · User Plugin Sandbox View]  src/plugins/UserPluginView.tsx
 * ----------------------------------------------------------------------------
 * 职责：安全渲染 data/plugins/<id>/ 里的用户扩展插件（含 DSH 现造的小工具）：
 *   - 外层统一由 <PluginErrorBoundary> 隔离异常，单个插件崩溃不影响主程序；
 *   - 无效插件展示校验失败原因 + 「打开插件目录修复」「禁用」；
 *   - html-widget：沙箱 iframe 渲染，onLoad / 主题切换 / 上下文变化时通过
 *     postMessage 注入 Study Studio 主题 CSS 变量与 activeContext，让第三方
 *     小工具天然融入纯黑 / 浅色主题（协议常量来自 dshPromptBuilder）；
 *   - web：使用 Electron <webview> 内嵌展示；
 *   - 顶部保留极简工具栏（插件名、版本号、「重载」「打开插件目录」）。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, Loader2, Power, Puzzle, RefreshCw, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { PluginErrorBoundary } from '../core/PluginErrorBoundary';
import { useI18n } from '../lib/i18n';
import type { ActiveStudyContextState, UserPluginRecord } from '../types/plugin';
import type { ElectronWebviewElement } from '../types/webview';
import {
  STUDY_PLUGIN_PROTOCOL,
  STUDY_PLUGIN_THEME_VARIABLES,
  type StudyPluginContextMessage,
  type StudyPluginThemeMessage,
} from './dsh-bridge/dshPromptBuilder';

export interface UserPluginViewProps {
  /** 主进程扫描到的插件记录（含 manifest、entryUrl、valid、error 与磁盘目录） */
  record: UserPluginRecord;
  /** 当前学习上下文；变化时会实时 postMessage 给 html-widget 插件 */
  activeContext?: ActiveStudyContextState;
  /** 覆盖「打开插件目录」行为；缺省调用 window.study.openPluginsFolder() */
  onOpenPluginsFolder?: () => void | Promise<void>;
  /** 覆盖「禁用」行为（应由宿主写回 enabledPlugins[id] = false）；缺省直接持久化到配置 */
  onDisable?: (pluginId: string) => void | Promise<void>;
  /** 点击「重载」时通知宿主重新扫描插件；缺省仅重挂载当前视图 */
  onReload?: () => void | Promise<void>;
  className?: string;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

const CJK_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

/** 英文模式下如果底层异常仍是中文，则回退为通用英文错误，避免中文泄漏 */
function localizedErrorText(error: unknown, isEn: boolean): string {
  const raw = errorText(error);
  if (isEn && CJK_PATTERN.test(raw)) return 'Unknown error';
  return raw;
}

/** 读取当前 Study Studio 主题快照（来自根元素的计算样式与 data-theme） */
function readThemeSnapshot(): { theme: 'ink' | 'paper'; variables: Record<string, string> } {
  const root = document.documentElement;
  const computed = window.getComputedStyle(root);
  const variables: Record<string, string> = {};
  for (const name of STUDY_PLUGIN_THEME_VARIABLES) {
    const value = computed.getPropertyValue(name).trim();
    if (value) variables[name] = value;
  }
  const themeAttr = root.getAttribute('data-theme') || root.dataset.theme || '';
  const theme: 'ink' | 'paper' = themeAttr === 'paper' ? 'paper' : 'ink';
  return { theme, variables };
}

export const UserPluginView: React.FC<UserPluginViewProps> = ({
  record,
  activeContext,
  onOpenPluginsFolder,
  onDisable,
  onReload,
  className,
}) => {
  const { isEn, t } = useI18n();
  const { manifest } = record;
  const pluginId = manifest?.id || 'unknown-plugin';
  const pluginName = manifest?.name?.trim() || pluginId;
  const version = manifest?.version?.trim() || '0.0.0';
  const entryType = manifest?.entryType;
  const isHtmlWidget = entryType === 'html-widget' && Boolean(record.entryUrl);
  const isWeb = entryType === 'web' && Boolean(manifest?.webUrl);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [busy, setBusy] = useState<'disable' | 'reload' | null>(null);
  const rawRecordError = record.error?.trim() ?? '';
  const displayRecordError =
    rawRecordError && !(isEn && CJK_PATTERN.test(rawRecordError)) ? rawRecordError : '';

  const postToFrame = useCallback((message: StudyPluginThemeMessage | StudyPluginContextMessage) => {
    const target = iframeRef.current?.contentWindow;
    if (!target) return;
    try {
      // 插件入口可能是 file://（不透明源）或本地媒体协议，这里只发送主题变量与学习上下文，
      // 不包含任何密钥 / Token，因此使用 '*' 目标源。
      target.postMessage(message, '*');
    } catch (error) {
      console.warn('[UserPluginView] 向插件页面发送消息失败：', error);
    }
  }, []);

  const sendTheme = useCallback(() => {
    if (!isHtmlWidget) return;
    const snapshot = readThemeSnapshot();
    const message: StudyPluginThemeMessage = {
      type: STUDY_PLUGIN_PROTOCOL.theme,
      theme: snapshot.theme,
      variables: snapshot.variables,
    };
    postToFrame(message);
  }, [isHtmlWidget, postToFrame]);

  const sendContext = useCallback(() => {
    if (!isHtmlWidget) return;
    const message: StudyPluginContextMessage = {
      type: STUDY_PLUGIN_PROTOCOL.context,
      activeContext: activeContext ?? null,
    };
    postToFrame(message);
  }, [isHtmlWidget, activeContext, postToFrame]);

  /** 学习上下文变化（含面板重新打开）时推送最新快照 */
  useEffect(() => {
    if (!isHtmlWidget) return;
    sendContext();
  }, [isHtmlWidget, activeContext, sendContext]);

  /** 外观 / 主题切换时重新注入 CSS 变量（appearance 写在根元素行内 style 上） */
  useEffect(() => {
    if (!isHtmlWidget) return;
    const observer = new MutationObserver(() => sendTheme());
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-surface', 'data-corners', 'data-reduced-effects', 'style'],
    });
    return () => observer.disconnect();
  }, [isHtmlWidget, sendTheme]);

  /** 握手：插件页面发送 study-studio:ready 时补发主题与上下文 */
  useEffect(() => {
    if (!isHtmlWidget) return;
    const handleMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data = event.data as { type?: unknown } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === STUDY_PLUGIN_PROTOCOL.ready) {
        sendTheme();
        sendContext();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isHtmlWidget, sendTheme, sendContext]);

  /** 兜底重发：防止本地插件加载过快时错过首次 onLoad 注入 */
  useEffect(() => {
    if (!isHtmlWidget) return;
    const timers: number[] = [
      window.setTimeout(() => {
        sendTheme();
        sendContext();
      }, 120),
      window.setTimeout(() => {
        sendTheme();
        sendContext();
      }, 520),
    ];
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [isHtmlWidget, frameKey, sendTheme, sendContext]);

  const handleFrameLoad = useCallback(() => {
    sendTheme();
    sendContext();
  }, [sendTheme, sendContext]);

  const triggerReload = useCallback(async () => {
    if (busy === 'reload') return;
    setBusy('reload');
    try {
      if (isHtmlWidget) {
        setFrameKey((key) => key + 1);
      } else if (isWeb) {
        const el = webviewRef.current;
        if (el && typeof el.reload === 'function') {
          try {
            el.reload();
          } catch {
            setFrameKey((key) => key + 1);
          }
        } else {
          setFrameKey((key) => key + 1);
        }
      }
      if (onReload) await onReload();
    } catch (error) {
      toast.error(t(`重载插件失败：${errorText(error)}`, `Failed to reload plugin: ${localizedErrorText(error, isEn)}`));
    } finally {
      setBusy(null);
    }
  }, [busy, isHtmlWidget, isWeb, onReload]);

  const disablePlugin = useCallback(
    async (targetId: string) => {
      try {
        if (onDisable) {
          await onDisable(targetId);
        } else {
          const bootstrap = await window.study.bootstrap();
          const nextMap = { ...bootstrap.config.plugins.enabledPlugins, [targetId]: false };
          await window.study.updateConfig({ plugins: { enabledPlugins: nextMap } }, false);
        }
        toast.success(t(`已禁用插件「${pluginName}」`, `Disabled plugin “${pluginName}”`));
      } catch (error) {
        toast.error(t(`禁用插件失败：${errorText(error)}`, `Failed to disable plugin: ${localizedErrorText(error, isEn)}`));
        throw error;
      }
    },
    [onDisable, pluginName],
  );

  const handleDisableClick = async () => {
    if (busy) return;
    setBusy('disable');
    try {
      await disablePlugin(pluginId);
    } catch {
      // toast 已在 disablePlugin 内提示
    } finally {
      setBusy(null);
    }
  };

  const handleOpenFolder = async () => {
    try {
      if (onOpenPluginsFolder) await onOpenPluginsFolder();
      else await window.study.openPluginsFolder();
    } catch (error) {
      toast.error(t(`无法打开插件目录：${errorText(error)}`, `Could not open the plugins folder: ${localizedErrorText(error, isEn)}`));
    }
  };

  const renderInvalid = (): React.ReactNode => (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-5">
      <div className="glass-panel flex w-full max-w-[460px] flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m3-danger-soft)] text-[var(--m3-danger)]">
            <TriangleAlert className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-medium tracking-[0.14em] text-[var(--ink-muted)]">
              {t('插件配置校验失败', 'Plugin configuration invalid')} · {pluginId}
            </p>
            <h3 className="mt-1 truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]" title={pluginName}>
              {pluginName}
            </h3>
          </div>
        </div>

        <p className="text-[12px] leading-relaxed text-[var(--ink-secondary)]">
          {t(
            'Study Studio 已扫描到该插件目录，但 manifest.json 未通过校验或入口文件缺失，因此暂不加载它；其他功能不受影响。按下面的提示修复后点「重载」即可重新扫描：',
            'Study Studio found this plugin folder, but manifest.json failed validation or the entry file is missing, so it is not loaded. Other features are unaffected. Fix the issue below and click "Reload" to rescan:',
          )}
        </p>

        <p className="selectable max-h-32 overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2.5 font-mono text-[11.5px] leading-relaxed break-words text-[var(--ink-secondary)]">
          {displayRecordError ||
            t(
              '未知校验错误：请检查 manifest.json 是否为合法 JSON，并确认 id、name、version、category、slots、entryType 与入口文件均已正确填写。',
              'Unknown validation error. Check that manifest.json is valid JSON and that id, name, version, category, slots, entryType, and the entry file are all filled in correctly.',
            )}
        </p>

        <div
          className="selectable rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px] break-all text-[var(--ink-muted)]"
          title={t('插件所在目录', 'Plugin folder')}
        >
          {record.dirPath}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('打开插件目录修复', 'Open Plugins Folder to Fix')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDisableClick()}
            disabled={busy !== null}
            className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--m3-danger)] disabled:cursor-wait disabled:opacity-50"
          >
            {busy === 'disable' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Power className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{t('禁用', 'Disable')}</span>
          </button>
        </div>
      </div>
    </div>
  );

  const renderUnsupported = (): React.ReactNode => (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-5">
      <div className="glass-panel flex w-full max-w-[420px] flex-col gap-3 p-5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-subtle)] text-[var(--ink-secondary)]">
            <Puzzle className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="truncate" title={pluginName}>
            {pluginName}
          </span>
        </div>
        <p className="text-[12px] leading-relaxed text-[var(--ink-secondary)]">
          {entryType === 'html-widget'
            ? t(
                '插件清单声明了 html-widget 类型，但主进程尚未返回可用的入口地址（entryUrl）。请确认 manifest.json 的 htmlFile 指向目录内真实存在的 HTML 文件，然后点「重载」。',
                'The manifest declares the html-widget entry type, but the main process did not return a usable entry URL. Make sure htmlFile in manifest.json points to an existing HTML file inside the folder, then click "Reload".',
              )
            : entryType === 'web'
              ? t(
                  '插件清单声明了 web 类型，但缺少 webUrl。请在 manifest.json 中补全 webUrl 后重载。',
                  'The manifest declares the web entry type, but webUrl is missing. Add webUrl in manifest.json and reload.',
                )
              : t(
                  `该插件类型（${entryType ?? '未声明'}）由 Study Studio 宿主直接挂载，不支持在独立视图中渲染。`,
                  `This plugin type (${entryType ?? 'undeclared'}) is mounted directly by the Study Studio host and cannot be rendered in a standalone view.`,
                )}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('打开插件目录', 'Open Plugins Folder')}</span>
          </button>
          <button
            type="button"
            onClick={() => void triggerReload()}
            disabled={busy !== null}
            className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs disabled:cursor-wait disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${busy === 'reload' ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('重载', 'Reload')}</span>
          </button>
        </div>
      </div>
    </div>
  );

  const renderBody = (): React.ReactNode => {
    if (!record.valid) return renderInvalid();
    if (isHtmlWidget && record.entryUrl) {
      return (
        <div className="relative min-h-0 flex-1 bg-[var(--surface-base)]">
          <iframe
            key={frameKey}
            ref={iframeRef}
            src={record.entryUrl}
            title={t(`${pluginName} · 插件视图`, `${pluginName} · Plugin View`)}
            sandbox="allow-scripts allow-forms allow-same-origin"
            onLoad={handleFrameLoad}
            className="h-full w-full border-0"
          />
        </div>
      );
    }
    if (isWeb && manifest?.webUrl) {
      return (
        <div className="relative min-h-0 flex-1 bg-[var(--surface-base)]">
          <webview
            key={frameKey}
            ref={webviewRef}
            src={manifest.webUrl}
            partition={`persist:study-plugin-${pluginId}`}
            allowpopups={'true' as unknown as boolean}
            className="h-full w-full border-0 bg-[var(--surface-base)]"
          />
        </div>
      );
    }
    return renderUnsupported();
  };

  const rootClassName = [
    'flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--surface-base)] text-[var(--ink-primary)]',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <PluginErrorBoundary
      pluginId={pluginId}
      pluginName={pluginName}
      onDisable={(id) => {
        void disablePlugin(id).catch(() => undefined);
      }}
      onReset={() => {
        void triggerReload();
      }}
    >
      <div className={rootClassName}>
        {/* 极简工具栏：插件名 / 版本号 / 重载 / 打开插件目录 */}
        <header
          className="flex h-10 shrink-0 items-center justify-between gap-2 border-b bg-[var(--surface-solid)] px-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-subtle)] text-[var(--ink-secondary)]">
              <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="truncate text-[12.5px] font-semibold text-[var(--ink-primary)]" title={pluginName}>
              {pluginName}
            </span>
            <span className="shrink-0 rounded-full bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
              v{version}
            </span>
            {!record.valid && (
              <span className="shrink-0 rounded-full bg-[var(--m3-danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--m3-danger)]">
                {t('配置异常', 'Invalid Config')}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => void triggerReload()}
              disabled={busy !== null}
              title={t('重新加载插件页面 / 重新扫描', 'Reload the plugin page / rescan')}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:cursor-wait disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${busy === 'reload' ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{t('重载', 'Reload')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenFolder()}
              title={t('在文件管理器中打开 data/plugins 目录', 'Open the data/plugins folder in the file manager')}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            >
              <FolderOpen className="h-3 w-3" aria-hidden="true" />
              <span>{t('打开插件目录', 'Open Plugins Folder')}</span>
            </button>
          </div>
        </header>

        {renderBody()}
      </div>
    </PluginErrorBoundary>
  );
};

export default UserPluginView;
