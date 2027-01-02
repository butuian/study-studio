/**
 * ============================================================================
 * [PART P30 · Workbench Workshop Modal]  src/components/WorkshopModal.tsx
 * ----------------------------------------------------------------------------
 * 职责：居中磨砂玻璃「工作台工坊」，以成熟软件插件市场标准呈现 2 个清爽 Tab：
 *   1. plugins（扩展与插件）：官方内置扩展卡片网格 + data/plugins/ 用户自定义插件管理；
 *   2. custom-tabs（添加侧栏小工具）：创建自由笔记清单板或常驻学习网页。
 * 兼容：WorkshopTabId 保留历史字面量类型以向后兼容，非 custom-tabs 时自动落到 'plugins'。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  Bookmark,
  Bot,
  Brain,
  Check,
  Clock,
  Code2,
  FileText,
  FolderOpen,
  Globe,
  Languages,
  Layers,
  ListChecks,
  Loader2,
  NotebookPen,
  Plus,
  Puzzle,
  Sparkles,
  Trash2,
  Tv,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  ActiveStudyContextState,
  CustomTabIconId,
  CustomTabItem,
  CustomTabKind,
  DshBridgeConfig,
  DshBridgeStatus,
  MistakeItem,
  PluginCategory,
  PluginIconId,
  StudioConfig,
  StudyPluginManifest,
  UserPluginRecord,
  VideoNote,
} from '../types/studio';
import { POPOVER_ENTER } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import { getWebToolPresets, type WebToolPreset } from '../lib/scenes';
import {
  BUILTIN_PLUGIN_MANIFESTS,
  getLocalizedPluginManifest,
  registerBuiltinPlugins,
} from '../plugins/builtinPlugins';
import { InfoHint } from './common/InfoHint';

export type WorkshopTabId = 'plugins' | 'custom-tabs' | 'dsh';
type VisibleWorkshopTabId = 'plugins' | 'custom-tabs';

export interface WorkshopModalProps {
  /** 当前 Studio 配置（含 plugins 开关、customTabs） */
  config: StudioConfig;
  /** 主进程扫描到的用户插件（data/plugins/） */
  userPlugins: UserPluginRecord[];
  /** @deprecated 兼容保留，工作台工坊不再内置渲染外部桥接状态 */
  dshStatus?: DshBridgeStatus;
  /** 兼容保留 */
  activeContext?: ActiveStudyContextState;
  dataDir?: string;
  projectDir?: string;
  /** 兼容保留 */
  notes?: VideoNote[];
  mistakes?: MistakeItem[];
  initialTab?: WorkshopTabId;
  onClose: () => void;
  /** 开关某个插件（内置或用户）；缺省直接合并写回 config.plugins.enabledPlugins */
  onSetPluginEnabled?: (pluginId: string, enabled: boolean) => Promise<void> | void;
  /** 重新扫描插件并同步注册表；缺省仅刷新本弹窗内的列表 */
  onReloadPlugins?: () => Promise<void> | void;
  /** 删除用户插件目录；缺省直接调用 window.study.deleteUserPlugin */
  onDeleteUserPlugin?: (pluginId: string) => Promise<unknown> | unknown;
  /** 添加自定义侧栏栏目 */
  onCreateTab: (tab: Omit<CustomTabItem, 'id'>) => Promise<void> | void;
  /** @deprecated 兼容保留 */
  onUpdateDshBridge?: (patch: Partial<DshBridgeConfig>) => Promise<void> | void;
  /** @deprecated 兼容保留 */
  onDshStatusChange?: (status: DshBridgeStatus) => void;
  /** @deprecated 兼容保留 */
  onInstallDshSkill?: () => Promise<{ installed: boolean; skillPath: string; mcpScriptPath: string }>;
  /** @deprecated 兼容保留 */
  onUninstallDshSkill?: () => Promise<{ removed: boolean }>;
  /** @deprecated 兼容保留 */
  onSendToDsh?: (prompt: string) => void | Promise<void>;
  /** @deprecated 兼容保留 */
  onOpenDshTerminal?: () => void;
  /** 新插件脚手架创建后的额外通知（可选） */
  onPluginScaffolded?: (record: UserPluginRecord) => void | Promise<void>;
  /** AI 伴学记忆条目数与打开管理面板回调 */
  aiMemoryCount?: number;
  onOpenAiMemory?: () => void;
}

