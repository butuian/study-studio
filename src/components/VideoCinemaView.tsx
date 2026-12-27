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
  Camera,
  CheckCircle2,
  ExternalLink,
  Film,
  FolderPlus,
  Globe,
  ListVideo,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AskAiPayload,
  CatalogData,
  CourseUnit,
  FocusTarget,
  ProgressData,
  StudioConfig,
  StudySubTab,
  VideoItem,
} from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';
import {
  STAGE_META,
  formatDurationLabel,
  formatTimecode,
  mediaFileUrl,
} from '../lib/format';

export interface VideoCinemaViewProps {
  isVisible: boolean;
  mediaOrigin: string;
  catalog: CatalogData;
  progress: ProgressData;
  config: StudioConfig;
  target: FocusTarget | null;
  onChangeTarget: (next: FocusTarget) => void;
  onJumpToStudy: (unitId: string | undefined, subTab: StudySubTab, bookId?: string) => void;
  onSaveVideoProgress: (
    videoId: string,
    currentSec: number,
    durationSec: number,
    completed?: boolean,
  ) => void;
  onAskAi: (payload: AskAiPayload) => void;
  onToggleCinemaAmbient?: (next: boolean) => void;
  onPickFolders: () => void;
  onLoadSampleSchedule?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

const WEB_VIDEO_SITES: Array<{ name: string; url: string }> = [
  { name: 'B 站学习', url: 'https://www.bilibili.com/' },
  { name: '中国大学 MOOC', url: 'https://www.icourse163.org/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'Coursera', url: 'https://www.coursera.org/' },
];

export function VideoCinemaView({
  isVisible,
  mediaOrigin,
  catalog,
  progress,
  config,
  target,
  onChangeTarget,
  onJumpToStudy,
  onSaveVideoProgress,
  onAskAi,
  onToggleCinemaAmbient,
  onPickFolders,
  onLoadSampleSchedule,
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
  const lastAmbientDrawRef = useRef(0);
  const lastSavedAtRef = useRef(0);

  const [playerMode, setPlayerMode] = useState<'local' | 'web'>('local');
  const [webMounted, setWebMounted] = useState(false);
  const [webUrlDraft, setWebUrlDraft] = useState('https://www.bilibili.com/');
  const [webActiveUrl, setWebActiveUrl] = useState('https://www.bilibili.com/');

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);

  useEffect(() => {
    if (target?.videoId) {
      setPlayerMode('local');
    }
  }, [target?.videoId]);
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

  const switchToWebMode = (url?: string) => {
    setWebMounted(true);
    setPlayerMode('web');
    if (url) {
      setWebUrlDraft(url);
      setWebActiveUrl(url);
      try {
        void webviewRef.current?.loadURL(url);
      } catch {
        // ignore
      }
    }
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

  const pct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const showAmbient = ambientEnabled && playerMode === 'local' && Boolean(activeVideo);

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

      {/* Top Frosted Control Bar */}
      <header
        className={`relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[14px] px-3.5 py-2 ${
          showAmbient ? 'cinema-glass' : 'glass-panel'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Mode Switch: Local Video vs Web Video (Bilibili etc., Keep-Alive) */}
          <div className="soft-pill-inset inline-flex shrink-0 items-center gap-0.5 rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setPlayerMode('local')}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11.5px]"
              style={{
                backgroundColor: playerMode === 'local' ? 'var(--surface-solid)' : 'transparent',
                color: playerMode === 'local' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: playerMode === 'local' ? 600 : 400,
              }}
            >
              <Film className="h-3 w-3" />
              <span>本地视频</span>
            </button>
            <button
              type="button"
              onClick={() => switchToWebMode()}
              className="pressable inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11.5px]"
              style={{
                backgroundColor: playerMode === 'web' ? 'var(--surface-solid)' : 'transparent',
                color: playerMode === 'web' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: playerMode === 'web' ? 600 : 400,
              }}
            >
              <Tv className="h-3 w-3" />
              <span>网页播放（B站等）</span>
            </button>
          </div>

          {playerMode === 'local' && catalog.units.length > 0 && (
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
              className="soft-pill-inset max-w-[300px] cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold outline-none"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-primary)' }}
              title="切换当前单元"
            >
              {catalog.units.map((u) => (
                <option key={u.id} value={u.id}>
                  [{STAGE_META[u.stage].shortLabel}·{u.category}] {u.title}
                </option>
              ))}
            </select>
          )}

          {playerMode === 'web' && (
            <div className="flex flex-wrap items-center gap-1">
              {WEB_VIDEO_SITES.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => switchToWebMode(s.url)}
                  className="pressable soft-pill-inset h-7 cursor-pointer rounded-full px-2.5 text-[11px] hover:text-[var(--ink-primary)]"
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {playerMode === 'web' ? (
            <>
              <button
                type="button"
                onClick={handleCaptureWebFrame}
                className="cta-pill pressable inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 text-xs"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>截当前帧问 AI</span>
              </button>
              <button
                type="button"
                onClick={() => void window.study.openExternalFile(webActiveUrl)}
                className="pressable btn-ghost flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                title="在系统浏览器打开"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </header>

      {/* Keep-Alive Web Player Stage (Bilibili / MOOC / YouTube — stays alive across switches!) */}
      {webMounted && (
        <div
          className={`relative z-10 min-h-0 flex-1 flex-col gap-2.5 overflow-hidden ${
            playerMode === 'web' ? 'flex' : 'hidden'
          }`}
        >
          <div className="glass-panel flex shrink-0 items-center gap-1.5 rounded-[12px] px-2.5 py-1.5">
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
                setWebUrlDraft(next);
                setWebActiveUrl(next);
                try {
                  void webviewRef.current?.loadURL(next);
                } catch {
                  // ignore
                }
              }}
              className="flex min-w-0 flex-1 items-center"
            >
              <input
                value={webUrlDraft}
                onChange={(e) => setWebUrlDraft(e.target.value)}
                placeholder="输入 B 站 / 课程网页链接按 Enter 访问…"
                className="soft-pill-inset h-7.5 w-full rounded-full px-3.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
              />
            </form>
          </div>
          <div
            ref={webStageRef}
            className="glass-panel min-h-0 flex-1 overflow-hidden rounded-[16px]"
          >
            <webview
              ref={webviewRef}
              src={webActiveUrl}
              partition="persist:study-video-web"
              className="h-full w-full border-0"
            />
          </div>
        </div>
      )}

      {/* Local Video Empty State (only shown in local mode when no video imported) */}
      {playerMode === 'local' && !activeVideo && (
        <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="glass-panel flex max-w-lg flex-col items-center p-8">
            <Film className="mb-3 h-8 w-8 text-[var(--ink-muted)]" />
            <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">本地放映室还没有视频</h2>
            <p className="mt-1.5 text-[13px] text-[var(--ink-secondary)]">
              你可以直接点上方「网页播放」看 B 站公开课（支持常驻不重载），也可以载入自带演示视频的 7 天示例，或导入本地视频文件夹。
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => switchToWebMode('https://www.bilibili.com/')}
                className="cta-pill pressable inline-flex h-10 cursor-pointer items-center gap-2 px-5 text-[13px]"
              >
                <Globe className="h-4 w-4" />
                <span>直接看 B 站课程</span>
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
      {playerMode === 'local' && activeVideo && (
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
                  setDurationSec(v.duration || activeVideo.durationSec || 0);
                  v.playbackRate = playbackRate;
                  const saved = progress.videoPositions[activeVideo.id];
                  if (saved && saved.currentSec > 3 && saved.currentSec < (v.duration || Infinity) - 8) {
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
                  onSaveVideoProgress(
                    activeVideo.id,
                    e.currentTarget.currentTime,
                    e.currentTarget.duration || durationSec,
                  );
                }}
                onTimeUpdate={(e) => {
                  const cur = e.currentTarget.currentTime;
                  const dur = e.currentTarget.duration || durationSec;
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
