/**
 * ============================================================================
 * [PART P01b · Plugin, Importer & DSH Bridge Contract]  src/types/plugin.ts
 * ----------------------------------------------------------------------------
 * 职责：定义 Study Studio v2.0 模块化基座的全部契约类型——插件清单/运行时、
 *       任务与文件导入器、强类型事件总线、学习上下文、以及独立的 DSH Bridge。
 * 约束：DSH Bridge 默认关闭，对未使用 DeepSeek Harness 的用户完全静默、零侵入。
 * ============================================================================
 */

import type React from 'react';

/** 插件可挂载的宿主插槽 */
export type PluginSlotId =
  | 'sidebar'
  | 'player-toolbar'
  | 'reader-toolbar'
  | 'task-action'
  | 'importer'
  | 'ai-drawer'
  | 'workshop-card';

export type PluginCategory =
  | 'core-extension'
  | 'learning-tool'
  | 'ai-bridge'
  | 'importer'
  | 'user';

export type PluginIconId =
  | 'bookmark'
  | 'languages'
  | 'code'
  | 'notebook'
  | 'globe'
  | 'sparkles'
  | 'checklist'
  | 'layers'
  | 'bot'
  | 'brain'
  | 'puzzle'
  | 'terminal'
  | 'clock'
  | 'video'
  | 'file-text';

/** 插件清单：内置插件与磁盘用户插件共用同一份元数据模型 */
export interface StudyPluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  builtin?: boolean;
  defaultEnabled?: boolean;
  category: PluginCategory;
  slots: PluginSlotId[];
  icon?: PluginIconId;
  sidebarTitle?: string;
  keepAlive?: boolean;
  entryType?: 'builtin' | 'board' | 'web' | 'html-widget';
  webUrl?: string;
  htmlFile?: string;
  tags?: string[];
}

/** 主进程扫描到的磁盘用户插件记录 */
export interface UserPluginRecord {
  manifest: StudyPluginManifest;
  dirPath: string;
  entryUrl?: string;
  valid: boolean;
  error?: string;
  loadedAt: string;
}

/** 插件运行时开关与各插件私有设置（持久化在 StudioConfig 中） */
export interface PluginRuntimeConfig {
  enabledPlugins: Record<string, boolean>;
  pluginSettings: Record<string, Record<string, unknown>>;
}

/** DSH Bridge 配置：默认 enabled=false，不影响非 DSH 用户 */
export interface DshBridgeConfig {
  enabled: boolean;
  mode: 'auto-detect' | 'manual-url' | 'managed';
  manualUrl: string;
  workspacePath: string;
  enableLocalBridge: boolean;
  /** 本地桥接端口，默认 17862 */
  bridgePort: number;
  autoSyncContext: boolean;
}

/** DSH Bridge 实时探测状态（由主进程返回，不持久化） */
export interface DshBridgeStatus {
  enabled: boolean;
  dshInstalled: boolean;
  dshExecutablePath?: string;
  runningDshUrl?: string;
  /** 自动握手得到的本机 DSH Web 地址（优先来自 ~/.dsh/study-studio-link.json） */
  dshWebUrl?: string;
  /** 本机 DSH 是否正在运行并已握手 */
  dshOnline?: boolean;
  /** DSH 侧是否已安装 @local/dsh-study-studio 侧栏插件 */
  dshPluginInstalled?: boolean;
  /** 本仓库 dsh-plugin 目录绝对路径（DSH 侧栏插件源码） */
  dshPluginDir?: string;
  localBridgeRunning: boolean;
  localBridgePort?: number;
  localBridgeToken?: string;
  mcpScriptPath?: string;
  skillInstalled: boolean;
  lastError?: string;
}

/** 当前学习上下文快照：供插件与 DSH 感知「用户此刻在学什么」 */
export interface ActiveStudyContextState {
  activeNav: string;
  activeTask?: {
    date: string;
    blockId: string;
    title: string;
    subtitle?: string;
    webUrl?: string;
    videoIds?: string[];
    bookId?: string;
  };
  activeLesson?: {
    source: 'local' | 'bilibili';
    id: string;
    title: string;
    url?: string;
    currentSec: number;
    durationSec: number;
  };
  activePdf?: {
    bookId: string;
    title: string;
    page: number;
  };
  updatedAt: string;
}

