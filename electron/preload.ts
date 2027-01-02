/**
 * ============================================================================
 * [PART P04 · Secure Preload IPC Bridge]  electron/preload.ts
 * ----------------------------------------------------------------------------
 * 职责：运行在渲染进程启动前的隔离沙箱里，通过 contextBridge 把主进程能力安全挂载到
 *       window.study，确保前端页面无法直接访问 Node.js 文件系统。
 * 改造指南：新增 API 时，保持通道名与 electron/ipc/registerHandlers.ts 中的
 *          ipcMain.handle 一致（契约见 src/types/ipc.ts）。
 * ============================================================================
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { StudyApi } from '../src/types/ipc';
import type {
  BridgeCommand,
  ScheduleData,
  StudioConfig,
  UserPluginRecord,
} from '../src/types/studio';

const api: StudyApi = {
  bootstrap: () => ipcRenderer.invoke('study:bootstrap'),
  pickStudyFolders: () => ipcRenderer.invoke('study:pickStudyFolders'),
  pickAndImportScheduleFile: () => ipcRenderer.invoke('study:pickAndImportScheduleFile'),
  rescanLibrary: () => ipcRenderer.invoke('study:rescanLibrary'),
  loadSampleSchedule: () => ipcRenderer.invoke('study:loadSampleSchedule'),
  importScheduleJson: (rawJson) => ipcRenderer.invoke('study:importScheduleJson', rawJson),
  mutateSchedule: (action) => ipcRenderer.invoke('study:mutateSchedule', action),
  saveCustomBoard: (tabId, cards) => ipcRenderer.invoke('study:saveCustomBoard', tabId, cards),
  loadNotesWorkspace: () => ipcRenderer.invoke('study:loadNotesWorkspace'),
  saveNotesWorkspace: (data) => ipcRenderer.invoke('study:saveNotesWorkspace', data),
  saveNoteImage: (dataUrl) => ipcRenderer.invoke('study:saveNoteImage', dataUrl),
  exportNoteMarkdown: (title, markdown) =>
    ipcRenderer.invoke('study:exportNoteMarkdown', title, markdown),
  resolveBiliCourse: (urlOrBvid) => ipcRenderer.invoke('study:resolveBiliCourse', urlOrBvid),
  importBiliCourseSchedule: (options) =>
    ipcRenderer.invoke('study:importBiliCourseSchedule', options),
  importTaskDraft: (options) => ipcRenderer.invoke('study:importTaskDraft', options),
  importFiles: (filePaths) => ipcRenderer.invoke('study:importFiles', filePaths),
  pickAndImportFiles: (filterKind) => ipcRenderer.invoke('study:pickAndImportFiles', filterKind),
  listUserPlugins: () => ipcRenderer.invoke('study:listUserPlugins'),
  openPluginsFolder: () => ipcRenderer.invoke('study:openPluginsFolder'),
  scaffoldUserPlugin: (input) => ipcRenderer.invoke('study:scaffoldUserPlugin', input),
  installAiHtmlPlugin: (input) => ipcRenderer.invoke('study:installAiHtmlPlugin', input),
  deleteUserPlugin: (pluginId) => ipcRenderer.invoke('study:deleteUserPlugin', pluginId),
  getDshStatus: () => ipcRenderer.invoke('study:getDshStatus'),
  updateDshBridge: (patch) => ipcRenderer.invoke('study:updateDshBridge', patch),
  installDshSkill: () => ipcRenderer.invoke('study:installDshSkill'),
  uninstallDshSkill: () => ipcRenderer.invoke('study:uninstallDshSkill'),
  syncActiveContext: (ctx) => ipcRenderer.invoke('study:syncActiveContext', ctx),
  exportBackup: () => ipcRenderer.invoke('study:exportBackup'),
  importBackup: () => ipcRenderer.invoke('study:importBackup'),
  updateConfig: (patch, regenerateSchedule) =>
    ipcRenderer.invoke('study:updateConfig', patch, regenerateSchedule),
  toggleBlockDone: (date, blockId, done, actualMin) =>
    ipcRenderer.invoke('study:toggleBlockDone', date, blockId, done, actualMin),
  toggleLowEnergyDay: (date, enable) =>
    ipcRenderer.invoke('study:toggleLowEnergyDay', date, enable),
  undoSchedule: () => ipcRenderer.invoke('study:undoSchedule'),
  saveVideoProgress: (videoId, currentSec, durationSec, completed) =>
    ipcRenderer.invoke('study:saveVideoProgress', videoId, currentSec, durationSec, completed),
  savePdfPage: (bookId, page) => ipcRenderer.invoke('study:savePdfPage', bookId, page),
  addVideoNote: (videoId, timestampSec, text, meta) =>
    ipcRenderer.invoke('study:addVideoNote', videoId, timestampSec, text, meta),
  deleteVideoNote: (noteId) => ipcRenderer.invoke('study:deleteVideoNote', noteId),
  addFocusSeconds: (date, deltaSec) =>
    ipcRenderer.invoke('study:addFocusSeconds', date, deltaSec),
  addMistake: (item) => ipcRenderer.invoke('study:addMistake', item),
  updateMistake: (id, patch) => ipcRenderer.invoke('study:updateMistake', id, patch),
  deleteMistake: (id) => ipcRenderer.invoke('study:deleteMistake', id),
  deleteMistakesBatch: (ids) => ipcRenderer.invoke('study:deleteMistakesBatch', ids),
  saveAiMessages: (messages) => ipcRenderer.invoke('study:saveAiMessages', messages),
  loadAiMemory: () => ipcRenderer.invoke('study:loadAiMemory'),
  saveAiMemory: (data) => ipcRenderer.invoke('study:saveAiMemory', data),
  openExternalFile: (filePath) => ipcRenderer.invoke('study:openExternalFile', filePath),
  openDataFolder: () => ipcRenderer.invoke('study:openDataFolder'),
  prepareAskAi: (payload) => ipcRenderer.invoke('study:prepareAskAi', payload),
  setClipboardText: (text) => ipcRenderer.invoke('study:setClipboardText', text),
  readClipboardText: () => ipcRenderer.invoke('study:readClipboardText'),
  restoreClipboard: () => ipcRenderer.invoke('study:restoreClipboard'),
  listCaptureSources: () => ipcRenderer.invoke('study:listCaptureSources'),
  captureSourceImage: (sourceId) => ipcRenderer.invoke('study:captureSourceImage', sourceId),
  windowControl: (action) => ipcRenderer.invoke('study:windowControl', action),
  getWindowState: () => ipcRenderer.invoke('study:getWindowState'),

  onPluginsChanged: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      plugins: UserPluginRecord[],
    ): void => {
      listener(plugins);
    };
    ipcRenderer.on('study:plugins-changed', handler);
    return () => ipcRenderer.removeListener('study:plugins-changed', handler);
  },

  onBridgeCommand: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, cmd: BridgeCommand): void => {
      listener(cmd);
    };
    ipcRenderer.on('study:bridge-command', handler);
    return () => ipcRenderer.removeListener('study:bridge-command', handler);
  },

  onWindowStateChange: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      state: { isMaximized: boolean; isFullScreen: boolean },
    ): void => {
      listener(state);
    };
    ipcRenderer.on('study:window-state', handler);
    return () => ipcRenderer.removeListener('study:window-state', handler);
  },

  onGuestShortcut: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      action: 'capture' | 'toggle-ai' | 'command-palette' | 'toggle-quick-note' | 'escape',
    ): void => {
      listener(action);
    };
    ipcRenderer.on('study:guest-shortcut', handler);
    return () => ipcRenderer.removeListener('study:guest-shortcut', handler);
  },

  onScheduleExternalUpdate: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { schedule: ScheduleData; config: StudioConfig },
    ): void => {
      listener(payload);
    };
    ipcRenderer.on('study:schedule-external-update', handler);
    return () => ipcRenderer.removeListener('study:schedule-external-update', handler);
  },
};

contextBridge.exposeInMainWorld('study', api);
