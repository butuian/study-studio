/**
 * ============================================================================
 * [PART P13b · Screening Room with Real-Time Ambient Edge Glow]  VideoCinemaView.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 本地视频放映室（支持倍速、快捷键 Space / ← → / [ ]、自动断点续播）；
 *   2. 双层 64×36 Canvas 实时抽帧实现边缘投影扩散氛围光（requestVideoFrameCallback 节流）；
 *   3. 支持「截当前帧问 AI」，直接将高清画面帧与课程上下文发给右侧通用 AI 助手。
 *   4. B 站 3 层动态环境光 + 专注净化 + 网页课程提取（常驻 Keep-Alive webview）；
 *   5. 统一时间戳笔记抽屉（本地视频 + B 站双支持，快捷键 N，点击时间戳精准跳回）；
 *   6. target.seekSec 精准空降（配合时间戳笔记与 DSH Bridge jump-lesson）；
 *   7. 本地视频临近播完（≥92% / ended）时的克制打卡提示条（勾选并播下一集 / 稍后）；
 *   8. 本地课程配套讲义一键直达；播放中节流上报 ActiveStudyContext（useStudyContext）。
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CalendarPlus,
  Camera,
  CheckCircle2,
  Clock3,
  ExternalLink,
  EyeOff,
  Film,
  FolderPlus,
  Globe,
  ListVideo,
  Maximize2,
  Minimize2,
  NotebookPen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AskAiPayload,
  BiliCoursePreview,
  CaptureRect,
  CatalogData,
  CourseUnit,
  FocusTarget,
  ProgressData,
  ScheduleData,
  StudioConfig,
  StudySubTab,
  VideoItem,
  VideoNote,
  VideoSubTab,
} from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';
import {
  formatDurationLabel,
  formatTimecode,
  getStageMeta,
  mediaFileUrl,
} from '../lib/format';
import { useI18n } from '../lib/i18n';
import { PAGE_COURSE_EXTRACT_SCRIPT, buildBiliAmbientScript } from '../lib/bilibiliAmbient';
import { studyEventBus } from '../core/eventBus';
import { useStudyContext } from '../core/studyContext';
import { CinemaFullscreenHud } from './cinema/CinemaFullscreenHud';
import { InfoHint } from './common/InfoHint';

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
  /** 统一时间戳笔记：新增一条（本地视频 / B 站 / 通用网页均可） */
  onAddVideoNote?: (
    videoId: string,
    timestampSec: number,
    text: string,
    meta?: { source?: 'local' | 'bilibili'; webUrl?: string; lessonTitle?: string },
  ) => Promise<void> | void;
  /** 统一时间戳笔记：按 noteId 删除 */
  onDeleteVideoNote?: (noteId: string) => Promise<void> | void;
  /** 是否启用时间戳笔记插件（默认 false，可在工坊按需开启） */
  timestampNotesEnabled?: boolean;
  /** 主窗口是否处于全屏模式（全屏时自动隐藏顶部工具栏并启用贴顶悬浮操作条） */
  isFullScreen?: boolean;
  onSetAppFullScreen?: (enable: boolean) => void;
  /** 外部请求一步退出网页全屏/全屏的递增信号（如在 B 站内按 Esc） */
  exitFullScreenSignal?: number;
  /** 外部请求触发当前视频框选截屏的递增信号（如在 B 站内按 Ctrl+Shift+S） */
  captureSignal?: number;
  /** 直接在当前视频画面上拉起框选截屏层（可选附带探测到的纯视频矩形供一键套框） */
  onOpenRegionCapture?: (videoRect?: CaptureRect | null) => void;
  onToggleQuickNote?: () => void;
  onToggleAiDrawer?: () => void;
  /** 预留 player-toolbar 插件插槽：渲染在放映室顶部工具栏 */
  extraToolbarActions?: ReactNode;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

const WEB_SUBTAB_URLS: Record<Exclude<VideoSubTab, 'local'>, string> = {
  bilibili: 'https://www.bilibili.com/',
};

/** 抓取到的「此刻时间码」快照：在打开笔记面板时冻结，避免输入时漂移 */
interface CapturedNoteTarget {
  source: 'local' | 'bilibili';
  videoId: string;
  lessonTitle: string;
  webUrl?: string;
  timestampSec: number;
}

/** 去掉 B 站标题常见的后缀噪声（_哔哩哔哩_bilibili 等） */
function cleanWebTitle(raw: string): string {
  return raw
    .replace(/\s*[_\-|]\s*哔哩哔哩.*$/i, '')
    .replace(/\s*[-|]\s*bilibili.*$/i, '')
    .trim();
}

/** 规范化 URL：去掉 hash，仅用于非 BV 网页的稳定笔记归属键 */
function normalizeWebUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    return u.toString();
  } catch {
    return raw.trim();
  }
}

/**
 * 把当前网页地址归一到「课程 / 分集键」：
 * - B 站视频页：BV 号（第 2 P 起追加 #pN，如 BV1xx411c7mD#p2）；
 * - 其他网页：规范化 URL。
 * 同一函数同时用于「写笔记的 videoId」与「读取当前节笔记」，保证读写一致。
 */
function deriveWebVideoId(rawUrl: string): string {
  const url = (rawUrl ?? '').trim();
  if (!url) return '';
  const bvMatch =
    url.match(/\/video\/(BV[0-9A-Za-z]{8,})/i) ?? url.match(/\b(BV[0-9A-Za-z]{8,})\b/);
  let page = 1;
  try {
    const p = Number(new URL(url).searchParams.get('p') ?? '1');
    if (Number.isFinite(p) && p > 1) page = p;
  } catch {
    // 非法 URL 忽略分 P
  }
  if (bvMatch) {
    const bvid = bvMatch[1];
    return page > 1 ? `${bvid}#p${page}` : bvid;
  }
  return normalizeWebUrl(url);
}

/** 判断两个网页地址是否指向同一视频页（忽略追踪参数与末尾斜杠差异） */
function isSameWebLocation(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const normPath = (p: string) => p.replace(/\/+$/, '') || '/';
    if (ua.host !== ub.host || normPath(ua.pathname) !== normPath(ub.pathname)) return false;
    const pa = ua.searchParams.get('p') ?? '1';
    const pb = ub.searchParams.get('p') ?? '1';
    return pa === pb;
  } catch {
    return normalizeWebUrl(a) === normalizeWebUrl(b);
  }
}

