/**
 * ============================================================================
 * [PART P01 · Domain Types & Data Contract]  src/types/studio.ts
 * ----------------------------------------------------------------------------
 * 职责：定义 Study Studio 前后端共享的全部数据结构（课程目录、学习计划、进度、
 *       错题本、外观配置、通用 AI 助手配置）。
 * 改造指南：
 *   - 新增学科/阶段：可直接扩展 StageId，或在 config.workspaceName / 自定义分类里修改显示名。
 *   - 接入新 AI 厂商：在 AiConfig.providerPreset 增加预设项即可，底层走标准 OpenAI 兼容协议。
 *   - AI 自动生成排期：遵循 DayPlan / TaskBlock / ScheduleData 结构（见 docs/SCHEDULE_SCHEMA.md）。
 *   - 插件与 DSH Bridge：类型定义见 ./plugin.ts，本文件统一转出供各模块引用。
 * ============================================================================
 */

import type { DshBridgeConfig, DshBridgeStatus, PluginRuntimeConfig, UserPluginRecord } from './plugin';

export type * from './plugin';

export type StageId =
  | 'warmup'
  | 'foundation'
  | 'intensive'
  | 'practice'
  | 'review';

/** 通用学科/分类标签（支持任意自定义字符串，不再写死单一科目） */
export type CategoryId = string;

export type VideoKind =
  | 'lecture'
  | 'exercise'
  | 'drill'
  | 'summary'
  | 'exam'
  | 'extra';

export interface VideoItem {
  id: string;
  title: string;
  fileName: string;
  path: string;
  durationSec: number;
  stage: StageId;
  category: CategoryId;
  unitNum: number | null;
  kind: VideoKind;
  excluded?: boolean;
  excludeReason?: string;
  orderKey: string;
}

export type BookCategory =
  | 'textbook'
  | 'workbook'
  | 'drill_book'
  | 'answer'
  | 'reference'
  | 'notes';

export interface PdfBook {
  id: string;
  title: string;
  fileName: string;
  path: string;
  category: BookCategory;
  stage: StageId;
  categoryName: CategoryId;
  sizeBytes: number;
}

export interface CourseUnit {
  id: string;
  stage: StageId;
  category: CategoryId;
  unitNum: number;
  title: string;
  orderKey: string;
  lectureVideoIds: string[];
  exerciseVideoIds: string[];
  drillVideoIds: string[];
  totalVideoSec: number;
  textbookId?: string;
  workbookId?: string;
  drillBookId?: string;
  answerBookId?: string;
  referenceBookId?: string;
}

export interface CatalogStats {
  totalFilesScanned: number;
  videoCount: number;
  excludedVideoCount: number;
  totalVideoHours: number;
  bookCount: number;
  unitCount: number;
}

export interface CatalogData {
  scannedAt: string;
  roots: string[];
  stats: CatalogStats;
  units: CourseUnit[];
  videos: VideoItem[];
  books: PdfBook[];
}

export type ThemeMode = 'auto' | 'paper' | 'ink';

export type AppLanguage = 'zh-CN' | 'en';

export type LightPaletteId =
  | 'porcelain'
  | 'warm-paper'
  | 'celadon'
  | 'matcha'
  | 'rose-mist'
  | 'custom';

export type DarkPaletteId =
  | 'obsidian'
  | 'midnight'
  | 'forest'
  | 'espresso'
  | 'oled'
  | 'custom';

export type AccentPresetId =
  | 'cobalt'
  | 'monochrome'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'violet'
  | 'custom';

export type SurfaceStyleId = 'translucent' | 'balanced' | 'solid';
export type CornerStyleId = 'sharp' | 'balanced' | 'rounded';
export type UiDensityId = 'compact' | 'comfortable';
export type CinemaGlowStrength = 'soft' | 'standard' | 'vivid';

export interface AppearanceConfig {
  lightPalette: LightPaletteId;
  darkPalette: DarkPaletteId;
  customLightBg: string;
  customDarkBg: string;
  accentPreset: AccentPresetId;
  customAccent: string;
  surfaceStyle: SurfaceStyleId;
  workspaceGlow: boolean;
  cornerStyle: CornerStyleId;
  fontScale: number;
  density: UiDensityId;
  cinemaAmbient: boolean;
  cinemaAmbientStrength: CinemaGlowStrength;
  reducedEffects: boolean;
}

