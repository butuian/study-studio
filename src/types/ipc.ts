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
  AskAiPayload,
  BiliCoursePreview,
  BiliScheduleImportOptions,
  CatalogData,
  CustomBoardCard,
  CustomBoardsData,
  MistakeItem,
  ProgressData,
  ResourceLinkItem,
  ScheduleData,
  ScheduleMutationAction,
  StudioBootstrap,
  StudioConfig,
  StudioConfigPatch,
  VideoNote,
} from './studio';

export interface StudyApi {
  bootstrap(): Promise<StudioBootstrap>;
  pickStudyFolders(): Promise<string[]>;
  pickAndImportScheduleFile(): Promise<ScheduleData | null>;
  rescanLibrary(): Promise<{ catalog: CatalogData; schedule: ScheduleData }>;
  loadSampleSchedule(): Promise<{ catalog: CatalogData; schedule: ScheduleData }>;
  importScheduleJson(rawJson: string): Promise<ScheduleData>;
  mutateSchedule(action: ScheduleMutationAction): Promise<ScheduleData>;
  saveCustomBoard(tabId: string, cards: CustomBoardCard[]): Promise<CustomBoardsData>;
  saveResources(items: ResourceLinkItem[]): Promise<ResourceLinkItem[]>;
  resolveBiliCourse(urlOrBvid: string): Promise<BiliCoursePreview>;
  importBiliCourseSchedule(options: BiliScheduleImportOptions): Promise<ScheduleData>;
  openYouTubeLogin(): Promise<{ loggedIn: boolean }>;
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
  addVideoNote(videoId: string, timestampSec: number, text: string): Promise<VideoNote[]>;
  deleteVideoNote(noteId: string): Promise<VideoNote[]>;
  addFocusSeconds(date: string, deltaSec: number): Promise<ProgressData>;
  addMistake(
    item: Omit<MistakeItem, 'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'> & {
      imageDataUrl?: string;
    },
  ): Promise<MistakeItem[]>;
  updateMistake(id: string, patch: Partial<MistakeItem>): Promise<MistakeItem[]>;
  deleteMistake(id: string): Promise<MistakeItem[]>;
  saveAiMessages(messages: AiChatMessage[]): Promise<void>;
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
  restoreClipboard(): Promise<void>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
  getWindowState(): Promise<{ isMaximized: boolean }>;
  onWindowStateChange(listener: (state: { isMaximized: boolean }) => void): () => void;
  onScheduleExternalUpdate(listener: (payload: { schedule: ScheduleData; config: StudioConfig }) => void): () => void;
}

declare global {
  interface Window {
    study: StudyApi;
  }
}