/** 给 webview.executeJavaScript 之类可能悬而未决的 Promise 加上超时兜底 */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallback);
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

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
  onAddVideoNote,
  onDeleteVideoNote,
  timestampNotesEnabled = false,
  isFullScreen = false,
  onSetAppFullScreen,
  exitFullScreenSignal = 0,
  captureSignal = 0,
  onOpenRegionCapture,
  onToggleQuickNote,
  onToggleAiDrawer,
  extraToolbarActions,
}: VideoCinemaViewProps) {
  const { setActiveLesson } = useStudyContext();
  const { lang, t } = useI18n();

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
      if (v) entries.push({ video: v, badge: t('主课', 'Lecture'), toneBg: 'var(--m3-blue-soft)', toneFg: 'var(--m3-blue)' });
    }
    for (const id of activeUnit.exerciseVideoIds) {
      const v = videoMap.get(id);
      if (v) entries.push({ video: v, badge: t('练习', 'Practice'), toneBg: 'var(--m3-amber-soft)', toneFg: 'var(--m3-amber)' });
    }
    for (const id of activeUnit.drillVideoIds) {
      const v = videoMap.get(id);
      if (v) entries.push({ video: v, badge: t('巩固', 'Drill'), toneBg: 'var(--m3-danger-soft)', toneFg: 'var(--m3-danger)' });
    }
    return entries;
  }, [activeUnit, videoMap, t]);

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
  // —— 统一时间戳笔记 / 精准空降 / 播完联动 / 学习上下文上报 ——
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const appliedSeekKeyRef = useRef<string | null>(null);
  const pendingWebSeekRef = useRef<{ url: string; sec: number; play: boolean } | null>(null);
  const webSeekTokenRef = useRef(0);
  const notesPanelOpenRef = useRef(false);
  const lastContextReportRef = useRef(0);
  const lastContextKeyRef = useRef('');
  const webReportAtRef = useRef(0);
  const webReportKeyRef = useRef('');
  const completedEventKeyRef = useRef('');

  const [webMounted, setWebMounted] = useState(false);
  const [webUrlDraft, setWebUrlDraft] = useState('https://www.bilibili.com/');
  const [webActiveUrl, setWebActiveUrl] = useState('https://www.bilibili.com/');
  const webActiveUrlRef = useRef('https://www.bilibili.com/');
  webActiveUrlRef.current = webActiveUrl;
  const [biliAmbientOn, setBiliAmbientOn] = useState<boolean>(
    () => config.appearance?.cinemaAmbient ?? true,
  );
  const [biliFocusOn, setBiliFocusOn] = useState<boolean>(true);
  /** B 站页内点击「网页全屏」时自动收起外层地址栏，铺满整个工作区 */
  const [biliWebFs, setBiliWebFs] = useState<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [sidePanelTab, setSidePanelTab] = useState<'queue' | 'notes'>('queue');
  const [showSidePanel, setShowSidePanel] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteTarget, setNoteTarget] = useState<CapturedNoteTarget | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);
  const [nearComplete, setNearComplete] = useState(false);
  const [completionDismissed, setCompletionDismissed] = useState(false);
  const [durationSec, setDurationSec] = useState(activeVideo?.durationSec ?? 0);
  const [playbackRate, setPlaybackRate] = useState<number>(config.playbackSpeed || 1.25);
  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(
    () => config.appearance?.cinemaAmbient ?? true,
  );
  const [videoError, setVideoError] = useState<string | null>(null);

  const isWebMode = activeSubTab !== 'local';
  const biliAmbientStrength = config.appearance?.cinemaAmbientStrength ?? 'standard';

  // 当前 B 站 / 网页课程的稳定归属键（BV 号或规范化 URL），与写入笔记时的 videoId 完全一致
  const activeWebVideoId = useMemo(() => deriveWebVideoId(webActiveUrl), [webActiveUrl]);
  const currentNoteKey = isWebMode ? activeWebVideoId : activeVideo?.id ?? '';
  const lessonNotes = useMemo(() => {
    const all = progress.notes ?? [];
    return all
      .filter((n) => n.videoId === currentNoteKey)
      .sort(
        (a, b) =>
          a.timestampSec - b.timestampSec || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''),
      );
  }, [progress.notes, currentNoteKey]);

  // 本地课程单元的配套讲义（优先教材，其次练习册），供工具栏「配套讲义」一键直达
  const companionBookId = isWebMode
    ? undefined
    : activeUnit?.textbookId ?? activeUnit?.workbookId;
  const companionBookTitle = companionBookId
    ? catalog.books.find((b) => b.id === companionBookId)?.title
    : undefined;

  // 侧栏是否正停留在「笔记」页（供切集时自动刷新时间码）
  notesPanelOpenRef.current = showSidePanel && sidePanelTab === 'notes';

  const injectBiliEnhance = useCallback(() => {
    const el = webviewRef.current;
    if (!el || !webDomReadyRef.current) return;
    let curUrl = webActiveUrlRef.current;
    try {
      const u = el.getURL();
      if (u) curUrl = u;
    } catch {
      return;
    }
    if (!/bilibili\.com/i.test(curUrl)) return;
    const labAllowBili = config.labs?.biliAmbientExperiment !== false;
    const script = buildBiliAmbientScript({
      ambient: labAllowBili && biliAmbientOn,
      focus: labAllowBili && biliFocusOn,
      strength: biliAmbientStrength,
    });
    try {
      void el.executeJavaScript(script, false).catch(() => {});
    } catch {
      // ignore while guest is transitioning
    }
  }, [biliAmbientOn, biliFocusOn, biliAmbientStrength, config.labs?.biliAmbientExperiment]);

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
    // On any other web course page, extract current video directly from live DOM!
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
        webDomReadyRef.current = false;
        setWebMounted(true);
        return;
      }
      const wasReady = webDomReadyRef.current && Boolean(webviewRef.current);
      // 新页面加载完成前标记为未就绪：避免精准 seek / 时间码探针误落到旧页面
      webDomReadyRef.current = false;
      if (wasReady && webviewRef.current) {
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

  // ===========================================================================
  // 统一时间戳笔记 / 精准 seek / 学习上下文上报
  // ===========================================================================

  /** 读取 B 站 / 网页课程 <video> 的当前秒数、总时长与页面标题 */
  const probeWebVideo = useCallback(async (): Promise<{
    sec: number;
    dur: number;
    title: string;
    hasVideo: boolean;
  }> => {
    const el = webviewRef.current;
    if (!el || !webDomReadyRef.current) return { sec: 0, dur: 0, title: '', hasVideo: false };
    try {
      const res = await withTimeout(
        el.executeJavaScript(
          "(() => { const v = document.querySelector('video'); return { sec: v ? Math.floor(v.currentTime || 0) : 0, dur: v && isFinite(v.duration) ? Math.floor(v.duration || 0) : 0, title: document.title || '', hasVideo: Boolean(v) }; })()",
          false,
        ) as Promise<{ sec?: number; dur?: number; title?: string; hasVideo?: boolean } | null>,
        1600,
        null,
      );
      const secNum = Number(res?.sec ?? 0);
      const durNum = Number(res?.dur ?? 0);
      return {
        sec: Number.isFinite(secNum) && secNum > 0 ? Math.floor(secNum) : 0,
        dur: Number.isFinite(durNum) && durNum > 0 ? Math.floor(durNum) : 0,
        title: cleanWebTitle(String(res?.title ?? '')),
        hasVideo: Boolean(res?.hasVideo),
      };
    } catch {
      return { sec: 0, dur: 0, title: '', hasVideo: false };
    }
  }, []);

  /**
   * 在 B 站 / 网页课程的 webview 内直接定位 <video>.currentTime 并按需播放。
   * 页面 / 播放器异步就绪时自动重试（约 5.4s 窗口）；新请求会取消旧的重试循环。
   */
  const seekWebVideo = useCallback(async (sec: number, play: boolean): Promise<boolean> => {
    const el = webviewRef.current;
    if (!el) return false;
    const safeSec = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
    const token = ++webSeekTokenRef.current;
    const script = `(() => { const v = document.querySelector('video'); if (!v) return false; try { const target = ${safeSec}; if (isFinite(v.duration) && v.duration > 0) { v.currentTime = Math.min(target, Math.max(0, v.duration - 0.3)); } else { v.currentTime = target; } ${
      play
        ? "const __p = v.play(); if (__p && typeof __p.catch === 'function') __p.catch(() => {});"
        : ''
    } return true; } catch (e) { return false; } })()`;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      if (token !== webSeekTokenRef.current) return false;
      if (webDomReadyRef.current) {
        try {
          const ok = await withTimeout(
            el.executeJavaScript(script, play) as Promise<unknown>,
            1600,
            false,
          );
          if (ok) return true;
        } catch {
          // guest 正在跳转，稍后重试
        }
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 450));
    }
    return false;
  }, []);

  /** 页面加载完成（或同页空降）后，消费一次待执行的精准 seek（target.seekSec / 跨页笔记） */
  const flushPendingWebSeek = useCallback(() => {
    const pending = pendingWebSeekRef.current;
    if (!pending) return;
    const el = webviewRef.current;
    if (!el || !webDomReadyRef.current) return;
    let cur = '';
    try {
      cur = el.getURL();
    } catch {
      return;
    }
    if (!cur || !isSameWebLocation(cur, pending.url)) return;
    pendingWebSeekRef.current = null;
    void seekWebVideo(pending.sec, pending.play);
  }, [seekWebVideo]);

  /** 打开笔记面板 / 点时间码时：抓取此刻播放秒数并冻结为本次笔记时间戳 */
  const refreshNoteTarget = useCallback(async () => {
    if (isWebMode) {
      let curUrl = webActiveUrl;
      try {
        const u = webviewRef.current?.getURL();
        if (u) curUrl = u;
      } catch {
        // keep webActiveUrl fallback
      }
      const probe = await probeWebVideo();
      const id = deriveWebVideoId(curUrl);
      setNoteTarget({
        source: 'bilibili',
        videoId: id || 'web',
        lessonTitle: probe.title || id || t('网页课程', 'Web course'),
        webUrl: curUrl,
        timestampSec: probe.sec,
      });
      return;
    }
    if (!activeVideo) {
      setNoteTarget(null);
      return;
    }
    const v = videoRef.current;
    setNoteTarget({
      source: 'local',
      videoId: activeVideo.id,
      lessonTitle: activeVideo.title,
      timestampSec: Math.max(0, Math.floor(v?.currentTime ?? 0)),
    });
  }, [isWebMode, webActiveUrl, probeWebVideo, activeVideo, t]);

  /** 顶部「笔记（N）」按钮与快捷键 N：展开侧栏、切到笔记页并抓取时间码 */
  const openNotesPanel = useCallback(() => {
    setShowSidePanel(true);
    setSidePanelTab('notes');
    void refreshNoteTarget();
  }, [refreshNoteTarget]);

  /** 回车 / 点击保存笔记：写入 ProgressData.notes（带来源、URL、课程标题），并发 note:added */
  const handleSaveNote = useCallback(async () => {
    const text = noteDraft.trim();
    if (!text || !noteTarget || noteSaving || !onAddVideoNote) return;
    setNoteSaving(true);
    try {
      await onAddVideoNote(noteTarget.videoId, noteTarget.timestampSec, text, {
        source: noteTarget.source,
        webUrl: noteTarget.webUrl,
        lessonTitle: noteTarget.lessonTitle,
      });
      studyEventBus.emit('note:added', {
        videoId: noteTarget.videoId,
        timestampSec: noteTarget.timestampSec,
        text,
      });
      setNoteDraft('');
      // 为下一条笔记重新抓取此刻时间码，输入框保持聚焦
      void refreshNoteTarget();
      window.setTimeout(() => noteInputRef.current?.focus(), 0);
    } catch (error) {
      console.warn('[VideoCinemaView] 保存时间戳笔记失败：', error);
    } finally {
      setNoteSaving(false);
    }
  }, [noteDraft, noteTarget, noteSaving, onAddVideoNote, refreshNoteTarget]);

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      if (!onDeleteVideoNote) return;
      try {
        await onDeleteVideoNote(noteId);
      } catch (error) {
        console.warn('[VideoCinemaView] 删除时间戳笔记失败：', error);
      }
    },
    [onDeleteVideoNote],
  );

  /** 本地视频精准跳转（设置 currentTime，可选立即播放） */
  const seekLocalVideo = useCallback(
    (sec: number, play: boolean) => {
      const v = videoRef.current;
      if (!v) return;
      const rawDur = v.duration;
      const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : durationSec;
      const safe = Math.max(0, dur > 0 ? Math.min(sec, Math.max(0, dur - 0.05)) : sec);
      try {
        v.currentTime = safe;
      } catch {
        // 元数据尚未就绪时忽略，onLoadedMetadata 会再处理 seekSec
      }
      setCurrentSec(safe);
      if (play) void v.play().catch(() => undefined);
    },
    [durationSec],
  );

  /** 点击任意一条时间戳笔记：立刻精准跳回那一秒并播放（本地 / B 站统一） */
  const seekToNote = useCallback(
    (note: VideoNote) => {
      const safeSec = Math.max(0, Math.floor(note.timestampSec || 0));
      if (isWebMode) {
        let curUrl = webActiveUrl;
        try {
          const u = webviewRef.current?.getURL();
          if (u) curUrl = u;
        } catch {
          // ignore
        }
        if (note.webUrl && (!curUrl || !isSameWebLocation(note.webUrl, curUrl))) {
          // 笔记来自另一页 / 另一分 P：先导航，等 did-finish-load 后再精准定位
          pendingWebSeekRef.current = { url: note.webUrl, sec: safeSec, play: true };
          navigateWebview(note.webUrl);
        } else {
          void seekWebVideo(safeSec, true);
        }
        studyEventBus.emit('lesson:seek', { source: 'bilibili', id: note.videoId, sec: safeSec });
        return;
      }
      if (activeVideo && note.videoId !== activeVideo.id) {
        const owner = catalog.units.find(
          (u) =>
            u.lectureVideoIds.includes(note.videoId) ||
            u.exerciseVideoIds.includes(note.videoId) ||
            u.drillVideoIds.includes(note.videoId),
        );
        onChangeTarget({
          mode: 'video',
          unitId: owner?.id ?? target?.unitId,
          videoId: note.videoId,
          seekSec: safeSec,
          taskDate: target?.taskDate,
          taskBlockId: target?.taskBlockId,
        });
      } else {
        seekLocalVideo(safeSec, true);
      }
      studyEventBus.emit('lesson:seek', { source: 'local', id: note.videoId, sec: safeSec });
    },
    [
      isWebMode,
      webActiveUrl,
      navigateWebview,
      seekWebVideo,
      activeVideo,
      catalog.units,
      onChangeTarget,
      target,
      seekLocalVideo,
    ],
  );

  /** 本地视频实时上报 ActiveStudyContext（约 2 秒节流；切集 / 播放 / 暂停时强制上报） */
  const reportLocalLesson = useCallback(
    (force = false) => {
      if (isWebMode || !activeVideo) return;
      const key = `local:${activeVideo.id}`;
      const now = Date.now();
      if (
        !force &&
        lastContextKeyRef.current === key &&
        now - lastContextReportRef.current < 2000
      ) {
        return;
      }
      lastContextKeyRef.current = key;
      lastContextReportRef.current = now;
      const v = videoRef.current;
      const rawDur = v?.duration;
      const dur =
        Number.isFinite(rawDur) && rawDur && rawDur > 0 ? rawDur : durationSec || activeVideo.durationSec || 0;
      setActiveLesson({
        source: 'local',
        id: activeVideo.id,
        title: activeVideo.title,
        // 本地视频没有公开网址：上报本地文件路径，便于插件 / DSH 定位正在学习的素材
        url: activeVideo.path,
        currentSec: Math.max(0, Math.floor(v?.currentTime ?? currentSec ?? 0)),
        durationSec: Math.max(0, Math.floor(dur)),
      });
    },
    [isWebMode, activeVideo, currentSec, durationSec, setActiveLesson],
  );

  /** B 站 / 网页课程实时上报 ActiveStudyContext（约 2 秒节流；切集时因 key 变化立即上报） */
  const reportWebLesson = useCallback(
    async (force = false) => {
      if (!isWebMode) return;
      const el = webviewRef.current;
      if (!el || !webDomReadyRef.current) return;
      let curUrl = '';
      try {
        curUrl = el.getURL();
      } catch {
        return;
      }
      if (!curUrl) return;
      const key = `web:${curUrl}`;
      const now = Date.now();
      if (!force && webReportKeyRef.current === key && now - webReportAtRef.current < 2000) {
        return;
      }
      webReportKeyRef.current = key;
      webReportAtRef.current = now;
      const probe = await probeWebVideo();
      // 探针返回时页面已切走：丢弃过期结果
      if (webReportKeyRef.current !== key) return;
      if (!probe.hasVideo && probe.dur <= 0) return;
      const id = deriveWebVideoId(curUrl);
      setActiveLesson({
        source: 'bilibili',
        id,
        title: probe.title || t(`B 站 · ${id}`, `Bilibili · ${id}`),
        url: curUrl,
        currentSec: probe.sec,
        durationSec: probe.dur,
      });
    },
    [isWebMode, probeWebVideo, setActiveLesson, t],
  );

  // Direct episode jump when clicking a Bilibili/web-linked task from TodayView or Plan!
  // Runs BEFORE the activeSubTab preset effect so clicking a task jumps directly without touching homepage first.
  useEffect(() => {
    if (!target?.webUrl) return;
    const url = target.webUrl.trim();
    if (!url) return;
    lastWebSubTabRef.current = 'bilibili';
    onSelectSubTab('bilibili');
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
      // 页面（重新）加载完成：消费一次 target.seekSec / 跨页笔记带来的精准空降
      flushPendingWebSeek();
    };
    const handleConsoleMsg = (evt: Event) => {
      const msg = String((evt as Event & { message?: string }).message ?? '');
      if (msg === '__SS_BILI_WEB_FS__:1') setBiliWebFs(true);
      else if (msg === '__SS_BILI_WEB_FS__:0') setBiliWebFs(false);
      else if (msg === '__SS_BILI_APP_FS__:1') {
        setBiliWebFs(true);
        onSetAppFullScreen?.(true);
      } else if (msg === '__SS_BILI_APP_FS__:0') {
        setBiliWebFs(false);
        onSetAppFullScreen?.(false);
      }
    };
    el.addEventListener('dom-ready', handleReady);
    el.addEventListener('did-finish-load', handleReady);
    el.addEventListener('did-navigate', handleNav);
    el.addEventListener('did-navigate-in-page', handleNav);
    el.addEventListener('console-message', handleConsoleMsg);
    return () => {
      el.removeEventListener('dom-ready', handleReady);
      el.removeEventListener('did-finish-load', handleReady);
      el.removeEventListener('did-navigate', handleNav);
      el.removeEventListener('did-navigate-in-page', handleNav);
      el.removeEventListener('console-message', handleConsoleMsg);
    };
  }, [webMounted, injectBiliEnhance, flushPendingWebSeek, onSetAppFullScreen]);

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

  // —— target.seekSec 精准空降（B 站 / 网页课程）：同页立即 seek；跨页等 handleReady 后 flush ——
  useEffect(() => {
    if (!target?.webUrl) return;
    const sec = target.seekSec;
    if (sec === undefined || !Number.isFinite(sec)) {
      pendingWebSeekRef.current = null;
      return;
    }
    pendingWebSeekRef.current = {
      url: target.webUrl.trim(),
      sec: Math.max(0, sec),
      play: false,
    };
    flushPendingWebSeek();
  }, [target?.webUrl, target?.seekSec, flushPendingWebSeek]);

  // —— target.seekSec 精准空降（本地视频）：已就绪时立即 seek；否则交给 onLoadedMetadata ——
  useEffect(() => {
    if (isWebMode || !activeVideo) return;
    const sec = target?.seekSec;
    if (sec === undefined || !Number.isFinite(sec)) {
      appliedSeekKeyRef.current = null;
      return;
    }
    const key = `${activeVideo.id}|${sec}`;
    if (appliedSeekKeyRef.current === key) return;
    const v = videoRef.current;
    if (v && v.readyState >= 1) {
      appliedSeekKeyRef.current = key;
      const safe = Math.max(0, sec);
      try {
        v.currentTime = safe;
      } catch {
        // ignore
      }
      setCurrentSec(safe);
    }
  }, [isWebMode, activeVideo, target?.seekSec]);

  // —— 切集 / 切任务时重置笔记草稿、播完提示与完成事件去重 ——
  useEffect(() => {
    setNoteTarget(null);
    setNoteDraft('');
    setNearComplete(false);
    setCompletionDismissed(false);
    completedEventKeyRef.current = '';
    appliedSeekKeyRef.current = null;
  }, [activeVideo?.id, isWebMode, activeWebVideoId, target?.taskDate, target?.taskBlockId]);

  // 若笔记面板正打开：切集后自动重新抓取新一集的当前时间码
  useEffect(() => {
    if (!notesPanelOpenRef.current) return;
    const timer1 = window.setTimeout(() => {
      if (notesPanelOpenRef.current) void refreshNoteTarget();
    }, 150);
    // B 站站内切集是 SPA 异步换源：视频就绪后再补抓一次，避免停留在旧的秒数
    const timer2 = window.setTimeout(() => {
      if (notesPanelOpenRef.current) void refreshNoteTarget();
    }, 1300);
    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
    };
  }, [activeVideo?.id, isWebMode, activeWebVideoId, refreshNoteTarget]);

  // —— B 站 / 网页课程：可见期间约每 2 秒节流上报 ActiveStudyContext ——
  useEffect(() => {
    if (!isVisible || !isWebMode || !webMounted) return;
    void reportWebLesson(false);
    const timer = window.setInterval(() => {
      void reportWebLesson(false);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isVisible, isWebMode, webMounted, reportWebLesson]);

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
  // 本地：Space 播放/暂停、← → 快退/快进 5s；本地 + B 站/网页：N 打开时间戳笔记
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(targetEl?.isContentEditable);
      if (isEditable) return;
      if (
        timestampNotesEnabled &&
        (e.key === 'n' || e.key === 'N') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing
      ) {
        e.preventDefault();
        openNotesPanel();
        return;
      }
      const v = videoRef.current;
      if (isWebMode || !v) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 5);
      } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onSetAppFullScreen?.(!isFullScreen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, isWebMode, isFullScreen, handleTogglePlay, onSetAppFullScreen, openNotesPanel]);

  const handleToggleLocalPiP = useCallback(async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof v.requestPictureInPicture === 'function') {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore when browser blocks PiP before metadata loads
    }
  }, []);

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
      contextText: t(
        `请帮我讲解这一帧的知识点：\n课程：${activeUnit?.title ?? activeVideo.category}\n视频：${activeVideo.title}（${timeLabel}）\n我的疑问：`,
        `Please explain the key concept in this frame:\nCourse: ${activeUnit?.title ?? activeVideo.category}\nVideo: ${activeVideo.title} (${timeLabel})\nMy question: `,
      ),
      imageDataUrl,
    });
  };

  const handleCaptureWebFrame = () => {
    const rect = webStageRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 20 || rect.height < 20) {
      onAskAi({
        contextText: t(
          `请帮我讲解当前网页视频（${webActiveUrl}）中的这段内容：`,
          `Please explain this part of the web video (${webActiveUrl}): `,
        ),
      });
      return;
    }
    onAskAi({
      contextText: t(
        `请帮我讲解当前网页课程画面里的知识点：\n网页：${webActiveUrl}\n我的疑问：`,
        `Please explain the key concept shown in this web course frame:\nPage: ${webActiveUrl}\nMy question: `,
      ),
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

  /** 播完提示条主按钮：勾选当前任务（若未完成）并切到下一项；没有下一项时仅勾选 */
  const handleCompleteAndNext = useCallback(() => {
    if (!activeTaskContext) return;
    if (!activeTaskContext.block.done) {
      onToggleTaskDone?.(activeTaskContext.date, activeTaskContext.block.id, true);
    }
    setCompletionDismissed(true);
    if (nextTaskTarget) onChangeTarget(nextTaskTarget);
  }, [activeTaskContext, nextTaskTarget, onToggleTaskDone, onChangeTarget]);

  const showCompletionPrompt =
    !isWebMode &&
    Boolean(activeVideo) &&
    nearComplete &&
    Boolean(activeTaskContext) &&
    !activeTaskContext?.block.done &&
    !completionDismissed;

  // ---------------------------------------------------------------------------
  // 本地视频事件处理器（续播 / 精准 seek / 播完联动 / 上下文上报）
  // ---------------------------------------------------------------------------
  const handleLocalLoadedMetadata = (v: HTMLVideoElement) => {
    if (!activeVideo) return;
    setVideoError(null);
    const safeDur =
      Number.isFinite(v.duration) && v.duration > 0 ? v.duration : activeVideo.durationSec || 0;
    setDurationSec(safeDur);
    v.playbackRate = playbackRate;

    const seekSec = target?.seekSec;
    if (seekSec !== undefined && Number.isFinite(seekSec)) {
      // 精准空降优先于断点续播（时间戳笔记 / DSH Bridge jump-lesson）
      const safe = Math.max(0, Math.min(seekSec, safeDur > 0 ? Math.max(0, safeDur - 0.05) : seekSec));
      appliedSeekKeyRef.current = `${activeVideo.id}|${seekSec}`;
      try {
        v.currentTime = safe;
        setCurrentSec(safe);
      } catch {
        // ignore
      }
    } else {
      const saved = progress.videoPositions[activeVideo.id];
      if (saved && saved.currentSec > 3 && saved.currentSec < (safeDur || Infinity) - 8) {
        v.currentTime = saved.currentSec;
      }
    }
    reportLocalLesson(true);
  };

  const handleLocalPlay = () => {
    setIsPlaying(true);
    drawAmbientFrame(true);
    reportLocalLesson(true);
  };

  const handleLocalPause = (v: HTMLVideoElement) => {
    if (!activeVideo) return;
    setIsPlaying(false);
    drawAmbientFrame(true);
    const rawDur = v.duration;
    onSaveVideoProgress(
      activeVideo.id,
      v.currentTime,
      Number.isFinite(rawDur) && rawDur > 0 ? rawDur : durationSec,
    );
    reportLocalLesson(true);
  };

  const handleLocalTimeUpdate = (v: HTMLVideoElement) => {
    if (!activeVideo) return;
    const cur = v.currentTime;
    const rawDur = v.duration;
    const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : durationSec;
    setCurrentSec(cur);
    const now = Date.now();
    if (now - lastSavedAtRef.current > 8000) {
      lastSavedAtRef.current = now;
      onSaveVideoProgress(activeVideo.id, cur, dur);
    }
    // 约 2 秒节流上报 ActiveStudyContext
    reportLocalLesson(false);

    // 播完联动：进度 ≥ 92% 时进入「即将看完」状态（只显示克制提示条，绝不自动跳转）
    const ratio = dur > 0 ? cur / dur : 0;
    const reachedEnd = ratio >= 0.92 || v.ended;
    setNearComplete((prev) => (prev === reachedEnd ? prev : reachedEnd));
    if (reachedEnd) {
      const eventKey = `${activeVideo.id}|${target?.taskDate ?? ''}|${target?.taskBlockId ?? ''}`;
      if (completedEventKeyRef.current !== eventKey) {
        completedEventKeyRef.current = eventKey;
        studyEventBus.emit('lesson:completed', {
          source: 'local',
          id: activeVideo.id,
          title: activeVideo.title,
          taskDate: target?.taskDate,
          taskBlockId: target?.taskBlockId,
        });
      }
    }
  };

  const handleLocalEnded = (v: HTMLVideoElement) => {
    if (!activeVideo) return;
    setIsPlaying(false);
    setNearComplete(true);
    const rawDur = v.duration;
    const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : durationSec;
    onSaveVideoProgress(activeVideo.id, dur, dur, true);
    reportLocalLesson(true);
    const eventKey = `${activeVideo.id}|${target?.taskDate ?? ''}|${target?.taskBlockId ?? ''}`;
    if (completedEventKeyRef.current !== eventKey) {
      completedEventKeyRef.current = eventKey;
      studyEventBus.emit('lesson:completed', {
        source: 'local',
        id: activeVideo.id,
        title: activeVideo.title,
        taskDate: target?.taskDate,
        taskBlockId: target?.taskBlockId,
      });
    }
  };

  const pct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const showAmbient = ambientEnabled && !isWebMode && Boolean(activeVideo);

  /** 右侧轻侧栏：本地模式 = 选集（+ 可选时间戳笔记）；B 站 / 网页模式 = 可选时间戳笔记 */
  const renderSideAside = (withQueue: boolean) => {
    const effectiveTab: 'queue' | 'notes' =
      withQueue && (!timestampNotesEnabled || sidePanelTab === 'queue') ? 'queue' : 'notes';
    const glassClass = ambientEnabled && !isWebMode ? 'cinema-glass' : 'glass-panel';
    const currentLocalId = activeVideo?.id;
    return (
      <aside
        className={`relative z-10 flex w-76 shrink-0 flex-col overflow-hidden rounded-[16px] ${glassClass}`}
      >
        {/* Panel header: queue / notes tabs + close */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5">
          <div className="soft-pill-inset inline-flex items-center gap-0.5 rounded-full p-0.5">
            {withQueue && (
              <button
                type="button"
                onClick={() => setSidePanelTab('queue')}
                aria-pressed={effectiveTab === 'queue'}
                className={`pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] ${
                  effectiveTab === 'queue'
                    ? 'soft-pill-raised font-semibold'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <ListVideo className="h-3 w-3" />
                <span>{t('选集', 'Playlist')}</span>
              </button>
            )}
            {timestampNotesEnabled && (
              <button
                type="button"
                onClick={() => {
                  setSidePanelTab('notes');
                  void refreshNoteTarget();
                }}
                aria-pressed={effectiveTab === 'notes'}
                className={`pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] tabular-nums ${
                  effectiveTab === 'notes'
                    ? 'soft-pill-raised font-semibold'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <NotebookPen className="h-3 w-3" />
                <span>
                  {t('笔记', 'Notes')} {lessonNotes.length}
                </span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (isWebMode) setSidePanelTab('queue');
              else setShowSidePanel(false);
            }}
            className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            title={t('收起侧栏', 'Collapse sidebar')}
            aria-label={t('收起侧栏', 'Collapse sidebar')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {effectiveTab === 'queue' && withQueue ? (
          <>
            <div className="flex items-center justify-between px-4 pb-1 pt-3 text-[11px] text-[var(--ink-muted)]">
              <span>{t('本单元视频队列', 'Videos in this unit')}</span>
              <span className="tabular-nums">
                {t(
                  `${queueItems.length} 节`,
                  `${queueItems.length} ${queueItems.length === 1 ? 'video' : 'videos'}`,
                )}
              </span>
            </div>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {queueItems.map(({ video, badge, toneBg, toneFg }) => {
                const isCurrent = video.id === currentLocalId;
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
                      onChangeTarget({
                        mode: 'video',
                        unitId: activeUnit?.id,
                        videoId: video.id,
                        primaryBookId: target?.primaryBookId,
                        studySubTab: target?.studySubTab,
                        taskDate: target?.taskDate,
                        taskBlockId: target?.taskBlockId,
                      })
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
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Timestamp composer */}
            <div className="shrink-0 space-y-2 border-b border-[var(--border-subtle)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('抓取此刻时间码', 'Capture current timestamp')}
                </span>
                <button
                  type="button"
                  onClick={() => void refreshNoteTarget()}
                  className="pressable inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink-primary)] hover:bg-[var(--sidebar-active)]"
                  title={t('重新抓取当前播放时间', 'Recapture current playback time')}
                >
                  <Clock3 className="h-3 w-3" />
                  <span>
                    {noteTarget
                      ? formatTimecode(noteTarget.timestampSec)
                      : t('抓取时间', 'Capture')}
                  </span>
                </button>
              </div>
              <textarea
                ref={noteInputRef}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSaveNote();
                  }
                }}
                rows={2}
                placeholder={
                  noteTarget
                    ? t(
                        `在 ${formatTimecode(noteTarget.timestampSec)} 记下重点…（Enter 保存，Shift+Enter 换行）`,
                        `Jot down key points at ${formatTimecode(noteTarget.timestampSec)}… (Enter to save, Shift+Enter for a new line)`,
                      )
                    : t(
                        '点击右上角时间码，抓取当前播放位置…',
                        'Click the timestamp at the top right to capture the current playback position…',
                      )
                }
                className="soft-pill-inset w-full resize-none px-3 py-2 text-[12.5px] leading-relaxed text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
                style={{ borderRadius: 12 }}
                aria-label={t('时间戳笔记内容', 'Timestamp note text')}
              />
              <div className="flex items-center justify-between gap-2">
                <span
                  className="min-w-0 flex-1 truncate text-[11px] text-[var(--ink-muted)]"
                  title={noteTarget?.lessonTitle}
                >
                  {noteTarget
                    ? noteTarget.lessonTitle
                    : t('等待视频就绪…', 'Waiting for the video to be ready…')}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveNote()}
                  disabled={!noteDraft.trim() || !noteTarget || noteSaving || !onAddVideoNote}
                  className="cta-pill pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 px-3 text-[11.5px] disabled:cursor-not-allowed disabled:opacity-40"
                  title={
                    onAddVideoNote
                      ? t('保存笔记（Enter）', 'Save Note (Enter)')
                      : t('笔记保存回调尚未接入', 'Note saving is not connected yet')
                  }
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>
                    {noteSaving ? t('保存中…', 'Saving…') : t('保存笔记', 'Save Note')}
                  </span>
                </button>
              </div>
            </div>

            {/* Timestamp notes of current lesson */}
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
              {lessonNotes.length === 0 ? (
                <div className="flex h-full min-h-[140px] flex-col items-center justify-center gap-2 px-4 text-center">
                  <NotebookPen className="h-5 w-5 text-[var(--ink-muted)]" />
                  <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
                    {t('这一节还没有笔记。', 'No notes for this lesson yet.')}
                    <br />
                    {t(
                      '按 N 或点上方时间码，把重点钉在这一秒。',
                      'Press N or click the timestamp above to pin a key point to this second.',
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {lessonNotes.map((note) => (
                    <div
                      key={note.id}
                      className="group soft-pill-inset flex items-start gap-2 px-2.5 py-2"
                      style={{ borderRadius: 12 }}
                    >
                      <button
                        type="button"
                        onClick={() => seekToNote(note)}
                        className="pressable soft-pill-raised inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 px-2 text-[10.5px] font-semibold tabular-nums"
                        title={t('跳回这一秒并播放', 'Jump back to this second and play')}
                      >
                        <Play className="h-2.5 w-2.5 translate-x-[0.5px]" />
                        {formatTimecode(note.timestampSec)}
                      </button>
                      <p
                        className="min-w-0 flex-1 whitespace-pre-wrap break-words pt-0.5 text-[12px] leading-relaxed text-[var(--ink-primary)]"
                        title={
                          note.createdAt
                            ? new Date(note.createdAt).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN')
                            : undefined
                        }
                      >
                        {note.text}
                      </p>
                      {onDeleteVideoNote && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteNote(note.id)}
                          className="pressable mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] opacity-0 transition-opacity hover:bg-[var(--surface-subtle)] hover:text-[var(--tone-terracotta)] focus:opacity-100 group-hover:opacity-100"
                          title={t('删除笔记', 'Delete note')}
                          aria-label={t('删除笔记', 'Delete note')}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="shrink-0 border-t border-[var(--border-subtle)] px-3 py-2 text-[10.5px] text-[var(--ink-muted)]">
              {t(
                `仅显示本节（${isWebMode ? 'B 站 / 网页' : '本地视频'}）的时间戳笔记 · 共 ${lessonNotes.length} 条`,
                `Showing timestamp notes for this lesson only (${isWebMode ? 'Bilibili / Web' : 'Local video'}) · ${lessonNotes.length} total`,
              )}
            </div>
          </div>
        )}
      </aside>
    );
  };

  /** 探测当前网页视频 / 本地视频的纯画面矩形（供框选截屏一键套框，不含 B 站侧栏/弹幕条） */
  const handleStartVideoRegionCapture = useCallback(async () => {
    if (!onOpenRegionCapture) {
      if (isWebMode) handleCaptureWebFrame();
      else handleCaptureFrameToAi();
      return;
    }
    if (!isWebMode && videoRef.current) {
      const r = videoRef.current.getBoundingClientRect();
      const preset =
        r.width >= 32 && r.height >= 32
          ? {
              x: Math.round(r.x),
              y: Math.round(r.y),
              width: Math.round(r.width),
              height: Math.round(r.height),
            }
          : null;
      onOpenRegionCapture(preset);
      return;
    }

    let videoRect: CaptureRect | null = null;
    const stage = webStageRef.current?.getBoundingClientRect();
    const el = webviewRef.current;
    if (stage && el && webDomReadyRef.current) {
      try {
        const inner = (await withTimeout(
          el.executeJavaScript(
            "(() => { const v = document.querySelector('#bilibili-player video, .bpx-player-video-wrap video, video'); if (!v) return null; const r = v.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()",
            false,
          ) as Promise<{ x: number; y: number; w: number; h: number } | null>,
          600,
          null,
        )) as { x: number; y: number; w: number; h: number } | null;
        if (inner && inner.w >= 40 && inner.h >= 40) {
          const x = Math.max(0, Math.round(stage.left + inner.x));
          const y = Math.max(0, Math.round(stage.top + inner.y));
          const maxW = Math.max(0, window.innerWidth - x);
          const maxH = Math.max(0, window.innerHeight - y);
          videoRect = {
            x,
            y,
            width: Math.min(Math.round(inner.w), maxW),
            height: Math.min(Math.round(inner.h), maxH),
          };
        }
      } catch {
        videoRect = null;
      }
    }
    onOpenRegionCapture(videoRect);
  }, [handleCaptureWebFrame, isWebMode, onOpenRegionCapture]);

  const handleExitEffectiveFullScreen = useCallback(() => {
    if (webviewRef.current && webDomReadyRef.current) {
      void webviewRef.current
        .executeJavaScript(
          "(() => { if (typeof window.__studyBiliExitAllFull === 'function') window.__studyBiliExitAllFull(); else { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (document.body?.classList.contains('webscreen-fix')) document.querySelector('.bpx-player-ctrl-web')?.click(); } })()",
          true,
        )
        .catch(() => {});
    }
    setBiliWebFs(false);
    if (isFullScreen) {
      onSetAppFullScreen?.(false);
    }
  }, [isFullScreen, onSetAppFullScreen]);

  // 响应来自主进程/全局快捷键的「一步退出全屏」与「直接框选视频截屏」信号
  const lastExitSigRef = useRef(exitFullScreenSignal);
  useEffect(() => {
    if (exitFullScreenSignal && exitFullScreenSignal !== lastExitSigRef.current) {
      lastExitSigRef.current = exitFullScreenSignal;
      if (biliWebFs || isFullScreen) {
        handleExitEffectiveFullScreen();
      }
    }
  }, [biliWebFs, exitFullScreenSignal, handleExitEffectiveFullScreen, isFullScreen]);

  const lastCaptureSigRef = useRef(captureSignal);
  useEffect(() => {
    if (captureSignal && captureSignal !== lastCaptureSigRef.current) {
      lastCaptureSigRef.current = captureSignal;
      void handleStartVideoRegionCapture();
    }
  }, [captureSignal, handleStartVideoRegionCapture]);

  const effectiveFullScreen = isFullScreen || (isWebMode && biliWebFs);

  return (
    <div
      className={`relative flex h-full min-h-0 flex-1 flex-col overflow-hidden ${
        effectiveFullScreen ? 'gap-0 p-0 bg-black' : 'gap-3 p-4'
      }`}
    >
      {/* Fullscreen / Web-Fullscreen Quick Study Pill (不遮视频、一步可截屏 / 记笔记 / 问 AI / 退出) */}
      {effectiveFullScreen && (
        <CinemaFullscreenHud
          isAppFullScreen={isFullScreen}
          onSnip={() => void handleStartVideoRegionCapture()}
          onToggleQuickNote={onToggleQuickNote}
          onToggleAiDrawer={onToggleAiDrawer}
          onExitFullScreen={handleExitEffectiveFullScreen}
        />
      )}

      {/* Layer 0: Full-Stage Ambient Glow Canvas */}
      {showAmbient && !effectiveFullScreen && (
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
      {!effectiveFullScreen && activeTaskContext && onToggleTaskDone && (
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
            <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
              {t('当前任务', 'Current task')}
            </span>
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
              <span>
                {activeTaskContext.block.done
                  ? t('已完成（点击撤销）', 'Done (click to undo)')
                  : t('看完打卡', 'Mark Watched')}
              </span>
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
                title={t(
                  '标记本项完成并立即跳到下一节计划视频',
                  'Mark this task done and jump to the next scheduled video',
                )}
              >
                <span>{t('完成并看下一项', 'Complete & Next')}</span>
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Unified Local Video Header Bar (aligned with Bilibili Cinema bar) */}
      {!effectiveFullScreen && !isWebMode && activeVideo && (
        <header
          className={`relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[14px] px-3 py-2 ${
            showAmbient ? 'cinema-glass' : 'glass-panel'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {catalog.units.length > 0 ? (
              <select
                value={activeUnit?.id ?? ''}
                onChange={(e) => {
                  const nextUnit = catalog.units.find((u) => u.id === e.target.value);
                  if (!nextUnit) return;
                  onChangeTarget({
                    mode: 'video',
                    unitId: nextUnit.id,
                    videoId:
                      nextUnit.lectureVideoIds[0] ??
                      nextUnit.exerciseVideoIds[0] ??
                      nextUnit.drillVideoIds[0],
                    primaryBookId: target?.primaryBookId,
                    studySubTab: target?.studySubTab,
                    taskDate: target?.taskDate,
                    taskBlockId: target?.taskBlockId,
                  });
                }}
                className="soft-pill-inset h-7.5 max-w-[320px] cursor-pointer rounded-full border px-3 text-[11.5px] font-medium outline-none"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-primary)' }}
                title={t('切换当前单元', 'Switch current unit')}
              >
                {catalog.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    [{getStageMeta(u.stage, lang).shortLabel}·{u.category}] {u.title}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-semibold text-[var(--ink-primary)]">
                {t('本地放映室', 'Local Cinema')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowSidePanel((v) => !v)}
              className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] text-[var(--ink-primary)]"
              style={{
                boxShadow: showSidePanel ? '0 0 0 1px var(--accent-primary)' : undefined,
              }}
              title={showSidePanel ? t('收起选集列表', 'Hide playlist') : t('展开选集列表', 'Show playlist')}
              aria-pressed={showSidePanel}
            >
              {showSidePanel ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              <span>{t(`选集 (${queueItems.length})`, `Queue (${queueItems.length})`)}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {extraToolbarActions && (
              <span className="inline-flex shrink-0 items-center gap-1.5">{extraToolbarActions}</span>
            )}

            {companionBookId ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onJumpToStudy(
                      activeUnit?.id,
                      activeUnit?.textbookId ? 'textbook' : 'workbook',
                      companionBookId,
                    )
                  }
                  className="cta-secondary pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 px-2.5 text-[11.5px]"
                  title={
                    companionBookTitle
                      ? t(
                          `一键打开配套讲义：${companionBookTitle}`,
                          `Open companion handout: ${companionBookTitle}`,
                        )
                      : t('一键打开配套讲义', 'Open companion handout')
                  }
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>{t('配套讲义', 'Handout')}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
                {activeUnit?.textbookId && activeUnit?.workbookId && (
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToStudy(activeUnit.id, 'workbook', activeUnit.workbookId)
                    }
                    className="pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    title={t('打开本单元配套练习册', "Open this unit's workbook")}
                  >
                    <span>{t('练习册', 'Workbook')}</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => onJumpToStudy(activeUnit?.id, 'textbook')}
                className="pressable inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <span>{t('去配套资料', 'Course Materials')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            {timestampNotesEnabled && (
              <>
                <button
                  type="button"
                  onClick={openNotesPanel}
                  className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--ink-primary)]"
                  title={t(
                    '打开本节时间戳笔记（快捷键 N）',
                    'Open timestamp notes for this lesson (shortcut N)',
                  )}
                  aria-label={t(
                    `打开时间戳笔记，当前 ${lessonNotes.length} 条`,
                    `Open timestamp notes, ${lessonNotes.length} total`,
                  )}
                >
                  <NotebookPen className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {t(`笔记（${lessonNotes.length}）`, `Notes (${lessonNotes.length})`)}
                  </span>
                </button>

                <span className="h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !ambientEnabled;
                setAmbientEnabled(next);
                onToggleCinemaAmbient?.(next);
              }}
              className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
              style={{
                color: ambientEnabled ? 'var(--ink-primary)' : 'var(--ink-muted)',
                boxShadow: ambientEnabled ? '0 0 0 1px var(--accent-primary)' : undefined,
              }}
              title={
                ambientEnabled
                  ? t('关闭边缘环境光晕染', 'Turn off ambient edge glow')
                  : t('开启边缘环境光晕染', 'Turn on ambient edge glow')
              }
            >
              <Sparkles className="h-3 w-3" />
              <span>{t('环境光', 'Ambient')}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleStartVideoRegionCapture()}
              className="cta-pill pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-xs"
              title={t('直接框选视频画面，支持问 AI / 贴笔记 / 存复盘 (Ctrl+Shift+S)', 'Snip video region for AI / Notes / Review (Ctrl+Shift+S)')}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{t('框选视频截屏', 'Snip Video')}</span>
            </button>

            {onToggleQuickNote && (
              <button
                type="button"
                onClick={onToggleQuickNote}
                className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--ink-primary)]"
                title={t('右侧滑出随看随记，直接写入当前块级笔记 (Alt+N)', 'Open Quick Notes drawer into your active note (Alt+N)')}
              >
                <NotebookPen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>{t('随看随记', 'Quick Note')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSetAppFullScreen?.(true)}
              className="pressable flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('沉浸全屏观看 (F / F11，双击视频亦可切换)', 'Immersive fullscreen (F / F11 or double-click video)')}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <InfoHint
              title={t('放映室交互说明', 'Screening Room Tips')}
              text={t(
                '本地视频与 B 站共用同一套看课交互：随时框选截屏、随看随记、沉浸全屏和画中画。',
                'Local and Bilibili share the same study controls: region snip, Quick Notes, fullscreen HUD, and PiP.',
              )}
              tips={[
                t('双击画面或按 F / F11 进出沉浸全屏，全屏下顶边悬停可调出学习悬浮条', 'Double-click or press F/F11 for fullscreen; hover top edge for study HUD'),
                t('Ctrl+Shift+S 框选视频（可一键框住纯画面），Alt+N 呼出随看随记', 'Ctrl+Shift+S to snip video, Alt+N for Quick Notes'),
              ]}
            />
          </div>
        </header>
      )}

      {/* Keep-Alive Web Player Stage (bilibili — stays alive across page switches!) */}
      {webMounted && (
        <div
          className={`relative z-10 min-h-0 flex-1 overflow-hidden ${
            effectiveFullScreen ? 'gap-0' : 'gap-2.5'
          } ${isWebMode ? 'flex' : 'hidden'}`}
        >
          <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${effectiveFullScreen ? 'gap-0' : 'gap-2.5'}`}>
          {!effectiveFullScreen && (
          <header className="glass-panel flex shrink-0 flex-wrap items-center gap-1.5 rounded-[14px] px-3 py-2">
            <button
              type="button"
              onClick={() => webviewRef.current?.goBack()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('后退', 'Back')}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goForward()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('前进', 'Forward')}
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('刷新', 'Reload')}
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
                placeholder={t(
                  '输入 bilibili 或课程网页链接按 Enter 访问…',
                  'Enter a Bilibili or course URL and press Enter…',
                )}
                className="soft-pill-inset h-7.5 w-full rounded-full px-3.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
              />
            </form>
            {onOpenBiliImport && (
              <button
                type="button"
                onClick={() => void handleExtractCurrentWebPage()}
                className="cta-secondary pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 px-2.5 text-[11.5px]"
                title={t(
                  '提取当前 B 站或网页课程并自动排进计划',
                  'Extract this Bilibili or web course and schedule it automatically',
                )}
              >
                <CalendarPlus className="h-3.5 w-3.5 text-[#FB7299]" />
                <span>{t('提取本页排期', 'Extract to Plan')}</span>
              </button>
            )}
            {/bilibili\.com/i.test(webActiveUrl) && (
              <>
                <button
                  type="button"
                  onClick={() => setBiliAmbientOn((v) => !v)}
                  className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
                  style={{
                    color: biliAmbientOn ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    boxShadow: biliAmbientOn ? '0 0 0 1px var(--accent-primary)' : undefined,
                  }}
                  title={
                    biliAmbientOn
                      ? t('关闭多层动态环境光', 'Turn off multi-layer ambient light')
                      : t('开启多层动态环境光（B 站）', 'Turn on multi-layer ambient light (Bilibili)')
                  }
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('环境光', 'Ambient')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBiliFocusOn((v) => !v)}
                  className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
                  style={{
                    color: biliFocusOn ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    boxShadow: biliFocusOn ? '0 0 0 1px var(--tone-sage)' : undefined,
                  }}
                  title={
                    biliFocusOn
                      ? t(
                          '已隐藏右侧推荐与评论区（点击恢复完整页面）',
                          'Recommendations and comments are hidden (click to restore the full page)',
                        )
                      : t(
                          '开启专注净化：隐藏推荐、广告与评论',
                          'Enable focus mode: hide recommendations, ads, and comments',
                        )
                  }
                >
                  <EyeOff className="h-3 w-3" />
                  <span>{t('专注净化', 'Focus Mode')}</span>
                </button>
              </>
            )}
            {timestampNotesEnabled && (
              <button
                type="button"
                onClick={openNotesPanel}
                className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] text-[var(--ink-primary)]"
                title={t(
                  '记录当前 B 站 / 网页播放时间戳笔记（快捷键 N）',
                  'Take a timestamp note for the current Bilibili / web video (shortcut N)',
                )}
                aria-label={t(
                  `打开时间戳笔记，当前 ${lessonNotes.length} 条`,
                  `Open timestamp notes, ${lessonNotes.length} total`,
                )}
              >
                <NotebookPen className="h-3 w-3" />
                <span className="tabular-nums">
                  {t(`笔记（${lessonNotes.length}）`, `Notes (${lessonNotes.length})`)}
                </span>
              </button>
            )}
            {extraToolbarActions && (
              <span className="inline-flex shrink-0 items-center gap-1.5">{extraToolbarActions}</span>
            )}
            <button
              type="button"
              onClick={() => void handleStartVideoRegionCapture()}
              className="cta-pill pressable inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-xs"
              title={t('直接框选视频里的题目或公式截屏 (Ctrl+Shift+S)', 'Drag to snip a region of the video (Ctrl+Shift+S)')}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{t('框选视频截屏', 'Snip Video')}</span>
            </button>
            {onToggleQuickNote && (
              <button
                type="button"
                onClick={onToggleQuickNote}
                className="pressable soft-pill-inset inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--ink-primary)]"
                title={t('右侧滑出随看随记，直接写入当前块级笔记 (Alt+N)', 'Open Quick Notes drawer into your active note (Alt+N)')}
              >
                <NotebookPen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>{t('随看随记', 'Quick Note')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void window.study.openExternalFile(webActiveUrl)}
              className="pressable flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={t('在系统浏览器打开', 'Open in system browser')}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <InfoHint
              title={t('B 站沉浸看课说明', 'Bilibili Cinema Tips')}
              text={t(
                'B 站窗口后台常驻不重载；点击播放器全屏会联动 Study Studio 沉浸全屏，按一次 Esc 即可一步退出。',
                'Bilibili stays alive across tabs; player fullscreen links with immersive mode and exits in one Esc.',
              )}
              tips={[
                t('全屏时顶边悬停或按 Alt+N 可呼出随看随记，Ctrl+Shift+S 框选截屏', 'In fullscreen, hover top edge or press Alt+N for notes, Ctrl+Shift+S to snip'),
                t('开启小窗画中画后，切去写笔记或看 PDF 依然持续流畅播放', 'PiP keeps playing smoothly when you switch to Notes or PDFs'),
              ]}
            />
          </header>
          )}
          <div
            ref={webStageRef}
            className={`min-h-0 flex-1 overflow-hidden ${
              effectiveFullScreen ? 'rounded-none border-0 bg-black' : 'glass-panel rounded-[16px]'
            }`}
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
          {timestampNotesEnabled &&
            isWebMode &&
            showSidePanel &&
            sidePanelTab === 'notes' &&
            renderSideAside(false)}
        </div>
      )}

      {/* Local Video Empty State (only shown in local mode when no video imported) */}
      {!isWebMode && !activeVideo && (
        <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="glass-panel flex max-w-lg flex-col items-center p-8">
            <Film className="mb-3 h-8 w-8 text-[var(--ink-muted)]" />
            <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">
              {t('本地放映室还没有视频', 'No videos in Local Cinema yet')}
            </h2>
            <p className="mt-1.5 text-[13px] text-[var(--ink-secondary)]">
              {t(
                '你可以直接点最顶栏的「bilibili」看网页课程（常驻不重载），或导入本机已下载的视频课程文件夹。',
                'Switch to Bilibili in the top bar to watch web courses (kept alive without reloading), or import a local video folder.',
              )}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectSubTab('bilibili')}
                className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[13px]"
              >
                <Globe className="h-4 w-4" />
                <span>{t('直接看 bilibili 课程', 'Watch Bilibili Courses')}</span>
              </button>
              {onLoadSampleSchedule && (
                <button
                  type="button"
                  onClick={onLoadSampleSchedule}
                  className="cta-secondary pressable inline-flex h-10 cursor-pointer items-center gap-2 px-4.5 text-[13px]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t('载入 B 站示例课计划', 'Load Bilibili Sample Plan')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onPickFolders}
                className="cta-secondary pressable inline-flex h-10 cursor-pointer items-center gap-2 px-4.5 text-[13px]"
              >
                <FolderPlus className="h-4 w-4" />
                <span>{t('选择本地文件夹', 'Choose Local Folder')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Cinema Stage + Collapsible Queue */}
      {!isWebMode && activeVideo && (
      <div className={`relative z-10 flex min-h-0 flex-1 overflow-visible ${effectiveFullScreen ? 'gap-0' : 'gap-3'}`}>
        <div className="relative flex min-w-0 flex-1 flex-col">
          {ambientEnabled && !effectiveFullScreen && (
            <canvas
              ref={ambientEdgeCanvasRef}
              aria-hidden="true"
              width={64}
              height={36}
              className="cinema-ambient-edge pointer-events-none absolute -inset-5 z-0 h-[calc(100%+40px)] w-[calc(100%+40px)] rounded-[28px] object-cover"
            />
          )}

          <div
            className={`relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0B0C10] ${
              effectiveFullScreen ? 'rounded-none' : 'rounded-[16px]'
            }`}
            style={{
              boxShadow: effectiveFullScreen
                ? 'none'
                : ambientEnabled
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
                onDoubleClick={() => onSetAppFullScreen?.(!isFullScreen)}
                onLoadedData={() => drawAmbientFrame(true)}
                onSeeked={() => drawAmbientFrame(true)}
                onLoadedMetadata={(e) => handleLocalLoadedMetadata(e.currentTarget)}
                onPlay={handleLocalPlay}
                onPause={(e) => handleLocalPause(e.currentTarget)}
                onTimeUpdate={(e) => handleLocalTimeUpdate(e.currentTarget)}
                onEnded={(e) => handleLocalEnded(e.currentTarget)}
                onError={() =>
                  setVideoError(
                    t(
                      '无法播放该本地视频文件，请确认路径有效且编码受支持。',
                      'Cannot play this local video file. Check that the path is valid and the codec is supported.',
                    ),
                  )
                }
              />

              <div className="pointer-events-none absolute top-3 left-3 rounded-full bg-black/60 px-3 py-1 text-[11.5px] font-medium text-white/90 backdrop-blur-md">
                {activeVideo.title}
              </div>

              {/* 播完联动：≥92% / ended 时在画面底部浮出的克制提示条（绝不自动强制跳转） */}
              {showCompletionPrompt && activeTaskContext && (
                <div
                  role="status"
                  className="cinema-glass absolute bottom-3 left-1/2 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2 gap-y-1.5 rounded-full px-3.5 py-2 text-[12px]"
                >
                  <span className="font-semibold text-[var(--ink-primary)]">
                    {t('本节即将看完', 'Almost done with this lesson')}
                  </span>
                  <span className="text-[var(--ink-muted)]" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={handleCompleteAndNext}
                    className="cta-pill pressable inline-flex h-7.5 cursor-pointer items-center gap-1.5 px-3.5 text-[11.5px]"
                    title={
                      nextTaskTarget
                        ? t(
                            '勾选当前任务完成，并直接播放下一项计划视频',
                            'Mark the current task done and play the next scheduled video',
                          )
                        : t('勾选当前任务完成', 'Mark the current task done')
                    }
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    <span>
                      {nextTaskTarget
                        ? t('勾选任务并播下一集', 'Check Off & Play Next')
                        : t('勾选任务完成', 'Mark Task Done')}
                    </span>
                    {nextTaskTarget && <SkipForward className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompletionDismissed(true)}
                    className="pressable inline-flex h-7.5 cursor-pointer items-center rounded-full px-2.5 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    title={t(
                      '先不打卡，继续按自己的节奏学习',
                      'Not yet — keep studying at your own pace',
                    )}
                  >
                    {t('稍后', 'Later')}
                  </button>
                </div>
              )}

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
                  aria-label={t('播放进度', 'Playback progress')}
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
                      title={t('播放/暂停 (Space)', 'Play / Pause (Space)')}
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
                      title={isMuted ? t('取消静音', 'Unmute') : t('静音', 'Mute')}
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
                      onClick={() => void handleStartVideoRegionCapture()}
                      className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 text-xs font-medium text-black"
                      title={t(
                        '框选视频画面：可发给 AI、贴入当前笔记或存入复盘库 (Ctrl+Shift+S)',
                        'Snip video region for AI, Notes, or Review (Ctrl+Shift+S)',
                      )}
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>{t('框选截屏', 'Snip')}</span>
                    </button>

                    {onToggleQuickNote && (
                      <button
                        type="button"
                        onClick={onToggleQuickNote}
                        className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white/90 hover:bg-white/20"
                        title={t('随看随记 (Alt+N)', 'Quick Notes (Alt+N)')}
                      >
                        <NotebookPen className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleToggleLocalPiP()}
                      className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white/90 hover:bg-white/20"
                      title={t('画中画小窗（切去写笔记或看 PDF 不中断）', 'Picture-in-Picture')}
                    >
                      <PictureInPicture2 className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onSetAppFullScreen?.(!isFullScreen)}
                      className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white/90 hover:bg-white/20"
                      title={
                        isFullScreen
                          ? t('退出沉浸全屏 (Esc / F)', 'Exit fullscreen (Esc / F)')
                          : t('进入沉浸全屏 (F / 双击画面)', 'Enter fullscreen (F / double-click)')
                      }
                    >
                      {isFullScreen ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side Panel: Collapsible Queue (hidden during fullscreen) */}
        {!effectiveFullScreen && showSidePanel && renderSideAside(true)}
      </div>
      )}
    </div>
  );
}
