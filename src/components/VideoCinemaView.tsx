/**
 * ============================================================================
 * [PART P13b · Screening Room with Real-Time Ambient Edge Glow]  VideoCinemaView.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 本地视频放映室（支持倍速、快捷键 Space / ← → / [ ]、自动断点续播）；
 *   2. 双层 64×36 Canvas 实时抽帧实现边缘投影扩散氛围光（requestVideoFrameCallback 节流）；
 *   3. 支持「截当前帧问 AI」，直接将高清画面帧与课程上下文发给右侧通用 AI 助手。
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CalendarPlus,
  Camera,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  Film,
  FolderPlus,
  Globe,
  ListVideo,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AskAiPayload,
  BiliCoursePreview,
  CatalogData,
  CourseUnit,
  FocusTarget,
  ProgressData,
  ScheduleData,
  StudioConfig,
  StudySubTab,
  VideoItem,
  VideoSubTab,
} from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';
import {
  STAGE_META,
  formatDurationLabel,
  formatTimecode,
  mediaFileUrl,
} from '../lib/format';
import { PAGE_COURSE_EXTRACT_SCRIPT, buildBiliAmbientScript } from '../lib/bilibiliAmbient';

export interface VideoCinemaViewProps {
  isVisible: boolean;
  mediaOrigin: string;
  catalog: CatalogData;
  schedule: ScheduleData;
  progress: ProgressData;
  config: StudioConfig;
  target: FocusTarget | null;
  activeSubTab: VideoSubTab;
  onSelectSubTab: (sub: VideoSubTab) => void;
  onChangeTarget: (next: FocusTarget) => void;
  onJumpToStudy: (unitId: string | undefined, subTab: StudySubTab, bookId?: string) => void;
  onSaveVideoProgress: (
    videoId: string,
    currentSec: number,
    durationSec: number,
    completed?: boolean,
  ) => void;
  onToggleTaskDone?: (date: string, blockId: string, done: boolean) => void;
  onAskAi: (payload: AskAiPayload) => void;
  onToggleCinemaAmbient?: (next: boolean) => void;
  onPickFolders: () => void;
  onLoadSampleSchedule?: () => void;
  onOpenBiliImport?: (initialUrl?: string, initialPreview?: BiliCoursePreview | null) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

const WEB_SUBTAB_URLS: Record<Exclude<VideoSubTab, 'local'>, string> = {
  bilibili: 'https://www.bilibili.com/',
  youtube: 'https://www.youtube.com/',
};

export function VideoCinemaView({
  isVisible,
  mediaOrigin,
  catalog,
  schedule,
  progress,
  config,
  target,
  activeSubTab,
  onSelectSubTab,
  onChangeTarget,
  onJumpToStudy,
  onSaveVideoProgress,
  onToggleTaskDone,
  onAskAi,
  onToggleCinemaAmbient,
  onPickFolders,
  onLoadSampleSchedule,
  onOpenBiliImport,
}: VideoCinemaViewProps) {
  const videoMap = useMemo(() => {
    const map = new Map<string, VideoItem>();
    for (const v of catalog.videos) map.set(v.id, v);
    return map;
  }, [catalog.videos]);

  const activeUnit: CourseUnit | undefined = useMemo(() => {
    if (target?.unitId) {
      const exact = catalog.units.find((u) => u.id === target.unitId);
      if (exact) return exact;
    }
    if (target?.videoId) {
      const owner = catalog.units.find(
        (u) =>
          u.lectureVideoIds.includes(target.videoId!) ||
          u.exerciseVideoIds.includes(target.videoId!) ||
          u.drillVideoIds.includes(target.videoId!),
      );
      if (owner) return owner;
    }
    return catalog.units[0];
  }, [catalog.units, target?.unitId, target?.videoId]);

  const activeVideo: VideoItem | undefined = useMemo(() => {
    if (target?.videoId && videoMap.has(target.videoId)) return videoMap.get(target.videoId);
    const firstId =
      activeUnit?.lectureVideoIds[0] ??
      activeUnit?.exerciseVideoIds[0] ??
      activeUnit?.drillVideoIds[0];
    if (firstId && videoMap.has(firstId)) return videoMap.get(firstId);
    return catalog.videos[0];
  }, [target?.videoId, videoMap, activeUnit, catalog.videos]);

  const queueItems = useMemo(() => {
    if (!activeUnit) return [];
    const entries: Array<{ video: VideoItem; badge: string; toneBg: string; toneFg: string }> = [];
    for (const id of activeUnit.lectureVideoIds) {
      const v = videoMap.get(id);
      if (v) entries.push({ video: v, badge: '主课', toneBg: 'var(--m3-blue-soft)', toneFg: 'var(--m3-blue)' });
    }
    for (const id of activeUnit.exerciseVideoIds) {
      const v = videoMap.get(id);
      if (v) entries.push({ video: v, badge: '练习', toneBg: 'var(--m3-amber-soft)', toneFg: 'var(--m3-amber)' });
    }
    for (const id of activeUnit.drillVideoIds) {
      const v = videoMap.get(id);
      if (v) entries.push({ video: v, badge: '巩固', toneBg: 'var(--m3-danger-soft)', toneFg: 'var(--m3-danger)' });
    }
    return entries;
  }, [activeUnit, videoMap]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ambientBgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ambientEdgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const webStageRef = useRef<HTMLDivElement | null>(null);
  const lastWebSubTabRef = useRef<Exclude<VideoSubTab, 'local'> | null>(null);
  const initialWebSrcRef = useRef<string>('https://www.bilibili.com/');
  const pendingWebUrlRef = useRef<string | null>(null);
  const webDomReadyRef = useRef(false);
  const lastAmbientDrawRef = useRef(0);
  const lastSavedAtRef = useRef(0);

  const [webMounted, setWebMounted] = useState(false);
  const [webUrlDraft, setWebUrlDraft] = useState('https://www.bilibili.com/');
  const [webActiveUrl, setWebActiveUrl] = useState('https://www.bilibili.com/');
  const [loggingInYt, setLoggingInYt] = useState(false);
  const [biliAmbientOn, setBiliAmbientOn] = useState<boolean>(
    () => config.appearance?.cinemaAmbient ?? true,
  );
  const [biliFocusOn, setBiliFocusOn] = useState<boolean>(true);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);

  const isWebMode = activeSubTab !== 'local';
  const biliAmbientStrength = config.appearance?.cinemaAmbientStrength ?? 'standard';

  const injectBiliEnhance = useCallback(() => {
    const el = webviewRef.current;
    if (!el || !webDomReadyRef.current) return;
    let curUrl = webActiveUrl;
    try {
      const u = el.getURL();
      if (u) curUrl = u;
    } catch {
      return;
    }
    if (!/(bilibili|youtube)\.com/i.test(curUrl)) return;
    const script = buildBiliAmbientScript({
      ambient: biliAmbientOn,
      focus: biliFocusOn,
      strength: biliAmbientStrength,
    });
    try {
      void el.executeJavaScript(script, false).catch(() => {});
    } catch {
      // ignore while guest is transitioning
    }
  }, [biliAmbientOn, biliFocusOn, biliAmbientStrength, webActiveUrl]);

  const handleExtractCurrentWebPage = useCallback(async () => {
    if (!onOpenBiliImport) return;
    const el = webviewRef.current;
    let curUrl = webActiveUrl;
    try {
      const u = el?.getURL();
      if (u) curUrl = u;
    } catch {
      // ignore
    }
    // On Bilibili video pages, let the modal call Bilibili API for full 100+ episode catalog
    if (/bilibili\.com\/video\/BV|b23\.tv/i.test(curUrl)) {
      onOpenBiliImport(curUrl, null);
      return;
    }
    // On YouTube or any other web page, extract playlist / chapters / current video directly from live DOM!
    if (el && webDomReadyRef.current) {
      try {
        const extracted = (await el.executeJavaScript(
          PAGE_COURSE_EXTRACT_SCRIPT,
          true,
        )) as BiliCoursePreview | null;
        if (extracted && Array.isArray(extracted.episodes) && extracted.episodes.length > 0) {
          onOpenBiliImport(curUrl, extracted);
          return;
        }
      } catch {
        // fallback to URL resolver
      }
    }
    onOpenBiliImport(curUrl, null);
  }, [onOpenBiliImport, webActiveUrl]);

  const navigateWebview = useCallback(
    (url: string) => {
      setWebUrlDraft(url);
      setWebActiveUrl(url);
      if (!webMounted) {
        initialWebSrcRef.current = url;
        pendingWebUrlRef.current = null;
        setWebMounted(true);
        return;
      }
      if (webDomReadyRef.current && webviewRef.current) {
        pendingWebUrlRef.current = null;
        try {
          void webviewRef.current.loadURL(url).catch(() => {});
        } catch {
          pendingWebUrlRef.current = url;
        }
      } else {
        pendingWebUrlRef.current = url;
      }
    },
    [webMounted],
  );

  // Direct episode jump when clicking a Bilibili/YouTube/web-linked task from TodayView or Plan!
  // Runs BEFORE the activeSubTab preset effect so clicking a task jumps directly without touching homepage first.
  useEffect(() => {
    if (!target?.webUrl) return;
    const url = target.webUrl.trim();
    if (!url) return;
    const sub: Exclude<VideoSubTab, 'local'> = /youtube\.com|youtu\.be/i.test(url)
      ? 'youtube'
      : 'bilibili';
    lastWebSubTabRef.current = sub;
    onSelectSubTab(sub);
    navigateWebview(url);
  }, [target?.webUrl, onSelectSubTab, navigateWebview]);

  // Mount Keep-Alive webview on first web tab visit; only navigate when switching to a DIFFERENT web site tab
  useEffect(() => {
    if (activeSubTab === 'local') return;
    if (lastWebSubTabRef.current !== activeSubTab) {
      const presetUrl = WEB_SUBTAB_URLS[activeSubTab];
      lastWebSubTabRef.current = activeSubTab;
      navigateWebview(presetUrl);
    }
  }, [activeSubTab, navigateWebview]);

  // Sync address bar & apply Bilibili multi-layer ambient light + focus mode on navigation
  useEffect(() => {
    if (!webMounted) return;
    const el = webviewRef.current;
    if (!el) return;
    const handleNav = (evt: Event) => {
      const url = (evt as Event & { url?: string }).url;
      if (url && /^https?:\/\//i.test(url)) {
        setWebUrlDraft(url);
        setWebActiveUrl(url);
      }
      window.setTimeout(() => injectBiliEnhance(), 260);
    };
    const handleReady = () => {
      webDomReadyRef.current = true;
      if (pendingWebUrlRef.current) {
        const pending = pendingWebUrlRef.current;
        pendingWebUrlRef.current = null;
        try {
          if (el.getURL() !== pending) {
            void el.loadURL(pending).catch(() => {});
            return;
          }
        } catch {
          // ignore
        }
      }
      injectBiliEnhance();
      window.setTimeout(() => injectBiliEnhance(), 700);
    };
    el.addEventListener('dom-ready', handleReady);
    el.addEventListener('did-finish-load', handleReady);
    el.addEventListener('did-navigate', handleNav);
    el.addEventListener('did-navigate-in-page', handleNav);
    return () => {
      el.removeEventListener('dom-ready', handleReady);
      el.removeEventListener('did-finish-load', handleReady);
      el.removeEventListener('did-navigate', handleNav);
      el.removeEventListener('did-navigate-in-page', handleNav);
    };
  }, [webMounted, injectBiliEnhance]);

  // Live hot-toggle ambient light & focus mode without reloading Bilibili
  useEffect(() => {
    if (!webMounted) return;
    injectBiliEnhance();
  }, [webMounted, biliAmbientOn, biliFocusOn, biliAmbientStrength, injectBiliEnhance]);

  useEffect(() => {
    if (target?.videoId && !target?.webUrl) {
      onSelectSubTab('local');
    }
  }, [target?.videoId, target?.webUrl, onSelectSubTab]);
  const [durationSec, setDurationSec] = useState(activeVideo?.durationSec ?? 0);
  const [playbackRate, setPlaybackRate] = useState<number>(config.playbackSpeed || 1.25);
  const [showQueue, setShowQueue] = useState(true);
  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(
    () => config.appearance?.cinemaAmbient ?? true,
  );
  const [videoError, setVideoError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof config.appearance?.cinemaAmbient === 'boolean') {
      setAmbientEnabled(config.appearance.cinemaAmbient);
    }
  }, [config.appearance?.cinemaAmbient]);

  // Pause cleanly when leaving Screening Room
  useEffect(() => {
    if (!isVisible && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  }, [isVisible]);

  const drawAmbientFrame = useCallback(
    (force = false) => {
      if (!ambientEnabled) return;
      const now = performance.now();
      if (!force && now - lastAmbientDrawRef.current < 85) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;
      lastAmbientDrawRef.current = now;

      for (const canvas of [ambientBgCanvasRef.current, ambientEdgeCanvasRef.current]) {
        if (!canvas) continue;
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
    },
    [ambientEnabled],
  );

  useEffect(() => {
    if (!ambientEnabled || !isVisible) return;
    const video = videoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number;
          cancelVideoFrameCallback?: (h: number) => void;
        })
      | null;
    if (!video) return;

    drawAmbientFrame(true);
    if (typeof video.requestVideoFrameCallback !== 'function') return;

    let cancelled = false;
    let handle = 0;
    const tick = () => {
      if (cancelled) return;
      drawAmbientFrame(false);
      handle = video.requestVideoFrameCallback!(tick);
    };
    handle = video.requestVideoFrameCallback(tick);
    return () => {
      cancelled = true;
      if (handle && typeof video.cancelVideoFrameCallback === 'function') {
        try {
          video.cancelVideoFrameCallback(handle);
        } catch {
          // ignore
        }
      }
    };
  }, [ambientEnabled, isVisible, activeVideo?.id, drawAmbientFrame]);

  const handleTogglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
  }, []);

  // Keyboard shortcuts when Screening Room is active
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const v = videoRef.current;
      if (!v) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, handleTogglePlay]);

  const handleCaptureFrameToAi = () => {
    const video = videoRef.current;
    if (!video || !activeVideo) return;
    let imageDataUrl: string | undefined;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        imageDataUrl = canvas.toDataURL('image/png');
      }
    }
    const timeLabel = formatTimecode(video.currentTime || currentSec);
    onAskAi({
      contextText: `请帮我讲解这一帧的知识点：\n课程：${activeUnit?.title ?? activeVideo.category}\n视频：${activeVideo.title}（${timeLabel}）\n我的疑问：`,
      imageDataUrl,
    });
  };

  const handleCaptureWebFrame = () => {
    const rect = webStageRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 20 || rect.height < 20) {
      onAskAi({ contextText: `请帮我讲解当前网页视频（${webActiveUrl}）中的这段内容：` });
      return;
    }
    onAskAi({
      contextText: `请帮我讲解当前网页课程画面里的知识点：\n网页：${webActiveUrl}\n我的疑问：`,
      captureRect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    });
  };

  // Resolve active study task & next playable video task for zero-friction check-off inside Screening Room
  const { activeTaskContext, nextTaskTarget } = useMemo(() => {
    if (!target?.taskDate || !target?.taskBlockId) {
      return { activeTaskContext: null, nextTaskTarget: null };
    }
    const dayIdx = schedule.days.findIndex((d) => d.date === target.taskDate);
    if (dayIdx < 0) return { activeTaskContext: null, nextTaskTarget: null };
    const day = schedule.days[dayIdx];
    const bIdx = day.blocks.findIndex((b) => b.id === target.taskBlockId);
    if (bIdx < 0) return { activeTaskContext: null, nextTaskTarget: null };
    const block = day.blocks[bIdx];

    let nextTarget: FocusTarget | null = null;
    outer: for (let di = dayIdx; di < schedule.days.length; di += 1) {
      const d = schedule.days[di];
      const startBi = di === dayIdx ? bIdx + 1 : 0;
      for (let bi = startBi; bi < d.blocks.length; bi += 1) {
        const cand = d.blocks[bi];
        if (cand.webUrl) {
          nextTarget = {
            mode: 'video',
            webUrl: cand.webUrl,
            taskDate: d.date,
            taskBlockId: cand.id,
          };
          break outer;
        }
        if (cand.videoIds && cand.videoIds.length > 0) {
          nextTarget = {
            mode: 'video',
            unitId: cand.unitId,
            videoId: cand.videoIds[0],
            taskDate: d.date,
            taskBlockId: cand.id,
          };
          break outer;
        }
      }
    }
    return {
      activeTaskContext: { date: day.date, block },
      nextTaskTarget: nextTarget,
    };
  }, [schedule.days, target?.taskDate, target?.taskBlockId]);

  const pct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const showAmbient = ambientEnabled && !isWebMode && Boolean(activeVideo);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
      {/* Layer 0: Full-Stage Ambient Glow Canvas */}
      {showAmbient && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <canvas
            ref={ambientBgCanvasRef}
            width={64}
            height={36}
            className="cinema-ambient-bg h-full w-full object-cover"
          />
          <div className="cinema-ambient-veil absolute inset-0" />
        </div>
      )}

      {/* Active Task Check-Off & Next-Episode Bar (bridges Screening Room directly to Today/Plan) */}
      {activeTaskContext && onToggleTaskDone && (
        <div
          className={`relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-[12px] px-3.5 py-1.5 text-xs ${
            showAmbient ? 'cinema-glass' : 'glass-panel'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: activeTaskContext.block.done
                  ? 'var(--tone-sage)'
                  : 'var(--accent-primary)',
              }}
            />
            <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">当前任务</span>
            <span
              className={`truncate font-medium ${
                activeTaskContext.block.done
                  ? 'line-through text-[var(--ink-muted)]'
                  : 'text-[var(--ink-primary)]'
              }`}
            >
              {activeTaskContext.block.title}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onToggleTaskDone(
                  activeTaskContext.date,
                  activeTaskContext.block.id,
                  !activeTaskContext.block.done,
                )
              }
              className={`pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11.5px] font-medium ${
                activeTaskContext.block.done ? 'soft-pill-inset text-[var(--tone-sage)]' : 'cta-pill'
              }`}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
              <span>{activeTaskContext.block.done ? '已完成（点击撤销）' : '看完打卡'}</span>
            </button>

            {nextTaskTarget && (
              <button
                type="button"
                onClick={() => {
                  if (!activeTaskContext.block.done) {
                    onToggleTaskDone(activeTaskContext.date, activeTaskContext.block.id, true);
                  }
                  onChangeTarget(nextTaskTarget);
                }}
                className="cta-secondary pressable inline-flex h-7 cursor-pointer items-center gap-1 px-3 text-[11.5px]"
                title="标记本项完成并立即跳到下一节计划视频"
              >
                <span>完成并看下一项</span>
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Local Video Control Bar (clean single bar when in local mode with video) */}
      {!isWebMode && activeVideo && (
        <header
          className={`relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[14px] px-3.5 py-2 ${
            showAmbient ? 'cinema-glass' : 'glass-panel'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {catalog.units.length > 0 ? (
              <select
                value={activeUnit?.id ?? ''}
                onChange={(e) => {
                  const nextUnit = catalog.units.find((u) => u.id === e.target.value);
                  if (!nextUnit) return;
                  onChangeTarget({
                    ...target,
                    mode: 'video',
                    unitId: nextUnit.id,
                    videoId:
                      nextUnit.lectureVideoIds[0] ??
                      nextUnit.exerciseVideoIds[0] ??
                      nextUnit.drillVideoIds[0],
                  });
                }}
                className="soft-pill-inset max-w-[340px] cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold outline-none"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-primary)' }}
                title="切换当前单元"
              >
                {catalog.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    [{STAGE_META[u.stage].shortLabel}·{u.category}] {u.title}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-semibold text-[var(--ink-primary)]">本地放映室</span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onJumpToStudy(activeUnit?.id, 'textbook')}
              className="pressable inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <span>去配套资料</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <span className="h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                const next = !ambientEnabled;
                setAmbientEnabled(next);
                onToggleCinemaAmbient?.(next);
              }}
              className="pressable btn-ghost flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium"
              style={{
                color: ambientEnabled ? 'var(--ink-primary)' : 'var(--ink-muted)',
                backgroundColor: ambientEnabled ? 'var(--surface-subtle)' : 'transparent',
              }}
              title={ambientEnabled ? '关闭边缘环境光晕染' : '开启边缘环境光晕染'}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">氛围光</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQueue((v) => !v)}
              className="pressable btn-ghost flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
              title={showQueue ? '收起视频队列' : '展开视频队列'}
            >
              {showQueue ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            </button>
          </div>
        </header>
      )}

      {/* Keep-Alive Web Player Stage (bilibili / YouTube — stays alive across page switches!) */}
      {webMounted && (
        <div
          className={`relative z-10 min-h-0 flex-1 flex-col gap-2.5 overflow-hidden ${
            isWebMode ? 'flex' : 'hidden'
          }`}
        >
          <header className="glass-panel flex shrink-0 items-center gap-1.5 rounded-[14px] px-3 py-2">
            <button
              type="button"
              onClick={() => webviewRef.current?.goBack()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="后退"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goForward()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="前进"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="刷新"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                let next = webUrlDraft.trim();
                if (!next) return;
                if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
                navigateWebview(next);
              }}
              className="flex min-w-0 flex-1 items-center"
            >
              <input
                value={webUrlDraft}
                onChange={(e) => setWebUrlDraft(e.target.value)}
                placeholder="输入 bilibili / YouTube / 课程网页链接按 Enter 访问…"
                className="soft-pill-inset h-7.5 w-full rounded-full px-3.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
              />
            </form>
            {onOpenBiliImport && (
              <button
                type="button"
                onClick={() => void handleExtractCurrentWebPage()}
                className="cta-secondary pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 px-2.5 text-[11.5px]"
                title="提取当前 B 站 / YouTube / 网页课程（含播放列表与章节）并自动排进计划"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-[#FB7299]" />
                <span>提取本页排期</span>
              </button>
            )}
            {/(bilibili|youtube)\.com/i.test(webActiveUrl) && (
              <>
                <button
                  type="button"
                  onClick={() => setBiliAmbientOn((v) => !v)}
                  className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
                  style={{
                    color: biliAmbientOn ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    boxShadow: biliAmbientOn ? '0 0 0 1px var(--accent-primary)' : undefined,
                  }}
                  title={biliAmbientOn ? '关闭多层动态环境光' : '开启多层动态环境光（B 站 / YouTube）'}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>环境光</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBiliFocusOn((v) => !v)}
                  className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
                  style={{
                    color: biliFocusOn ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    boxShadow: biliFocusOn ? '0 0 0 1px var(--tone-sage)' : undefined,
                  }}
                  title={biliFocusOn ? '已隐藏右侧推荐与评论区（点击恢复完整页面）' : '开启专注净化：隐藏推荐、广告与评论'}
                >
                  <EyeOff className="h-3 w-3" />
                  <span>专注净化</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleCaptureWebFrame}
              className="cta-pill pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-xs"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>截当前帧问 AI</span>
            </button>
            {activeSubTab === 'youtube' && (
              <button
                type="button"
                disabled={loggingInYt}
                onClick={async () => {
                  setLoggingInYt(true);
                  try {
                    const res = await window.study.openYouTubeLogin();
                    if (res?.loggedIn) {
                      webviewRef.current?.reload();
                    }
                  } finally {
                    setLoggingInYt(false);
                  }
                }}
                className="cta-secondary pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 px-2.5 text-[11.5px] disabled:opacity-50"
                title="打开与放映室共享登录态的独立小窗登录 Google / YouTube（登录完成后自动刷新同步）"
              >
                <ExternalLink className="h-3 w-3" />
                <span>{loggingInYt ? '登录中…' : '登录账号'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void window.study.openExternalFile(webActiveUrl)}
              className="pressable flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="在系统浏览器打开"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </header>
          <div
            ref={webStageRef}
            className="glass-panel min-h-0 flex-1 overflow-hidden rounded-[16px]"
          >
            <webview
              ref={webviewRef}
              src={initialWebSrcRef.current}
              partition="persist:study-video-web"
              allowpopups={'true' as unknown as boolean}
              className="h-full w-full border-0"
            />
          </div>
        </div>
      )}

      {/* Local Video Empty State (only shown in local mode when no video imported) */}
      {!isWebMode && !activeVideo && (
        <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="glass-panel flex max-w-lg flex-col items-center p-8">
            <Film className="mb-3 h-8 w-8 text-[var(--ink-muted)]" />
            <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">本地放映室还没有视频</h2>
            <p className="mt-1.5 text-[13px] text-[var(--ink-secondary)]">
              你可以直接点最顶栏的「bilibili / YouTube」看网页课程（常驻不重载），也可以载入自带演示视频的 7 天示例，或导入本地视频文件夹。
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectSubTab('bilibili')}
                className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[13px]"
              >
                <Globe className="h-4 w-4" />
                <span>直接看 bilibili 课程</span>
              </button>
              {onLoadSampleSchedule && (
                <button
                  type="button"
                  onClick={onLoadSampleSchedule}
                  className="cta-secondary pressable inline-flex h-10 cursor-pointer items-center gap-2 px-4.5 text-[13px]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>载入 7 天示例视频</span>
                </button>
              )}
              <button
                type="button"
                onClick={onPickFolders}
                className="cta-secondary pressable inline-flex h-10 cursor-pointer items-center gap-2 px-4.5 text-[13px]"
              >
                <FolderPlus className="h-4 w-4" />
                <span>选择本地文件夹</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Cinema Stage + Collapsible Queue */}
      {!isWebMode && activeVideo && (
      <div className="relative z-10 flex min-h-0 flex-1 gap-3 overflow-visible">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {ambientEnabled && (
            <canvas
              ref={ambientEdgeCanvasRef}
              aria-hidden="true"
              width={64}
              height={36}
              className="cinema-ambient-edge pointer-events-none absolute -inset-5 z-0 h-[calc(100%+40px)] w-[calc(100%+40px)] rounded-[28px] object-cover"
            />
          )}

          <div
            className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] bg-[#0B0C10]"
            style={{
              boxShadow: ambientEnabled
                ? '0 0 0 1px rgba(255, 255, 255, 0.12), 0 24px 56px -14px rgba(0, 0, 0, 0.62)'
                : '0 0 0 1px var(--border-subtle), 0 16px 36px -14px rgba(0, 0, 0, 0.45)',
            }}
          >
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                key={activeVideo.id}
                src={mediaFileUrl(mediaOrigin, activeVideo.path)}
                crossOrigin="anonymous"
                playsInline
                className="h-full w-full cursor-pointer object-contain"
                onClick={handleTogglePlay}
                onLoadedData={() => drawAmbientFrame(true)}
                onSeeked={() => drawAmbientFrame(true)}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setVideoError(null);
                  const safeDur =
                    Number.isFinite(v.duration) && v.duration > 0
                      ? v.duration
                      : activeVideo.durationSec || 0;
                  setDurationSec(safeDur);
                  v.playbackRate = playbackRate;
                  const saved = progress.videoPositions[activeVideo.id];
                  if (saved && saved.currentSec > 3 && saved.currentSec < (safeDur || Infinity) - 8) {
                    v.currentTime = saved.currentSec;
                  }
                }}
                onPlay={() => {
                  setIsPlaying(true);
                  drawAmbientFrame(true);
                }}
                onPause={(e) => {
                  setIsPlaying(false);
                  drawAmbientFrame(true);
                  const rawDur = e.currentTarget.duration;
                  onSaveVideoProgress(
                    activeVideo.id,
                    e.currentTarget.currentTime,
                    Number.isFinite(rawDur) && rawDur > 0 ? rawDur : durationSec,
                  );
                }}
                onTimeUpdate={(e) => {
                  const cur = e.currentTarget.currentTime;
                  const rawDur = e.currentTarget.duration;
                  const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : durationSec;
                  setCurrentSec(cur);
                  const now = Date.now();
                  if (now - lastSavedAtRef.current > 8000) {
                    lastSavedAtRef.current = now;
                    onSaveVideoProgress(activeVideo.id, cur, dur);
                  }
                }}
                onError={() => setVideoError('无法播放该本地视频文件，请确认路径有效且编码受支持。')}
              />

              <div className="pointer-events-none absolute top-3 left-3 rounded-full bg-black/60 px-3 py-1 text-[11.5px] font-medium text-white/90 backdrop-blur-md">
                {activeVideo.title}
              </div>

              {videoError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/75 p-6 text-center text-sm text-white/90">
                  {videoError}
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div
              data-theme="ink"
              className="shrink-0 bg-gradient-to-t from-black/75 via-black/45 to-transparent px-4 pb-3.5 pt-2"
            >
              <div className="cinema-glass mx-auto flex max-w-5xl flex-col gap-2.5 rounded-[14px] px-4 py-3">
                {/* Scrubber */}
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, durationSec)}
                  step={0.5}
                  value={currentSec}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setCurrentSec(next);
                    if (videoRef.current) videoRef.current.currentTime = next;
                  }}
                  className="h-1.5 w-full cursor-pointer accent-white"
                  aria-label="播放进度"
                  style={{
                    background: `linear-gradient(to right, #FFFFFF ${pct}%, rgba(255,255,255,0.22) ${pct}%)`,
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleTogglePlay}
                      className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white text-black"
                      title="播放/暂停 (Space)"
                    >
                      {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !isMuted;
                        setIsMuted(next);
                        if (videoRef.current) videoRef.current.muted = next;
                      }}
                      className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/10"
                      title={isMuted ? '取消静音' : '静音'}
                    >
                      {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    </button>

                    <span className="tabular-nums text-xs text-white/85">
                      {formatTimecode(currentSec)} / {formatTimecode(durationSec)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 rounded-full bg-white/8 px-1.5 py-0.5">
                      {SPEED_OPTIONS.map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => {
                            setPlaybackRate(spd);
                            if (videoRef.current) videoRef.current.playbackRate = spd;
                          }}
                          className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                            Math.abs(playbackRate - spd) < 0.01
                              ? 'bg-white font-semibold text-black'
                              : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={handleCaptureFrameToAi}
                      className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 text-xs font-medium text-black"
                      title="截取当前视频画面发给 AI 助手讲解"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>截当前帧问 AI</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Queue */}
        {showQueue && (
          <aside
            className={`relative z-10 flex w-76 shrink-0 flex-col overflow-hidden rounded-[16px] ${
              ambientEnabled ? 'cinema-glass' : 'glass-panel'
            }`}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <span className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)]">
                <ListVideo className="h-3.5 w-3.5" />
                <span>本单元视频队列</span>
              </span>
              <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                {queueItems.length} 节
              </span>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {queueItems.map(({ video, badge, toneBg, toneFg }) => {
                const isCurrent = video.id === activeVideo.id;
                const vp = progress.videoPositions[video.id];
                const vPct =
                  vp && vp.durationSec > 0
                    ? Math.min(100, Math.round((vp.currentSec / vp.durationSec) * 100))
                    : 0;
                return (
                  <button
                    key={video.id}
                    type="button"
                    onClick={() =>
                      onChangeTarget({ ...target, mode: 'video', unitId: activeUnit?.id, videoId: video.id })
                    }
                    className="pressable flex w-full cursor-pointer flex-col gap-1.5 rounded-[12px] p-2.5 text-left"
                    style={{
                      backgroundColor: isCurrent ? 'var(--sidebar-active)' : 'transparent',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: toneBg, color: toneFg }}
                      >
                        {badge}
                      </span>
                      <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                        {video.durationSec > 0 ? formatDurationLabel(video.durationSec) : ''}
                        {vp?.completed ? ' ✓' : vPct > 0 ? ` · ${vPct}%` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {vp?.completed && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--tone-sage)]" />
                      )}
                      <p className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {video.title}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>
      )}
    </div>
  );
}