const CATEGORY_LABELS: Record<PluginCategory, { zh: string; en: string }> = {
  'core-extension': { zh: '核心扩展', en: 'Core Extension' },
  'learning-tool': { zh: '学习工具', en: 'Learning Tool' },
  'ai-bridge': { zh: 'AI 扩展', en: 'AI Extension' },
  importer: { zh: '导入器', en: 'Importer' },
  user: { zh: '用户插件', en: 'User Plugin' },
};

/** 官方内置插件 id -> 图标（优先于 manifest.icon） */
const BUILTIN_ICON_MAP: Record<string, LucideIcon> = {
  'custom-boards': NotebookPen,
  'web-embeds': Globe,
  'ai-assistant': Bot,
  'ai-memory': Brain,
  'timestamp-notes': Clock,
};

function resolvePluginIcon(manifest: Pick<StudyPluginManifest, 'id' | 'icon'>): LucideIcon {
  const byId = BUILTIN_ICON_MAP[manifest.id];
  if (byId) return byId;
  const icon: PluginIconId | undefined = manifest.icon;
  switch (icon) {
    case 'bookmark':
      return Bookmark;
    case 'languages':
      return Languages;
    case 'code':
      return Code2;
    case 'notebook':
      return NotebookPen;
    case 'globe':
      return Globe;
    case 'sparkles':
      return Sparkles;
    case 'checklist':
      return ListChecks;
    case 'layers':
      return Layers;
    case 'bot':
      return Bot;
    case 'brain':
      return Brain;
    case 'clock':
      return Clock;
    case 'video':
      return Tv;
    case 'file-text':
      return FileText;
    case 'puzzle':
    default:
      return Puzzle;
  }
}

function normalizeTab(tab?: WorkshopTabId): VisibleWorkshopTabId {
  return tab === 'custom-tabs' ? 'custom-tabs' : 'plugins';
}

/** 与 pluginRegistry.resolveEnabled 保持同一优先级：显式开关 > defaultEnabled > 内置默认开启 */
function isPluginEnabled(
  manifest: StudyPluginManifest,
  enabledMap: Record<string, boolean>,
): boolean {
  const explicit = enabledMap[manifest.id];
  if (typeof explicit === 'boolean') return explicit;
  if (typeof manifest.defaultEnabled === 'boolean') return manifest.defaultEnabled;
  return manifest.builtin === true;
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

/** 英文模式下若底层异常仍为中文，则回退为可读英文提示 */
function localizedErrorText(error: unknown, isEn: boolean, fallbackEn: string): string {
  const raw = errorText(error);
  if (isEn && CJK_PATTERN.test(raw)) return fallbackEn;
  return raw;
}

/** 极简高定单色开关（role=switch） */
const Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className="pressable relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40"
    style={{
      backgroundColor: checked ? 'var(--cta-bg)' : 'var(--border-strong)',
      boxShadow: checked
        ? 'inset 0 0 0 1px color-mix(in srgb, var(--cta-bg) 80%, transparent)'
        : 'inset 0 1px 2px rgba(0, 0, 0, 0.08)',
    }}
  >
    <span
      className="pointer-events-none block h-[16px] w-[16px] rounded-full transition-transform duration-200"
      style={{
        backgroundColor: checked ? 'var(--cta-fg)' : 'var(--surface-solid)',
        transform: checked ? 'translateX(19px)' : 'translateX(3px)',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.24)',
      }}
    />
  </button>
);

const CARD_RING = 'inset 0 0 0 1px var(--border-subtle)';

/* ==========================================================================
 * 用户插件行（有效 / 异常状态、启停开关、二次确认删除）
 * ========================================================================== */
