/**
 * ============================================================================
 * [PART P12 · Root Application Shell]  src/App.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 组装整个 Study Studio 桌面客户端外壳（TitleBar + SidebarRail + 主工作区 +
 *      右侧通用 AiDrawer + 悬浮 SettingsModal + 精简 Toaster）；
 *   2. 对「放映室」与「资料与文档」采用 Keep-Alive 常驻层，切换页面时不丢视频进度与 PDF 滚动位；
 *   3. 统一处理快捷键（Ctrl+, 打开/关闭悬浮设置）、专注计时与截题问 AI 联动。
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import type {
  AskAiPayload,
  BiliCoursePreview,
  FocusTarget,
  MistakesFilterTab,
  NavTab,
  RoadmapSubTab,
  StudySubTab,
  TopBarTabItem,
  VideoSubTab,
} from './types/studio';
import { todayIso } from './lib/format';
import { buildPlanCustomizationPrompt } from './lib/aiProviders';
import { getSceneMeta } from './lib/scenes';
import { VIEW_SWAP_TRANSITION } from './lib/motion';
import { useStudioData } from './hooks/useStudioData';
import { useGestureDrawer } from './hooks/useGestureDrawer';
import { TitleBar } from './components/TitleBar';
import {
  SIDEBAR_WIDTH_COLLAPSED,
  SIDEBAR_WIDTH_EXPANDED,
  SidebarRail,
} from './components/SidebarRail';
import { TodayView } from './components/TodayView';
import { VideoCinemaView } from './components/VideoCinemaView';
import { StudyReaderView } from './components/StudyReaderView';
import { ResourceHubPanel } from './components/ResourceHubPanel';
import { RoadmapView } from './components/RoadmapView';
import { MistakesView } from './components/MistakesView';
import { CustomTabView } from './components/CustomTabView';
import { AddTabModal } from './components/AddTabModal';
import { OnboardingWizard } from './components/OnboardingWizard';
import { TaskRescheduleModal } from './components/TaskRescheduleModal';
import { BiliImportModal } from './components/BiliImportModal';
import { SettingsModal, type SettingsSectionId } from './components/SettingsView';
import { AiDrawer, type AiAutoInjection } from './components/AiDrawer';

const VIDEO_TABS: TopBarTabItem[] = [
  { id: 'local', label: '本地视频' },
  { id: 'bilibili', label: 'bilibili' },
  { id: 'youtube', label: 'YouTube' },
];

const STUDY_TABS: TopBarTabItem[] = [
  { id: 'textbook', label: '讲义' },
  { id: 'workbook', label: '练习' },
  { id: 'drill', label: '题库' },
  { id: 'answer', label: '解析' },
  { id: 'reference', label: '速查' },
  { id: 'all', label: '全部' },
];

const ROADMAP_TABS: TopBarTabItem[] = [
  { id: 'map', label: '计划总览' },
  { id: 'calendar', label: '计划月历' },
];

const MISTAKES_TABS: TopBarTabItem[] = [
  { id: 'all', label: '全部错题' },
  { id: 'due', label: '今日待复盘' },
  { id: 'unmastered', label: '未掌握' },
  { id: 'mastered', label: '已掌握' },
];

export const App: React.FC = () => {
  const studio = useStudioData();
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [railExpanded, setRailExpanded] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('appearance');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingAutoChecked, setOnboardingAutoChecked] = useState(false);
  const [addTabOpen, setAddTabOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [biliImportOpen, setBiliImportOpen] = useState(false);
  const [biliImportUrl, setBiliImportUrl] = useState('');
  const [biliImportPreview, setBiliImportPreview] = useState<BiliCoursePreview | null>(null);
  const [mountedWebTabIds, setMountedWebTabIds] = useState<string[]>([]);
  const [isMaximized, setIsMaximized] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIso());

  const [videoSubTab, setVideoSubTab] = useState<VideoSubTab>('local');
  const [studySubTab, setStudySubTab] = useState<StudySubTab>('textbook');
  const [roadmapSubTab, setRoadmapSubTab] = useState<RoadmapSubTab>('map');
  const [mistakesFilter, setMistakesFilter] = useState<MistakesFilterTab>('all');

  const [videoTarget, setVideoTarget] = useState<FocusTarget | null>(null);
  const [studyTarget, setStudyTarget] = useState<FocusTarget | null>(null);
  const [pendingInjection, setPendingInjection] = useState<AiAutoInjection | null>(null);
  const [focusTimerRunning, setFocusTimerRunning] = useState(false);

  const drawer = useGestureDrawer({
    minWidth: 360,
    maxWidth: 680,
    defaultWidth: 420,
    initialOpen: false,
  });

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
  }, [focusTimerRunning, studio]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsSection('appearance');
        setSettingsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-open the 4-step Onboarding Wizard on first launch when onboardingCompleted is false
  useEffect(() => {
    if (onboardingAutoChecked || studio.loading || !studio.config) return;
    setOnboardingAutoChecked(true);
    if (!studio.config.onboardingCompleted) {
      setOnboardingOpen(true);
    }
  }, [onboardingAutoChecked, studio.loading, studio.config]);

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

  const openBiliImportModal = useCallback(
    (url?: string, preview?: BiliCoursePreview | null) => {
      setBiliImportUrl(url ?? '');
      setBiliImportPreview(preview ?? null);
      setBiliImportOpen(true);
    },
    [],
  );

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
          toast.success('已收入错题本');
        }
      } catch (err) {
        toast.error(`唤起 AI 助手失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [drawer, studio],
  );

  const handleAskAiCustomizePlan = useCallback(
    (focusDay?: string) => {
      if (!studio.config || !studio.catalog || !studio.schedule) return;
      const prompt = buildPlanCustomizationPrompt(
        studio.config,
        studio.catalog,
        studio.schedule,
        studio.dataDir,
        focusDay ?? selectedDate,
      );
      void handleAskAi({ contextText: prompt });
    },
    [handleAskAi, selectedDate, studio.catalog, studio.config, studio.dataDir, studio.schedule],
  );

  // Track visited custom web tabs (e.g. Bilibili) so they stay Keep-Alive without reloading
  useEffect(() => {
    if (!activeTab.startsWith('custom:') || !studio.config) return;
    const tabId = activeTab.slice('custom:'.length);
    const tab = (studio.config.customTabs ?? []).find((t) => t.id === tabId);
    if (tab && tab.kind === 'web') {
      setMountedWebTabIds((prev) => (prev.includes(tabId) ? prev : [...prev, tabId]));
    }
  }, [activeTab, studio.config]);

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
    const sceneMeta = getSceneMeta(studio.config?.scene);
    if (activeTab.startsWith('custom:')) {
      const tabId = activeTab.slice('custom:'.length);
      const found = (studio.config?.customTabs ?? []).find((t) => t.id === tabId);
      return { title: found?.title ?? '自定义栏目' };
    }
    switch (activeTab) {
      case 'today':
        return { title: `${sceneMeta.navLabels.today}任务` };
      case 'video':
        return {
          title: sceneMeta.navLabels.video,
          tabs: VIDEO_TABS,
          activeTabId: videoSubTab,
          onSelectTabId: (id: string) => setVideoSubTab(id as VideoSubTab),
        };
      case 'study':
        return {
          title: sceneMeta.navLabels.study,
          tabs: STUDY_TABS,
          activeTabId: studySubTab,
          onSelectTabId: (id: string) => setStudySubTab(id as StudySubTab),
        };
      case 'resources':
        return { title: sceneMeta.navLabels.resources };
      case 'roadmap':
        return {
          title: sceneMeta.navLabels.roadmap,
          tabs: ROADMAP_TABS,
          activeTabId: roadmapSubTab,
          onSelectTabId: (id: string) => setRoadmapSubTab(id as RoadmapSubTab),
        };
      case 'mistakes':
        return {
          title: sceneMeta.navLabels.mistakes,
          tabs: MISTAKES_TABS,
          activeTabId: mistakesFilter,
          onSelectTabId: (id: string) => setMistakesFilter(id as MistakesFilterTab),
        };
      default:
        return { title: studio.config?.workspaceName || 'Study Studio' };
    }
  }, [activeTab, mistakesFilter, roadmapSubTab, studio.config?.customTabs, studio.config?.scene, studio.config?.workspaceName, studySubTab, videoSubTab]);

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
            正在装载 Study Studio…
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
            onOpenAddTab={() => setAddTabOpen(true)}
            onOpenOnboarding={() => setOnboardingOpen(true)}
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
                onOpenBiliImport={(url, preview) => openBiliImportModal(url, preview)}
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
                onOpenResources={() => setActiveTab('resources')}
                onJumpToVideo={handleJumpToVideo}
                onSavePdfPage={(bookId, page) => void studio.savePdfPage(bookId, page)}
                onAskAi={(payload) => void handleAskAi(payload)}
                onOpenExternal={(filePath) => void window.study.openExternalFile(filePath)}
                onPickFolders={() => void studio.pickAndAddFolders()}
              />
            </div>

            {/* Keep-Alive Layer 3: Dedicated Resource Search & Cloud Drive Hub */}
            <div
              aria-hidden={activeTab !== 'resources'}
              className="absolute inset-0"
              style={{
                visibility: activeTab === 'resources' ? 'visible' : 'hidden',
                opacity: activeTab === 'resources' ? 1 : 0,
                pointerEvents: activeTab === 'resources' ? 'auto' : 'none',
                zIndex: activeTab === 'resources' ? 10 : 0,
                transition: 'opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              <ResourceHubPanel
                books={studio.catalog.books}
                resources={studio.resources}
                onSaveResources={(next) => void studio.saveResources(next)}
                onOpenLocalBook={(book) => {
                  setStudyTarget({ mode: 'pdf', primaryBookId: book.id, studySubTab: 'all' });
                  setStudySubTab('all');
                  setActiveTab('study');
                }}
                onPickFolders={() => void studio.pickAndAddFolders()}
                onAskAi={(text) => void handleAskAi(text)}
                onOpenBiliImport={(url) => openBiliImportModal(url)}
              />
            </div>

            {/* Keep-Alive Layer 3+: Resident Custom Web Tabs (e.g. Bilibili, Dictionary, Whiteboard) */}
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
                      setActiveTab('today');
                    }}
                  />
                </div>
              );
            })}

            {/* Routed Views */}
            {activeTab !== 'video' && activeTab !== 'study' && activeTab !== 'resources' && !activeCustomWebTabId && (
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
                    {activeTab === 'today' && (
                      <TodayView
                        schedule={studio.schedule}
                        catalog={studio.catalog}
                        progress={studio.progress}
                        config={studio.config}
                        selectedDate={selectedDate}
                        onSelectDate={setSelectedDate}
                        onToggleBlock={(date, blockId, done) =>
                          void studio.toggleBlockDone(date, blockId, done)
                        }
                        onOpenFocus={handleOpenFocus}
                        onAskAiCustomizePlan={() => handleAskAiCustomizePlan()}
                        onPickPlanFile={() => void studio.pickAndImportScheduleFile()}
                        onOpenOnboarding={() => setOnboardingOpen(true)}
                        onOpenAddTab={() => setAddTabOpen(true)}
                        onOpenReschedule={() => setRescheduleOpen(true)}
                        onOpenBiliImport={() => openBiliImportModal()}
                        onPickFolders={() => void studio.pickAndAddFolders()}
                        onLoadSampleSchedule={() => void studio.loadSampleSchedule()}
                        focusTimerRunning={focusTimerRunning}
                        focusSecondsToday={focusSecondsToday}
                        onToggleFocusTimer={() => setFocusTimerRunning((v) => !v)}
                      />
                    )}

                    {activeTab === 'roadmap' && (
                      <RoadmapView
                        catalog={studio.catalog}
                        schedule={studio.schedule}
                        progress={studio.progress}
                        selectedDate={selectedDate}
                        subView={roadmapSubTab}
                        onSelectDateAndGoToday={(date) => {
                          setSelectedDate(date);
                          setActiveTab('today');
                        }}
                        onOpenFocus={handleOpenFocus}
                        onAskAiCustomizePlan={(day) => handleAskAiCustomizePlan(day)}
                        onPickFolders={() => void studio.pickAndAddFolders()}
                        onOpenCourseImport={() => openBiliImportModal()}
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

                    {activeTab.startsWith('custom:') && (() => {
                      const tabId = activeTab.slice('custom:'.length);
                      const customTab = (studio.config.customTabs ?? []).find((t) => t.id === tabId);
                      if (!customTab || customTab.kind === 'web') return null;
                      return (
                        <CustomTabView
                          key={customTab.id}
                          tab={customTab}
                          cards={studio.customBoards[customTab.id] ?? []}
                          onSaveCards={(cards) => void studio.saveCustomBoard(customTab.id, cards)}
                          onAskAi={(text) => void handleAskAi(text)}
                          onRemoveTab={() => {
                            void studio.removeCustomTab(customTab.id);
                            setActiveTab('today');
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
            onOpenDataFolder={() => void window.study.openDataFolder()}
            pendingInjection={pendingInjection}
            onInjectionConsumed={(id) =>
              setPendingInjection((prev) => (prev?.id === id ? null : prev))
            }
          />
        </div>

        {/* Interactive 5-Step Onboarding Wizard */}
        <AnimatePresence>
          {onboardingOpen && (
            <OnboardingWizard
              config={studio.config}
              catalog={studio.catalog}
              schedule={studio.schedule}
              dataDir={studio.dataDir}
              projectDir={studio.projectDir}
              resolvedTheme={studio.resolvedTheme}
              onClose={() => setOnboardingOpen(false)}
              onSelectScene={studio.applyScenePreset}
              onUpdateAi={(aiPatch) => studio.updateConfig({ ai: aiPatch }, false)}
              onPickFolders={studio.pickAndAddFolders}
              onPickPlanFile={studio.pickAndImportScheduleFile}
              onImportPlanText={studio.importScheduleJson}
              onLoadSample={studio.loadSampleSchedule}
              onFinishWithTabs={async (scene, includeRecommendedBoard, pinnedWebTabs) => {
                const meta = getSceneMeta(scene);
                const existing = studio.config?.customTabs ?? [];
                const existingTitles = new Set(existing.map((t) => t.title));
                const additions = [
                  ...pinnedWebTabs,
                  ...(includeRecommendedBoard
                    ? meta.recommendedTabs.filter((t) => t.kind === 'board')
                    : []),
                ]
                  .filter((t) => !existingTitles.has(t.title))
                  .map((t, idx) => ({
                    ...t,
                    id: `tab_${scene}_${idx + 1}_${Date.now().toString(36)}`,
                  }));
                await studio.updateConfig(
                  {
                    scene,
                    workspaceName: meta.defaultWorkspaceName,
                    goalTitle: meta.defaultGoalTitle,
                    onboardingCompleted: true,
                    customTabs: [...existing, ...additions],
                  },
                  false,
                );
                setOnboardingOpen(false);
              }}
              onSkip={async () => {
                await studio.updateConfig({ onboardingCompleted: true }, false);
                setOnboardingOpen(false);
              }}
              onOpenAiDrawer={() => drawer.setOpen(true)}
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

        {/* Bilibili Course Auto-Schedule Modal */}
        <AnimatePresence>
          {biliImportOpen && (
            <BiliImportModal
              initialUrl={biliImportUrl}
              initialPreview={biliImportPreview}
              config={studio.config}
              resolvedTheme={studio.resolvedTheme}
              hasExistingSchedule={studio.schedule.days.length > 0}
              onClose={() => setBiliImportOpen(false)}
              onImport={studio.importBiliCourseSchedule}
            />
          )}
        </AnimatePresence>

        {/* Add Custom Sidebar Tab Modal */}
        <AnimatePresence>
          {addTabOpen && (
            <AddTabModal
              projectDir={studio.projectDir}
              dataDir={studio.dataDir}
              resolvedTheme={studio.resolvedTheme}
              onClose={() => setAddTabOpen(false)}
              onCreate={async (tab) => {
                const created = await studio.addCustomTab(tab);
                if (created) setActiveTab(`custom:${created.id}`);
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
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onOpenAddTab={() => setAddTabOpen(true)}
              onOpenReschedule={() => setRescheduleOpen(true)}
              onPickFolders={studio.pickAndAddFolders}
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
