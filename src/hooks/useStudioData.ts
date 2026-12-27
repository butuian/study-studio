/**
 * ============================================================================
 * [PART P11 · Central Studio Data Hook]  src/hooks/useStudioData.ts
 * ----------------------------------------------------------------------------
 * 职责：整个前端的单一数据中枢。封装 window.study.* 的全部 IPC 读写、
 *       主题/外观 CSS 变量同步、乐观更新、以及外部 AI 改写 schedule.json 的热更新监听。
 * 改造指南：所有子视图尽量通过 App.tsx 从这里拿数据与回调函数，不要在子组件里散落直接调用 IPC。
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  AiChatMessage,
  AskAiPayload,
  BiliScheduleImportOptions,
  CatalogData,
  CustomBoardCard,
  CustomBoardsData,
  CustomTabItem,
  MistakeItem,
  ProgressData,
  ResourceLinkItem,
  ScheduleData,
  ScheduleMutationAction,
  StudioConfig,
  StudioConfigPatch,
  StudySceneId,
  ThemeMode,
} from '../types/studio';
import { applyAppearanceToDocument, DEFAULT_APPEARANCE } from '../lib/appearance';
import { getSceneMeta } from '../lib/scenes';

export type ResolvedTheme = 'paper' | 'ink';

export type NewMistakeInput = Omit<
  MistakeItem,
  'id' | 'createdAt' | 'reviewCount' | 'nextReviewDate' | 'mastered'
> & { imageDataUrl?: string };

export interface AskAiResult {
  copiedImage: boolean;
  copiedText: boolean;
  imageDataUrl?: string;
  savedMistakeId?: string;
  contextPreview: string;
}

export interface StudioDataState {
  loading: boolean;
  mediaOrigin: string;
  dataDir: string;
  projectDir: string;
  config: StudioConfig | null;
  catalog: CatalogData | null;
  schedule: ScheduleData | null;
  progress: ProgressData | null;
  mistakes: MistakeItem[];
  aiMessages: AiChatMessage[];
  customBoards: CustomBoardsData;
  resources: ResourceLinkItem[];
  resolvedTheme: ResolvedTheme;
  schedulePulseKey: number;
  pickAndAddFolders: () => Promise<void>;
  pickAndImportScheduleFile: () => Promise<boolean>;
  removeFolder: (folderPath: string) => Promise<void>;
  rescan: () => Promise<void>;
  loadSampleSchedule: () => Promise<void>;
  importScheduleJson: (rawJson: string) => Promise<boolean>;
  importBiliCourseSchedule: (options: BiliScheduleImportOptions) => Promise<boolean>;
  reloadAll: () => Promise<void>;
  mutateSchedule: (action: ScheduleMutationAction, toastLabel?: string) => Promise<void>;
  updateConfig: (patch: StudioConfigPatch, regenerateSchedule?: boolean) => Promise<void>;
  applyScenePreset: (scene: StudySceneId, includeRecommendedTabs?: boolean) => Promise<void>;
  addCustomTab: (tab: Omit<CustomTabItem, 'id'>) => Promise<CustomTabItem | null>;
  removeCustomTab: (tabId: string) => Promise<void>;
  saveCustomBoard: (tabId: string, cards: CustomBoardCard[]) => Promise<void>;
  saveResources: (items: ResourceLinkItem[]) => Promise<void>;
  toggleBlockDone: (date: string, blockId: string, done: boolean, actualMin?: number) => Promise<void>;
  toggleLowEnergy: (date: string, enable: boolean) => Promise<void>;
  undoSchedule: () => Promise<void>;
  saveVideoProgress: (
    videoId: string,
    currentSec: number,
    durationSec: number,
    completed?: boolean,
  ) => Promise<void>;
  savePdfPage: (bookId: string, page: number) => Promise<void>;
  addVideoNote: (videoId: string, timestampSec: number, text: string) => Promise<void>;
  deleteVideoNote: (noteId: string) => Promise<void>;
  addFocusSeconds: (date: string, deltaSec: number) => Promise<void>;
  addMistake: (item: NewMistakeInput) => Promise<void>;
  updateMistake: (id: string, patch: Partial<MistakeItem>) => Promise<void>;
  deleteMistake: (id: string) => Promise<void>;
  setAndSaveAiMessages: (messages: AiChatMessage[]) => void;
  askAi: (payload: AskAiPayload) => Promise<AskAiResult>;
}

function resolveThemeMode(mode: ThemeMode, now: Date): ResolvedTheme {
  if (mode === 'paper') return 'paper';
  if (mode === 'ink') return 'ink';
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 7 * 60 && minutes < 20 * 60 + 30 ? 'paper' : 'ink';
}

export function useStudioData(): StudioDataState {
  const [loading, setLoading] = useState(true);
  const [mediaOrigin, setMediaOrigin] = useState('');
  const [dataDir, setDataDir] = useState('');
  const [projectDir, setProjectDir] = useState('');
  const [config, setConfig] = useState<StudioConfig | null>(null);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([]);
  const [customBoards, setCustomBoards] = useState<CustomBoardsData>({});
  const [resources, setResources] = useState<ResourceLinkItem[]>([]);
  const [schedulePulseKey, setSchedulePulseKey] = useState(0);
  const [clockTick, setClockTick] = useState(0);

  const themeMode: ThemeMode = config?.theme ?? 'ink';

  const resolvedTheme = useMemo<ResolvedTheme>(() => {
    void clockTick;
    return resolveThemeMode(themeMode, new Date());
  }, [themeMode, clockTick]);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    applyAppearanceToDocument(resolvedTheme, config?.appearance ?? DEFAULT_APPEARANCE);
  }, [resolvedTheme, config?.appearance]);

  useEffect(() => {
    if (themeMode !== 'auto') return;
    const timer = window.setInterval(() => setClockTick((t) => t + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [themeMode]);

  const undoSchedule = useCallback(async () => {
    try {
      const restored = await window.study.undoSchedule();
      if (restored) {
        setSchedule(restored);
        setSchedulePulseKey((k) => k + 1);
        toast.success('已撤销排期变更');
      }
    } catch (err) {
      toast.error(`撤销失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const undoScheduleRef = useRef(undoSchedule);
  undoScheduleRef.current = undoSchedule;

  useEffect(() => {
    let active = true;
    window.study
      .bootstrap()
      .then((boot) => {
        if (!active) return;
        setMediaOrigin(boot.mediaOrigin);
        setDataDir(boot.dataDir);
        setProjectDir(boot.projectDir ?? '');
        setConfig(boot.config);
        setCatalog(boot.catalog);
        setSchedule(boot.schedule);
        setProgress(boot.progress);
        setMistakes(boot.mistakes);
        setAiMessages(boot.aiMessages ?? []);
        setCustomBoards(boot.customBoards ?? {});
        setResources(boot.resources ?? []);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        toast.error(`初始化失败：${err instanceof Error ? err.message : String(err)}`);
      });

    const unsubSchedule = window.study.onScheduleExternalUpdate((payload) => {
      if (!active) return;
      setConfig(payload.config);
      setSchedule((prev) => {
        const changed = !prev || prev.updatedAt !== payload.schedule.updatedAt;
        if (changed) {
          setSchedulePulseKey((k) => k + 1);
          toast('检测到外部排期更新', {
            action: {
              label: '撤销',
              onClick: () => void undoScheduleRef.current(),
            },
          });
        }
        return payload.schedule;
      });
    });

    return () => {
      active = false;
      unsubSchedule();
    };
  }, []);

  const updateConfig = useCallback(
    async (patch: StudioConfigPatch, regenerateSchedule = false) => {
      setConfig((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          ...patch,
          ratios: patch.ratios ? { ...prev.ratios, ...patch.ratios } : prev.ratios,
          appearance: patch.appearance
            ? { ...DEFAULT_APPEARANCE, ...prev.appearance, ...patch.appearance }
            : prev.appearance,
          ai: patch.ai ? { ...prev.ai, ...patch.ai } : prev.ai,
        };
      });
      const res = await window.study.updateConfig(patch, regenerateSchedule);
      setConfig(res.config);
      setSchedule(res.schedule);
      if (regenerateSchedule || patch.roots) {
        const boot = await window.study.bootstrap();
        setCatalog(boot.catalog);
        setSchedulePulseKey((k) => k + 1);
      }
    },
    [],
  );

  const pickAndAddFolders = useCallback(async () => {
    const picked = await window.study.pickStudyFolders();
    if (!picked.length) return;
    const prevRoots = config?.roots ?? [];
    const merged = Array.from(new Set([...prevRoots, ...picked]));
    const res = await window.study.updateConfig({ roots: merged }, true);
    setConfig(res.config);
    setSchedule(res.schedule);
    const boot = await window.study.bootstrap();
    setCatalog(boot.catalog);
    setSchedulePulseKey((k) => k + 1);
    toast.success(
      `已导入：${boot.catalog.stats.videoCount} 节视频 · ${boot.catalog.stats.bookCount} 份 PDF`,
    );
  }, [config?.roots]);

  const removeFolder = useCallback(
    async (folderPath: string) => {
      const nextRoots = (config?.roots ?? []).filter((r) => r !== folderPath);
      const res = await window.study.updateConfig({ roots: nextRoots }, true);
      setConfig(res.config);
      setSchedule(res.schedule);
      const boot = await window.study.bootstrap();
      setCatalog(boot.catalog);
      setSchedulePulseKey((k) => k + 1);
    },
    [config?.roots],
  );

  const rescan = useCallback(async () => {
    const res = await window.study.rescanLibrary();
    setCatalog(res.catalog);
    setSchedule(res.schedule);
    setSchedulePulseKey((k) => k + 1);
    toast.success(
      `已重扫：${res.catalog.stats.videoCount} 节视频 · ${res.catalog.stats.bookCount} 份文档`,
    );
  }, []);

  const reloadAll = useCallback(async () => {
    const boot = await window.study.bootstrap();
    setMediaOrigin(boot.mediaOrigin);
    setDataDir(boot.dataDir);
    setProjectDir(boot.projectDir ?? '');
    setConfig(boot.config);
    setCatalog(boot.catalog);
    setSchedule(boot.schedule);
    setProgress(boot.progress);
    setMistakes(boot.mistakes);
    setAiMessages(boot.aiMessages ?? []);
    setCustomBoards(boot.customBoards ?? {});
    setResources(boot.resources ?? []);
    setSchedulePulseKey((k) => k + 1);
  }, []);

  const loadSampleSchedule = useCallback(async () => {
    const res = await window.study.loadSampleSchedule();
    setCatalog(res.catalog);
    setSchedule(res.schedule);
    setSchedulePulseKey((k) => k + 1);
    toast.success('已载入 7 天示例计划与演示视频');
  }, []);

  const mutateSchedule = useCallback(
    async (action: ScheduleMutationAction, toastLabel?: string) => {
      const next = await window.study.mutateSchedule(action);
      setSchedule(next);
      setSchedulePulseKey((k) => k + 1);
      toast.success(toastLabel || '任务排期已调整', {
        action: {
          label: '撤销',
          onClick: () => void undoScheduleRef.current(),
        },
      });
    },
    [],
  );

  const importBiliCourseSchedule = useCallback(
    async (options: BiliScheduleImportOptions): Promise<boolean> => {
      try {
        const next = await window.study.importBiliCourseSchedule(options);
        setSchedule(next);
        setSchedulePulseKey((k) => k + 1);
        const tag =
          options.preview.platform === 'youtube'
            ? 'YouTube'
            : options.preview.platform === 'bilibili'
              ? 'B 站'
              : '网页';
        toast.success(`已将 ${tag} 课程《${options.preview.title.slice(0, 18)}》同步进「今日」与「计划」`, {
          action: {
            label: '撤销',
            onClick: () => void undoScheduleRef.current(),
          },
        });
        return true;
      } catch (err) {
        toast.error(`课程排期导入失败：${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },
    [],
  );

  const saveResources = useCallback(async (items: ResourceLinkItem[]) => {
    setResources(items);
    const updated = await window.study.saveResources(items);
    setResources(updated);
  }, []);

  const importScheduleJson = useCallback(async (rawJson: string): Promise<boolean> => {
    try {
      const next = await window.study.importScheduleJson(rawJson);
      setSchedule(next);
      setSchedulePulseKey((k) => k + 1);
      toast.success(`已应用 AI 计划（共 ${next.days.length} 天）`, {
        action: {
          label: '撤销',
          onClick: () => void undoScheduleRef.current(),
        },
      });
      return true;
    } catch (err) {
      toast.error(`导入计划失败：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, []);

  const pickAndImportScheduleFile = useCallback(async (): Promise<boolean> => {
    try {
      const next = await window.study.pickAndImportScheduleFile();
      if (!next) return false;
      setSchedule(next);
      setSchedulePulseKey((k) => k + 1);
      toast.success(`已从文件导入学习计划（共 ${next.days.length} 天）`, {
        action: {
          label: '撤销',
          onClick: () => void undoScheduleRef.current(),
        },
      });
      return true;
    } catch (err) {
      toast.error(`导入文件失败：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, []);

  const applyScenePreset = useCallback(
    async (scene: StudySceneId, includeRecommendedTabs = false) => {
      const meta = getSceneMeta(scene);
      const patch: StudioConfigPatch = {
        scene,
        workspaceName: meta.defaultWorkspaceName,
        goalTitle: meta.defaultGoalTitle,
      };
      if (includeRecommendedTabs) {
        const existing = config?.customTabs ?? [];
        const existingTitles = new Set(existing.map((t) => t.title));
        const additions: CustomTabItem[] = meta.recommendedTabs
          .filter((t) => !existingTitles.has(t.title))
          .map((t, idx) => ({
            ...t,
            id: `tab_${scene}_${idx + 1}_${Date.now().toString(36)}`,
          }));
        patch.customTabs = [...existing, ...additions];
      }
      await updateConfig(patch, false);
    },
    [config?.customTabs, updateConfig],
  );

  const addCustomTab = useCallback(
    async (tab: Omit<CustomTabItem, 'id'>): Promise<CustomTabItem | null> => {
      const created: CustomTabItem = {
        ...tab,
        id: `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      };
      const nextTabs = [...(config?.customTabs ?? []), created];
      await updateConfig({ customTabs: nextTabs }, false);
      toast.success(`已添加栏目「${created.title}」`);
      return created;
    },
    [config?.customTabs, updateConfig],
  );

  const removeCustomTab = useCallback(
    async (tabId: string) => {
      const nextTabs = (config?.customTabs ?? []).filter((t) => t.id !== tabId);
      await updateConfig({ customTabs: nextTabs }, false);
    },
    [config?.customTabs, updateConfig],
  );

  const saveCustomBoard = useCallback(async (tabId: string, cards: CustomBoardCard[]) => {
    setCustomBoards((prev) => ({ ...prev, [tabId]: cards }));
    const updated = await window.study.saveCustomBoard(tabId, cards);
    setCustomBoards(updated);
  }, []);

  const toggleBlockDone = useCallback(
    async (date: string, blockId: string, done: boolean, actualMin?: number) => {
      let previous: ScheduleData | null = null;
      setSchedule((prev) => {
        if (!prev) return prev;
        previous = prev;
        let delta = 0;
        const nextDays = prev.days.map((day) => {
          if (day.date !== date) return day;
          return {
            ...day,
            blocks: day.blocks.map((block) => {
              if (block.id !== blockId) return block;
              if (block.done !== done) delta = done ? 1 : -1;
              return { ...block, done, actualMin: actualMin ?? block.actualMin };
            }),
          };
        });
        return {
          ...prev,
          summary: {
            ...prev.summary,
            completedBlocks: Math.max(0, prev.summary.completedBlocks + delta),
          },
          days: nextDays,
        };
      });

      try {
        const updated = await window.study.toggleBlockDone(date, blockId, done, actualMin);
        setSchedule(updated);
      } catch (err) {
        if (previous) setSchedule(previous);
        toast.error(`更新打卡状态失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [],
  );

  const toggleLowEnergy = useCallback(async (date: string, enable: boolean) => {
    try {
      const updated = await window.study.toggleLowEnergyDay(date, enable);
      setSchedule(updated);
      setSchedulePulseKey((k) => k + 1);
    } catch (err) {
      toast.error(`切换低电量模式失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const saveVideoProgress = useCallback(
    async (videoId: string, currentSec: number, durationSec: number, completed?: boolean) => {
      const updated = await window.study.saveVideoProgress(videoId, currentSec, durationSec, completed);
      setProgress(updated);
    },
    [],
  );

  const savePdfPage = useCallback(async (bookId: string, page: number) => {
    const updated = await window.study.savePdfPage(bookId, page);
    setProgress(updated);
  }, []);

  const addVideoNote = useCallback(async (videoId: string, timestampSec: number, text: string) => {
    const notes = await window.study.addVideoNote(videoId, timestampSec, text);
    setProgress((prev) => (prev ? { ...prev, notes } : prev));
  }, []);

  const deleteVideoNote = useCallback(async (noteId: string) => {
    const notes = await window.study.deleteVideoNote(noteId);
    setProgress((prev) => (prev ? { ...prev, notes } : prev));
  }, []);

  const addFocusSeconds = useCallback(async (date: string, deltaSec: number) => {
    if (deltaSec <= 0) return;
    const updated = await window.study.addFocusSeconds(date, deltaSec);
    setProgress(updated);
  }, []);

  const addMistake = useCallback(async (item: NewMistakeInput) => {
    const nextList = await window.study.addMistake(item);
    setMistakes(nextList);
  }, []);

  const updateMistake = useCallback(async (id: string, patch: Partial<MistakeItem>) => {
    const nextList = await window.study.updateMistake(id, patch);
    setMistakes(nextList);
  }, []);

  const deleteMistake = useCallback(async (id: string) => {
    const nextList = await window.study.deleteMistake(id);
    setMistakes(nextList);
  }, []);

  const setAndSaveAiMessages = useCallback((messages: AiChatMessage[]) => {
    const trimmed = messages.slice(-80);
    setAiMessages(trimmed);
    void window.study.saveAiMessages(trimmed);
  }, []);

  const askAi = useCallback(async (payload: AskAiPayload): Promise<AskAiResult> => {
    const res = await window.study.prepareAskAi(payload);
    if (res.savedMistakeId) {
      window.study
        .bootstrap()
        .then((boot) => setMistakes(boot.mistakes))
        .catch(() => undefined);
    }
    return res;
  }, []);

  return useMemo(
    () => ({
      loading,
      mediaOrigin,
      dataDir,
      projectDir,
      config,
      catalog,
      schedule,
      progress,
      mistakes,
      aiMessages,
      customBoards,
      resources,
      resolvedTheme,
      schedulePulseKey,
      pickAndAddFolders,
      pickAndImportScheduleFile,
      removeFolder,
      rescan,
      loadSampleSchedule,
      importScheduleJson,
      importBiliCourseSchedule,
      reloadAll,
      mutateSchedule,
      updateConfig,
      applyScenePreset,
      addCustomTab,
      removeCustomTab,
      saveCustomBoard,
      saveResources,
      toggleBlockDone,
      toggleLowEnergy,
      undoSchedule,
      saveVideoProgress,
      savePdfPage,
      addVideoNote,
      deleteVideoNote,
      addFocusSeconds,
      addMistake,
      updateMistake,
      deleteMistake,
      setAndSaveAiMessages,
      askAi,
    }),
    [
      loading,
      mediaOrigin,
      dataDir,
      projectDir,
      config,
      catalog,
      schedule,
      progress,
      mistakes,
      aiMessages,
      customBoards,
      resources,
      resolvedTheme,
      schedulePulseKey,
      pickAndAddFolders,
      pickAndImportScheduleFile,
      removeFolder,
      rescan,
      loadSampleSchedule,
      importScheduleJson,
      importBiliCourseSchedule,
      reloadAll,
      mutateSchedule,
      updateConfig,
      applyScenePreset,
      addCustomTab,
      removeCustomTab,
      saveCustomBoard,
      saveResources,
      toggleBlockDone,
      toggleLowEnergy,
      undoSchedule,
      saveVideoProgress,
      savePdfPage,
      addVideoNote,
      deleteVideoNote,
      addFocusSeconds,
      addMistake,
      updateMistake,
      deleteMistake,
      setAndSaveAiMessages,
      askAi,
    ],
  );
}
