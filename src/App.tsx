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
  DayPlan,
  DshBridgeStatus,
  FocusTarget,
  MistakesFilterTab,
  NavTab,
  PlanSubTab,
  StudioConfigPatch,
  StudySubTab,
  TaskBlock,
  TopBarTabItem,
  VideoSubTab,
} from './types/studio';
import { todayIso } from './lib/format';
import { getSceneMeta } from './lib/scenes';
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
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [unifiedImportOpen, setUnifiedImportOpen] = useState(false);
  const [unifiedImportTab, setUnifiedImportTab] = useState<UnifiedImportTabId>('bilibili');
  const [unifiedImportUrl, setUnifiedImportUrl] = useState('');
  const [unifiedImportPreview, setUnifiedImportPreview] = useState<BiliCoursePreview | null>(null);
  const [mountedWebTabIds, setMountedWebTabIds] = useState<string[]>([]);
  const [mountedPluginIds, setMountedPluginIds] = useState<string[]>([]);
  const [isMaximized, setIsMaximized] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIso());

  const [planSubTab, setPlanSubTab] = useState<PlanSubTab>('today');
  const [videoSubTab, setVideoSubTab] = useState<VideoSubTab>('local');
  const [studySubTab, setStudySubTab] = useState<StudySubTab>('textbook');
  const [mistakesFilter, setMistakesFilter] = useState<MistakesFilterTab>('all');

  const [videoTarget, setVideoTarget] = useState<FocusTarget | null>(null);
  const [studyTarget, setStudyTarget] = useState<FocusTarget | null>(null);
  const [pendingInjection, setPendingInjection] = useState<AiAutoInjection | null>(null);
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
      if (active) setIsMaximized(st.isMaximized);
    });
    const unsub = window.study.onWindowStateChange((st) => setIsMaximized(st.isMaximized));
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
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsSection('appearance');
        setSettingsOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'j' || e.key === 'J')) {
        e.preventDefault();
        drawer.toggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer]);

  // 首次启动自动弹出一屏极简新手引导
  useEffect(() => {
    if (onboardingAutoChecked || studio.loading || !studio.config) return;
    setOnboardingAutoChecked(true);
    if (!studio.config.onboardingCompleted) {
      setOnboardingOpen(true);
    }
  }, [onboardingAutoChecked, studio.loading, studio.config]);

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
      setActiveTab('video');
    } else {
      if (target.studySubTab) setStudySubTab(target.studySubTab);
      setStudyTarget(target);
      setActiveTab('study');
    }
  }, []);

  const handleJumpToStudy = useCallback(
    (unitId: string | undefined, subTab: StudySubTab, bookId?: string) => {
      setStudySubTab(subTab);
      setStudyTarget({ mode: 'pdf', unitId, primaryBookId: bookId, studySubTab: subTab });
      setActiveTab('study');
    },
    [],
  );

  const handleJumpToVideo = useCallback((unitId: string) => {
    setVideoTarget({ mode: 'video', unitId });
    setActiveTab('video');
  }, []);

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
    return studio.mistakes.filter((m) => !m.mastered && m.nextReviewDate <= today).length;
  }, [studio.mistakes]);

  const focusSecondsToday = studio.progress?.dailyFocusSec[todayIso()] ?? 0;

  const handleCycleTheme = useCallback(() => {
    if (!studio.config) return;
    const next = studio.resolvedTheme === 'paper' ? 'ink' : 'paper';
    void studio.updateConfig({ theme: next }, false);
  }, [studio]);

  const topBarConfig = useMemo(() => {
    const sceneMeta = getSceneMeta(studio.config?.scene, lang);
    if (activeTab.startsWith('custom:')) {
      const tabId = activeTab.slice('custom:'.length);
      const found = (studio.config?.customTabs ?? []).find((tItem) => tItem.id === tabId);
      return { title: found?.title ?? (isEn ? 'Custom Tab' : '自定义栏目') };
    }
    if (activeTab.startsWith('plugin:')) {
      const pluginId = activeTab.slice('plugin:'.length);
      const record = studio.userPlugins.find((r) => r.manifest.id === pluginId);
      return {
        title:
          record?.manifest.name ||
          record?.manifest.sidebarTitle ||
          (isEn ? 'User Plugin' : '用户插件'),
      };
    }
    switch (activeTab) {
      case 'plan':
        return {
          title: sceneMeta.navLabels.plan,
          tabs: isEn ? PLAN_TABS_EN : PLAN_TABS_ZH,
          activeTabId: planSubTab,
          onSelectTabId: (id: string) => setPlanSubTab(id as PlanSubTab),
        };
      case 'notes':
        return {
          title: sceneMeta.navLabels.notes,
        };
      case 'video':
        return {
          title: sceneMeta.navLabels.video,
          tabs: isEn ? VIDEO_TABS_EN : VIDEO_TABS_ZH,
          activeTabId: videoSubTab,
          onSelectTabId: (id: string) => setVideoSubTab(id as VideoSubTab),
        };
      case 'study':
        return {
          title: sceneMeta.navLabels.study,
          tabs: isEn ? STUDY_TABS_EN : STUDY_TABS_ZH,
          activeTabId: studySubTab,
          onSelectTabId: (id: string) => setStudySubTab(id as StudySubTab),
        };
      case 'mistakes':
        return {
          title: sceneMeta.navLabels.mistakes,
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
    !activeCustomWebTabId &&
    (!activePluginId || pluginUnavailable);
  const onboardingCompletedPatch: StudioConfigPatch = { onboardingCompleted: true };

  return (
    <MotionConfig reducedMotion={studio.config.appearance?.reducedEffects ? 'always' : 'user'}>
      <div
        className={`relative flex h-screen w-screen flex-col overflow-hidden text-[var(--ink-primary)] ${
          isMaximized ? 'rounded-none border-0' : 'rounded-[16px] border'
        }`}
        style={{
          backgroundColor: 'var(--shell-chrome)',
          borderColor: isMaximized ? 'transparent' : 'var(--window-border)',
        }}
      >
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
          sidebarWidth={sidebarWidth}
        />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <SidebarRail
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            scene={studio.config.scene}
            customTabs={studio.config.customTabs ?? []}
            enabledCustomTabs={enabledCustomTabs}
            userSidebarPlugins={userSidebarPlugins}
            sidebarOrder={studio.config.sidebarOrder}
            onReorderSidebar={(nextOrder) =>
              void studio.updateConfig({ sidebarOrder: nextOrder }, false)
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

          <main
            className={`workspace-inset relative min-w-0 flex-1 overflow-hidden ${
              isMaximized ? 'rounded-tl-[14px] border-t border-l' : 'mb-1.5 rounded-[11px] border'
            }`}
            style={{
              borderColor: 'var(--workspace-rim)',
              marginRight: drawer.open
                ? `${drawer.width + (isMaximized ? 0 : 6)}px`
                : isMaximized
                  ? '0px'
                  : '6px',
              transition: drawer.isDragging
                ? 'none'
                : 'margin-right 300ms cubic-bezier(0.23, 1, 0.32, 1)',
            }}
          >
            <div className="workspace-ambient pointer-events-none absolute inset-0" />

            {/* Keep-Alive Layer 1: Screening Room */}
            <div
              aria-hidden={activeTab !== 'video'}
              className="absolute inset-0"
              style={{
                visibility: activeTab === 'video' ? 'visible' : 'hidden',
                opacity: activeTab === 'video' ? 1 : 0,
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
              />
            </div>

            {/* Keep-Alive Layer 2: Dual-Pane Study Reader */}
            <div
              aria-hidden={activeTab !== 'study'}
              className="absolute inset-0"
              style={{
                visibility: activeTab === 'study' ? 'visible' : 'hidden',
                opacity: activeTab === 'study' ? 1 : 0,
                pointerEvents: activeTab === 'study' ? 'auto' : 'none',
                zIndex: activeTab === 'study' ? 10 : 0,
                transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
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
                onAskAi={(payload) => void handleAskAi(payload)}
                onOpenExternal={(filePath) => void window.study.openExternalFile(filePath)}
                onPickFolders={() => void studio.pickAndAddFolders()}
              />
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
              <div className="relative z-10 h-full w-full overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={VIEW_SWAP_TRANSITION}
                    className="h-full w-full overflow-y-auto"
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

                    {activeTab === 'notes' && (
                      <NotionNotesView
                        workspace={studio.notesWorkspace}
                        onSaveWorkspace={(next) => studio.saveNotesWorkspace(next)}
                        onExportMarkdown={(title, md) => studio.exportNoteMarkdown(title, md)}
                        videoNotes={studio.progress.notes}
                        schedule={studio.schedule}
                        onOpenFocus={handleOpenFocus}
                        onAskAi={(prompt) => void handleAskAi(prompt)}
                        aiConfig={studio.config.ai}
                        onOpenAiSettings={() => {
                          setSettingsSection('ai');
                          setSettingsOpen(true);
                        }}
                        onQuickSaveAiConfig={(patch) =>
                          studio.updateConfig({ ai: patch }, false)
                        }
                        focusTaskNoteSignal={focusTaskNoteSignal}
                      />
                    )}

                    {activeTab === 'mistakes' && (
                      <MistakesView
                        mediaOrigin={studio.mediaOrigin}
                        mistakes={studio.mistakes}
                        filterTab={mistakesFilter}
                        scene={studio.config.scene}
                        onAddMistake={(item) => void studio.addMistake(item)}
                        onUpdateMistake={(id, patch) => void studio.updateMistake(id, patch)}
                        onDeleteMistake={(id) => void studio.deleteMistake(id)}
                        onAskAi={(text) => void handleAskAi(text)}
                      />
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
          />
        </div>

        {/* One-Screen Minimal Onboarding Wizard */}
        <AnimatePresence>
          {onboardingOpen && (
            <OnboardingWizard
              config={studio.config}
              onSelectScene={(scene) => studio.applyScenePreset(scene, false)}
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
            />
          )}
        </AnimatePresence>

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
