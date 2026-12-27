/**
 * ============================================================================
 * [PART P04 · Secure Preload IPC Bridge]  electron/preload.ts
 * ----------------------------------------------------------------------------
 * 职责：运行在渲染进程启动前的隔离沙箱里，通过 contextBridge 把主进程能力安全挂载到
 *       window.study，确保前端页面无法直接访问 Node.js 文件系统。
 * 改造指南：新增 API 时，保持通道名与 electron/main.ts 中的 ipcMain.handle 一致。
 * ============================================================================
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { StudyApi } from '../src/types/ipc';
import type { ScheduleData, StudioConfig } from '../src/types/studio';

const api: StudyApi = {
  bootstrap: () => ipcRenderer.invoke('study:bootstrap'),
  pickStudyFolders: () => ipcRenderer.invoke('study:pickStudyFolders'),
  pickAndImportScheduleFile: () => ipcRenderer.invoke('study:pickAndImportScheduleFile'),
  rescanLibrary: () => ipcRenderer.invoke('study:rescanLibrary'),
  loadSampleSchedule: () => ipcRenderer.invoke('study:loadSampleSchedule'),
  importScheduleJson: (rawJson) => ipcRenderer.invoke('study:importScheduleJson', rawJson),
  mutateSchedule: (action) => ipcRenderer.invoke('study:mutateSchedule', action),
  saveCustomBoard: (tabId, cards) => ipcRenderer.invoke('study:saveCustomBoard', tabId, cards),
  saveResources: (items) => ipcRenderer.invoke('study:saveResources', items),
  resolveBiliCourse: (urlOrBvid) => ipcRenderer.invoke('study:resolveBiliCourse', urlOrBvid),
  importBiliCourseSchedule: (options) =>
    ipcRenderer.invoke('study:importBiliCourseSchedule', options),
  openYouTubeLogin: () => ipcRenderer.invoke('study:openYouTubeLogin'),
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
  addVideoNote: (videoId, timestampSec, text) =>
    ipcRenderer.invoke('study:addVideoNote', videoId, timestampSec, text),
  deleteVideoNote: (noteId) => ipcRenderer.invoke('study:deleteVideoNote', noteId),
  addFocusSeconds: (date, deltaSec) =>
    ipcRenderer.invoke('study:addFocusSeconds', date, deltaSec),
  addMistake: (item) => ipcRenderer.invoke('study:addMistake', item),
  updateMistake: (id, patch) => ipcRenderer.invoke('study:updateMistake', id, patch),
  deleteMistake: (id) => ipcRenderer.invoke('study:deleteMistake', id),
  saveAiMessages: (messages) => ipcRenderer.invoke('study:saveAiMessages', messages),
  openExternalFile: (filePath) => ipcRenderer.invoke('study:openExternalFile', filePath),
  openDataFolder: () => ipcRenderer.invoke('study:openDataFolder'),
  prepareAskAi: (payload) => ipcRenderer.invoke('study:prepareAskAi', payload),
  setClipboardText: (text) => ipcRenderer.invoke('study:setClipboardText', text),
  restoreClipboard: () => ipcRenderer.invoke('study:restoreClipboard'),
  windowControl: (action) => ipcRenderer.invoke('study:windowControl', action),
  getWindowState: () => ipcRenderer.invoke('study:getWindowState'),

  onWindowStateChange: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      state: { isMaximized: boolean },
    ): void => {
      listener(state);
    };
    ipcRenderer.on('study:window-state', handler);
    return () => ipcRenderer.removeListener('study:window-state', handler);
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