/**
 * 通用 AI 助手接入模式：
 * - 'api'    : 内置原生对话，支持任何 OpenAI 兼容 API（DeepSeek / OpenAI / Ollama / OpenRouter / SiliconFlow 等）
 * - 'webview': 内嵌任意网页 AI 或本地 Agent GUI（Open WebUI / DeepSeek Web / ChatGPT / Claude / DSH 等）
 * - 'agent'  : 外部 Agent 文件协议桥接（Claude Code / Codex / Cursor / DSH 直接读写 data/schedule.json 热重载）
 */
export type AiMode = 'api' | 'webview' | 'agent';

export type AiProviderPreset =
  | 'deepseek'
  | 'doubao'
  | 'qwen'
  | 'kimi'
  | 'zhipu'
  | 'openai'
  | 'openrouter'
  | 'siliconflow'
  | 'ollama'
  | 'custom';

/** 通用学习场景预设：不仅仅面向应试，覆盖语言/技能编程/考试考证/阅读科研/通用 */
export type StudySceneId = 'general' | 'language' | 'skill' | 'exam' | 'research';

/** 用户可手动添加的自定义侧边栏栏目 */
export type CustomTabKind = 'board' | 'web';
export type CustomTabIconId =
  | 'bookmark'
  | 'languages'
  | 'code'
  | 'notebook'
  | 'globe'
  | 'sparkles'
  | 'checklist'
  | 'layers';

export interface CustomTabItem {
  id: string;
  title: string;
  kind: CustomTabKind;
  icon: CustomTabIconId;
  url?: string;
  description?: string;
}

export interface CustomBoardCard {
  id: string;
  title: string;
  content: string;
  tag: string;
  done: boolean;
  createdAt: string;
}

export type CustomBoardsData = Record<string, CustomBoardCard[]>;

/** Notion 风格块级笔记系统类型（持久化在 data/notes.json） */
export type NoteBlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'todo'
  | 'bullet'
  | 'numbered'
  | 'toggle'
  | 'callout'
  | 'quote'
  | 'code'
  | 'divider'
  | 'bookmark'
  | 'image';

export type NoteCalloutTone = 'neutral' | 'blue' | 'amber' | 'sage' | 'rose';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  content: string;
  checked?: boolean;
  collapsed?: boolean;
  /** toggle 折叠块展开后的隐藏细节内容 */
  childrenText?: string;
  /** code 代码块语言 */
  language?: string;
  /** callout 图标与柔和色调 */
  icon?: string;
  calloutTone?: NoteCalloutTone;
  /** bookmark 书签链接、时间戳视频定位或 PDF 页码锚点 */
  url?: string;
  videoId?: string;
  timestampSec?: number;
  bookId?: string;
  pdfPage?: number;
  bookTitle?: string;
  /** image 块：本地落盘在 data/note-images/ 的图片文件名与说明 */
  imageFile?: string;
  imageCaption?: string;
  /** 与复盘库 / FSRS 闪卡双向绑定的卡片 ID（主要用于 toggle 回忆卡） */
  mistakeId?: string;
  /** 来源标签（ai / pdf / video / user） */
  origin?: 'ai' | 'pdf' | 'video' | 'user';
  /** 列表与待办缩进层级 (0..3) */
  indent?: number;
}

export type NoteCoverTone = 'none' | 'mist' | 'sand' | 'sage' | 'slate' | 'ink';

export interface NotePage {
  id: string;
  parentId: string | null;
  title: string;
  icon: string;
  coverTone?: NoteCoverTone;
  tags: string[];
  pinned?: boolean;
  linkedTaskDate?: string;
  linkedTaskBlockId?: string;
  blocks: NoteBlock[];
  createdAt: string;
  updatedAt: string;
}

export interface NotesWorkspaceData {
  pages: NotePage[];
  activePageId?: string;
}

export interface BiliEpisodeItem {
  index: number;
  title: string;
  durationSec: number;
  url: string;
  bvid: string;
  page?: number;
}