const UserPluginRow: React.FC<{
  record: UserPluginRecord;
  enabled: boolean;
  busy: boolean;
  onToggle: (next: boolean) => void;
  onDelete: () => Promise<void> | void;
}> = ({ record, enabled, busy, onToggle, onDelete }) => {
  const { isEn, t } = useI18n();
  const [armed, setArmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { manifest, valid, dirPath, error } = record;
  const Icon = resolvePluginIcon(manifest);
  const rawError = error?.trim() ?? '';
  const displayError = rawError && !(isEn && CJK_PATTERN.test(rawError)) ? rawError : '';

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3600);
    return () => window.clearTimeout(timer);
  }, [armed]);

  const handleDeleteClick = async () => {
    if (deleting) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="card-hover flex items-start gap-3 rounded-[14px] p-3.5"
      style={{
        backgroundColor: 'var(--surface-solid)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-subtle)]"
        style={{
          color: valid ? 'var(--ink-primary)' : 'var(--m3-danger)',
          boxShadow: CARD_RING,
        }}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
            {manifest.name || manifest.id}
          </span>
          <span className="font-mono text-[10px] text-[var(--ink-muted)]">
            v{manifest.version || '0.0.0'} · {manifest.id}
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: valid ? 'var(--surface-subtle)' : 'var(--m3-danger-soft)',
              color: valid ? 'var(--ink-secondary)' : 'var(--m3-danger)',
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: valid ? 'var(--tone-sage)' : 'var(--m3-danger)' }}
              aria-hidden="true"
            />
            {valid ? t('有效', 'Valid') : t('配置异常', 'Invalid Config')}
          </span>
        </div>

        <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {manifest.description?.trim() || t('用户自定义插件', 'User-defined plugin')}
        </p>

        {!valid && (
          <p
            className="selectable mt-1.5 rounded-[8px] px-2 py-1.5 font-mono text-[10.5px] leading-relaxed break-words text-[var(--m3-danger)]"
            style={{ backgroundColor: 'var(--m3-danger-soft)' }}
          >
            {displayError ||
              t(
                '插件清单校验失败：请检查 manifest.json 与入口文件。',
                'Plugin manifest validation failed. Check manifest.json and the entry file.',
              )}
          </p>
        )}

        <p
          className="selectable mt-1 truncate font-mono text-[10px] text-[var(--ink-muted)]"
          title={dirPath}
        >
          {dirPath}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Switch
          checked={enabled}
          onChange={onToggle}
          disabled={busy || deleting}
          label={t(`启用 ${manifest.name || manifest.id}`, `Enable ${manifest.name || manifest.id}`)}
        />
        <button
          type="button"
          onClick={() => void handleDeleteClick()}
          disabled={busy || deleting}
          title={
            armed
              ? t('再次点击确认删除该插件目录', 'Click again to delete this plugin folder')
              : t('删除插件目录（需二次确认）', 'Delete plugin folder (requires confirmation)')
          }
          className="pressable inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px] font-medium transition-colors disabled:cursor-wait disabled:opacity-50"
          style={
            armed
              ? { backgroundColor: 'var(--m3-danger-soft)', color: 'var(--m3-danger)' }
              : { color: 'var(--ink-muted)' }
          }
        >
          {deleting ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : (
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          )}
          <span>
            {deleting
              ? t('删除中', 'Deleting')
              : armed
                ? t('确认删除？', 'Confirm delete?')
                : t('删除', 'Delete')}
          </span>
        </button>
      </div>
    </div>
  );
};

