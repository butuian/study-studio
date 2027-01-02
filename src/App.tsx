/**
 * ============================================================================
 * [PART P12 · Root Application Shell]  src/App.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 在启动早期幂等注册内置导入器与内置插件，并用 <StudyContextProvider>
 *      包裹主应用（仅在启用 DSH Bridge 且开启上下文同步时才向 DSH 推送）；
 *   2. 组装 v2.0 桌面客户端外壳：TitleBar + SidebarRail + Keep-Alive 主工作区 +
 *      右侧 AiDrawer + 工作台工坊 / 统一导入 / 新手引导 / 顺延 / 设置模态框；
 *   3. 核心导航收口为「计划 / 放映室 / 资料与文档 / 复盘库」，自定义栏目与
 *      用户插件由插件注册表驱动挂载，任意插件异常都被 PluginErrorBoundary 隔离；
 *   4. 处理快捷键、专注计时、DSH Bridge 指令（jump-lesson / open-tab / add-note /
 *      toast）与全局拖拽文件导入。
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import type {
  AskAiPayload,
  BiliCoursePreview,
  CaptureRect,
  DayPlan,
  DshBridgeStatus,
  FocusTarget,
  MistakeJumpSignal,
  MistakesFilterTab,
  NavTab,
  NoteBlock,
  NoteJumpSignal,
  NotePage,
  PlanSubTab,
  StudioConfigPatch,
  StudySubTab,
  TaskBlock,
  TopBarTabItem,
  VideoSubTab,
} from './types/studio';
import { todayIso } from './lib/format';
import { isMistakeDue } from './lib/fsrs';
import {
  appendDistilledBlocksToWorkspace,
  distillQaToNoteBlocks,
  extractDistillSourceFromStudyContext,
  heuristicDistillQaToBlocks,
} from './lib/aiDistill';
import { resolveWikiTargetPage } from './lib/knowledgeGraph';
import { getSceneMeta } from './lib/scenes';
import { matchesShortcut, resolveShortcutMap } from './lib/shortcuts';
import { markdownToNoteBlocks } from './lib/notionAi';
import { upsertAiMemoryItem } from './lib/aiMemory';
import type { WorkspaceActionPlan } from './lib/aiWorkspaceActions';
import { I18nProvider, useI18n } from './lib/i18n';
import { VIEW_SWAP_TRANSITION } from './lib/motion';
import { useStudioData, type StudioDataState } from './hooks/useStudioData';
import { useGestureDrawer } from './hooks/useGestureDrawer';
import {
  PluginErrorBoundary,
  StudyContextProvider,
  pluginRegistry,
  useStudyContext,
} from './core';
import { registerBuiltinImporters } from './importers';
import { registerBuiltinPlugins } from './plugins/builtinPlugins';
import { TitleBar } from './components/TitleBar';
import {
  SIDEBAR_WIDTH_COLLAPSED,
  SIDEBAR_WIDTH_EXPANDED,
  SidebarRail,
} from './components/SidebarRail';
import { PlanWorkspaceView } from './components/PlanWorkspaceView';
import { NotionNotesView } from './components/NotionNotesView';
import { VideoCinemaView } from './components/VideoCinemaView';
import { StudyReaderView } from './components/StudyReaderView';
import { MistakesView } from './components/MistakesView';
import { CustomTabView } from './components/CustomTabView';
import { OnboardingWizard } from './components/OnboardingWizard';
import { TaskRescheduleModal } from './components/TaskRescheduleModal';
import { UnifiedImportModal, type UnifiedImportTabId } from './components/UnifiedImportModal';
import { WorkshopModal, type WorkshopTabId } from './components/WorkshopModal';
import { SettingsModal, type SettingsSectionId } from './components/SettingsView';
import { AiDrawer, type AiAutoInjection } from './components/AiDrawer';
import { UserPluginView } from './plugins/UserPluginView';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { CommandPalette } from './components/common/CommandPalette';
import {
  WindowCaptureModal,
  type CaptureDeliveryAction,
} from './components/common/WindowCaptureModal';
import { RegionCaptureOverlay } from './components/RegionCaptureOverlay';
import { QuickNoteDrawer, type QuickNoteLessonInfo } from './components/common/QuickNoteDrawer';
import { AiMemoryModal } from './components/common/AiMemoryModal';
import { buildAiMemoryPromptBlock } from './lib/aiMemory';
import { buildAppHelpPromptBlock, type StudioDiagnosticCounts } from './lib/appHelpManual';

// 内置导入器与内置插件清单在模块加载时幂等注册一次（重复调用安全）
registerBuiltinImporters();
registerBuiltinPlugins();

const PLAN_TABS_ZH: TopBarTabItem[] = [
  { id: 'today', label: '今日执行' },
  { id: 'overview', label: '计划总览' },
  { id: 'calendar', label: '计划月历' },
];
const PLAN_TABS_EN: TopBarTabItem[] = [
  { id: 'today', label: 'Today' },
  { id: 'overview', label: 'All Plans' },
  { id: 'calendar', label: 'Calendar' },
];

const VIDEO_TABS_ZH: TopBarTabItem[] = [
  { id: 'local', label: '本地视频' },
  { id: 'bilibili', label: 'bilibili' },
];
const VIDEO_TABS_EN: TopBarTabItem[] = [
  { id: 'local', label: 'Local Video' },
  { id: 'bilibili', label: 'Bilibili' },
];

const STUDY_TABS_ZH: TopBarTabItem[] = [
  { id: 'textbook', label: '讲义' },
  { id: 'workbook', label: '练习' },
  { id: 'drill', label: '题库' },
  { id: 'answer', label: '解析' },
  { id: 'reference', label: '速查' },
  { id: 'all', label: '全部' },
];
const STUDY_TABS_EN: TopBarTabItem[] = [
  { id: 'textbook', label: 'Handouts' },
  { id: 'workbook', label: 'Exercises' },
  { id: 'drill', label: 'Drills' },
  { id: 'answer', label: 'Solutions' },
  { id: 'reference', label: 'Cheat Sheets' },
  { id: 'all', label: 'All' },
];

const MISTAKES_TABS_ZH: TopBarTabItem[] = [
  { id: 'all', label: '全部错题' },
  { id: 'due', label: '今日待复盘' },
  { id: 'unmastered', label: '未掌握' },
  { id: 'mastered', label: '已掌握' },
];
const MISTAKES_TABS_EN: TopBarTabItem[] = [
  { id: 'all', label: 'All Items' },
  { id: 'due', label: 'Due Today' },
  { id: 'unmastered', label: 'In Review' },
  { id: 'mastered', label: 'Mastered' },
];

const EMPTY_DSH_STATUS: DshBridgeStatus = {
  enabled: false,
  dshInstalled: false,
  localBridgeRunning: false,
  skillInstalled: false,
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const App: React.FC = () => {
  const studio = useStudioData();
  const dshAutoSync = Boolean(
    studio.config?.dshBridge?.enabled && studio.config?.dshBridge?.autoSyncContext,
  );
  return (
    <I18nProvider language={studio.config?.language ?? 'zh-CN'}>
      <StudyContextProvider dshAutoSync={dshAutoSync}>
        <AppShell studio={studio} />
      </StudyContextProvider>
    </I18nProvider>
  );
};

const AppShell: React.FC<{ studio: StudioDataState }> = ({ studio }) => {
  const { activeContext, setActiveNav } = useStudyContext();
  const { lang, isEn, t } = useI18n();

  const [activeTab, setActiveTab] = useState<NavTab>('plan');
  const [railExpanded, setRailExpanded] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('appearance');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingAutoChecked, setOnboardingAutoChecked] = useState(false);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [workshopInitialTab, setWorkshopInitialTab] = useState<WorkshopTabId>('plugins');
  const [aiMemoryModalOpen, setAiMemoryModalOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [unifiedImportOpen, setUnifiedImportOpen] = useState(false);
  const [unifiedImportTab, setUnifiedImportTab] = useState<UnifiedImportTabId>('bilibili');
  const [unifiedImportUrl, setUnifiedImportUrl] = useState('');
  const [unifiedImportPreview, setUnifiedImportPreview] = useState<BiliCoursePreview | null>(null);
  const [mountedWebTabIds, setMountedWebTabIds] = useState<string[]>([]);
  const [mountedPluginIds, setMountedPluginIds] = useState<string[]>([]);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [windowCaptureOpen, setWindowCaptureOpen] = useState(false);
  const [globalRegionCaptureOpen, setGlobalRegionCaptureOpen] = useState(false);
  const [regionPresetVideoRect, setRegionPresetVideoRect] = useState<CaptureRect | null>(null);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [cinemaExitFsSignal, setCinemaExitFsSignal] = useState(0);
  const [cinemaCaptureSignal, setCinemaCaptureSignal] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIso());

  const [planSubTab, setPlanSubTab] = useState<PlanSubTab>('today');
  const [videoSubTab, setVideoSubTab] = useState<VideoSubTab>('bilibili');
  const [studySubTab, setStudySubTab] = useState<StudySubTab>('textbook');
  const [mistakesFilter, setMistakesFilter] = useState<MistakesFilterTab>('all');

  const [videoTarget, setVideoTarget] = useState<FocusTarget | null>(null);
  const [studyTarget, setStudyTarget] = useState<FocusTarget | null>(null);
  const [pendingInjection, setPendingInjection] = useState<AiAutoInjection | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [focusNoteSignal, setFocusNoteSignal] = useState<NoteJumpSignal | null>(null);
  const [focusMistakeSignal, setFocusMistakeSignal] = useState<MistakeJumpSignal | null>(null);
  /** 从任务计划一键跳转到 Notion 笔记对应页面的信号 */
  const [focusTaskNoteSignal, setFocusTaskNoteSignal] = useState<{
    id: number;
    date: string;
    blockId: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [focusTimerRunning, setFocusTimerRunning] = useState(false);

  const drawer = useGestureDrawer({
    minWidth: 360,
    maxWidth: 680,
    defaultWidth: 420,
    initialOpen: false,
  });

  /* --------------------------- 插件 / 自定义栏目可见性 --------------------------- */

  const enabledPluginMap = studio.config?.plugins?.enabledPlugins ?? {};
  const registeredPlugins = pluginRegistry.listAll(enabledPluginMap);
  const isPluginOn = useCallback(
    (pluginId: string) => registeredPlugins.some((p) => p.manifest.id === pluginId && p.enabled),
    [registeredPlugins],
  );
  const enabledCustomTabs = {
    boards: isPluginOn('custom-boards'),
    webEmbeds: isPluginOn('web-embeds'),
  };
  const userSidebarPlugins = pluginRegistry
    .getBySlot('sidebar', enabledPluginMap)
    .filter((entry) => entry.origin === 'user');

  const activePluginId = activeTab.startsWith('plugin:') ? activeTab.slice('plugin:'.length) : null;
  const activePluginRecord = activePluginId
    ? studio.userPlugins.find((record) => record.manifest.id === activePluginId)
    : undefined;
  const activePluginEnabled = activePluginId
    ? registeredPlugins.some((p) => p.manifest.id === activePluginId && p.enabled)
    : true;

  /* --------------------------------- Effects --------------------------------- */

  useEffect(() => {
    let active = true;
    void window.study.getWindowState().then((st) => {
      if (active) {
        setIsMaximized(st.isMaximized);
        setIsFullScreen(Boolean(st.isFullScreen));
      }
    });
    const unsub = window.study.onWindowStateChange((st) => {
      setIsMaximized(st.isMaximized);
      setIsFullScreen(Boolean(st.isFullScreen));
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!studio.schedule || studio.schedule.days.length === 0) return;
    const today = todayIso();
    const hasSelected = studio.schedule.days.some((d) => d.date === selectedDate);
    if (!hasSelected) {
      const hasToday = studio.schedule.days.some((d) => d.date === today);
      setSelectedDate(hasToday ? today : studio.schedule.days[0].date);
    }
  }, [studio.schedule, selectedDate]);

  useEffect(() => {
    if (!focusTimerRunning) return;
    const interval = setInterval(() => {
      void studio.addFocusSeconds(todayIso(), 15);
    }, 15000);
    return () => clearInterval(interval);
  }, [focusTimerRunning, studio.addFocusSeconds]);

  useEffect(() => {
    const shortcuts = resolveShortcutMap(studio.config?.shortcuts);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (matchesShortcut(e, shortcuts.capture_region)) {
        e.preventDefault();
        if (globalRegionCaptureOpen) {
          setGlobalRegionCaptureOpen(false);
          setRegionPresetVideoRect(null);
        } else if (activeTab === 'video') {
          setCinemaCaptureSignal((n) => n + 1);
        } else {
          setRegionPresetVideoRect(null);
          setGlobalRegionCaptureOpen(true);
        }
      } else if (matchesShortcut(e, shortcuts.toggle_quick_note)) {
        e.preventDefault();
        setQuickNoteOpen((v) => !v);
      } else if (
        e.key === 'Escape' &&
        !commandPaletteOpen &&
        !windowCaptureOpen &&
        !globalRegionCaptureOpen &&
        !settingsOpen &&
        !workshopOpen &&
        !aiMemoryModalOpen &&
        !unifiedImportOpen &&
        !rescheduleOpen
      ) {
        if (quickNoteOpen) {
          e.preventDefault();
          setQuickNoteOpen(false);
        } else if (isFullScreen || activeTab === 'video') {
          setCinemaExitFsSignal((n) => n + 1);
          if (isFullScreen) {
            e.preventDefault();
            void window.study.windowControl('exit-fullscreen');
          }
        }
      } else if (matchesShortcut(e, shortcuts.command_palette)) {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      } else if (matchesShortcut(e, shortcuts.open_settings)) {
        e.preventDefault();
        setSettingsSection('appearance');
        setSettingsOpen((v) => !v);
      } else if (matchesShortcut(e, shortcuts.toggle_ai_drawer)) {
        e.preventDefault();
        drawer.toggle();
      } else if (matchesShortcut(e, shortcuts.toggle_sidebar)) {
        e.preventDefault();
        setRailExpanded((v) => !v);
      } else if (matchesShortcut(e, shortcuts.nav_plan)) {
        e.preventDefault();
        setActiveTab('plan');
      } else if (matchesShortcut(e, shortcuts.nav_notes)) {
        e.preventDefault();
        setActiveTab('notes');
      } else if (matchesShortcut(e, shortcuts.nav_video)) {
        e.preventDefault();
        setActiveTab('video');
      } else if (matchesShortcut(e, shortcuts.nav_study)) {
        e.preventDefault();
        setActiveTab('study');
      } else if (matchesShortcut(e, shortcuts.nav_mistakes)) {
        e.preventDefault();
        setActiveTab('mistakes');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    commandPaletteOpen,
    drawer,
    globalRegionCaptureOpen,
    isFullScreen,
    quickNoteOpen,
    rescheduleOpen,
    settingsOpen,
    studio.config?.shortcuts,
    unifiedImportOpen,
    windowCaptureOpen,
    workshopOpen,
    aiMemoryModalOpen,
  ]);

  // 接收来自 B 站等内嵌 <webview> 的快捷键透传（焦点在视频里也能照常截屏、随看随记、问 AI、一步 Esc 退全屏）
  useEffect(() => {
    let unsub: (() => void) | undefined;
    try {
      unsub = window.study.onGuestShortcut((action) => {
        if (action === 'capture') {
          if (globalRegionCaptureOpen) {
            setGlobalRegionCaptureOpen(false);
            setRegionPresetVideoRect(null);
          } else if (activeTab === 'video') {
            setCinemaCaptureSignal((n) => n + 1);
          } else {
            setRegionPresetVideoRect(null);
            setGlobalRegionCaptureOpen(true);
          }
        } else if (action === 'toggle-ai') {
          drawer.toggle();
        } else if (action === 'command-palette') {
          setCommandPaletteOpen((v) => !v);
        } else if (action === 'toggle-quick-note') {
          setQuickNoteOpen((v) => !v);
        } else if (action === 'escape') {
          if (commandPaletteOpen) {
            setCommandPaletteOpen(false);
          } else if (globalRegionCaptureOpen) {
            setGlobalRegionCaptureOpen(false);
            setRegionPresetVideoRect(null);
          } else if (windowCaptureOpen) {
            setWindowCaptureOpen(false);
          } else if (quickNoteOpen) {
            setQuickNoteOpen(false);
          } else {
            setCinemaExitFsSignal((n) => n + 1);
            void window.study.windowControl('exit-fullscreen');
          }
        }
      });
    } catch {
      unsub = undefined;
    }
    return () => unsub?.();
  }, [
    activeTab,
    commandPaletteOpen,
    drawer,
    globalRegionCaptureOpen,
    quickNoteOpen,
    windowCaptureOpen,
  ]);

  // 首次启动自动弹出一屏极简新手引导
  useEffect(() => {
    if (onboardingAutoChecked || studio.loading || !studio.config) return;
    setOnboardingAutoChecked(true);
    if (!studio.config.onboardingCompleted) {
      setOnboardingOpen(true);
    }
  }, [onboardingAutoChecked, studio.loading, studio.config]);

  // 根治 Windows Electron <webview> 隐藏层抢焦点导致「笔记/输入框偶尔卡住输不了字」的问题：
  // 切到原生交互视图或弹出浮层时，强行失焦离场 webview 并将 OS 级 WebContents 焦点交回主渲染进程
  useEffect(() => {
    const isNativeTextSurface =
      activeTab === 'notes' ||
      activeTab === 'plan' ||
      activeTab === 'mistakes' ||
      quickNoteOpen ||
      commandPaletteOpen ||
      settingsOpen ||
      workshopOpen ||
      aiMemoryModalOpen ||
      unifiedImportOpen ||
      rescheduleOpen;
    if (!isNativeTextSurface) return;
    try {
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl && (activeEl.tagName === 'WEBVIEW' || activeEl.tagName === 'IFRAME')) {
        activeEl.blur();
      }
      if (activeTab !== 'video') {
        document.querySelectorAll('webview').forEach((wv) => {
          try {
            (wv as HTMLElement).blur();
          } catch {
            // ignore
          }
        });
      }
      window.focus();
      void window.study.windowControl('focus-main');
    } catch {
      // ignore
    }
  }, [
    activeTab,
    commandPaletteOpen,
    quickNoteOpen,
    rescheduleOpen,
    settingsOpen,
    unifiedImportOpen,
    workshopOpen,
    aiMemoryModalOpen,
  ]);

  // 把当前主导航同步进全局学习上下文（插件与 DSH Bridge 可实时感知）
  useEffect(() => {
    setActiveNav(activeTab);
  }, [activeTab, setActiveNav]);

  // 当前用户插件被禁用或删除后，自动回落到「计划」
  useEffect(() => {
    if (!activePluginId) return;
    if (studio.loading) return;
    if (!activePluginRecord || !activePluginEnabled) {
      setActiveTab('plan');
    }
  }, [activePluginId, activePluginRecord, activePluginEnabled, studio.loading]);

  // 自定义栏目被删除、或对应内置插件（custom-boards / web-embeds）被关闭后自动回落
  useEffect(() => {
    if (!activeTab.startsWith('custom:')) return;
    const tabId = activeTab.slice('custom:'.length);
    const tab = (studio.config?.customTabs ?? []).find((t) => t.id === tabId);
    if (!tab) {
      setActiveTab('plan');
      return;
    }
    if (tab.kind === 'web' && !enabledCustomTabs.webEmbeds) {
      setActiveTab('plan');
    }
  }, [activeTab, studio.config?.customTabs, enabledCustomTabs.webEmbeds]);

  // 记录访问过的自定义网页栏目，保持后台常驻不重载
  useEffect(() => {
    if (!activeTab.startsWith('custom:') || !studio.config) return;
    const tabId = activeTab.slice('custom:'.length);
    const tab = (studio.config.customTabs ?? []).find((t) => t.id === tabId);
    if (tab && tab.kind === 'web') {
      setMountedWebTabIds((prev) => (prev.includes(tabId) ? prev : [...prev, tabId]));
    }
  }, [activeTab, studio.config]);

  // 记录访问过的用户插件，保持 Keep-Alive
  useEffect(() => {
    if (!activePluginId) return;
    setMountedPluginIds((prev) => (prev.includes(activePluginId) ? prev : [...prev, activePluginId]));
  }, [activePluginId]);

  const openUnifiedImport = useCallback(
    (tab?: UnifiedImportTabId, url?: string, preview?: BiliCoursePreview | null) => {
      setUnifiedImportTab(tab ?? 'bilibili');
      setUnifiedImportUrl(url ?? '');
      setUnifiedImportPreview(preview ?? null);
      setUnifiedImportOpen(true);
    },
    [],
  );

  // DSH Bridge / 本地桥接下发给渲染进程的指令
  useEffect(() => {
    let unsub: (() => void) | undefined;
    try {
      unsub = window.study.onBridgeCommand((cmd) => {
        switch (cmd.type) {
          case 'jump-lesson': {
            const { videoId, webUrl, seekSec } = cmd.payload;
            const target: FocusTarget = { mode: 'video' };
            if (videoId) target.videoId = videoId;
            if (webUrl) target.webUrl = webUrl;
            if (typeof seekSec === 'number' && Number.isFinite(seekSec)) {
              target.seekSec = Math.max(0, seekSec);
            }
            setVideoTarget(target);
            if (webUrl) setVideoSubTab('bilibili');
            else if (videoId) setVideoSubTab('local');
            setActiveTab('video');
            break;
          }
          case 'open-tab': {
            const raw = (cmd.payload.tab || '').trim();
            if (raw === 'plan' || raw === 'video' || raw === 'study' || raw === 'mistakes') {
              setActiveTab(raw);
            } else if (raw.startsWith('custom:') || raw.startsWith('plugin:')) {
              setActiveTab(raw as NavTab);
            } else if (raw === 'today') {
              setPlanSubTab('today');
              setActiveTab('plan');
            } else if (raw === 'roadmap') {
              setPlanSubTab('overview');
              setActiveTab('plan');
            } else if (raw === 'resources') {
              setActiveTab('study');
            }
            break;
          }
          case 'add-note': {
            const p = cmd.payload;
            if (p.text && p.text.trim()) {
              void studio
                .addVideoNote(p.videoId, p.timestampSec, p.text, {
                  source: p.source,
                  webUrl: p.webUrl,
                  lessonTitle: p.lessonTitle,
                })
                .catch(() => {
                  void studio.refreshProgressAndMistakes().catch(() => undefined);
                });
            } else {
              void studio.refreshProgressAndMistakes().catch(() => undefined);
            }
            break;
          }
          case 'toast': {
            const { level, message } = cmd.payload;
            if (level === 'success') toast.success(message);
            else if (level === 'error') toast.error(message);
            else toast(message);
            // 笔记 / 错题可能已由 Bridge 直接写盘：顺手刷新进度与错题列表
            if (
              message &&
              (message.includes('笔记') || message.includes('错题') || message.includes('复盘本'))
            ) {
              void studio.refreshProgressAndMistakes().catch(() => undefined);
            }
            break;
          }
          case 'open-import': {
            // DSH 侧栏插件 / 专属终端通过本地 Bridge 请求「导入课程」：打开统一导入弹窗并自动解析
            const tab = cmd.payload.tab;
            if (tab === 'bilibili' || !tab) {
              openUnifiedImport('bilibili', cmd.payload.url ?? '');
            } else {
              openUnifiedImport(tab);
            }
            break;
          }
          case 'files-imported': {
            // 主进程已通过本地 Bridge 直接完成文件导入：提示结果并刷新目录 / 排期 / 配置
            const { summary } = cmd.payload;
            if (summary) {
              if (summary.importedCount > 0) toast.success(summary.message);
              else toast.error(summary.message);
            }
            void studio.reloadAll().catch(() => undefined);
            break;
          }
          default:
            break;
        }
      });
    } catch {
      unsub = undefined;
    }
    return () => {
      try {
        unsub?.();
      } catch {
        // ignore
      }
    };
  }, [studio.addVideoNote, studio.refreshProgressAndMistakes, studio.reloadAll, openUnifiedImport]);

  // 全局拖拽导入：把文件拖进窗口即可导入（目录 / 视频 / PDF / 计划 / 图片）
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      const paths = files
        .map((file) => (file as File & { path?: string }).path)
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
      if (paths.length === 0) {
        toast('未能读取拖入内容的本地路径，请使用「统一导入 / 导入资料」选择文件');
        return;
      }
      void studio
        .importFiles(paths)
        .then((summary) => {
          if (!summary) return;
          if (summary.importedCount > 0) toast.success(summary.message);
          else toast.error(summary.message);
        })
        .catch((err) => {
          toast.error(isEn ? `Import failed: ${errorText(err)}` : `导入失败：${errorText(err)}`);
        });
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [isEn, studio.importFiles]);

  /* -------------------------------- Callbacks -------------------------------- */

  const closeUnifiedImport = useCallback(() => {
    setUnifiedImportOpen(false);
    setUnifiedImportPreview(null);
    setUnifiedImportUrl('');
  }, []);

  const handleQuickImportPdf = useCallback(() => {
    void (async () => {
      try {
        const summary = await studio.pickAndImportFiles('pdf');
        if (!summary) return;
        if (summary.importedCount > 0) toast.success(summary.message);
        else toast.error(summary.message);
      } catch (err) {
        toast.error(isEn ? `PDF import failed: ${errorText(err)}` : `导入 PDF 失败：${errorText(err)}`);
      }
    })();
  }, [isEn, studio.pickAndImportFiles]);

  const handleOpenFocus = useCallback((target: FocusTarget) => {
    if (target.mode === 'video') {
      setVideoTarget(target);
      if (target.webUrl) setVideoSubTab('bilibili');
      else if (target.videoId) setVideoSubTab('local');
      setActiveTab('video');
    } else {
      if (target.studySubTab) setStudySubTab(target.studySubTab);
      setStudyTarget({ ...target, jumpNonce: target.jumpNonce ?? Date.now() });
      setActiveTab('study');
    }
  }, []);

  const handleJumpToStudy = useCallback(
    (unitId: string | undefined, subTab: StudySubTab, bookId?: string) => {
      setStudySubTab(subTab);
      setStudyTarget({
        mode: 'pdf',
        unitId,
        primaryBookId: bookId,
        studySubTab: subTab,
        jumpNonce: Date.now(),
      });
      setActiveTab('study');
    },
    [],
  );

  const handleJumpToPdf = useCallback(
    (bookId: string, page?: number) => {
      const exists = studio.catalog?.books.some((b) => b.id === bookId);
      if (!exists) {
        toast(t('关联的 PDF 资料已不存在或已被移走', 'Linked PDF document was not found'));
        return;
      }
      setStudySubTab('all');
      setStudyTarget({
        mode: 'pdf',
        primaryBookId: bookId,
        pdfPage: page && page >= 1 ? Math.floor(page) : undefined,
        jumpNonce: Date.now(),
      });
      setActiveTab('study');
    },
    [studio.catalog?.books, t],
  );

  const handleJumpToVideo = useCallback((unitId: string) => {
    setVideoTarget({ mode: 'video', unitId });
    setActiveTab('video');
  }, []);

  const handleJumpToVideoTarget = useCallback(
    (target: { videoId?: string; webUrl?: string; seekSec?: number }) => {
      if (target.webUrl) setVideoSubTab('bilibili');
      else if (target.videoId) setVideoSubTab('local');
      setVideoTarget({
        mode: 'video',
        videoId: target.videoId,
        webUrl: target.webUrl,
        seekSec: target.seekSec,
      });
      setActiveTab('video');
    },
    [],
  );

  const handleJumpToNote = useCallback((pageId: string, blockId?: string) => {
    setFocusNoteSignal({ nonce: Date.now(), pageId, blockId });
    setActiveTab('notes');
  }, []);

  const handleOpenOrCreateWikiPage = useCallback(
    (targetTitle: string) => {
      const clean = targetTitle.trim();
      if (!clean) return;
      const existing = resolveWikiTargetPage(clean, studio.notesWorkspace.pages);
      if (existing) {
        handleJumpToNote(existing.id);
        return;
      }
      const newPageId = `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const now = new Date().toISOString();
      const created: NotePage = {
        id: newPageId,
        parentId: null,
        title: clean,
        icon: '📝',
        coverTone: 'none',
        tags: [],
        pinned: false,
        blocks: [{ id: `blk_${Date.now().toString(36)}_0`, type: 'paragraph', content: '' }],
        createdAt: now,
        updatedAt: now,
      };
      void studio
        .mutateNotesWorkspace((prev) => ({
          pages: [created, ...prev.pages],
          activePageId: created.id,
        }))
        .then(() => {
          handleJumpToNote(created.id);
          toast.success(t(`已新建双链笔记「${clean}」`, `Created linked note "${clean}"`));
        });
    },
    [handleJumpToNote, studio, t],
  );

  const handleJumpToMistake = useCallback((mistakeId: string, startSession = false) => {
    setMistakesFilter('all');
    setFocusMistakeSignal({ nonce: Date.now(), mistakeId, startSession });
    setActiveTab('mistakes');
  }, []);

  const handleStartDueReview = useCallback(() => {
    setMistakesFilter('due');
    setFocusMistakeSignal({ nonce: Date.now(), mistakeId: '', startSession: true });
    setActiveTab('mistakes');
  }, []);

  const handleCreateQuickNote = useCallback(() => {
    const newPageId = `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const created: NotePage = {
      id: newPageId,
      parentId: null,
      title: '',
      icon: '📝',
      coverTone: 'none',
      tags: [],
      pinned: false,
      blocks: [{ id: `blk_${Date.now().toString(36)}_0`, type: 'paragraph', content: '' }],
      createdAt: now,
      updatedAt: now,
    };
    void studio
      .mutateNotesWorkspace((prev) => ({
        pages: [created, ...prev.pages],
        activePageId: created.id,
      }))
      .then(() => {
        setActiveTab('notes');
      });
  }, [studio]);

  const handleJumpToTask = useCallback((date: string) => {
    setSelectedDate(date);
    setPlanSubTab('today');
    setActiveTab('plan');
  }, []);

  /** PDF 阅读器一键记页码入当前笔记 */
  const handleSavePdfPageToNote = useCallback(
    (input: { bookId: string; bookTitle: string; page: number }) => {
      const anchorBlock: NoteBlock = {
        id: `blk_pdf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        type: 'bookmark',
        content: `${input.bookTitle} · ${isEn ? `Page ${input.page}` : `第 ${input.page} 页`}`,
        bookId: input.bookId,
        bookTitle: input.bookTitle,
        pdfPage: input.page,
        origin: 'pdf',
      };
      let targetPageId = '';
      let targetPageTitle = '';
      void studio
        .mutateNotesWorkspace((prev) => {
          const merged = appendDistilledBlocksToWorkspace(prev, {
            blocks: [anchorBlock],
            targetMode: 'active',
            lang,
          });
          targetPageId = merged.targetPageId;
          targetPageTitle = merged.targetPageTitle;
          return merged.nextWorkspace;
        })
        .then(() => {
          toast.success(
            t(
              `已记入「${targetPageTitle}」（P.${input.page}）`,
              `Pinned P.${input.page} into "${targetPageTitle}"`,
            ),
            {
              action: {
                label: t('查看笔记', 'View Note'),
                onClick: () => handleJumpToNote(targetPageId, anchorBlock.id),
              },
            },
          );
        });
    },
    [handleJumpToNote, isEn, lang, studio, t],
  );

  /** 笔记 Toggle 折叠回忆卡 <-> FSRS 闪卡双向同步 */
  const handleSyncToggleFlashcard = useCallback(
    async (page: NotePage, block: NoteBlock): Promise<string | null> => {
      const front = block.content.trim();
      const back = (block.childrenText ?? '').trim();
      if (!front) {
        toast.error(t('请先填写折叠卡题面', 'Enter a toggle question first'));
        return null;
      }

      if (block.mistakeId) {
        const existing = studio.mistakes.find((m) => m.id === block.mistakeId);
        if (existing) {
          await studio.updateMistake(existing.id, {
            title: front,
            answer: back,
            sourceNotePageId: page.id,
            sourceNoteBlockId: block.id,
          });
          toast.success(t('已同步修改到关联闪卡', 'Synced edits to linked flashcard'));
          return existing.id;
        }
      }

      const created = await studio.addMistake({
        title: front,
        answer: back,
        cardKind: 'flashcard',
        stage: 'foundation',
        category: page.tags[0] || (isEn ? 'Notes' : '笔记闪卡'),
        unitLabel: page.title || t('未命名笔记', 'Untitled Note'),
        source: '其他',
        tags: page.tags.length > 0 ? page.tags.slice(0, 4) : [t('闪卡', 'Flashcard')],
        note: '',
        sourceNotePageId: page.id,
        sourceNoteBlockId: block.id,
      });

      if (created) {
        toast.success(t('已加入 FSRS 闪卡复盘队列', 'Added to FSRS Review Deck'), {
          action: {
            label: t('去刷卡', 'Review'),
            onClick: () => handleJumpToMistake(created.id),
          },
        });
        return created.id;
      }
      return null;
    },
    [handleJumpToMistake, isEn, studio, t],
  );

  /** 右侧 AI 问完一键精简提炼沉淀进笔记（自动附带 PDF / 视频上下文溯源） */
  const handleDistillAiToNotes = useCallback(
    async (input: {
      question: string;
      answer: string;
      targetMode: 'active' | 'ai-inbox';
    }) => {
      const source = extractDistillSourceFromStudyContext(activeContext);
      const distilled = await distillQaToNoteBlocks({
        ai: studio.config?.ai,
        question: input.question,
        answer: input.answer,
        source,
        lang,
      });

      let targetPageId = '';
      let targetPageTitle = '';
      let firstBlockId = '';

      await studio.mutateNotesWorkspace((prev) => {
        const merged = appendDistilledBlocksToWorkspace(prev, {
          blocks: distilled.blocks,
          targetMode: input.targetMode,
          lang,
        });
        targetPageId = merged.targetPageId;
        targetPageTitle = merged.targetPageTitle;
        firstBlockId = merged.firstBlockId;
        return merged.nextWorkspace;
      });

      toast.success(
        t(
          `已${distilled.usedAi ? '智能精简' : '精简整理'}写入「${targetPageTitle}」`,
          `Distilled & saved to "${targetPageTitle}"`,
        ),
        {
          action: {
            label: t('查看笔记', 'View Note'),
            onClick: () => handleJumpToNote(targetPageId, firstBlockId),
          },
        },
      );
    },
    [activeContext, handleJumpToNote, lang, studio, t],
  );

  /** 右侧 AI 回答一键存为 FSRS 主动回忆闪卡 */
  const handleSaveQaFlashcard = useCallback(
    async (input: { question: string; answer: string }) => {
      const source = extractDistillSourceFromStudyContext(activeContext);
      const quick = heuristicDistillQaToBlocks({
        question: input.question,
        answer: input.answer,
        source,
        lang,
      });
      const created = await studio.addMistake({
        title: quick.flashcardFront,
        answer: quick.flashcardBack,
        cardKind: 'flashcard',
        stage: 'foundation',
        category: isEn ? 'AI Q&A' : 'AI 答疑',
        unitLabel: source?.bookTitle || source?.lessonTitle || '',
        source: '其他',
        tags: [t('AI闪卡', 'AI Card')],
        note: '',
        ...(source?.bookId
          ? { sourceBookId: source.bookId, sourcePdfPage: source.pdfPage ?? 1 }
          : {}),
        ...(source?.videoId || source?.webUrl
          ? {
              sourceVideoId: source.videoId,
              sourceVideoSec: source.timestampSec,
              sourceWebUrl: source.webUrl,
            }
          : {}),
      });
      if (created) {
        toast.success(t('已存入 FSRS 主动回忆闪卡', 'Saved to FSRS Flashcards'), {
          action: {
            label: t('去查看', 'View'),
            onClick: () => handleJumpToMistake(created.id),
          },
        });
      }
    },
    [activeContext, handleJumpToMistake, isEn, lang, studio, t],
  );

  const handleAskAi = useCallback(
    async (payloadOrText: AskAiPayload | string) => {
      const payload: AskAiPayload =
        typeof payloadOrText === 'string' ? { contextText: payloadOrText } : payloadOrText;
      try {
        const res = await studio.askAi(payload);
        drawer.setOpen(true);
        setPendingInjection({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          text: payload.contextText,
          imageDataUrl: res.imageDataUrl,
          hasImage: res.copiedImage,
        });
        if (res.savedMistakeId) {
          toast.success(isEn ? 'Saved to Review Bank' : '已收入错题本');
        }
      } catch (err) {
        toast.error(isEn ? `Failed to open AI assistant: ${errorText(err)}` : `唤起 AI 助手失败：${errorText(err)}`);
      }
    },
    [drawer, isEn, studio],
  );

  /** 从任务计划一键打开或新建对应 Notion 笔记页 */
  const handleOpenTaskNote = useCallback((day: DayPlan, block: TaskBlock) => {
    setFocusTaskNoteSignal({
      id: Date.now(),
      date: day.date,
      blockId: block.id,
      title: block.title,
      subtitle: block.subtitle,
    });
    setActiveTab('notes');
  }, []);

  const mistakeDueCount = useMemo(() => {
    const today = todayIso();
    return studio.mistakes.filter((m) => isMistakeDue(m, today)).length;
  }, [studio.mistakes]);

  const activeNoteTitle = useMemo(() => {
    const pages = studio.notesWorkspace.pages;
    const found =
      (studio.notesWorkspace.activePageId &&
        pages.find((p) => p.id === studio.notesWorkspace.activePageId)) ||
      pages[0];
    return found?.title || '';
  }, [studio.notesWorkspace.activePageId, studio.notesWorkspace.pages]);

  const focusSecondsToday = studio.progress?.dailyFocusSec[todayIso()] ?? 0;
  const aiMemoryEnabled = isPluginOn('ai-memory');
  const noteAiMemoryPrompt = useMemo(() => {
    if (!aiMemoryEnabled || studio.aiMemory.items.length === 0) return undefined;
    const budget = Math.min(1200, studio.config?.studyPrefs?.aiMemoryBudgetChars ?? 900);
    return buildAiMemoryPromptBlock(studio.aiMemory.items, activeNoteTitle, budget, lang) || undefined;
  }, [activeNoteTitle, aiMemoryEnabled, lang, studio.aiMemory.items, studio.config?.studyPrefs?.aiMemoryBudgetChars]);

  const diagnosticCounts = useMemo<StudioDiagnosticCounts>(
    () => ({
      totalTasks: studio.schedule?.summary.totalBlocks ?? 0,
      completedTasks: studio.schedule?.summary.completedBlocks ?? 0,
      notePages: studio.notesWorkspace.pages.length,
      mistakes: studio.mistakes.length,
      aiMemoryItems: studio.aiMemory.items.length,
      localVideos: studio.catalog?.stats.videoCount ?? 0,
      localBooks: studio.catalog?.stats.bookCount ?? 0,
    }),
    [
      studio.aiMemory.items.length,
      studio.catalog?.stats.bookCount,
      studio.catalog?.stats.videoCount,
      studio.mistakes.length,
      studio.notesWorkspace.pages.length,
      studio.schedule?.summary.completedBlocks,
      studio.schedule?.summary.totalBlocks,
    ],
  );

  const handleAskSoftwareHelp = useCallback(() => {
    if (!studio.config) return;
    drawer.setOpen(true);
    if (studio.config.ai.mode === 'webview') {
      const manual = buildAppHelpPromptBlock(studio.config, diagnosticCounts, lang);
      void window.study.setClipboardText(manual);
      toast.success(
        isEn
          ? 'Opened AI Drawer & copied the Study Studio manual — paste it and ask your question!'
          : '已打开 AI 侧栏并复制软件操作手册（已脱敏），粘贴后直接提问即可',
      );
      return;
    }
    setPendingInjection({
      id: `app_help_${Date.now()}`,
      text: isEn
        ? 'I have a Study Studio usage/settings question: '
        : '我想咨询 Study Studio 的使用或设置问题：',
      hasImage: false,
    });
  }, [diagnosticCounts, drawer, isEn, lang, studio.config]);

  const handleSetAppFullScreen = useCallback((enable: boolean) => {
    void window.study.windowControl(enable ? 'enter-fullscreen' : 'exit-fullscreen');
  }, []);

  /** 随看随记感知当前正在播放的课程任务，一键关联或新建专属课程笔记 */
  const activeLessonForQuickNote = useMemo<QuickNoteLessonInfo | null>(() => {
    if (videoTarget?.taskDate && videoTarget?.taskBlockId && studio.schedule) {
      const day = studio.schedule.days.find((d) => d.date === videoTarget.taskDate);
      const blk = day?.blocks.find((b) => b.id === videoTarget.taskBlockId);
      if (blk) {
        return {
          date: day?.date,
          blockId: blk.id,
          title: blk.title,
          subtitle: blk.subtitle,
          webUrl: blk.webUrl ?? videoTarget.webUrl,
          videoId: blk.videoIds?.[0] ?? videoTarget.videoId,
        };
      }
    }
    if (videoTarget?.videoId && studio.catalog) {
      const vid = studio.catalog.videos.find((v) => v.id === videoTarget.videoId);
      if (vid) {
        return { title: vid.title, videoId: vid.id };
      }
    }
    return null;
  }, [studio.catalog, studio.schedule, videoTarget]);

  const handleCreateLessonNoteFromQuickNote = useCallback(
    async (lesson: QuickNoteLessonInfo) => {
      const now = new Date().toISOString();
      const pageId = `page_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const blocks: NoteBlock[] = [];
      if (lesson.webUrl || lesson.videoId) {
        blocks.push({
          id: `blk_src_${Date.now().toString(36)}`,
          type: 'bookmark',
          content: lesson.title,
          url: lesson.webUrl,
          videoId: lesson.webUrl ? undefined : lesson.videoId,
        });
      }
      blocks.push({
        id: `blk_h2_${Date.now().toString(36)}`,
        type: 'heading2',
        content: isEn ? 'Key Takeaways' : '核心要点与推导',
      });
      blocks.push({
        id: `blk_p_${Date.now().toString(36)}`,
        type: 'paragraph',
        content: '',
      });
      const created: NotePage = {
        id: pageId,
        parentId: null,
        title: lesson.title,
        icon: '🎬',
        coverTone: 'mist',
        tags: [isEn ? 'Lecture Notes' : '课程笔记'],
        pinned: false,
        linkedTaskDate: lesson.date,
        linkedTaskBlockId: lesson.blockId,
        blocks,
        createdAt: now,
        updatedAt: now,
      };
      await studio.mutateNotesWorkspace((prev) => ({
        pages: [created, ...prev.pages],
        activePageId: created.id,
      }));
      toast.success(
        isEn ? `Created lesson note "${lesson.title}"` : `已新建课程笔记《${lesson.title}》`,
      );
    },
    [isEn, studio],
  );

  /** 随看随记：往指定笔记页追加一条正文 / 要点 / Toggle 闪卡（可选自动同步 FSRS） */
  const handleQuickNoteAppendBlock = useCallback(
    async (
      pageId: string,
      block: NoteBlock,
      options?: { alsoSyncFlashcard?: boolean },
    ) => {
      let targetPage: NotePage | undefined;
      await studio.mutateNotesWorkspace((prev) => {
        const now = new Date().toISOString();
        const nextPages = prev.pages.map((p) => {
          if (p.id !== pageId) return p;
          const trimmed = [...p.blocks];
          while (
            trimmed.length > 0 &&
            trimmed[trimmed.length - 1].type === 'paragraph' &&
            !trimmed[trimmed.length - 1].content.trim()
          ) {
            trimmed.pop();
          }
          const updated: NotePage = {
            ...p,
            blocks: [
              ...trimmed,
              block,
              { id: `blk_tail_${Date.now().toString(36)}`, type: 'paragraph', content: '' },
            ],
            updatedAt: now,
          };
          targetPage = updated;
          return updated;
        });
        return { ...prev, pages: nextPages, activePageId: pageId };
      });

      if (options?.alsoSyncFlashcard && block.type === 'toggle' && targetPage) {
        const createdId = await handleSyncToggleFlashcard(targetPage, block);
        if (createdId) {
          await studio.mutateNotesWorkspace((prev) => ({
            ...prev,
            pages: prev.pages.map((p) =>
              p.id === pageId
                ? {
                    ...p,
                    blocks: p.blocks.map((b) =>
                      b.id === block.id ? { ...b, mistakeId: createdId } : b,
                    ),
                  }
                : p,
            ),
          }));
        }
      } else {
        toast.success(t('已写入当前笔记页', 'Added to note'));
      }
    },
    [handleSyncToggleFlashcard, studio, t],
  );

  /** 把截好的图片直接落盘进 data/note-images/ 并追加图片块到当前笔记页 */
  const saveCapturedDataUrlToNote = useCallback(
    async (
      dataUrl: string,
      caption: string,
      pdfMeta?: { bookId?: string; bookTitle?: string; page?: number },
    ) => {
      const savedFile = await studio.saveNoteImage(dataUrl);
      if (!savedFile) {
        toast.error(t('保存截图到笔记失败', 'Failed to save screenshot to notes'));
        return;
      }
      const imgBlock: NoteBlock = {
        id: `blk_cap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        type: 'image',
        content: '',
        imageFile: savedFile,
        imageCaption: caption,
        origin: pdfMeta?.bookId ? 'pdf' : 'user',
      };
      const blocksToInsert: NoteBlock[] = [imgBlock];
      if (pdfMeta?.bookId) {
        blocksToInsert.push({
          id: `blk_pdf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          type: 'bookmark',
          content: `${pdfMeta.bookTitle || 'PDF'} · ${isEn ? `Page ${pdfMeta.page ?? 1}` : `第 ${pdfMeta.page ?? 1} 页`}`,
          bookId: pdfMeta.bookId,
          bookTitle: pdfMeta.bookTitle,
          pdfPage: pdfMeta.page ?? 1,
          origin: 'pdf',
        });
      }
      let targetPageId = '';
      let targetPageTitle = '';
      await studio.mutateNotesWorkspace((prev) => {
        const merged = appendDistilledBlocksToWorkspace(prev, {
          blocks: blocksToInsert,
          targetMode: 'active',
          lang,
        });
        targetPageId = merged.targetPageId;
        targetPageTitle = merged.targetPageTitle;
        return merged.nextWorkspace;
      });
      toast.success(
        t(`已将截图贴入「${targetPageTitle}」`, `Pasted screenshot into "${targetPageTitle}"`),
        {
          action: {
            label: t('查看笔记', 'View Note'),
            onClick: () => handleJumpToNote(targetPageId, imgBlock.id),
          },
        },
      );
    },
    [handleJumpToNote, isEn, lang, studio, t],
  );

  /** 统一处理「选择桌面窗口 / 屏幕」截屏的三路去向（发 AI / 贴笔记 / 收入复盘） */
  const handleDeliverWindowCapture = useCallback(
    (dataUrl: string, action: CaptureDeliveryAction, sourceLabel: string) => {
      if (!dataUrl) return;
      const ctxSource = extractDistillSourceFromStudyContext(activeContext);
      if (action === 'note') {
        void saveCapturedDataUrlToNote(
          dataUrl,
          sourceLabel,
          ctxSource?.bookId
            ? {
                bookId: ctxSource.bookId,
                bookTitle: ctxSource.bookTitle,
                page: ctxSource.pdfPage,
              }
            : undefined,
        );
        return;
      }
      void handleAskAi({
        contextText:
          action === 'mistake'
            ? t(
                `请帮我复盘这张截屏里的题目/知识点并总结易错点：\n来源窗口：${sourceLabel}\n我的疑问：`,
                `Please review this captured problem and list pitfalls:\nSource: ${sourceLabel}\nMy question: `,
              )
            : t(
                `请帮我讲解这张截屏里的内容：\n来源窗口：${sourceLabel}\n我的疑问：`,
                `Please explain what is shown in this screenshot:\nSource: ${sourceLabel}\nMy question: `,
              ),
        imageDataUrl: dataUrl,
        ...(action === 'mistake'
          ? {
              saveToMistake: {
                title: t(`${sourceLabel} · 截屏复盘`, `${sourceLabel} · Capture`),
                stage: 'foundation',
                category: isEn ? 'Capture' : '截屏复盘',
                unitLabel: sourceLabel,
                source: '其他',
                tags: [t('截屏', 'Capture')],
                note: t(`来自窗口「${sourceLabel}」`, `Captured from "${sourceLabel}"`),
                cardKind: 'mistake',
                ...(ctxSource?.bookId
                  ? { sourceBookId: ctxSource.bookId, sourcePdfPage: ctxSource.pdfPage ?? 1 }
                  : {}),
                ...(ctxSource?.videoId || ctxSource?.webUrl
                  ? {
                      sourceVideoId: ctxSource.videoId,
                      sourceVideoSec: ctxSource.timestampSec,
                      sourceWebUrl: ctxSource.webUrl,
                    }
                  : {}),
              },
            }
          : {}),
      });
    },
    [activeContext, handleAskAi, isEn, saveCapturedDataUrlToNote, t],
  );

  /** 统一处理「框选当前画面」截屏（支持发 AI / 贴笔记 / 存复盘） */
  const handleDeliverRegionCapture = useCallback(
    async (
      rect: CaptureRect,
      action: CaptureDeliveryAction,
      pdfMeta?: { bookId?: string; bookTitle?: string; page?: number },
    ) => {
      const ctxSource = extractDistillSourceFromStudyContext(activeContext);
      const label =
        pdfMeta?.bookTitle ||
        ctxSource?.lessonTitle ||
        ctxSource?.bookTitle ||
        t('Study Studio 画面', 'Study Studio View');

      if (action === 'note') {
        try {
          const res = await studio.askAi({
            contextText: '',
            captureRect: rect,
          });
          if (res.imageDataUrl) {
            await saveCapturedDataUrlToNote(
              res.imageDataUrl,
              pdfMeta?.bookTitle
                ? `${pdfMeta.bookTitle} · P.${pdfMeta.page ?? 1}`
                : label,
              pdfMeta,
            );
          }
        } catch (err) {
          toast.error(isEn ? `Capture failed: ${errorText(err)}` : `截屏失败：${errorText(err)}`);
        }
        return;
      }

      void handleAskAi({
        contextText:
          action === 'mistake'
            ? t(
                `请帮我复盘这道截屏题目并总结易错点：\n来源：${label}\n我的疑问：`,
                `Please review this snipped problem:\nSource: ${label}\nMy question: `,
              )
            : t(
                `请帮我讲解这个框选画面里的知识点：\n来源：${label}\n我的疑问：`,
                `Please explain this snipped region:\nSource: ${label}\nMy question: `,
              ),
        captureRect: rect,
        ...(action === 'mistake'
          ? {
              saveToMistake: {
                title: t(`${label} · 框选截屏`, `${label} · Snip`),
                stage: 'foundation',
                category: isEn ? 'Capture' : '截屏复盘',
                unitLabel: label,
                source: '讲义例题',
                tags: [t('截屏', 'Snip')],
                note: t(`框选截取自「${label}」`, `Snipped from "${label}"`),
                cardKind: 'mistake',
                ...(pdfMeta?.bookId
                  ? { sourceBookId: pdfMeta.bookId, sourcePdfPage: pdfMeta.page ?? 1 }
                  : ctxSource?.bookId
                    ? { sourceBookId: ctxSource.bookId, sourcePdfPage: ctxSource.pdfPage ?? 1 }
                    : {}),
                ...(ctxSource?.videoId || ctxSource?.webUrl
                  ? {
                      sourceVideoId: ctxSource.videoId,
                      sourceVideoSec: ctxSource.timestampSec,
                      sourceWebUrl: ctxSource.webUrl,
                    }
                  : {}),
              },
            }
          : {}),
      });
    },
    [activeContext, handleAskAi, isEn, saveCapturedDataUrlToNote, studio, t],
  );

  const handleCycleTheme = useCallback(() => {
    if (!studio.config) return;
    const next = studio.resolvedTheme === 'paper' ? 'ink' : 'paper';
    void studio.updateConfig({ theme: next }, false);
  }, [studio]);

  const handleApplyWorkspaceActions = useCallback(
    async (plan: WorkspaceActionPlan): Promise<string[]> => {
      const results: string[] = [];
      let currentMemory = studio.aiMemory;
      let memoryChanged = false;
      let pluginInstalledId: string | null = null;

      for (const action of plan.actions) {
        try {
          if (action.type === 'update_config') {
            const patch: import('./types/studio').StudioConfigPatch = {};
            if (action.workspaceName) patch.workspaceName = action.workspaceName;
            if (action.goalTitle) patch.goalTitle = action.goalTitle;
            if (action.dailyMinutes) patch.dailyMinutes = action.dailyMinutes;
            if (action.targetDate) patch.targetDate = action.targetDate;
            if (action.theme) patch.theme = action.theme;
            if (action.noteDefaultWidth) {
              patch.studyPrefs = { noteDefaultWidth: action.noteDefaultWidth };
            }
            if (action.sidebarLabels) patch.sidebarLabels = action.sidebarLabels;
            if (action.sidebarOrder) patch.sidebarOrder = action.sidebarOrder;
            if (action.shortcuts) patch.shortcuts = action.shortcuts;
            if (action.enabledPlugins) {
              patch.plugins = { enabledPlugins: action.enabledPlugins };
            }
            await studio.updateConfig(patch, false);
            results.push(t('已更新工作台配置', 'Updated workspace config'));
          } else if (action.type === 'add_custom_tab') {
            await studio.addCustomTab({
              kind: action.kind,
              title: action.title,
              icon: action.icon ?? (action.kind === 'web' ? 'globe' : 'notebook'),
              url: action.url,
              description: action.description,
            });
            results.push(t(`已添加栏目「${action.title}」`, `Added tab "${action.title}"`));
          } else if (action.type === 'add_memory') {
            currentMemory = upsertAiMemoryItem(currentMemory, {
              category: action.category,
              content: action.content,
              tags: action.tags ?? [],
              pinned: Boolean(action.pinned),
              source: 'chat',
            }).data;
            memoryChanged = true;
            results.push(t(`已写入记忆「${action.content.slice(0, 18)}」`, `Saved memory`));
          } else if (action.type === 'create_note_page') {
            const blocks = markdownToNoteBlocks(action.markdown);
            const now = new Date().toISOString();
            const pageId = `page_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            await studio.mutateNotesWorkspace((prev) => ({
              ...prev,
              activePageId: pageId,
              pages: [
                {
                  id: pageId,
                  parentId: null,
                  title: action.title,
                  icon: action.icon || '📘',
                  coverTone: 'none',
                  tags: action.tags ?? [],
                  pinned: false,
                  blocks:
                    blocks.length > 0
                      ? blocks
                      : [{ id: `blk_${Date.now()}`, type: 'paragraph', content: action.markdown }],
                  createdAt: now,
                  updatedAt: now,
                },
                ...prev.pages,
              ],
            }));
            results.push(t(`已创建笔记「${action.title}」`, `Created note "${action.title}"`));
          } else if (action.type === 'install_html_plugin') {
            const record = await window.study.installAiHtmlPlugin({
              id: action.id,
              name: action.name,
              sidebarTitle: action.sidebarTitle,
              description: action.description,
              icon: action.icon,
              html: action.html,
            });
            await studio.reloadUserPlugins();
            await studio.setPluginEnabled(record.manifest.id, true);
            pluginInstalledId = record.manifest.id;
            results.push(t(`已安装侧栏工具「${record.manifest.name}」`, `Installed widget "${record.manifest.name}"`));
          }
        } catch (err) {
          toast.error(
            t(
              `执行定制动作失败：${err instanceof Error ? err.message : String(err)}`,
              `Failed to apply action: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
        }
      }

      if (memoryChanged) {
        await studio.saveAiMemory(currentMemory);
      }
      if (pluginInstalledId) {
        setActiveTab(`plugin:${pluginInstalledId}`);
      }
      if (results.length > 0) {
        toast.success(
          t(
            `已应用 ${results.length} 项 AI 定制改动`,
            `Applied ${results.length} AI workspace changes`,
          ),
        );
      }
      return results;
    },
    [studio, t],
  );

  const topBarConfig = useMemo(() => {
    const sceneMeta = getSceneMeta(studio.config?.scene, lang);
    const labels = studio.config?.sidebarLabels;
    if (activeTab.startsWith('custom:')) {
      const tabId = activeTab.slice('custom:'.length);
      const found = (studio.config?.customTabs ?? []).find((tItem) => tItem.id === tabId);
      return {
        title: labels?.[`custom:${tabId}`]?.trim() || found?.title || (isEn ? 'Custom Tab' : '自定义栏目'),
      };
    }
    if (activeTab.startsWith('plugin:')) {
      const pluginId = activeTab.slice('plugin:'.length);
      const record = studio.userPlugins.find((r) => r.manifest.id === pluginId);
      return {
        title:
          labels?.[`plugin:${pluginId}`]?.trim() ||
          record?.manifest.name ||
          record?.manifest.sidebarTitle ||
          (isEn ? 'User Plugin' : '用户插件'),
      };
    }
    switch (activeTab) {
      case 'plan':
        return {
          title: labels?.plan?.trim() || sceneMeta.navLabels.plan,
          tabs: isEn ? PLAN_TABS_EN : PLAN_TABS_ZH,
          activeTabId: planSubTab,
          onSelectTabId: (id: string) => setPlanSubTab(id as PlanSubTab),
        };
      case 'notes':
        return {
          title: labels?.notes?.trim() || sceneMeta.navLabels.notes,
        };
      case 'video':
        return {
          title: labels?.video?.trim() || sceneMeta.navLabels.video,
          tabs: isEn ? VIDEO_TABS_EN : VIDEO_TABS_ZH,
          activeTabId: videoSubTab,
          onSelectTabId: (id: string) => setVideoSubTab(id as VideoSubTab),
        };
      case 'study':
        return {
          title: labels?.study?.trim() || sceneMeta.navLabels.study,
          tabs: isEn ? STUDY_TABS_EN : STUDY_TABS_ZH,
          activeTabId: studySubTab,
          onSelectTabId: (id: string) => setStudySubTab(id as StudySubTab),
        };
      case 'mistakes':
        return {
          title: labels?.mistakes?.trim() || sceneMeta.navLabels.mistakes,
          tabs: isEn ? MISTAKES_TABS_EN : MISTAKES_TABS_ZH,
          activeTabId: mistakesFilter,
          onSelectTabId: (id: string) => setMistakesFilter(id as MistakesFilterTab),
        };
      default:
        return { title: studio.config?.workspaceName || 'Study Studio' };
    }
  }, [
    activeTab,
    isEn,
    lang,
    mistakesFilter,
    planSubTab,
    studio.config?.customTabs,
    studio.config?.scene,
    studio.config?.sidebarLabels,
    studio.config?.workspaceName,
    studio.userPlugins,
    studySubTab,
    videoSubTab,
  ]);

  /* --------------------------------- Render --------------------------------- */

  if (studio.loading || !studio.config || !studio.catalog || !studio.schedule || !studio.progress) {
    return (
      <div
        className={`flex h-screen w-screen flex-col items-center justify-center overflow-hidden text-[var(--ink-primary)] ${
          isMaximized ? 'rounded-none' : 'rounded-[16px] border'
        }`}
        style={{
          backgroundColor: 'var(--shell-chrome)',
          borderColor: isMaximized ? 'transparent' : 'var(--window-border)',
        }}
      >
        <div className="glass-panel flex flex-col items-center px-8 py-7">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--ink-primary)]" />
          <p className="mt-4 text-[13px] font-medium text-[var(--ink-secondary)]">
            {t('正在装载 Study Studio…', 'Loading Study Studio…')}
          </p>
        </div>
      </div>
    );
  }

  const sidebarWidth = railExpanded ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_COLLAPSED;
  const activeCustomWebTabId = activeTab.startsWith('custom:')
    ? (() => {
        const id = activeTab.slice('custom:'.length);
        const found = (studio.config.customTabs ?? []).find((t) => t.id === id);
        return found?.kind === 'web' ? found.id : null;
      })()
    : null;
  const residentWebTabs = (studio.config.customTabs ?? []).filter(
    (t) => t.kind === 'web' && mountedWebTabIds.includes(t.id),
  );
  const pluginUnavailable = Boolean(
    activePluginId && (!activePluginRecord || !activePluginEnabled),
  );
  const showRoutedViews =
    activeTab !== 'video' &&
    activeTab !== 'study' &&
    activeTab !== 'notes' &&
    !activeCustomWebTabId &&
    (!activePluginId || pluginUnavailable);
  const onboardingCompletedPatch: StudioConfigPatch = { onboardingCompleted: true };

  const immersiveCinemaFullScreen = isFullScreen && activeTab === 'video';
  const shellFlat = isMaximized || isFullScreen;

  return (
    <MotionConfig reducedMotion={studio.config.appearance?.reducedEffects ? 'always' : 'user'}>
      <div
        className={`relative flex h-screen w-screen flex-col overflow-hidden text-[var(--ink-primary)] ${
          shellFlat ? 'rounded-none border-0' : 'rounded-[16px] border'
        }`}
        style={{
          backgroundColor: immersiveCinemaFullScreen ? '#000000' : 'var(--shell-chrome)',
          borderColor: shellFlat ? 'transparent' : 'var(--window-border)',
        }}
      >
        {!immersiveCinemaFullScreen && (
          <TitleBar
            brandName={studio.config.workspaceName}
            title={topBarConfig.title}
            tabs={topBarConfig.tabs}
            activeTabId={topBarConfig.activeTabId}
            onSelectTabId={topBarConfig.onSelectTabId}
            resolvedTheme={studio.resolvedTheme}
            onCycleTheme={handleCycleTheme}
            aiOpen={drawer.open}
            assistantName={studio.config.ai.assistantName}
            onToggleAi={drawer.toggle}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            onOpenCapture={() => {
              if (activeTab === 'video') {
                setCinemaCaptureSignal((n) => n + 1);
              } else {
                setRegionPresetVideoRect(null);
                setGlobalRegionCaptureOpen(true);
              }
            }}
            sidebarWidth={sidebarWidth}
          />
        )}

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {!immersiveCinemaFullScreen && (
            <SidebarRail
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              scene={studio.config.scene}
              customTabs={studio.config.customTabs ?? []}
              enabledCustomTabs={enabledCustomTabs}
              userSidebarPlugins={userSidebarPlugins}
              sidebarOrder={studio.config.sidebarOrder}
              sidebarLabels={studio.config.sidebarLabels}
              onReorderSidebar={(nextOrder) =>
                void studio.updateConfig({ sidebarOrder: nextOrder }, false)
              }
              onRenameSidebarItem={(key, nextLabel) =>
                void studio.updateConfig({ sidebarLabels: { [key]: nextLabel } }, false)
              }
              onOpenWorkshop={() => {
                setWorkshopInitialTab('plugins');
                setWorkshopOpen(true);
              }}
              expanded={railExpanded}
              onToggleExpanded={() => setRailExpanded((v) => !v)}
              rescheduleOpen={rescheduleOpen}
              onToggleReschedule={() => setRescheduleOpen((v) => !v)}
              mistakeDueCount={mistakeDueCount}
              settingsOpen={settingsOpen}
              onToggleSettings={() => {
                setSettingsSection('appearance');
                setSettingsOpen((v) => !v);
              }}
            />
          )}

          <main
            className={`workspace-inset relative min-w-0 flex-1 overflow-hidden ${
              immersiveCinemaFullScreen
                ? 'rounded-none border-0'
                : shellFlat
                  ? 'rounded-tl-[14px] border-t border-l'
                  : 'mb-1.5 rounded-[11px] border'
            }`}
            style={{
              borderColor: immersiveCinemaFullScreen ? 'transparent' : 'var(--workspace-rim)',
              marginRight: drawer.open
                ? `${drawer.width + (shellFlat ? 0 : 6)}px`
                : shellFlat
                  ? '0px'
                  : '6px',
              transition: drawer.isDragging
                ? 'none'
                : 'margin-right 300ms cubic-bezier(0.23, 1, 0.32, 1)',
            }}
          >
            <div className="workspace-ambient pointer-events-none absolute inset-0" />

            {/* Keep-Alive Layer 1: Screening Room (不设 visibility:hidden，确保 B 站画中画切去写笔记/看 PDF 时不掉帧不卡死) */}
            <div
              aria-hidden={activeTab !== 'video'}
              className="absolute inset-0 bg-[var(--surface-base)]"
              style={{
                opacity: activeTab === 'video' ? 1 : 0.001,
                pointerEvents: activeTab === 'video' ? 'auto' : 'none',
                zIndex: activeTab === 'video' ? 10 : 0,
                transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              <VideoCinemaView
                isVisible={activeTab === 'video'}
                mediaOrigin={studio.mediaOrigin}
                catalog={studio.catalog}
                schedule={studio.schedule}
                progress={studio.progress}
                config={studio.config}
                target={videoTarget}
                activeSubTab={videoSubTab}
                onSelectSubTab={setVideoSubTab}
                onChangeTarget={setVideoTarget}
                onJumpToStudy={handleJumpToStudy}
                onSaveVideoProgress={(videoId, cur, dur, done) =>
                  void studio.saveVideoProgress(videoId, cur, dur, done)
                }
                onToggleTaskDone={(date, blockId, done) =>
                  void studio.toggleBlockDone(date, blockId, done)
                }
                onAskAi={(payload) => void handleAskAi(payload)}
                onToggleCinemaAmbient={(next) =>
                  void studio.updateConfig({ appearance: { cinemaAmbient: next } }, false)
                }
                onPickFolders={() => void studio.pickAndAddFolders()}
                onLoadSampleSchedule={() => void studio.loadSampleSchedule()}
                onOpenBiliImport={(url, preview) =>
                  openUnifiedImport('bilibili', url ?? '', preview ?? null)
                }
                onAddVideoNote={(videoId, timestampSec, text, meta) =>
                  studio.addVideoNote(videoId, timestampSec, text, meta)
                }
                onDeleteVideoNote={(noteId) => studio.deleteVideoNote(noteId)}
                timestampNotesEnabled={isPluginOn('timestamp-notes')}
                isFullScreen={immersiveCinemaFullScreen}
                onSetAppFullScreen={handleSetAppFullScreen}
                exitFullScreenSignal={cinemaExitFsSignal}
                captureSignal={cinemaCaptureSignal}
                onOpenRegionCapture={(videoRect) => {
                  setRegionPresetVideoRect(videoRect ?? null);
                  setGlobalRegionCaptureOpen(true);
                }}
                onToggleQuickNote={() => setQuickNoteOpen((v) => !v)}
                onToggleAiDrawer={drawer.toggle}
              />
            </div>

            {/* Keep-Alive Layer 2: Dual-Pane Study Reader */}
            <div
              aria-hidden={activeTab !== 'study'}
              className="absolute inset-0 bg-[var(--surface-base)]"
              style={{
                visibility: activeTab === 'study' ? 'visible' : 'hidden',
                opacity: activeTab === 'study' ? 1 : 0,
                pointerEvents: activeTab === 'study' ? 'auto' : 'none',
                zIndex: activeTab === 'study' ? 10 : 0,
                transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              <ErrorBoundary scopeLabel="资料与文档" onResetToSafe={() => setActiveTab('plan')}>
                <StudyReaderView
                  isVisible={activeTab === 'study'}
                  mediaOrigin={studio.mediaOrigin}
                  catalog={studio.catalog}
                  progress={studio.progress}
                  target={studyTarget}
                  activeSubTab={studySubTab}
                  onChangeTarget={setStudyTarget}
                  onOpenImportFiles={handleQuickImportPdf}
                  onJumpToVideo={handleJumpToVideo}
                  onSavePdfPage={(bookId, page) => void studio.savePdfPage(bookId, page)}
                  onSavePageToNote={handleSavePdfPageToNote}
                  onSaveRegionCaptureToNote={(rect, meta) =>
                    void handleDeliverRegionCapture(rect, 'note', meta)
                  }
                  onOpenWindowCapture={() => setWindowCaptureOpen(true)}
                  onAskAi={(payload) => void handleAskAi(payload)}
                  onOpenExternal={(filePath) => void window.study.openExternalFile(filePath)}
                  onPickFolders={() => void studio.pickAndAddFolders()}
                />
              </ErrorBoundary>
            </div>

            {/* Keep-Alive Layer 2b: Notion Knowledge Base (切换页面绝不丢滚动位与 50 步撤销栈) */}
            <div
              aria-hidden={activeTab !== 'notes'}
              className="absolute inset-0 bg-[var(--surface-base)]"
              style={{
                visibility: activeTab === 'notes' ? 'visible' : 'hidden',
                opacity: activeTab === 'notes' ? 1 : 0,
                pointerEvents: activeTab === 'notes' ? 'auto' : 'none',
                zIndex: activeTab === 'notes' ? 10 : 0,
                transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              <ErrorBoundary scopeLabel="块级笔记" onResetToSafe={() => setActiveTab('plan')}>
                <NotionNotesView
                  workspace={studio.notesWorkspace}
                  externalVersion={studio.notesExternalVersion}
                  isVisible={activeTab === 'notes'}
                  mediaOrigin={studio.mediaOrigin}
                  mistakes={studio.mistakes}
                  onSaveWorkspace={(next, immediate) =>
                    studio.saveNotesWorkspace(next, immediate)
                  }
                  onExportMarkdown={(title, md) => studio.exportNoteMarkdown(title, md)}
                  videoNotes={studio.progress.notes}
                  schedule={studio.schedule}
                  onOpenFocus={handleOpenFocus}
                  onJumpToPdf={handleJumpToPdf}
                  onJumpToMistake={handleJumpToMistake}
                  onStartDueReview={handleStartDueReview}
                  onSyncToggleFlashcard={handleSyncToggleFlashcard}
                  onSaveNoteImage={studio.saveNoteImage}
                  onAskAi={(prompt) => void handleAskAi(prompt)}
                  aiConfig={studio.config.ai}
                  onOpenAiSettings={() => {
                    setSettingsSection('ai');
                    setSettingsOpen(true);
                  }}
                  onQuickSaveAiConfig={(patch) => studio.updateConfig({ ai: patch }, false)}
                  aiMemoryPrompt={noteAiMemoryPrompt}
                  defaultWidthMode={studio.config.studyPrefs?.noteDefaultWidth}
                  defaultFontScale={studio.config.studyPrefs?.noteDefaultScale}
                  toggleAutoSyncFsrs={studio.config.studyPrefs?.toggleAutoSyncFsrs ?? true}
                  inlineLatexPreviewEnabled={studio.config.labs?.noteInlineLatexPreview ?? true}
                  focusNoteSignal={focusNoteSignal}
                  focusTaskNoteSignal={focusTaskNoteSignal}
                />
              </ErrorBoundary>
            </div>

            {/* Keep-Alive Layer 3: Resident Custom Web Tabs (e.g. Bilibili, Dictionary, Whiteboard) */}
            {residentWebTabs.map((webTab) => {
              const isCur = activeCustomWebTabId === webTab.id;
              return (
                <div
                  key={webTab.id}
                  aria-hidden={!isCur}
                  className="absolute inset-0"
                  style={{
                    visibility: isCur ? 'visible' : 'hidden',
                    opacity: isCur ? 1 : 0,
                    pointerEvents: isCur ? 'auto' : 'none',
                    zIndex: isCur ? 10 : 0,
                    transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
                  }}
                >
                  <CustomTabView
                    tab={webTab}
                    cards={[]}
                    onSaveCards={() => {}}
                    onAskAi={(text) => void handleAskAi(text)}
                    onRemoveTab={() => {
                      setMountedWebTabIds((prev) => prev.filter((x) => x !== webTab.id));
                      void studio.removeCustomTab(webTab.id);
                      setActiveTab('plan');
                    }}
                  />
                </div>
              );
            })}

            {/* Keep-Alive Layer 3b: Enabled User Plugins on the sidebar slot / opened via bridge */}
            {mountedPluginIds.map((pluginId) => {
              const record = studio.userPlugins.find((r) => r.manifest.id === pluginId);
              if (!record) return null;
              const isCur = activeTab === `plugin:${pluginId}`;
              return (
                <div
                  key={pluginId}
                  aria-hidden={!isCur}
                  className="absolute inset-0"
                  style={{
                    visibility: isCur ? 'visible' : 'hidden',
                    opacity: isCur ? 1 : 0,
                    pointerEvents: isCur ? 'auto' : 'none',
                    zIndex: isCur ? 10 : 0,
                    transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
                  }}
                >
                  <PluginErrorBoundary
                    pluginId={pluginId}
                    pluginName={record.manifest.name || pluginId}
                    onDisable={(id) => {
                      void studio.setPluginEnabled(id, false);
                      setActiveTab('plan');
                    }}
                  >
                    <UserPluginView
                      record={record}
                      activeContext={activeContext}
                      onDisable={(id) => studio.setPluginEnabled(id, false)}
                      onReload={studio.reloadUserPlugins}
                      onOpenPluginsFolder={() => window.study.openPluginsFolder()}
                    />
                  </PluginErrorBoundary>
                </div>
              );
            })}

            {/* Routed Views */}
            {showRoutedViews && (
              <div className="relative z-10 h-full w-full overflow-hidden bg-[var(--surface-base)]">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={VIEW_SWAP_TRANSITION}
                    className={
                      activeTab === 'plan' || activeTab === 'mistakes'
                        ? 'h-full w-full overflow-hidden'
                        : 'h-full w-full overflow-y-auto'
                    }
                  >
                    {activePluginId && pluginUnavailable && (
                      <div className="flex h-full w-full items-center justify-center p-8 text-center">
                        <div className="glass-panel max-w-md p-6">
                          <p className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                            {isEn
                              ? `Plugin "${activePluginId}" is currently unavailable`
                              : `插件「${activePluginId}」当前不可用`}
                          </p>
                          <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                            {t(
                              '它可能已被禁用、删除，或尚未通过清单校验。可以在「工作台工坊 → 扩展与插件」中查看详情并重新启用。',
                              'It may be disabled, removed, or failed manifest validation. Inspect or re-enable it under Workshop → Extensions & Plugins.',
                            )}
                          </p>
                          <div className="mt-4 flex flex-wrap justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveTab('plan')}
                              className="soft-pill-inset pressable inline-flex h-8 cursor-pointer items-center rounded-full px-3.5 text-[12px]"
                            >
                              {t('返回计划', 'Back to Plan')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setWorkshopInitialTab('plugins');
                                setWorkshopOpen(true);
                              }}
                              className="cta-pill pressable inline-flex h-8 cursor-pointer items-center px-3.5 text-[12px]"
                            >
                              {t('打开工作台工坊', 'Open Workshop')}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeTab === 'plan' && (
                      <PlanWorkspaceView
                        schedule={studio.schedule}
                        catalog={studio.catalog}
                        progress={studio.progress}
                        config={studio.config}
                        selectedDate={selectedDate}
                        activeSubTab={planSubTab}
                        onSelectSubTab={setPlanSubTab}
                        onSelectDate={setSelectedDate}
                        onToggleBlock={(date, blockId, done) =>
                          void studio.toggleBlockDone(date, blockId, done)
                        }
                        onOpenFocus={handleOpenFocus}
                        onOpenUnifiedImport={(tab) => openUnifiedImport(tab)}
                        onOpenReschedule={() => setRescheduleOpen(true)}
                        onOpenWorkshop={() => {
                          setWorkshopInitialTab('plugins');
                          setWorkshopOpen(true);
                        }}
                        onLoadSampleSchedule={() => void studio.loadSampleSchedule()}
                        focusTimerRunning={focusTimerRunning}
                        focusSecondsToday={focusSecondsToday}
                        onToggleFocusTimer={() => setFocusTimerRunning((v) => !v)}
                        onMutateSchedule={(action, label) =>
                          studio.mutateSchedule(action, label)
                        }
                        onOpenTaskNote={handleOpenTaskNote}
                        onAskAi={(prompt) => void handleAskAi(prompt)}
                      />
                    )}

                    {activeTab === 'mistakes' && (
                      <ErrorBoundary scopeLabel="FSRS 复盘库" onResetToSafe={() => setActiveTab('plan')}>
                        <MistakesView
                          mediaOrigin={studio.mediaOrigin}
                          mistakes={studio.mistakes}
                          filterTab={mistakesFilter}
                          onSelectFilterTab={setMistakesFilter}
                          scene={studio.config.scene}
                          fsrsTargetRetention={studio.config.studyPrefs?.fsrsTargetRetention ?? 0.9}
                          onAddMistake={(item) => void studio.addMistake(item)}
                          onUpdateMistake={(id, patch) => void studio.updateMistake(id, patch)}
                          onDeleteMistake={(id) => void studio.deleteMistake(id)}
                          onDeleteMistakesBatch={(ids) => void studio.deleteMistakesBatch(ids)}
                          onAskAi={(text) => void handleAskAi(text)}
                          onJumpToNote={handleJumpToNote}
                          onJumpToPdf={handleJumpToPdf}
                          onJumpToVideo={handleJumpToVideoTarget}
                          onWikiLinkClick={handleOpenOrCreateWikiPage}
                          focusMistakeSignal={focusMistakeSignal}
                        />
                      </ErrorBoundary>
                    )}

                    {activeTab.startsWith('custom:') &&
                      (() => {
                        const tabId = activeTab.slice('custom:'.length);
                        const customTab = (studio.config.customTabs ?? []).find(
                          (t) => t.id === tabId,
                        );
                        if (!customTab || customTab.kind === 'web') return null;
                        if (!enabledCustomTabs.boards) {
                          return (
                            <div className="flex h-full w-full items-center justify-center p-8 text-center">
                              <div className="glass-panel max-w-md p-6">
                                <p className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                                  自由笔记板插件当前已关闭
                                </p>
                                <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                                  在「工作台工坊 → 扩展与插件」中重新启用「自由笔记清单板」即可继续使用。
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWorkshopInitialTab('plugins');
                                    setWorkshopOpen(true);
                                  }}
                                  className="cta-pill pressable mt-4 inline-flex h-8 cursor-pointer items-center px-3.5 text-[12px]"
                                >
                                  打开工作台工坊
                                </button>
                              </div>
                            </div>
                          );
                        }
                        return (
                          <CustomTabView
                            key={customTab.id}
                            tab={customTab}
                            cards={studio.customBoards[customTab.id] ?? []}
                            onSaveCards={(cards) => void studio.saveCustomBoard(customTab.id, cards)}
                            onAskAi={(text) => void handleAskAi(text)}
                            onRemoveTab={() => {
                              void studio.removeCustomTab(customTab.id);
                              setActiveTab('plan');
                            }}
                          />
                        );
                      })()}
                  </motion.div>
                </AnimatePresence>
              </div>
            )}
          </main>

          {/* Universal Pluggable Right AI Drawer */}
          <AiDrawer
            open={drawer.open}
            width={drawer.width}
            isDragging={drawer.isDragging}
            dragHandlers={drawer.dragHandlers}
            onClose={() => drawer.setOpen(false)}
            config={studio.config}
            catalog={studio.catalog}
            schedule={studio.schedule}
            dataDir={studio.dataDir}
            projectDir={studio.projectDir}
            messages={studio.aiMessages}
            onSaveMessages={studio.setAndSaveAiMessages}
            onImportScheduleJson={studio.importScheduleJson}
            onPickPlanFile={studio.pickAndImportScheduleFile}
            onQuickSwitchWebview={(name, url) =>
              void studio.updateConfig(
                {
                  ai: {
                    mode: 'webview',
                    assistantName: name,
                    webviewUrl: url,
                    preloadWebview: true,
                  },
                },
                false,
              )
            }
            onOpenAiSettings={() => {
              setSettingsSection('ai');
              setSettingsOpen(true);
            }}
            onQuickSaveAiConfig={(patch) => studio.updateConfig({ ai: patch }, false)}
            onOpenDataFolder={() => void window.study.openDataFolder()}
            pendingInjection={pendingInjection}
            onInjectionConsumed={(id) =>
              setPendingInjection((prev) => (prev?.id === id ? null : prev))
            }
            onDistillToNotes={handleDistillAiToNotes}
            onSaveQaFlashcard={handleSaveQaFlashcard}
            onWikiLinkClick={handleOpenOrCreateWikiPage}
            activeNoteTitle={activeNoteTitle}
            aiMemoryEnabled={aiMemoryEnabled}
            aiMemory={studio.aiMemory}
            onSaveAiMemory={studio.saveAiMemory}
            onOpenMemoryModal={() => setAiMemoryModalOpen(true)}
            diagnosticCounts={diagnosticCounts}
            onApplyWorkspaceActions={handleApplyWorkspaceActions}
          />
        </div>

        {/* Floating Quick-Note Drawer (全屏 / 网页全屏看课时按 Alt+N 或点「随看随记」直接写当前笔记) */}
        <QuickNoteDrawer
          open={quickNoteOpen}
          onClose={() => setQuickNoteOpen(false)}
          pages={studio.notesWorkspace.pages}
          activePageId={studio.notesWorkspace.activePageId}
          mediaOrigin={studio.mediaOrigin}
          linkedLesson={activeLessonForQuickNote}
          onCreateLessonNote={handleCreateLessonNoteFromQuickNote}
          currentVideoTimeSec={activeContext.activeLesson?.currentSec}
          onSelectPage={(pageId) => {
            void studio.mutateNotesWorkspace((prev) => ({ ...prev, activePageId: pageId }));
          }}
          onAppendBlock={handleQuickNoteAppendBlock}
          onSaveNoteImage={studio.saveNoteImage}
          onTriggerVideoSnip={() => {
            setQuickNoteOpen(false);
            if (activeTab === 'video') setCinemaCaptureSignal((n) => n + 1);
            else {
              setRegionPresetVideoRect(null);
              setGlobalRegionCaptureOpen(true);
            }
          }}
          onOpenFullNotes={(pageId) => {
            if (isFullScreen) void window.study.windowControl('exit-fullscreen');
            setCinemaExitFsSignal((n) => n + 1);
            handleJumpToNote(pageId);
          }}
        />

        {/* Global Window / Screen Capture Picker + Cropper */}
        <WindowCaptureModal
          open={windowCaptureOpen}
          onClose={() => setWindowCaptureOpen(false)}
          onSwitchToRegionSelect={() => setGlobalRegionCaptureOpen(true)}
          onDeliverImage={handleDeliverWindowCapture}
        />

        {/* Global Region Capture Overlay (直接对着当前视频 / PDF / 笔记自由框选) */}
        <RegionCaptureOverlay
          active={globalRegionCaptureOpen}
          presetVideoRect={regionPresetVideoRect}
          onCancel={() => {
            setGlobalRegionCaptureOpen(false);
            setRegionPresetVideoRect(null);
          }}
          onSwitchToWindowPicker={() => {
            setGlobalRegionCaptureOpen(false);
            setRegionPresetVideoRect(null);
            setWindowCaptureOpen(true);
          }}
          onConfirm={(rect, action) => {
            setGlobalRegionCaptureOpen(false);
            setRegionPresetVideoRect(null);
            void handleDeliverRegionCapture(rect, action);
          }}
        />

        {/* Global Ctrl+K Quick-Jump & Action Command Palette */}
        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          pages={studio.notesWorkspace.pages}
          books={studio.catalog.books}
          mistakes={studio.mistakes}
          schedule={studio.schedule}
          pdfPages={studio.progress.pdfPages}
          dueCount={mistakeDueCount}
          resolvedTheme={studio.resolvedTheme}
          onJumpToNote={(pageId) => handleJumpToNote(pageId)}
          onJumpToMistake={(mistakeId, startSession) =>
            handleJumpToMistake(mistakeId, startSession)
          }
          onJumpToPdf={handleJumpToPdf}
          onJumpToTask={(date) => handleJumpToTask(date)}
          onCreateNewNote={handleCreateQuickNote}
          onStartDueReview={handleStartDueReview}
          onToggleAi={drawer.toggle}
          onCycleTheme={handleCycleTheme}
        />

        {/* One-Screen Minimal Onboarding Wizard */}
        <AnimatePresence>
          {onboardingOpen && (
            <OnboardingWizard
              config={studio.config}
              onSelectScene={(scene) => studio.applyScenePreset(scene, false)}
              onUpdateConfig={studio.updateConfig}
              onSetPluginEnabled={studio.setPluginEnabled}
              onApplyWorkspaceActions={handleApplyWorkspaceActions}
              onChangeLanguage={(language) => studio.updateConfig({ language }, false)}
              onStartBiliImport={(url) => {
                void (async () => {
                  try {
                    await studio.updateConfig(onboardingCompletedPatch, false);
                  } catch {
                    // 即便持久化失败也允许继续进入导入弹窗
                  }
                  setOnboardingOpen(false);
                  openUnifiedImport('bilibili', url ?? '');
                })();
              }}
              onStartLocalImport={async () => {
                await studio.updateConfig(onboardingCompletedPatch, false);
                setOnboardingOpen(false);
                await studio.pickAndAddFolders();
              }}
              onLoadSample={async () => {
                await studio.updateConfig(onboardingCompletedPatch, false);
                setOnboardingOpen(false);
                await studio.loadSampleSchedule();
              }}
              onSkip={async () => {
                await studio.updateConfig(onboardingCompletedPatch, false);
                setOnboardingOpen(false);
              }}
              onOpenSettings={() => {
                setSettingsSection('appearance');
                setSettingsOpen(true);
              }}
            />
          )}
        </AnimatePresence>

        {/* Task Delay & Schedule Edit Modal */}
        <AnimatePresence>
          {rescheduleOpen && (
            <TaskRescheduleModal
              schedule={studio.schedule}
              initialDate={selectedDate}
              scene={studio.config.scene}
              resolvedTheme={studio.resolvedTheme}
              onClose={() => setRescheduleOpen(false)}
              onMutate={studio.mutateSchedule}
              onSelectDate={setSelectedDate}
            />
          )}
        </AnimatePresence>

        {/* Unified Modular Import Modal (Bilibili / Local Course / Text Plan / Files) */}
        <AnimatePresence>
          {unifiedImportOpen && (
            <UnifiedImportModal
              open={unifiedImportOpen}
              initialTab={unifiedImportTab}
              initialUrl={unifiedImportUrl}
              initialPreview={unifiedImportPreview}
              config={studio.config}
              catalog={studio.catalog}
              onClose={closeUnifiedImport}
              onCommitDraft={studio.importTaskDraft}
              onPickFolders={studio.pickAndAddFolders}
              onPickFiles={studio.pickAndImportFiles}
            />
          )}
        </AnimatePresence>

        {/* Workbench Workshop Modal (Plugins / Custom Tabs / Optional DSH Extension) */}
        <AnimatePresence>
          {workshopOpen && (
            <WorkshopModal
              config={studio.config}
              userPlugins={studio.userPlugins}
              dshStatus={studio.dshStatus ?? EMPTY_DSH_STATUS}
              activeContext={activeContext}
              dataDir={studio.dataDir}
              projectDir={studio.projectDir}
              notes={studio.progress.notes}
              mistakes={studio.mistakes}
              initialTab={workshopInitialTab}
              onClose={() => setWorkshopOpen(false)}
              onSetPluginEnabled={studio.setPluginEnabled}
              onReloadPlugins={studio.reloadUserPlugins}
              onDeleteUserPlugin={studio.deleteUserPlugin}
              onCreateTab={async (tab) => {
                await studio.addCustomTab(tab);
              }}
              onPluginScaffolded={async () => {
                await studio.reloadUserPlugins();
              }}
              aiMemoryCount={studio.aiMemory.items.length}
              onOpenAiMemory={() => setAiMemoryModalOpen(true)}
            />
          )}
        </AnimatePresence>

        {/* AI Study Memory Plugin Manager Modal */}
        <AiMemoryModal
          open={aiMemoryModalOpen}
          onClose={() => setAiMemoryModalOpen(false)}
          memory={studio.aiMemory}
          onSaveMemory={studio.saveAiMemory}
          pluginEnabled={aiMemoryEnabled}
          onTogglePlugin={(enabled) => studio.setPluginEnabled('ai-memory', enabled)}
        />

        {/* Floating Preferences Modal */}
        <AnimatePresence>
          {settingsOpen && (
            <SettingsModal
              initialSection={settingsSection}
              config={studio.config}
              resolvedTheme={studio.resolvedTheme}
              catalog={studio.catalog}
              schedule={studio.schedule}
              dataDir={studio.dataDir}
              projectDir={studio.projectDir}
              onClose={() => setSettingsOpen(false)}
              onUpdateConfig={studio.updateConfig}
              onApplyScenePreset={studio.applyScenePreset}
              onOpenWorkshop={() => {
                setSettingsOpen(false);
                setWorkshopInitialTab('plugins');
                setWorkshopOpen(true);
              }}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onOpenReschedule={() => setRescheduleOpen(true)}
              onPickFolders={async () => {
                await studio.pickAndAddFolders();
              }}
              onRemoveFolder={studio.removeFolder}
              onRescanLibrary={studio.rescan}
              onOpenDataFolder={() => void window.study.openDataFolder()}
              onBackupRestored={studio.reloadAll}
              onSetPluginEnabled={studio.setPluginEnabled}
              onAskSoftwareHelp={handleAskSoftwareHelp}
            />
          )}
        </AnimatePresence>

        <Toaster
          position="bottom-left"
          theme={studio.resolvedTheme === 'ink' ? 'dark' : 'light'}
          className="study-toaster"
          duration={2000}
          visibleToasts={2}
          offset={{ bottom: 14, left: sidebarWidth + 14 }}
          mobileOffset={{ bottom: 14, left: sidebarWidth + 14 }}
          toastOptions={{
            style: {
              background: 'var(--surface-solid)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--ink-primary)',
              borderRadius: '10px',
              padding: '7px 12px',
              fontSize: '12px',
              width: 'fit-content',
              maxWidth: '280px',
              boxShadow: 'var(--shadow-float)',
            },
          }}
        />
      </div>
    </MotionConfig>
  );
};

export default App;