export interface BiliCoursePreview {
  bvid: string;
  platform?: 'bilibili' | 'web';
  title: string;
  owner: string;
  pic?: string;
  totalDurationSec: number;
  sourceKind: 'single' | 'multipage' | 'season';
  episodes: BiliEpisodeItem[];
}

export interface BiliScheduleImportOptions {
  preview: BiliCoursePreview;
  startDate: string;
  dailyMinutes: number;
  selectedIndices?: number[];
  mode: 'append' | 'replace';
}

export type ScheduleMutationAction =
  | {
      kind: 'postpone_day';
      fromDate: string;
      offsetDays?: number;
      targetDate?: string;
      cascadeAllFollowing?: boolean;
    }
  | {
      kind: 'move_block';
      fromDate: string;
      blockId: string;
      targetDate: string;
    }
  | {
      kind: 'update_block';
      date: string;
      blockId: string;
      patch: Partial<Pick<TaskBlock, 'title' | 'subtitle' | 'estimatedMin' | 'type' | 'webUrl'>>;
    }
  | {
      kind: 'add_block';
      date: string;
      block: Pick<TaskBlock, 'type' | 'title' | 'subtitle' | 'estimatedMin' | 'webUrl'>;
    }
  | {
      kind: 'delete_block';
      date: string;
      blockId: string;
    }
  | {
      kind: 'delete_blocks';
      items: Array<{ date: string; blockId: string }>;
    }
  | {
      kind: 'set_blocks_done';
      items: Array<{ date: string; blockId: string }>;
      done: boolean;
    }
  | {
      kind: 'delete_day';
      date: string;
      onlyUndone?: boolean;
    }
  | {
      kind: 'clear_schedule';
      keepCompleted?: boolean;
    };

export interface AiConfig {
  mode: AiMode;
  assistantName: string;
  providerPreset: AiProviderPreset;
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  systemPrompt: string;
  webviewUrl: string;
  preloadWebview: boolean;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageDataUrl?: string;
  createdAt: string;
}

export type AiMemoryCategory =
  | 'profile'
  | 'weakness'
  | 'preference'
  | 'goal'
  | 'knowledge';

export interface AiMemoryItem {
  id: string;
  category: AiMemoryCategory;
  content: string;
  tags?: string[];
  pinned?: boolean;
  source?: 'user' | 'chat';
  createdAt: string;
  updatedAt: string;
}

export interface AiMemoryData {
  version: number;
  items: AiMemoryItem[];
}

/** 开放性学习与笔记/复盘参数配置 */
export interface StudyPrefsConfig {
  noteDefaultWidth: 'standard' | 'wide' | 'full';
  noteDefaultScale: 90 | 100 | 110 | 120;
  toggleAutoSyncFsrs: boolean;
  aiDistillDefaultTarget: 'active' | 'ai-inbox';
  fsrsTargetRetention: 0.85 | 0.9 | 0.93;
  aiMemoryBudgetChars: number;
}

/** 实验室功能开关（实验性 / 依赖外部网页结构的进阶功能统一收纳管理） */
export interface LabsConfig {
  /** 网页版 AI 截题时自动脚本聚焦并粘贴（外部网站改版不稳时可关闭，改为纯剪贴板手动粘贴） */
  webAiAutoPaste: boolean;
  /** B 站实验性多层动态环境光与专注净化 */
  biliAmbientExperiment: boolean;
  /** 笔记编辑块下方实时公式/双链富文本预览 */
  noteInlineLatexPreview: boolean;
}

