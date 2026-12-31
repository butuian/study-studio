/**
 * ============================================================================
 * [PART P28 · Minimal DSH Link Panel]  src/plugins/dsh-bridge/DshBridgePanel.tsx
 * ----------------------------------------------------------------------------
 * 职责：DeepSeek Harness (DSH) 专属联动的极简操作面板，嵌在「工作台工坊 → DSH 专属联动」：
 *   1. 主开关卡：一个大号 Toggle 打开即用；自动读取 DSH 侧栏插件写入的握手文件，
 *      零配置连接本机 DSH；关闭则完全静默、不占端口；
 *   2. 双端配套插件卡：一眼看清 Study Studio 侧与 DSH 侧栏插件
 *      （@local/dsh-study-studio）是否就绪；未安装时可复制极简安装标识 + 安装/更新内置 Skill；
 *   3. 快捷动作区：打开 DSH 专属 AI 终端，或一键预填「改计划 / 写插件 / 导文件」指令。
 * 砍掉了旧版所有运维项：连接模式、手动 URL、端口、Bearer Token、MCP JSON、
 * 技术状态卡片全部移除，用户只需认识一个开关。
 * 约束：本组件为受控面板，不直接持久化配置（由 WorkshopModal / 宿主通过回调完成）。
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Check,
  Copy,
  FileUp,
  Loader2,
  Puzzle,
  RefreshCw,
  Sparkles,
  Terminal,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  ActiveStudyContextState,
  DshBridgeConfig,
  DshBridgeStatus,
  UserPluginRecord,
} from '../../types/plugin';
import type { MistakeItem, VideoNote } from '../../types/studio';
import {
  buildDshCreatePluginPrompt,
  describeActiveContext,
  joinFsPath,
} from './dshPromptBuilder';

export interface DshBridgePanelProps {
  /** 当前 DSH Bridge 配置（受控） */
  bridge: DshBridgeConfig;
  /** 主进程返回的实时探测状态（受控） */
  status: DshBridgeStatus;
  /** 当前学习上下文（用于生成快捷指令） */
  activeContext: ActiveStudyContextState;
  projectDir: string;
  dataDir: string;
  /** 今日时间戳笔记（兼容保留，极简面板不再直接使用） */
  notes?: VideoNote[];
  /** 错题 / 难点（兼容保留，极简面板不再直接使用） */
  mistakes?: MistakeItem[];
  /** 保存 DSH Bridge 配置补丁（宿主负责持久化，失败时抛错回滚） */
  onPatchBridge: (patch: Partial<DshBridgeConfig>) => Promise<void> | void;
  /** 重新探测本机 DSH（握手文件 / 侧栏插件 / 在线状态） */
  onRefreshStatus: () => Promise<DshBridgeStatus | null>;
  /** 安装 / 更新内置 Skill（返回安装结果） */
  onInstallSkill: () => Promise<{ installed: boolean; skillPath: string; mcpScriptPath: string }>;
  /** 卸载内置 Skill */
  onUninstallSkill: () => Promise<{ removed: boolean }>;
  /**
   * 把指令直接注入 DSH 专属终端并打开抽屉（宿主接线）。
   * 未提供时退回剪贴板复制。
   */
  onSendToDsh?: (prompt: string) => Promise<boolean | void> | boolean | void;
  /**
   * 一键关闭工坊 → 展开右侧 AI 抽屉 → 直达 DSH 专属终端（宿主接线）。
   * 未提供时退回 onSendToDsh('')。
   */
  onOpenDshTerminal?: () => void | Promise<void>;
  /** 兼容保留：极简面板不再本地创建脚手架（由 DSH 直接写入 data/plugins/<id>/） */
  onPluginScaffolded?: (record: UserPluginRecord) => Promise<void> | void;
  className?: string;
}

type BusyKind = 'master' | 'refresh' | 'install' | 'uninstall' | 'prompt' | null;

type PromptOutcome = 'sent' | 'copied' | 'failed';

