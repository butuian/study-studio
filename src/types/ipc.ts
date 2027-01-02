/**
 * ============================================================================
 * [PART P02 · IPC Bridge Contract]  src/types/ipc.ts
 * ----------------------------------------------------------------------------
 * 职责：声明挂载在 window.study 上的主进程安全通信 API（Electron Preload 暴露）。
 * 改造指南：新增本地文件/系统能力时，依次在 ipc.ts -> preload.ts -> main.ts 补齐同名方法。
 * ============================================================================
 */

import type {
  AiChatMessage,
  AiMemoryData,
  AskAiPayload,
  BiliCoursePreview,
  BiliScheduleImportOptions,
  CaptureSourceItem,
  CatalogData,
  CustomBoardCard,
  CustomBoardsData,
  MistakeItem,
  NotesWorkspaceData,
  ProgressData,
  ScheduleData,
  ScheduleMutationAction,
  StudioBootstrap,
  StudioConfig,
  StudioConfigPatch,
  VideoNote,
} from './studio';
import type {
  ActiveStudyContextState,
  BridgeCommand,
  DshBridgeConfig,
  DshBridgeStatus,
  FileImportSummary,
  TaskImportCommitOptions,
  UserPluginRecord,
} from './plugin';

export interface StudyApi {
  bootstrap(): Promise<StudioBootstrap>;
  pickStudyFolders(): Promise<string[]>;
  pickAndImportScheduleFile(): Promise<ScheduleData | null>;
  rescanLibrary(): Promise<{ catalog: CatalogData; schedule: ScheduleData }>;
  loadSampleSchedule(): Promise<{ catalog: CatalogData; schedule: ScheduleData }>;
  importScheduleJson(rawJson: string): Promise<ScheduleData>;
  mutateSchedule(action: ScheduleMutationAction): Promise<ScheduleData>;
  saveCustomBoard(tabId: string, cards: CustomBoardCard[]): Promise<CustomBoardsData>;
  loadNotesWorkspace(): Promise<NotesWorkspaceData>;
  saveNotesWorkspace(data: NotesWorkspaceData): Promise<NotesWorkspaceData>;
  saveNoteImage(dataUrl: string): Promise<string | null>;
  exportNoteMarkdown(title: string, markdown: string): Promise<{ savedPath: string } | null>;
  resolveBiliCourse(urlOrBvid: string): Promise<BiliCoursePreview>;
  importBiliCourseSchedule(options: BiliScheduleImportOptions): Promise<ScheduleData>;
  importTaskDraft(options: TaskImportCommitOptions): Promise<ScheduleData>;
  importFiles(filePaths: string[]): Promise<FileImportSummary>;
  pickAndImportFiles(filterKind?: 'any' | 'pdf' | 'plan' | 'image'): Promise<FileImportSummary | null>;
  listUserPlugins(): Promise<UserPluginRecord[]>;
  openPluginsFolder(): Promise<void>;
  scaffoldUserPlugin(input: {
    id: string;
    name: string;
    description: string;
    entryType: 'html-widget' | 'web' | 'board';
    webUrl?: string;
  }): Promise<UserPluginRecord>;
  installAiHtmlPlugin(input: {
    id: string;
    name: string;
    sidebarTitle?: string;
    description?: string;
    icon?: string;
    html: string;
  }): Promise<UserPluginRecord>;
  deleteUserPlugin(pluginId: string): Promise<UserPluginRecord[]>;
  onPluginsChanged(listener: (plugins: UserPluginRecord[]) => void): () => void;
  getDshStatus(): Promise<DshBridgeStatus>;
  updateDshBridge(patch: Partial<DshBridgeConfig>): Promise<{ config: StudioConfig; status: DshBridgeStatus }>;
  installDshSkill(): Promise<{ installed: boolean; skillPath: string; mcpScriptPath: string }>;
  uninstallDshSkill(): Promise<{ removed: boolean }>;
  syncActiveContext(ctx: ActiveStudyContextState): Promise<void>;
  onBridgeCommand(listener: (cmd: BridgeCommand) => void): () => void;
  exportBackup(): Promise<{ savedPath: string } | null>;
  importBackup(): Promise<{ restored: boolean; summary?: string } | null>;
  updateConfig(patch: StudioConfigPatch, regenerateSchedule?: boolean): Promise<{
    config: StudioConfig;
    schedule: ScheduleData;
  }>;
  toggleBlockDone(date: string, blockId: string, done: boolean, actualMin?: number): Promise<ScheduleData>;
  toggleLowEnergyDay(date: string, enable: boolean): Promise<ScheduleData>;
  undoSchedule(): Promise<ScheduleData | null>;
  saveVideoProgress(videoId: string, currentSec: number, durationSec: number, completed?: boolean): Promise<ProgressData>;
  savePdfPage(bookId: string, page: number): Promise<ProgressData>;
  addVideoNote(
    videoId: string,
    timestampSec: number,
    text: string,
    meta?: { source?: 'local' | 'bilibili'; webUrl?: string; lessonTitle?: string },
  ): Promise<VideoNote[]>;
  deleteVideoNote(noteId: string): Promise<VideoNote[]>;
  addFocusSeconds(date: string, deltaSec: number): Promise<ProgressData>;
  addMistake(
    item: Omit<MistakeItem, 'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'> & {
      imageDataUrl?: string;
    },
  ): Promise<MistakeItem[]>;
  updateMistake(id: string, patch: Partial<MistakeItem>): Promise<MistakeItem[]>;
  deleteMistake(id: string): Promise<MistakeItem[]>;
  deleteMistakesBatch(ids: string[]): Promise<MistakeItem[]>;
  saveAiMessages(messages: AiChatMessage[]): Promise<void>;
  loadAiMemory(): Promise<AiMemoryData>;
  saveAiMemory(data: AiMemoryData): Promise<AiMemoryData>;
  openExternalFile(filePath: string): Promise<void>;
  openDataFolder(): Promise<void>;
  prepareAskAi(payload: AskAiPayload): Promise<{
    copiedImage: boolean;
    copiedText: boolean;
    imageDataUrl?: string;
    savedMistakeId?: string;
    contextPreview: string;
  }>;
  setClipboardText(text: string): Promise<void>;
  readClipboardText(): Promise<string>;
  restoreClipboard(): Promise<void>;
  listCaptureSources(): Promise<CaptureSourceItem[]>;
  captureSourceImage(sourceId: string): Promise<string | null>;
  windowControl(
    action: 'minimize' | 'maximize' | 'close' | 'toggle-fullscreen' | 'enter-fullscreen' | 'exit-fullscreen' | 'focus-main',
  ): Promise<void>;
  getWindowState(): Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
  onWindowStateChange(
    listener: (state: { isMaximized: boolean; isFullScreen: boolean }) => void,
  ): () => void;
  onGuestShortcut(
    listener: (action: 'capture' | 'toggle-ai' | 'command-palette' | 'toggle-quick-note' | 'escape') => void,
  ): () => void;
  onScheduleExternalUpdate(listener: (payload: { schedule: ScheduleData; config: StudioConfig }) => void): () => void;
}

declare global {
  interface Window {
    study: StudyApi;
  }
}