export interface StudioConfig {
  workspaceName: string; // e.g. 'Study Studio' or '考研英语 / CS61B / CFA'
  goalTitle: string; // e.g. '目标考试' / '期末冲刺' / '技能通关'
  scene: StudySceneId; // 学习场景预设（决定默认文案、示例日程与推荐栏目）
  /** 界面语言（'zh-CN' | 'en'，默认 'zh-CN'，切换为 'en' 后全客户端纯英文渲染） */
  language?: AppLanguage;
  onboardingCompleted: boolean; // 是否已完成首次新手引导
  customTabs: CustomTabItem[]; // 用户手动添加的自定义栏目
  /** 左侧边栏项目自定义顺序（存储 NavTab 标识与底部系统项标识，支持上下拖动持久化） */
  sidebarOrder?: string[];
  /** 左侧边栏自定义显示名称（key 如 plan / notes / video / study / mistakes / custom:<id>） */
  sidebarLabels?: Record<string, string>;
  /** 用户自定义全局快捷键映射（actionId -> combo，'disabled' 表示关闭） */
  shortcuts?: Record<string, string>;
  startDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  dailyMinutes: number; // default 180 (3h)
  playbackSpeed: number; // default 1.25
  ratios: {
    lecture: number; // default 40
    exercise: number; // default 30
    drill: number; // default 30
  };
  bufferWeekday: number; // 0 = Sunday
  lowEnergyMinutes: number; // default 60
  roots: string[]; // Local study folders (empty by default for zero-file open-source repo)
  theme: ThemeMode;
  showExcluded: boolean;
  appearance: AppearanceConfig;
  ai: AiConfig;
  /** 插件运行时开关与插件私有设置 */
  plugins: PluginRuntimeConfig;
  /** 独立 DSH Bridge 配置（默认关闭，非 DSH 用户无感） */
  dshBridge: DshBridgeConfig;
  /** 开放性笔记 / 复盘 / AI 记忆参数 */
  studyPrefs?: StudyPrefsConfig;
  /** 实验室功能开关 */
  labs?: LabsConfig;
}

export type StudioConfigPatch = Omit<
  Partial<StudioConfig>,
  | 'ratios'
  | 'appearance'
  | 'ai'
  | 'plugins'
  | 'dshBridge'
  | 'studyPrefs'
  | 'labs'
  | 'sidebarLabels'
  | 'shortcuts'
> & {
  ratios?: Partial<StudioConfig['ratios']>;
  appearance?: Partial<AppearanceConfig>;
  ai?: Partial<AiConfig>;
  plugins?: Partial<PluginRuntimeConfig>;
  dshBridge?: Partial<DshBridgeConfig>;
  studyPrefs?: Partial<StudyPrefsConfig>;
  labs?: Partial<LabsConfig>;
  sidebarLabels?: Record<string, string>;
  shortcuts?: Record<string, string>;
};

export type TaskBlockType = 'lecture' | 'exercise' | 'drill' | 'review';

export interface TaskBlock {
  id: string;
  type: TaskBlockType;
  title: string;
  subtitle: string;
  estimatedMin: number;
  unitId?: string;
  videoIds?: string[];
  webUrl?: string;
  biliBvid?: string;
  biliPart?: number;
  bookId?: string;
  secondaryBookId?: string;
  done: boolean;
  actualMin?: number;
  note?: string;
}

export interface DayPlan {
  date: string; // YYYY-MM-DD
  weekday: string;
  phase: StageId;
  title: string;
  isBufferDay: boolean;
  isLowEnergy: boolean;
  totalEstMin: number;
  blocks: TaskBlock[];
  editedBy?: 'auto' | 'user' | 'ai';
}

export interface ScheduleSummary {
  totalDays: number;
  estimatedFinishDate: string;
  daysBeforeTarget: number;
  completedBlocks: number;
  totalBlocks: number;
}

export interface ScheduleData {
  version: number;
  updatedAt: string;
  updatedBy: 'auto' | 'user' | 'ai';
  summary: ScheduleSummary;
  days: DayPlan[];
}

export interface VideoProgress {
  currentSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: string;
}

export interface VideoNote {
  id: string;
  videoId: string;
  timestampSec: number;
  text: string;
  createdAt: string;
  source?: 'local' | 'bilibili';
  webUrl?: string;
  lessonTitle?: string;
}

export interface ProgressData {
  videoPositions: Record<string, VideoProgress>;
  pdfPages: Record<string, number>;
  notes: VideoNote[];
  dailyFocusSec: Record<string, number>;
}

export type MistakeSource = '课后练习' | '专题刷题' | '真题/模拟' | '讲义例题' | '其他';