/** 3 个一键灵感芯片 */
const INSPIRATION_IDEAS = ['金融公式速查计算器', '每日英语听写抽查板', '专注番茄热力图'] as const;

const CARD_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--surface-solid)',
  boxShadow: 'inset 0 0 0 1px var(--border-subtle), var(--shadow-card)',
};

const SOFT_CARD_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--surface-subtle)',
  boxShadow: 'inset 0 0 0 1px var(--border-subtle)',
};

const STATUS_PILL_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--surface-subtle)',
  boxShadow: 'inset 0 0 0 1px var(--border-subtle)',
};

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/** 极简开关（role=switch）：选中用 --accent-primary，关闭用 --border-strong */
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
    className="pressable relative inline-flex h-[24px] w-[42px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40"
    style={{ backgroundColor: checked ? 'var(--accent-primary)' : 'var(--border-strong)' }}
  >
    <span
      className="pointer-events-none block h-[18px] w-[18px] rounded-full transition-transform duration-200"
      style={{
        backgroundColor: 'var(--surface-solid)',
        transform: checked ? 'translateX(21px)' : 'translateX(3px)',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.28)',
      }}
    />
  </button>
);

/** 绿色 / 灰色小圆点 */
const Dot: React.FC<{ tone: 'ok' | 'idle' }> = ({ tone }) => (
  <span
    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
    style={{ backgroundColor: tone === 'ok' ? 'var(--tone-sage)' : 'var(--ink-muted)' }}
    aria-hidden="true"
  />
);

/** 「改计划 / 顺延排期」快捷指令 */
function buildPlanPrompt(params: {
  activeContext: ActiveStudyContextState;
  dataDir: string;
  projectDir: string;
}): string {
  return [
    '# 任务：帮我调整 Study Studio 的学习计划 / 顺延排期',
    '',
    '你是运行在我本机的 DeepSeek Harness。请直接动手修改，不要只给方案；如果信息不够，只问我一个最关键的问题。',
    '',
    '## 我此刻的学习状态',
    `- ${describeActiveContext(params.activeContext)}`,
    '',
    '## 可直接读写的文件',
    `- Study Studio 数据目录：${params.dataDir}`,
    `- 排期：${joinFsPath(params.dataDir, 'schedule.json')}`,
    `- 配置：${joinFsPath(params.dataDir, 'config.json')}`,
    `- 进度：${joinFsPath(params.dataDir, 'progress.json')}`,
    `- 项目目录：${params.projectDir || '.'}`,
    '- 修改 schedule.json 时保持原有结构（days[].date / weekday / phase / title / isBufferDay / blocks[]），block.type 只能是 lecture | exercise | drill | review，estimatedMin 为正整数分钟；改完 Study Studio 会自动热刷新。',
    '- 如果只想给我一份新计划，也可以输出 ```study-plan-json 代码块。',
    '',
    '## 请怎么做',
    '- 以我在这条消息最后补充的一句话为准（例如：把周三整体顺延两天、今晚太累帮我减量、把刷题换成英语听力）。',
    '- 完成后用 2~3 句话告诉我：改了哪几天、顺延或替换了什么、有没有需要我确认的地方。',
    '',
    '## 我的补充：',
  ].join('\n');
}