export const WorkshopModal: React.FC<WorkshopModalProps> = ({
  config,
  userPlugins,
  initialTab,
  onClose,
  onSetPluginEnabled,
  onReloadPlugins,
  onDeleteUserPlugin,
  onCreateTab,
  onPluginScaffolded,
  aiMemoryCount,
  onOpenAiMemory,
}) => {
  const { isEn, lang, t } = useI18n();
  const webShortcuts = getWebToolPresets(lang);
  const [tab, setTab] = useState<VisibleWorkshopTabId>(() => normalizeTab(initialTab));
  useEffect(() => {
    setTab(normalizeTab(initialTab));
  }, [initialTab]);

  /* ---------- 与宿主 props 同步的本地状态 ---------- */
  const [livePlugins, setLivePlugins] = useState<UserPluginRecord[]>(userPlugins);
  useEffect(() => {
    setLivePlugins(userPlugins);
  }, [userPlugins]);

  const [enabledMap, setEnabledMap] = useState<Record<string, boolean>>({
    ...config.plugins.enabledPlugins,
  });
  useEffect(() => {
    setEnabledMap({ ...config.plugins.enabledPlugins });
  }, [config.plugins.enabledPlugins]);

  /* ---------- 回调引用（保持依赖稳定） ---------- */
  const onReloadPluginsRef = useRef(onReloadPlugins);
  useEffect(() => {
    onReloadPluginsRef.current = onReloadPlugins;
  }, [onReloadPlugins]);

  /* ---------- 注册官方内置插件（幂等兜底） ---------- */
  useEffect(() => {
    registerBuiltinPlugins();
  }, []);

  /* ---------- 重新扫描用户插件 ---------- */
  const reloadPlugins = useCallback(async (): Promise<void> => {
    try {
      if (onReloadPluginsRef.current) await onReloadPluginsRef.current();
    } catch (error) {
      console.warn('[WorkshopModal] 宿主刷新插件失败：', error);
    }
    try {
      const list = await window.study.listUserPlugins();
      setLivePlugins(list);
    } catch (error) {
      console.warn('[WorkshopModal] 读取用户插件列表失败：', error);
    }
  }, []);

  useEffect(() => {
    void reloadPlugins();
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = window.study.onPluginsChanged((records) => setLivePlugins(records));
    } catch {
      unsubscribe = undefined;
    }
    return () => {
      try {
        unsubscribe?.();
      } catch {
        // ignore
      }
    };
  }, [reloadPlugins]);

  /* ---------- 设置插件开关（持久化） ---------- */
  const persistPluginEnabled = useCallback(
    async (pluginId: string, enabled: boolean): Promise<void> => {
      if (onSetPluginEnabled) {
        await onSetPluginEnabled(pluginId, enabled);
        return;
      }
      const boot = await window.study.bootstrap();
      const nextMap = { ...boot.config.plugins.enabledPlugins, [pluginId]: enabled };
      await window.study.updateConfig({ plugins: { enabledPlugins: nextMap } }, false);
    },
    [onSetPluginEnabled],
  );

  /** 插件卡片开关 */
  const handleSetPluginEnabled = async (pluginId: string, enabled: boolean): Promise<void> => {
    const previousMap = enabledMap;
    setEnabledMap((prev) => ({ ...prev, [pluginId]: enabled }));
    try {
      await persistPluginEnabled(pluginId, enabled);
    } catch (error) {
      setEnabledMap(previousMap);
      toast.error(
        t(
          `切换插件状态失败：${errorText(error)}`,
          `Failed to toggle plugin: ${localizedErrorText(error, isEn, 'Unknown error')}`,
        ),
      );
    }
  };

  /* ---------- 新建空白 HTML 插件 ---------- */
  const [creatingBlank, setCreatingBlank] = useState(false);
  const handleCreateBlankPlugin = async (): Promise<void> => {
    if (creatingBlank) return;
    setCreatingBlank(true);
    try {
      const id = `my-widget-${Date.now().toString(36).slice(-5)}`;
      const record = await window.study.scaffoldUserPlugin({
        id,
        name: t('我的 HTML 小工具', 'My HTML Widget'),
        description: t(
          '空白 HTML 插件脚手架：编辑 index.html，保存即热加载',
          'Blank HTML plugin scaffold: edit index.html and save to hot-reload',
        ),
        entryType: 'html-widget',
      });
      const pluginId = record.manifest.id;
      try {
        setEnabledMap((prev) => ({ ...prev, [pluginId]: true }));
        await persistPluginEnabled(pluginId, true);
      } catch (error) {
        console.warn('[WorkshopModal] 自动启用空白插件失败：', error);
      }
      await reloadPlugins();
      try {
        await onPluginScaffolded?.(record);
      } catch (error) {
        console.warn('[WorkshopModal] 通知宿主空白插件失败：', error);
      }
      toast.success(
        t(
          `已创建空白插件 ${pluginId}，编辑 index.html 保存即热加载`,
          `Created blank plugin ${pluginId}. Edit index.html and save to hot-reload.`,
        ),
      );
    } catch (error) {
      toast.error(
        t(
          `创建空白插件失败：${errorText(error)}`,
          `Failed to create blank plugin: ${localizedErrorText(error, isEn, 'Unknown error')}`,
        ),
      );
    } finally {
      setCreatingBlank(false);
    }
  };

  /* ---------- 删除用户插件 ---------- */
  const handleDeleteUserPlugin = async (pluginId: string): Promise<void> => {
    try {
      if (onDeleteUserPlugin) await onDeleteUserPlugin(pluginId);
      else await window.study.deleteUserPlugin(pluginId);
      setLivePlugins((prev) => prev.filter((item) => item.manifest.id !== pluginId));
      await reloadPlugins();
      toast.success(t('已删除自定义插件', 'Custom plugin deleted'));
    } catch (error) {
      toast.error(
        t(
          `删除插件失败：${errorText(error)}`,
          `Failed to delete plugin: ${localizedErrorText(error, isEn, 'Unknown error')}`,
        ),
      );
    }
  };

  const handleOpenPluginsFolder = async (): Promise<void> => {
    try {
      await window.study.openPluginsFolder();
    } catch (error) {
      toast.error(
        t(
          `无法打开插件目录：${errorText(error)}`,
          `Could not open the plugins folder: ${localizedErrorText(error, isEn, 'Unknown error')}`,
        ),
      );
    }
  };

  /* ---------- 自定义侧栏栏目表单 ---------- */
  const [kind, setKind] = useState<CustomTabKind>('board');
  const [tabTitle, setTabTitle] = useState('');
  const [tabUrl, setTabUrl] = useState('');
  const [tabDescription, setTabDescription] = useState('');
  const [tabIcon, setTabIcon] = useState<CustomTabIconId>('notebook');
  const [creatingTab, setCreatingTab] = useState(false);

  const selectKind = (next: CustomTabKind) => {
    setKind(next);
    setTabIcon(next === 'web' ? 'globe' : 'notebook');
  };

  const applyShortcut = (shortcut: WebToolPreset) => {
    setKind('web');
    setTabTitle(shortcut.title);
    setTabUrl(shortcut.url);
    setTabIcon(shortcut.icon);
    setTabDescription(shortcut.desc);
  };

  const handleCreateTabSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingTab) return;
    const title = tabTitle.trim();
    if (!title) {
      toast.error(t('先给这个栏目起个名字', 'Give this tab a name first'));
      return;
    }
    let cleanUrl: string | undefined;
    if (kind === 'web') {
      const raw = tabUrl.trim();
      if (!raw) {
        toast.error(
          t(
            '请填写要常驻的网页地址，或点一个常用网页快捷填入',
            'Enter the web address to pin, or pick a shortcut above',
          ),
        );
        return;
      }
      cleanUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      try {
        const parsed = new URL(cleanUrl);
        if (!parsed.hostname) throw new Error('empty hostname');
      } catch {
        toast.error(t('网页地址格式不正确，请检查后重试', 'Invalid web address. Please check it and try again.'));
        return;
      }
    }
    setCreatingTab(true);
    try {
      await onCreateTab({
        title,
        kind,
        icon: kind === 'web' ? tabIcon : 'notebook',
        url: cleanUrl,
        description: tabDescription.trim() || undefined,
      });
      toast.success(t(`已将「${title}」添加到侧边栏`, `Added “${title}” to the sidebar`));
      setTabTitle('');
      setTabDescription('');
      if (kind === 'web') {
        setTabUrl('');
        setTabIcon('globe');
      }
    } catch (error) {
      toast.error(
        t(
          `添加栏目失败：${errorText(error)}`,
          `Failed to add tab: ${localizedErrorText(error, isEn, 'Unknown error')}`,
        ),
      );
    } finally {
      setCreatingTab(false);
    }
  };

  /* ---------- Esc 关闭 ---------- */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const visibleBuiltinPlugins = BUILTIN_PLUGIN_MANIFESTS.filter(
    (manifest) => manifest.id !== 'dsh-bridge',
  );

  const tabs: Array<{ id: VisibleWorkshopTabId; label: string; icon: LucideIcon }> = [
    { id: 'plugins', label: t('扩展与插件', 'Extensions & Plugins'), icon: Puzzle },
    { id: 'custom-tabs', label: t('添加侧栏小工具', 'Add Sidebar Tool'), icon: Plus },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center p-4 sm:p-5"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--surface-base) 58%, transparent)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={t('工作台工坊', 'Workbench Workshop')}
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="surface-float flex h-[min(680px,calc(100vh-32px))] w-full max-w-[920px] flex-col overflow-hidden rounded-[22px]"
      >
        {/* ===== 头部 ===== */}
        <header className="flex shrink-0 items-start justify-between gap-4 px-5 pt-5 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]"
                style={{ boxShadow: CARD_RING }}
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                {t('工作台工坊', 'Workbench Workshop')}
              </h2>
              <InfoHint
                title={t('模块化插件工坊说明', 'About Workbench Workshop')}
                text={t(
                  '内置扩展一键开关，关闭后立即隐藏界面并停止后台占用；自定义插件直接放在 data/plugins/，保存即热加载，无需重新编译。',
                  'Toggle built-in extensions with zero overhead when off. Custom HTML widgets in data/plugins/ hot-reload on save.',
                )}
                tips={[
                  t('开启「AI 伴学记忆」可在卡片上直接点「管理记忆」编辑长期画像与偏好', 'Use "Manage Memory" on the AI Study Memory card to curate profile & weak points'),
                  t('侧边栏所有栏目与插件都支持直接按住上下拖拽排序', 'Drag items in the left sidebar vertically to reorder anytime'),
                ]}
              />
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
              {t(
                '按需启停扩展插件，或将笔记板与常用学习网页固定到侧边栏。所有更改即时生效。',
                'Toggle extensions as needed, or pin note boards and study web tools to the sidebar. All changes take effect immediately.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭工坊', 'Close workshop')}
            title={t('关闭工坊 (Esc)', 'Close workshop (Esc)')}
            className="pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* ===== 顶部导航（仅 2 个清爽 Tab · 黑色微影下划线） ===== */}
        <div
          className="mt-3 flex shrink-0 items-center gap-5 border-b px-5 sm:px-6"
          style={{ borderColor: 'var(--border-subtle)' }}
          role="tablist"
          aria-label={t('工坊分类', 'Workshop sections')}
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className="pressable relative inline-flex h-10 cursor-pointer items-center gap-1.5 text-[12.5px] transition-colors"
                style={{
                  color: active ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
                {active && (
                  <motion.span
                    layoutId="workshop-tab-indicator"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    className="tab-indicator absolute right-0 bottom-0 left-0 h-[2px] rounded-full"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* ===== 主体 ===== */}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {/* ==================== TAB 1 · 扩展与插件 ==================== */}
          {tab === 'plugins' && (
            <div className="flex flex-col gap-6">
              {/* 官方内置插件 */}
              <section aria-label={t('官方扩展与插件', 'Official extensions and plugins')}>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                    {t('内置扩展', 'Built-in Extensions')}
                  </h3>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {t(`${visibleBuiltinPlugins.length} 项 · 即开即用`, `${visibleBuiltinPlugins.length} items · Ready to use`)}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {visibleBuiltinPlugins.map((manifest) => {
                    const localizedManifest = getLocalizedPluginManifest(manifest, lang);
                    const Icon = resolvePluginIcon(manifest);
                    const checked = isPluginEnabled(manifest, enabledMap);

                    return (
                      <div
                        key={manifest.id}
                        className="card-hover flex flex-col justify-between rounded-[15px] p-4"
                        style={{
                          backgroundColor: 'var(--surface-solid)',
                          boxShadow: checked
                            ? '0 0 0 1px var(--border-strong), var(--shadow-card)'
                            : 'var(--shadow-card)',
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]"
                            style={{ boxShadow: CARD_RING }}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                              <h4 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                                {localizedManifest.name}
                              </h4>
                              <span
                                className="rounded-full bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]"
                                style={{ boxShadow: CARD_RING }}
                              >
                                {CATEGORY_LABELS[manifest.category]
                                  ? t(CATEGORY_LABELS[manifest.category].zh, CATEGORY_LABELS[manifest.category].en)
                                  : manifest.category}
                              </span>
                            </div>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                              {localizedManifest.description}
                            </p>
                          </div>

                          <div className="shrink-0 pt-0.5">
                            <Switch
                              checked={checked}
                              onChange={(next) => void handleSetPluginEnabled(manifest.id, next)}
                              label={t(`启用 ${localizedManifest.name}`, `Enable ${localizedManifest.name}`)}
                            />
                          </div>
                        </div>
                        {manifest.id === 'ai-memory' && checked && onOpenAiMemory && (
                          <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
                            <span className="text-[11px] text-[var(--ink-muted)]">
                              {t(`已记录 ${aiMemoryCount ?? 0} 条伴学记忆`, `${aiMemoryCount ?? 0} memories saved`)}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenAiMemory();
                              }}
                              className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 text-[11px] font-medium text-[var(--accent-primary)] hover:opacity-85"
                            >
                              <Brain className="h-3 w-3" />
                              <span>{t('管理记忆', 'Manage Memory')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 我的自定义插件 */}
              <section aria-label={t('我的自定义插件', 'My Custom Plugins')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex flex-wrap items-baseline gap-x-2 text-[13px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                      <span>{t('我的自定义插件', 'My Custom Plugins')}</span>
                      <span className="font-mono text-[10.5px] font-normal text-[var(--ink-muted)]">
                        data/plugins/
                      </span>
                      {livePlugins.length > 0 && (
                        <span className="text-[10.5px] font-normal text-[var(--ink-muted)]">
                          {t(`${livePlugins.length} 个`, `${livePlugins.length} plugins`)}
                        </span>
                      )}
                    </h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {t(
                        '每个子目录放 manifest.json 与 index.html，保存即热加载。',
                        'Each subfolder holds manifest.json and index.html; save to hot-reload.',
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCreateBlankPlugin()}
                      disabled={creatingBlank}
                      className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] disabled:cursor-wait disabled:opacity-50"
                    >
                      {creatingBlank ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{t('新建空白 HTML 插件', 'New Blank HTML Plugin')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenPluginsFolder()}
                      className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] hover:text-[var(--ink-primary)]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('打开插件目录', 'Open Plugins Folder')}</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-col gap-2">
                  {livePlugins.length === 0 ? (
                    <div
                      className="flex flex-col items-center gap-2 rounded-[14px] border border-dashed px-4 py-6 text-center"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--surface-subtle)] text-[var(--ink-muted)]">
                        <Puzzle className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <p className="text-[12px] font-medium text-[var(--ink-secondary)]">
                        {t('还没有自定义插件', 'No custom plugins yet')}
                      </p>
                      <p className="max-w-[440px] text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {t(
                          '点右上角「新建空白 HTML 插件」获取模板，或在 data/plugins/ 下放入 manifest.json 与 index.html，保存即热加载。',
                          'Click "New Blank HTML Plugin" above for a template, or drop manifest.json and index.html into data/plugins/ — changes hot-reload on save.',
                        )}
                      </p>
                    </div>
                  ) : (
                    livePlugins.map((record) => (
                      <UserPluginRow
                        key={record.manifest.id}
                        record={record}
                        enabled={isPluginEnabled(record.manifest, enabledMap)}
                        busy={creatingBlank}
                        onToggle={(next) => void handleSetPluginEnabled(record.manifest.id, next)}
                        onDelete={() => handleDeleteUserPlugin(record.manifest.id)}
                      />
                    ))
                  )}
                </div>
              </section>
            </div>
          )}

          {/* ==================== TAB 2 · 添加侧栏小工具 ==================== */}
          {tab === 'custom-tabs' && (
            <form
              onSubmit={(event) => void handleCreateTabSubmit(event)}
              className="mx-auto flex w-full max-w-[580px] flex-col gap-4"
              aria-label={t('添加自定义侧栏栏目', 'Add a custom sidebar tab')}
            >
              <div>
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                  {t('添加一个侧栏小工具', 'Add a Sidebar Tool')}
                </h3>
                <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                  {t(
                    '随手记的笔记清单板，或后台常驻的学习网页。添加后立即出现在左侧栏。',
                    'A quick-capture note board or a keep-alive study web page. It appears in the left sidebar right away.',
                  )}
                </p>
              </div>

              {/* 类型选择 */}
              <div
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                role="group"
                aria-label={t('栏目类型', 'Tab type')}
              >
                <button
                  type="button"
                  aria-pressed={kind === 'board'}
                  onClick={() => selectKind('board')}
                  className="pressable flex cursor-pointer items-start gap-3 rounded-[15px] p-3.5 text-left transition-colors"
                  style={{
                    backgroundColor: kind === 'board' ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                    boxShadow:
                      kind === 'board'
                        ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                        : CARD_RING,
                  }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]"
                    style={{ boxShadow: CARD_RING }}
                  >
                    <NotebookPen className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t('自由笔记清单板', 'Free-form Note Board')}
                      {kind === 'board' && (
                        <Check className="h-3.5 w-3.5 text-[var(--ink-primary)]" aria-hidden="true" />
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {t(
                        '单词卡片、口语打卡、踩坑笔记、论文灵感，随手记随手勾',
                        'Vocab cards, speaking streaks, pitfalls, paper ideas — jot down and check off anytime',
                      )}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={kind === 'web'}
                  onClick={() => selectKind('web')}
                  className="pressable flex cursor-pointer items-start gap-3 rounded-[15px] p-3.5 text-left transition-colors"
                  style={{
                    backgroundColor: kind === 'web' ? 'var(--surface-solid)' : 'var(--surface-subtle)',
                    boxShadow:
                      kind === 'web'
                        ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                        : CARD_RING,
                  }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--surface-subtle)] text-[var(--ink-primary)]"
                    style={{ boxShadow: CARD_RING }}
                  >
                    <Globe className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {t('常驻学习网页', 'Pinned Study Web Page')}
                      {kind === 'web' && (
                        <Check className="h-3.5 w-3.5 text-[var(--ink-primary)]" aria-hidden="true" />
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {t(
                        '词典、翻译、AnkiWeb、GitHub，切换页面时后台常驻不重载',
                        'Dictionaries, translation, AnkiWeb, GitHub — stays alive in the background when you switch tabs',
                      )}
                    </span>
                  </span>
                </button>
              </div>

              {/* 4 个常用学习网页快捷填充 */}
              {kind === 'web' && (
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                    {t('常用学习网页 · 点一下自动填好', 'Popular study sites · click to autofill')}
                  </span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {webShortcuts.map((shortcut) => {
                      const Icon = resolvePluginIcon({ id: shortcut.title, icon: shortcut.icon });
                      const selected = tabTitle === shortcut.title && tabUrl === shortcut.url;
                      return (
                        <button
                          key={shortcut.title}
                          type="button"
                          onClick={() => applyShortcut(shortcut)}
                          title={shortcut.desc}
                          className="pressable flex cursor-pointer flex-col items-start gap-1.5 rounded-[12px] p-2.5 text-left transition-colors"
                          style={{
                            backgroundColor: selected
                              ? 'var(--surface-solid)'
                              : 'var(--surface-subtle)',
                            boxShadow: selected
                              ? '0 0 0 1.5px var(--ink-primary), var(--shadow-card)'
                              : CARD_RING,
                          }}
                        >
                          <span
                            className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[var(--surface-solid)] text-[var(--ink-primary)]"
                            style={{ boxShadow: CARD_RING }}
                          >
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="text-[11.5px] font-medium text-[var(--ink-primary)]">
                            {shortcut.title}
                          </span>
                          <span className="line-clamp-1 text-[10px] text-[var(--ink-muted)]">
                            {shortcut.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 极简字段 */}
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] font-medium text-[var(--ink-secondary)]">
                    {t('栏目名称', 'Tab Name')}
                  </span>
                  <input
                    type="text"
                    value={tabTitle}
                    onChange={(event) => setTabTitle(event.target.value)}
                    placeholder={
                      kind === 'web'
                        ? t('例如：剑桥词典', 'e.g. Cambridge Dictionary')
                        : t('例如：词句速记板 / 项目看板', 'e.g. Phrase Notes / Project Board')
                    }
                    className="soft-pill-inset h-10 rounded-[11px] px-3 text-xs text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] focus:shadow-[inset_0_0_0_1.5px_var(--ink-primary)]"
                  />
                </label>

                {kind === 'web' ? (
                  <label className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-medium text-[var(--ink-secondary)]">
                      {t('网页地址（URL）', 'Web Address (URL)')}
                    </span>
                    <input
                      type="text"
                      value={tabUrl}
                      onChange={(event) => setTabUrl(event.target.value)}
                      placeholder={webShortcuts[0]?.url || 'https://dictionary.cambridge.org/'}
                      spellCheck={false}
                      autoComplete="off"
                      className="soft-pill-inset h-10 rounded-[11px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] focus:shadow-[inset_0_0_0_1.5px_var(--ink-primary)]"
                    />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-medium text-[var(--ink-secondary)]">
                      {t('简介（可选）', 'Description (optional)')}
                    </span>
                    <input
                      type="text"
                      value={tabDescription}
                      onChange={(event) => setTabDescription(event.target.value)}
                      placeholder={t(
                        '例如：记录高频英语地道表达与例句',
                        'e.g. Collect high-frequency expressions and example sentences',
                      )}
                      className="soft-pill-inset h-10 rounded-[11px] px-3 text-xs text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] focus:shadow-[inset_0_0_0_1.5px_var(--ink-primary)]"
                    />
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[10.5px] leading-relaxed text-[var(--ink-muted)]">
                  {kind === 'web'
                    ? t(
                        '添加后会常驻左侧栏（Keep-Alive），切去看资料再切回来也不会刷新中断。',
                        'Once added, it stays pinned in the left sidebar (Keep-Alive) and will not reload when you switch away and back.',
                      )
                    : t(
                        '添加后可直接在左侧栏的笔记板里新建卡片、勾选完成，数据只保存在本机。',
                        'Once added, create cards and check them off right from the sidebar board. All data stays on this device.',
                      )}
                </span>
                <button
                  type="submit"
                  disabled={creatingTab || !tabTitle.trim()}
                  className="cta-pill pressable inline-flex h-9.5 shrink-0 cursor-pointer items-center gap-1.5 px-5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {creatingTab ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {creatingTab ? t('正在添加…', 'Adding…') : t('添加到侧边栏', 'Add to Sidebar')}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default WorkshopModal;