/** FSRS 四档主动回忆评分：1=忘了 / 2=模糊 / 3=掌握 / 4=秒答 */
export type FsrsRating = 1 | 2 | 3 | 4;
export type FsrsStateKind = 'new' | 'learning' | 'review' | 'relearning';
export type ReviewCardKind = 'mistake' | 'flashcard' | 'excerpt';

export interface FsrsCardState {
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: FsrsStateKind;
  lastReviewDate?: string;
}

export interface MistakeItem {
  id: string;
  createdAt: string;
  title: string;
  stage: StageId;
  category: CategoryId;
  unitLabel: string;
  source: MistakeSource;
  tags: string[];
  note: string;
  imageFile?: string;
  reviewCount: number;
  nextReviewDate: string;
  mastered: boolean;
  /** 卡片形态：mistake（错题）/ flashcard（主动回忆闪卡）/ excerpt（摘录） */
  cardKind?: ReviewCardKind;
  /** 闪卡背面答案 / 关键推导（为空时展示 note） */
  answer?: string;
  /** FSRS 间隔重复状态（缺失时自动按历史 reviewCount 无感迁移） */
  fsrs?: FsrsCardState;
  /** 跨模块双向溯源指针 */
  sourceNotePageId?: string;
  sourceNoteBlockId?: string;
  sourceBookId?: string;
  sourcePdfPage?: number;
  sourceVideoId?: string;
  sourceVideoSec?: number;
  sourceWebUrl?: string;
}

export interface StudioBootstrap {
  mediaOrigin: string;
  dataDir: string;
  projectDir: string;
  config: StudioConfig;
  catalog: CatalogData;
  schedule: ScheduleData;
  progress: ProgressData;
  mistakes: MistakeItem[];
  aiMessages: AiChatMessage[];
  aiMemory?: AiMemoryData;
  customBoards: CustomBoardsData;
  notesWorkspace: NotesWorkspaceData;
  userPlugins: UserPluginRecord[];
  dshStatus: DshBridgeStatus;
}

export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CaptureSourceItem {
  id: string;
  name: string;
  kind: 'window' | 'screen';
  thumbnailDataUrl: string;
  appIconDataUrl?: string;
}

export type CoreNavTab = 'plan' | 'notes' | 'video' | 'study' | 'mistakes';
export type NavTab = CoreNavTab | `custom:${string}` | `plugin:${string}`;

/** 「计划」合并原今日/路线图：今日任务、总览与日历 */
export type PlanSubTab = 'today' | 'overview' | 'calendar';

export type VideoSubTab = 'local' | 'bilibili';

export type StudySubTab = 'textbook' | 'workbook' | 'drill' | 'answer' | 'reference' | 'all';

export type MistakesFilterTab = 'all' | 'due' | 'unmastered' | 'mastered';

export interface TopBarTabItem {
  id: string;
  label: string;
}

export interface FocusTarget {
  mode: 'video' | 'pdf';
  unitId?: string;
  videoId?: string;
  webUrl?: string;
  seekSec?: number;
  primaryBookId?: string;
  secondaryBookId?: string;
  /** 精准空降 PDF 页码（1-indexed） */
  pdfPage?: number;
  /** 每次显式跳转递增的序号，确保同一本 PDF 已打开时也能强制翻页 */
  jumpNonce?: number;
  studySubTab?: StudySubTab;
  taskDate?: string;
  taskBlockId?: string;
}

export interface NoteJumpSignal {
  nonce: number;
  pageId: string;
  blockId?: string;
}

export interface MistakeJumpSignal {
  nonce: number;
  mistakeId: string;
  startSession?: boolean;
}

export interface AskAiPayload {
  contextText: string;
  imageDataUrl?: string;
  captureRect?: CaptureRect;
  saveToMistake?: {
    title: string;
    stage: StageId;
    category: CategoryId;
    unitLabel: string;
    source: MistakeSource;
    tags: string[];
    note: string;
    answer?: string;
    cardKind?: ReviewCardKind;
    sourceNotePageId?: string;
    sourceNoteBlockId?: string;
    sourceBookId?: string;
    sourcePdfPage?: number;
    sourceVideoId?: string;
    sourceVideoSec?: number;
    sourceWebUrl?: string;
  };
}