/** 外部（DSH / 本地桥接）下发给渲染进程的指令 */
export type BridgeCommand =
  | {
      type: 'jump-lesson';
      payload: {
        source?: 'local' | 'bilibili';
        videoId?: string;
        webUrl?: string;
        seekSec?: number;
      };
    }
  | {
      type: 'add-note';
      payload: {
        videoId: string;
        timestampSec: number;
        text: string;
        source?: 'local' | 'bilibili';
        webUrl?: string;
        lessonTitle?: string;
      };
    }
  | { type: 'open-tab'; payload: { tab: string } }
  | { type: 'toast'; payload: { level?: 'info' | 'success' | 'error'; message: string } }
  /** 主进程代 DSH 请求打开统一导入弹窗（可自动解析 B 站链接） */
  | {
      type: 'open-import';
      payload: { tab?: 'bilibili' | 'local' | 'text' | 'files'; url?: string };
    }
  /** 主进程已通过 Bridge 完成文件导入，通知前端刷新目录与排期 */
  | { type: 'files-imported'; payload: { summary: FileImportSummary } };

/** 全局强类型事件表：插件、核心视图与 DSH 桥接共享同一套事件契约 */
export interface StudyEventMap {
  'context:changed': ActiveStudyContextState;
  'task:toggled': { date: string; blockId: string; done: boolean };
  'lesson:seek': { source: 'local' | 'bilibili'; id: string; sec: number };
  'lesson:completed': {
    source: 'local' | 'bilibili';
    id: string;
    title: string;
    taskDate?: string;
    taskBlockId?: string;
  };
  'note:added': { videoId: string; timestampSec: number; text: string };
  'mistake:added': { title: string };
  'plan:imported': { sourceId: string; itemCount: number };
  'files:dropped': { paths: string[] };
  'dsh:send-context': { prompt: string; imageDataUrl?: string };
  'plugin:reloaded': { count: number };
}

/** 任务导入草稿项：导入器解析外部课表后产出的标准化任务 */
export interface TaskImportDraftItem {
  title: string;
  subtitle?: string;
  estimatedMin: number;
  type: 'lecture' | 'exercise' | 'drill' | 'review';
  webUrl?: string;
  biliBvid?: string;
  biliPart?: number;
  videoIds?: string[];
  unitId?: string;
  bookId?: string;
}

/** 任务导入草稿：由 TaskImporterDescriptor.resolve 产出，由主进程落盘为排期 */
export interface TaskImportDraft {
  sourceId: string;
  sourceLabel: string;
  courseTitle: string;
  ownerOrOrigin?: string;
  items: TaskImportDraftItem[];
  totalMinutes: number;
  rawSchedule?: unknown;
}

/** 将任务草稿写入排期的选项 */
export interface TaskImportCommitOptions {
  draft: TaskImportDraft;
  startDate: string;
  dailyMinutes: number;
  mode: 'append' | 'replace';
  selectedIndices?: number[];
}

/** 任务导入器描述：例如 B 站课程、外部 AI 课表、通用 URL 等 */
export interface TaskImporterDescriptor {
  id: string;
  name: string;
  description: string;
  badge: string;
  inputKind: 'url' | 'folder' | 'file' | 'text';
  placeholder?: string;
  canHandle?: (input: string) => boolean;
  resolve?: (input: string) => Promise<TaskImportDraft>;
}

export type FileImportKind =
  | 'video-course'
  | 'pdf-book'
  | 'plan-file'
  | 'mistake-image'
  | 'plugin-package'
  | 'unknown';

/** 文件导入结果摘要（主进程 -> 渲染进程） */
export interface FileImportSummary {
  importedCount: number;
  kind: FileImportKind;
  message: string;
  addedFolders?: string[];
  addedBooks?: Array<{ id: string; title: string }>;
  scheduleUpdated?: boolean;
  catalogUpdated?: boolean;
  mistakeImageDataUrl?: string;
  mistakeTitle?: string;
}

/** 文件导入器描述：按扩展名/目录识别拖入或选择的文件属于哪类学习资源 */
export interface FileImporterDescriptor {
  id: string;
  name: string;
  kind: FileImportKind;
  extensions: string[];
  acceptDirectory?: boolean;
  description: string;
}

/** 注入给每个插件的运行时上下文 */
export interface StudyPluginContext {
  enabled: boolean;
  activeContext: ActiveStudyContextState;
  emit: <K extends keyof StudyEventMap>(event: K, payload: StudyEventMap[K]) => void;
  on: <K extends keyof StudyEventMap>(
    event: K,
    handler: (payload: StudyEventMap[K]) => void,
  ) => () => void;
}

/** 内置插件的代码定义：清单 + 各插槽的渲染函数 */
export interface StudyPluginDefinition {
  manifest: StudyPluginManifest;
  renderSidebar?: (props: { ctx: StudyPluginContext }) => React.ReactNode;
  renderPlayerToolbarAction?: (props: { ctx: StudyPluginContext }) => React.ReactNode;
  renderWorkshopPanel?: (props: { ctx: StudyPluginContext }) => React.ReactNode;
}