/** 「导入课程 / 文件」快捷指令 */
function buildImportPrompt(params: {
  activeContext: ActiveStudyContextState;
  dataDir: string;
  projectDir: string;
}): string {
  return [
    '# 任务：帮我把课程 / 文件导入 Study Studio',
    '',
    '你是运行在我本机的 DeepSeek Harness。请直接帮我完成导入，不要只给操作建议。',
    '',
    '## 我此刻的学习状态',
    `- ${describeActiveContext(params.activeContext)}`,
    '',
    '## 可用的本地导入能力',
    `- Study Studio 本地 Bridge（仅本机回环；端口与临时令牌在 ${joinFsPath(params.dataDir, 'dsh-bridge-runtime.json')}，勿外传）：`,
    '  - GET /api/overview：读取当前学习上下文、今日任务、排期摘要与已装用户插件。',
    '  - POST /api/import：{ "kind": "bilibili", "url": "https://www.bilibili.com/video/BV..." } 会直接打开统一导入弹窗并自动解析链接；{ "kind": "files", "paths": ["<本地文件或文件夹的绝对路径>"] } 会直接导入视频 / PDF / 学习计划文件并刷新界面。',
    '  - 所有 /api/* 都需要请求头 Authorization: Bearer <令牌>。',
    `- 也可以直接读写数据目录 ${params.dataDir} 下的文件（catalog.json / schedule.json / progress.json 等）。`,
    '',
    '## 请怎么做',
    '- 以我在这条消息最后补充的一句话为准（B 站课程链接、本地视频 / PDF / 计划文件路径或资料文件夹）。',
    '- 导入完成后用 2~3 句话告诉我：导入了什么、放在哪里、怎么开始学。',
    '',
    '## 我的补充：',
  ].join('\n');
}

export const DshBridgePanel: React.FC<DshBridgePanelProps> = ({
  bridge,
  status,
  activeContext,
  projectDir,
  dataDir,
  onPatchBridge,
  onRefreshStatus,
  onInstallSkill,
  onUninstallSkill,
  onSendToDsh,
  onOpenDshTerminal,
  className,
}) => {
  const [busy, setBusy] = useState<BusyKind>(null);
  const busyRef = useRef<BusyKind>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [idea, setIdea] = useState('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const begin = (kind: Exclude<BusyKind, null>): boolean => {
    if (busyRef.current) return false;
    busyRef.current = kind;
    setBusy(kind);
    return true;
  };

  const end = (): void => {
    busyRef.current = null;
    setBusy(null);
  };

  const copyText = useCallback(async (text: string): Promise<boolean> => {
    try {
      if (typeof window !== 'undefined' && window.study?.setClipboardText) {
        await window.study.setClipboardText(text);
        return true;
      }
    } catch {
      // 继续尝试浏览器剪贴板
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }, []);

  const applyPatch = async (
    kind: Exclude<BusyKind, null>,
    patch: Partial<DshBridgeConfig>,
  ): Promise<boolean> => {
    if (!begin(kind)) return false;
    try {
      await onPatchBridge(patch);
      return true;
    } catch (error) {
      toast.error(`保存 DSH 联动设置失败：${errorText(error)}`);
      return false;
    } finally {
      end();
    }
  };

  /** 注入 DSH 专属终端；宿主未接线或失败时退回剪贴板 */
  const dispatchPrompt = async (prompt: string): Promise<PromptOutcome> => {
    if (bridge.enabled && onSendToDsh) {
      try {
        const result = await onSendToDsh(prompt);
        if (result !== false) return 'sent';
      } catch (error) {
        console.warn('[DshBridgePanel] 注入 DSH 终端失败，已退回剪贴板方式：', error);
      }
    }
    const copied = await copyText(prompt);
    return copied ? 'copied' : 'failed';
  };

  /* ===================== 状态派生 ===================== */
  const online = status.dshOnline ?? Boolean(status.dshWebUrl || status.runningDshUrl);
  const pluginInstalled = Boolean(status.dshPluginInstalled);
  const skillInstalled = Boolean(status.skillInstalled);
  const pluginDir = status.dshPluginDir || joinFsPath(projectDir || '.', 'dsh-plugin');
  const installSpec = `link:${pluginDir}`;

  /* ===================== 主开关 / 重新检测 ===================== */
  const handleMaster = async (enabled: boolean) => {
    const ok = await applyPatch('master', { enabled });
    if (!ok) return;
    toast.success(
      enabled
        ? '已开启 DSH 专属联动，默认 AI 终端自动切换为 DSH'
        : '已关闭 DSH 专属联动，默认 AI 终端恢复为通用 AI',
    );
  };

  const handleRefresh = async () => {
    if (!begin('refresh')) return;
    try {
      const next = await onRefreshStatus();
      if (!next) {
        toast.error('未能读取 DSH 状态，请稍后重试');
        return;
      }
      const nextOnline = next.dshOnline ?? Boolean(next.dshWebUrl || next.runningDshUrl);
      if (nextOnline) toast.success('已自动连接本机 DSH');
      else toast('还没检测到本机 DSH，请确认 DeepSeek Harness 已打开并安装了侧栏插件');
    } catch (error) {
      toast.error(`检测本机 DSH 失败：${errorText(error)}`);
    } finally {
      end();
    }
  };

  /* ===================== 配套插件：复制安装标识 / Skill ===================== */
  const handleCopyCommand = async () => {
    const ok = await copyText(installSpec);
    if (!ok) {
      toast.error('复制失败，请手动选择上面的安装标识复制');
      return;
    }
    setCopiedCommand(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedCommand(false), 1800);
    toast.success('已复制安装标识，在 DSH 的「插件 → 添加插件」粘贴即可');
  };

  const handleInstallSkill = async () => {
    if (!begin('install')) return;
    try {
      const result = await onInstallSkill();
      toast.success(
        result.installed
          ? skillInstalled
            ? '已更新内置 Skill'
            : '已安装内置 Skill'
          : '安装流程已结束，但未检测到已写入的 Skill',
      );
    } catch (error) {
      toast.error(`安装 Skill 失败：${errorText(error)}`);
    } finally {
      end();
    }
  };

  const handleUninstallSkill = async () => {
    if (!begin('uninstall')) return;
    try {
      const result = await onUninstallSkill();
      toast.success(result.removed ? '已卸载内置 Skill' : '未发现已安装的内置 Skill');
    } catch (error) {
      toast.error(`卸载 Skill 失败：${errorText(error)}`);
    } finally {
      end();
    }
  };

  /* ===================== 快捷动作 ===================== */
  const handleOpenTerminal = () => {
    if (!bridge.enabled) {
      toast('先打开上方开关，启用 DSH 专属联动');
      return;
    }
    if (onOpenDshTerminal) {
      void Promise.resolve(onOpenDshTerminal()).catch(() => undefined);
      return;
    }
    if (onSendToDsh) {
      void Promise.resolve(onSendToDsh('')).catch(() => undefined);
      return;
    }
    toast.error('当前环境无法打开 AI 终端');
  };

  const handleQuick = async (kind: 'plan' | 'import' | 'plugin') => {
    if (!bridge.enabled) {
      toast('先打开上方开关，启用 DSH 专属联动');
      return;
    }
    if (busyRef.current) return;
    let prompt = '';
    if (kind === 'plan') {
      prompt = buildPlanPrompt({ activeContext, dataDir, projectDir });
    } else if (kind === 'import') {
      prompt = buildImportPrompt({ activeContext, dataDir, projectDir });
    } else {
      const rawIdea = idea.trim();
      const ideaText =
        rawIdea ||
        '我还没想好具体做什么。请先结合我当前的学习场景，给我 3 个最实用的小工具点子，我选定一个之后你再动手。';
      prompt =
        buildDshCreatePluginPrompt({
          projectDir: projectDir || '.',
          dataDir,
          idea: ideaText,
          activeContext,
        }) + '\n\n## 我补充的想法：\n';
    }
    if (!begin('prompt')) return;
    try {
      const outcome = await dispatchPrompt(prompt);
      if (outcome === 'copied') {
        toast.success('已复制指令，粘贴到 DSH 对话框即可');
      } else if (outcome === 'failed') {
        toast.error('未能打开 DSH 终端或复制指令，请先启用并连接本机 DSH');
      }
    } finally {
      end();
    }
  };

  return (
    <div className={['flex flex-col gap-4', className ?? ''].filter(Boolean).join(' ')}>
      {/* ===================== 1. 主开关卡（打开就能用） ===================== */}
      <section className="rounded-[16px] p-4" style={CARD_STYLE} aria-label="DeepSeek Harness 专属联动">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                DeepSeek Harness 专属联动
              </h3>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
              开启后，默认 AI 终端自动接管为本机 DSH 专属终端，并同步当前课程与进度；关闭则完全静默，不占端口。
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <Switch
              checked={bridge.enabled}
              onChange={(next) => void handleMaster(next)}
              disabled={busy !== null}
              label="启用 DeepSeek Harness 专属联动"
            />
            <span className="text-[10.5px] text-[var(--ink-muted)]">
              {bridge.enabled ? '已开启' : '已关闭'}
            </span>
          </div>
        </div>

        <div
          className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[11px] px-3 py-2"
          style={SOFT_CARD_STYLE}
          role="status"
        >
          {!bridge.enabled ? (
            <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]">
              <Dot tone="idle" />
              <span>未启用（默认静默）</span>
            </span>
          ) : online ? (
            <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)]">
              <Dot tone="ok" />
              <span>已自动连接本机 DSH · 开箱即用</span>
            </span>
          ) : (
            <>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                <Dot tone="idle" />
                <span>
                  未检测到正在运行的 DSH，请先打开本机 DeepSeek Harness（并确保已装侧栏插件）
                </span>
              </span>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={busy !== null}
                className="pressable soft-pill-inset inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:cursor-wait disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${busy === 'refresh' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>重新检测</span>
              </button>
            </>
          )}
        </div>

        {status.lastError && (
          <div
            className="mt-2 rounded-[11px] px-3 py-2 text-[11.5px] leading-relaxed break-words text-[var(--m3-danger)]"
            style={{ backgroundColor: 'var(--m3-danger-soft)' }}
            role="alert"
          >
            {status.lastError}
          </div>
        )}
      </section>

      {/* ===================== 2. 双端配套插件卡 ===================== */}
      <section
        className="flex flex-col gap-3 rounded-[16px] p-4"
        style={CARD_STYLE}
        aria-label="双端配套插件"
      >
        <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
          <Puzzle className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
          双端配套插件
        </h3>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {/* Study Studio 侧 */}
          <div className="flex min-w-0 flex-col gap-1.5 rounded-[13px] p-3" style={SOFT_CARD_STYLE}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                Study Studio 侧
              </p>
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-primary)' }}
              >
                <Dot tone="ok" />
                已就绪
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              随上方开关启停；开启后默认 AI 终端直接进入 DSH 专属终端，无需再配置。
            </p>
          </div>

          {/* DSH 侧栏插件 */}
          <div className="flex min-w-0 flex-col gap-1.5 rounded-[13px] p-3" style={SOFT_CARD_STYLE}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                DSH 侧栏插件
              </p>
              {pluginInstalled ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-primary)' }}
                >
                  <Dot tone="ok" />
                  已安装
                </span>
              ) : (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]"
                  style={{ backgroundColor: 'var(--surface-solid)' }}
                >
                  <Dot tone="idle" />
                  未安装
                </span>
              )}
            </div>
            <p className="truncate font-mono text-[10.5px] text-[var(--ink-muted)]">
              @local/dsh-study-studio
            </p>
            {pluginInstalled ? (
              <p className="text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                已安装 · 可在 DSH 左侧边栏直接打开 Study Studio
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  在 DSH 的「插件 → 添加插件」里粘贴下面这行即可安装：
                </p>
                <div className="flex items-center gap-1.5">
                  <code
                    className="selectable min-w-0 flex-1 truncate rounded-[8px] bg-[var(--surface-base)] px-2 py-1 font-mono text-[10.5px] text-[var(--ink-secondary)]"
                    title={installSpec}
                  >
                    {installSpec}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand()}
                    title={`复制 ${installSpec}`}
                    className="pressable soft-pill-inset inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[10.5px] font-medium text-[var(--accent-primary)] hover:text-[var(--ink-primary)]"
                  >
                    {copiedCommand ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{copiedCommand ? '已复制' : '复制'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 内置 Skill：安装 / 更新 / 卸载 */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleInstallSkill()}
            disabled={busy !== null}
            className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] disabled:cursor-wait disabled:opacity-50"
          >
            {busy === 'install' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{skillInstalled ? '更新内置 Skill' : '安装内置 Skill'}</span>
          </button>
          {skillInstalled && (
            <button
              type="button"
              onClick={() => void handleUninstallSkill()}
              disabled={busy !== null}
              className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium text-[var(--m3-danger)] hover:bg-[var(--m3-danger-soft)] disabled:cursor-wait disabled:opacity-50"
            >
              {busy === 'uninstall' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>卸载</span>
            </button>
          )}
          <span className="text-[10.5px] leading-relaxed text-[var(--ink-muted)]">
            让 DSH 更懂 Study Studio 的排期与插件协议（可选）。
          </span>
        </div>
      </section>

      {/* ===================== 3. 快捷动作区（开启后点亮） ===================== */}
      <section
        className="flex flex-col gap-3 rounded-[16px] p-4 transition-opacity duration-200"
        style={{ ...CARD_STYLE, opacity: bridge.enabled ? 1 : 0.55 }}
        aria-label="快捷动作"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            快捷动作
          </h3>
          {!bridge.enabled && (
            <span className="text-[10.5px] text-[var(--ink-muted)]">开启上方开关后可用</span>
          )}
        </div>

        {/* 醒目主按钮 */}
        <button
          type="button"
          onClick={handleOpenTerminal}
          disabled={!bridge.enabled || busy !== null}
          className="cta-pill pressable inline-flex h-11 w-full cursor-pointer items-center gap-2 px-4 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Terminal className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>打开 DSH 专属 AI 终端</span>
          <ArrowRight className="ml-auto h-4 w-4 shrink-0" aria-hidden="true" />
        </button>

        {/* 两个小快捷入口 */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleQuick('plan')}
            disabled={!bridge.enabled || busy !== null}
            className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-2 rounded-[12px] px-3 text-left text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="truncate">改计划 / 顺延排期</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuick('import')}
            disabled={!bridge.enabled || busy !== null}
            className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-2 rounded-[12px] px-3 text-left text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="truncate">导入课程 / 文件</span>
          </button>
        </div>

        {/* 写一个专属插件：一句想法直接交给 DSH */}
        <div className="flex flex-col gap-2.5 rounded-[13px] p-3" style={SOFT_CARD_STYLE}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleQuick('plugin')}
              disabled={!bridge.enabled || busy !== null}
              className="cta-secondary pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy === 'prompt' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>写一个专属插件</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="text-[10.5px] text-[var(--ink-muted)]">零编译 · 保存即热加载</span>
          </div>
          <textarea
            rows={2}
            value={idea}
            onChange={(event) => setIdea(event.target.value)}
            disabled={!bridge.enabled || busy !== null}
            placeholder="例如：帮我做一个金融公式速查计算器，支持切换公式、代入数值计算并保存常用公式…"
            aria-label="描述你想让 DSH 现造的小工具"
            className="w-full resize-none rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-primary)] outline-none transition-colors placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="灵感芯片">
            <span className="text-[10.5px] text-[var(--ink-muted)]">没想好？试试：</span>
            {INSPIRATION_IDEAS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setIdea(chip)}
                disabled={!bridge.enabled || busy !== null}
                className="pressable soft-pill-inset inline-flex h-7 cursor-pointer items-center rounded-full px-2.5 text-[11px] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        <p className="text-[10.5px] leading-relaxed text-[var(--ink-muted)]" style={{ ...STATUS_PILL_STYLE, padding: '6px 10px', borderRadius: 10 }}>
          点任意快捷动作，会直接在 DSH 专属终端里预填好学习上下文与指令；你只需补充一句话并回车。
        </p>
      </section>
    </div>
  );
};

export default DshBridgePanel;
