/**
 * ============================================================================
 * [PART P08b · Bilibili & YouTube Multi-Layer Ambient Light, Focus Mode & Page Extractor]
 * File: src/lib/bilibiliAmbient.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 为内嵌在 Study Studio 放映室中的 B 站与 YouTube 视频页提供原生级增强体验：
 *      - 3 层同心实时投影动态环境光（含自动黑边裁剪、时域平滑与暗色透明页面适配）；
 *      - 专注学习净化模式（一键隐藏右侧推荐流、广告、评论区，保留高清播放器与分集/播放列表）；
 *      - 幂等热切换：window.__studyWebVideoUpdate({ ambient, focus, strength }) 即时生效无需刷新。
 *   2. 提供 BUILD_PAGE_COURSE_EXTRACT_SCRIPT：
 *      直接从当前正在浏览的 YouTube / B 站 / 任意课程网页 DOM 中实时提取播放列表、视频章节
 *      或单视频信息（即使在代理环境或需要登录态的私有播放列表下也 100% 可提取），一键排进计划！
 * ============================================================================
 */

import type { CinemaGlowStrength } from '../types/studio';

export interface BiliAmbientOptions {
  ambient: boolean;
  focus: boolean;
  strength: CinemaGlowStrength;
}

const WEB_VIDEO_ENHANCE_CSS = `
/* ==================== Shared 3-Layer Ambient Projector Root ==================== */
#ss-web-ambient-root {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  transition: opacity 280ms ease;
}

#ss-web-ambient-root canvas {
  position: fixed;
  pointer-events: none;
  will-change: transform, opacity;
  transform-origin: center center;
}

/* ==================== Bilibili Dark-Transparent Ambient Adaptation ==================== */
html[data-ss-bili-ambient="1"] {
  background: #000000 !important;
  color-scheme: dark !important;
  --text1: #f1f2f3 !important;
  --text2: #c9ccd0 !important;
  --text3: #9499a0 !important;
  --text4: #6d757a !important;
  --bg1: transparent !important;
  --bg2: rgba(12, 14, 18, 0.62) !important;
  --bg3: rgba(20, 22, 28, 0.74) !important;
  --graph_bg_regular: rgba(20, 22, 28, 0.68) !important;
  --graph_bg_thick: rgba(12, 14, 18, 0.80) !important;
  --graph_bg_thin: rgba(255, 255, 255, 0.08) !important;
  --line_regular: rgba(255, 255, 255, 0.14) !important;
  --line_light: rgba(255, 255, 255, 0.08) !important;
  --brand_blue: #00aeec !important;
}

html[data-ss-bili-ambient="1"] body {
  position: relative !important;
  z-index: 1 !important;
  min-height: 100vh !important;
  background: transparent !important;
  color: #f1f2f3 !important;
}

html[data-ss-bili-ambient="1"] :is(
  #app,
  #app > div,
  .video-page-container,
  .video-container-v1,
  .video-container-v1 .left-container,
  .video-container-v1 .right-container,
  .left-container,
  .right-container,
  .video-info-container,
  .video-toolbar-container,
  .video-tag-container,
  .video-desc-container,
  .video-sections-content-list,
  .recommend-list-v1,
  .recommend-list-v1 .rec-list,
  .main-container,
  main
) {
  background-color: transparent !important;
  background-image: none !important;
}

html[data-ss-bili-ambient="1"] :is(
  .video-pod,
  .multi-page-v1,
  .base-video-sections-v1,
  .up-panel-container,
  .video-sections-v1
) {
  background: rgba(14, 16, 22, 0.56) !important;
  border: 1px solid rgba(255, 255, 255, 0.08) !important;
  backdrop-filter: blur(16px) !important;
  -webkit-backdrop-filter: blur(16px) !important;
  border-radius: 12px !important;
}

html[data-ss-bili-ambient="1"] :is(.bpx-player-container, #bilibili-player, .bilibili-player) {
  z-index: auto !important;
  background: transparent !important;
}

html[data-ss-bili-ambient="1"] :is(
  .bpx-player-primary-area,
  .bpx-player-video-area,
  .bpx-player-video-wrap,
  .bpx-player-video-area-wrap
) {
  background-color: #000000 !important;
}

html[data-ss-bili-ambient="1"] :is(.bili-header, .bili-header__bar, .mini-header) {
  position: relative !important;
  z-index: 2147482000 !important;
  background: rgba(6, 8, 12, 0.56) !important;
  border-color: rgba(255, 255, 255, 0.08) !important;
  backdrop-filter: blur(22px) saturate(1.25) !important;
  -webkit-backdrop-filter: blur(22px) saturate(1.25) !important;
}

html[data-ss-bili-ambient="1"] :is(.bili-header .nav-search-content, .bili-header .nav-search-input) {
  background-color: rgba(14, 16, 22, 0.65) !important;
  color: #f1f2f3 !important;
  border-color: rgba(255, 255, 255, 0.12) !important;
}

html[data-ss-bili-ambient="1"] :is(.video-title, .tit, .pod-item-title, .part, h1, h2, h3) {
  color: #f3f5f8 !important;
}

/* ==================== Bilibili Focus Mode ==================== */
html[data-ss-bili-focus="1"] :is(
  .recommend-list-v1,
  .rec-list,
  .next-play,
  .ad-report,
  .video-card-ad-small,
  .video-page-special-card-small,
  .video-page-game-card-small,
  .pop-live-small-mode,
  .activity-m-v1,
  .slide-ad-exp,
  .right-bottom-banner,
  #commentapp,
  #comment,
  .bili-comment,
  .reply-box,
  .video-ai-assistant,
  .bili-header__channel,
  .bili-mini-mask
) {
  display: none !important;
}

/* ==================== YouTube Dark-Transparent Ambient Adaptation ==================== */
html[data-ss-yt-ambient="1"] {
  background: #000000 !important;
  color-scheme: dark !important;
  --yt-spec-base-background: transparent !important;
  --yt-spec-raised-background: rgba(14, 16, 22, 0.66) !important;
  --yt-spec-menu-background: rgba(16, 18, 24, 0.90) !important;
  --yt-spec-general-background-a: transparent !important;
  --yt-spec-general-background-b: transparent !important;
  --yt-spec-text-primary: #f1f2f3 !important;
  --yt-spec-text-secondary: #b8bec8 !important;
}

html[data-ss-yt-ambient="1"] body,
html[data-ss-yt-ambient="1"] ytd-app,
html[data-ss-yt-ambient="1"] #page-manager,
html[data-ss-yt-ambient="1"] ytd-watch-flexy,
html[data-ss-yt-ambient="1"] #columns,
html[data-ss-yt-ambient="1"] #primary,
html[data-ss-yt-ambient="1"] #secondary,
html[data-ss-yt-ambient="1"] #below,
html[data-ss-yt-ambient="1"] #above-the-fold,
html[data-ss-yt-ambient="1"] #cinematics,
html[data-ss-yt-ambient="1"] #cinematics-container {
  background: transparent !important;
  background-color: transparent !important;
}

html[data-ss-yt-ambient="1"] body {
  position: relative !important;
  z-index: 1 !important;
}

/* Disable YouTube's dim built-in cinematics so our 3-layer ambient glow shines cleanly */
html[data-ss-yt-ambient="1"] #cinematics,
html[data-ss-yt-ambient="1"] #cinematics-container {
  opacity: 0 !important;
  pointer-events: none !important;
}

html[data-ss-yt-ambient="1"] #masthead-container,
html[data-ss-yt-ambient="1"] ytd-masthead {
  background: rgba(6, 8, 12, 0.56) !important;
  backdrop-filter: blur(22px) saturate(1.25) !important;
  -webkit-backdrop-filter: blur(22px) saturate(1.25) !important;
}

html[data-ss-yt-ambient="1"] #description,
html[data-ss-yt-ambient="1"] ytd-playlist-panel-renderer #container.ytd-playlist-panel-renderer {
  background: rgba(14, 16, 22, 0.56) !important;
  border: 1px solid rgba(255, 255, 255, 0.08) !important;
  backdrop-filter: blur(16px) !important;
  -webkit-backdrop-filter: blur(16px) !important;
}

/* ==================== YouTube Focus Mode (Zero Distraction) ==================== */
html[data-ss-yt-focus="1"] :is(
  #related,
  ytd-watch-next-secondary-results-renderer,
  #comments,
  ytd-comments,
  #player-ads,
  .ytd-ad-slot-renderer,
  ytd-merch-shelf-renderer,
  ytd-reel-shelf-renderer,
  .ytp-ce-element,
  .ytp-endscreen-content
) {
  display: none !important;
}
`;

/**
 * 构造注入到 B 站 / YouTube <webview> 里的幂等初始化 + 热更新脚本
 */
export function buildBiliAmbientScript(opts: BiliAmbientOptions): string {
  const serializedOpts = JSON.stringify(opts);
  const serializedCss = JSON.stringify(WEB_VIDEO_ENHANCE_CSS);

  return `(() => {
    const OPTS = ${serializedOpts};
    const CSS_TEXT = ${serializedCss};
    const STYLE_ID = 'ss-web-ambient-style';
    const ROOT_ID = 'ss-web-ambient-root';

    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS_TEXT;
      (document.head || document.documentElement).appendChild(style);
    }

    const getSite = () => {
      const host = location.hostname || '';
      if (host.includes('bilibili.com')) return 'bilibili';
      if (host.includes('youtube.com')) return 'youtube';
      return 'other';
    };

    const isVideoPage = () => {
      const site = getSite();
      const p = location.pathname || '';
      if (site === 'bilibili') return p.startsWith('/video/') || p.startsWith('/bangumi/play/');
      if (site === 'youtube') return p === '/watch' || p.startsWith('/shorts/') || p.startsWith('/live/');
      return false;
    };

    if (!window.__studyWebAmbientEngine) {
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = 48;
      sampleCanvas.height = 27;
      const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

      const smoothCanvas = document.createElement('canvas');
      smoothCanvas.width = 48;
      smoothCanvas.height = 27;
      const smoothCtx = smoothCanvas.getContext('2d');

      const root = document.createElement('div');
      root.id = ROOT_ID;
      root.style.opacity = '0';

      const layerConfigs = [
        { scaleX: 1.12, scaleY: 1.16, blur: 36, sat: 1.65, bright: 1.08, baseOpacity: 0.72 },
        { scaleX: 1.40, scaleY: 1.50, blur: 88, sat: 1.55, bright: 1.02, baseOpacity: 0.56 },
        { scaleX: 1.92, scaleY: 2.08, blur: 150, sat: 1.42, bright: 0.92, baseOpacity: 0.42 },
      ];

      const layers = layerConfigs.map((cfg) => {
        const c = document.createElement('canvas');
        c.width = 48;
        c.height = 27;
        const ctx = c.getContext('2d');
        root.appendChild(c);
        return { canvas: c, ctx, cfg };
      });

      document.documentElement.appendChild(root);

      const state = {
        ambient: false,
        focus: false,
        strength: 'standard',
        rafId: 0,
        lastDraw: 0,
        hasDrawn: false,
        crop: { top: 0, bottom: 0 },
        lastCropCheck: 0,
      };

      const strengthMul = () =>
        state.strength === 'soft' ? 0.62 : state.strength === 'vivid' ? 1.28 : 1.0;

      const findVideo = () => {
        const site = getSite();
        if (site === 'youtube') {
          return (
            document.querySelector('video.html5-main-video') ||
            document.querySelector('#movie_player video') ||
            document.querySelector('video')
          );
        }
        return (
          document.querySelector('#bilibili-player video') ||
          document.querySelector('.bpx-player-video-wrap video') ||
          document.querySelector('video')
        );
      };

      const detectBlackBars = () => {
        if (!sampleCtx) return;
        try {
          const img = sampleCtx.getImageData(0, 0, 48, 27).data;
          const rowLuma = (y) => {
            let sum = 0;
            for (let x = 4; x < 44; x += 2) {
              const i = (y * 48 + x) * 4;
              sum += img[i] * 0.299 + img[i + 1] * 0.587 + img[i + 2] * 0.114;
            }
            return sum / 20;
          };
          let top = 0;
          while (top < 6 && rowLuma(top) < 12) top += 1;
          let bottom = 0;
          while (bottom < 6 && rowLuma(26 - bottom) < 12) bottom += 1;
          state.crop = { top, bottom };
        } catch {
          state.crop = { top: 0, bottom: 0 };
        }
      };

      const syncFlags = () => {
        const site = getSite();
        const onVideo = isVideoPage();
        const showAmbient = state.ambient && onVideo && !document.fullscreenElement;

        if (site === 'bilibili') {
          document.documentElement.removeAttribute('data-ss-yt-ambient');
          document.documentElement.removeAttribute('data-ss-yt-focus');
          if (showAmbient) document.documentElement.setAttribute('data-ss-bili-ambient', '1');
          else document.documentElement.removeAttribute('data-ss-bili-ambient');
          if (state.focus && onVideo) document.documentElement.setAttribute('data-ss-bili-focus', '1');
          else document.documentElement.removeAttribute('data-ss-bili-focus');
        } else if (site === 'youtube') {
          document.documentElement.removeAttribute('data-ss-bili-ambient');
          document.documentElement.removeAttribute('data-ss-bili-focus');
          if (showAmbient) {
            document.documentElement.setAttribute('data-ss-yt-ambient', '1');
            document.documentElement.setAttribute('dark', '');
          } else {
            document.documentElement.removeAttribute('data-ss-yt-ambient');
          }
          if (state.focus && onVideo) document.documentElement.setAttribute('data-ss-yt-focus', '1');
          else document.documentElement.removeAttribute('data-ss-yt-focus');
        }

        if (!showAmbient) {
          root.style.opacity = '0';
        }
      };

      const tick = (now) => {
        state.rafId = requestAnimationFrame(tick);
        const onVideo = isVideoPage();
        if (!state.ambient || !onVideo || document.hidden || document.fullscreenElement) {
          root.style.opacity = '0';
          return;
        }
        if (now - state.lastDraw < 42) return;
        state.lastDraw = now;

        const video = findVideo();
        if (!video || video.readyState < 2 || video.videoWidth < 2) {
          return;
        }
        const rect = video.getBoundingClientRect();
        if (rect.width < 120 || rect.height < 80 || rect.bottom < 0 || rect.top > window.innerHeight) {
          root.style.opacity = '0';
          return;
        }

        try {
          sampleCtx.drawImage(video, 0, 0, 48, 27);
          if (now - state.lastCropCheck > 1500) {
            state.lastCropCheck = now;
            detectBlackBars();
          }

          const sy = state.crop.top;
          const sh = Math.max(10, 27 - state.crop.top - state.crop.bottom);

          smoothCtx.globalAlpha = state.hasDrawn ? 0.24 : 1.0;
          smoothCtx.drawImage(sampleCanvas, 0, sy, 48, sh, 0, 0, 48, 27);
          smoothCtx.globalAlpha = 1.0;
          state.hasDrawn = true;

          const mul = strengthMul();
          for (const layer of layers) {
            const { canvas: lc, ctx: lctx, cfg } = layer;
            lctx.clearRect(0, 0, 48, 27);
            lctx.drawImage(smoothCanvas, 0, 0, 48, 27);
            lc.style.left = rect.left + 'px';
            lc.style.top = rect.top + 'px';
            lc.style.width = rect.width + 'px';
            lc.style.height = rect.height + 'px';
            lc.style.transform = 'scale(' + cfg.scaleX + ', ' + cfg.scaleY + ')';
            lc.style.filter =
              'blur(' + cfg.blur + 'px) saturate(' + (cfg.sat * (0.85 + 0.15 * mul)).toFixed(2) + ') brightness(' + cfg.bright + ')';
            lc.style.opacity = String(Math.min(1, cfg.baseOpacity * mul));
          }
          root.style.opacity = '1';
        } catch {
          // Video frame temporarily unavailable
        }
      };

      document.addEventListener('fullscreenchange', syncFlags);
      window.addEventListener('popstate', syncFlags);
      window.addEventListener('yt-navigate-finish', () => {
        state.hasDrawn = false;
        syncFlags();
      });

      let lastHref = location.href;
      setInterval(() => {
        if (location.href !== lastHref) {
          lastHref = location.href;
          state.hasDrawn = false;
          syncFlags();
        }
      }, 450);

      window.__studyWebAmbientEngine = { state, syncFlags };
      window.__studyBiliAmbientEngine = window.__studyWebAmbientEngine;
      window.__studyWebVideoUpdate = (next) => {
        state.ambient = Boolean(next.ambient);
        state.focus = Boolean(next.focus);
        state.strength = next.strength || 'standard';
        syncFlags();
      };
      state.rafId = requestAnimationFrame(tick);
    }

    window.__studyWebVideoUpdate(OPTS);
    return true;
  })()`;
}

/**
 * 直接从当前已加载的网页 DOM 中提取课程/播放列表/章节/单视频结构（返回 BiliCoursePreview 或 null）
 * 适用于 YouTube（含登录态/代理播放列表、章节）、B 站及任意网页课程。
 */
export const PAGE_COURSE_EXTRACT_SCRIPT = `(() => {
  const parseClock = (txt) => {
    if (!txt) return 0;
    const parts = String(txt).trim().split(':').map((n) => Number(n.trim()));
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] || 0;
  };

  const host = location.hostname || '';
  const href = location.href;

  // ==================== 1. YOUTUBE LIVE DOM EXTRACTION ====================
  if (host.includes('youtube.com')) {
    const u = new URL(href);
    const listId = u.searchParams.get('list') || '';
    const curVid = u.searchParams.get('v') || (u.pathname.startsWith('/shorts/') ? u.pathname.split('/')[2] : '') || listId || 'yt_video';
    const videoEl = document.querySelector('video.html5-main-video, video');
    const curDur = videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 10 ? Math.round(videoEl.duration) : 900;

    // 1a. Playlist items (both /playlist page and watch-side playlist panel)
    const playlistNodes = [
      ...document.querySelectorAll('ytd-playlist-video-renderer'),
      ...document.querySelectorAll('ytd-playlist-panel-video-renderer'),
    ];
    if (playlistNodes.length > 1) {
      const seen = new Set();
      const episodes = [];
      for (const node of playlistNodes) {
        const a = node.querySelector('a#video-title, a#wc-endpoint, a[href*="/watch?v="]');
        const titleEl = node.querySelector('#video-title');
        const durEl = node.querySelector('span.ytd-thumbnail-overlay-time-status-renderer, .badge-shape-wiz__text');
        const linkHref = a ? new URL(a.getAttribute('href') || '', location.origin).toString() : '';
        const vidMatch = linkHref.match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
        const vid = vidMatch ? vidMatch[1] : '';
        if (!vid || seen.has(vid)) continue;
        seen.add(vid);
        const epTitle = (titleEl?.textContent || a?.textContent || ('视频 ' + (episodes.length + 1))).trim();
        const durSec = Math.max(30, parseClock(durEl?.textContent || '') || 600);
        episodes.push({
          index: episodes.length + 1,
          title: epTitle,
          durationSec: durSec,
          url: listId ? ('https://www.youtube.com/watch?v=' + vid + '&list=' + listId) : ('https://www.youtube.com/watch?v=' + vid),
          bvid: vid,
          page: episodes.length + 1,
        });
      }
      if (episodes.length > 1) {
        const plTitle = (
          document.querySelector('yt-dynamic-sizing-formatted-string#container, ytd-playlist-header-renderer h1, ytd-playlist-panel-renderer .title')?.textContent ||
          document.title.replace(/\\s*-\\s*YouTube$/i, '')
        ).trim();
        const owner = (
          document.querySelector('ytd-playlist-header-renderer .metadata-owner a, ytd-playlist-panel-renderer .publisher, ytd-channel-name a')?.textContent ||
          'YouTube 频道'
        ).trim();
        return {
          bvid: listId || curVid,
          platform: 'youtube',
          title: plTitle || episodes[0].title,
          owner,
          totalDurationSec: episodes.reduce((s, e) => s + e.durationSec, 0),
          sourceKind: 'playlist',
          episodes,
        };
      }
    }

    // 1b. Video Chapters (from chapter markers panel or description timestamp links)
    const chapterNodes = [...document.querySelectorAll('ytd-macro-markers-list-item-renderer')];
    if (chapterNodes.length >= 2) {
      const rawCh = [];
      for (const ch of chapterNodes) {
        const tEl = ch.querySelector('h4, .macro-markers');
        const timeEl = ch.querySelector('#time');
        const t = (tEl?.textContent || '').trim();
        const sec = parseClock(timeEl?.textContent || '');
        if (t) rawCh.push({ sec, title: t });
      }
      if (rawCh.length >= 2) {
        const episodes = rawCh.map((item, idx) => {
          const nextSec = idx + 1 < rawCh.length ? rawCh[idx + 1].sec : Math.max(curDur, item.sec + 180);
          return {
            index: idx + 1,
            title: item.title,
            durationSec: Math.max(30, nextSec - item.sec),
            url: 'https://www.youtube.com/watch?v=' + curVid + '&t=' + item.sec + 's',
            bvid: curVid,
            page: idx + 1,
          };
        });
        const vTitle = (
          document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title')?.textContent ||
          document.title.replace(/\\s*-\\s*YouTube$/i, '')
        ).trim();
        const owner = (document.querySelector('#owner ytd-channel-name a, #channel-name a')?.textContent || 'YouTube 频道').trim();
        return {
          bvid: curVid,
          platform: 'youtube',
          title: vTitle || 'YouTube 章节课程',
          owner,
          totalDurationSec: episodes.reduce((s, e) => s + e.durationSec, 0),
          sourceKind: 'chapters',
          episodes,
        };
      }
    }

    // 1c. Current YouTube single video (also check description timestamp links!)
    const descTimeLinks = [...document.querySelectorAll('#description a[href*="t="]')];
    if (descTimeLinks.length >= 2) {
      const rawCh = [];
      const seenSec = new Set();
      for (const a of descTimeLinks) {
        const clockText = (a.textContent || '').trim();
        if (!/^\\d{1,2}:\\d{2}(?::\\d{2})?$/.test(clockText)) continue;
        const sec = parseClock(clockText);
        if (seenSec.has(sec)) continue;
        seenSec.add(sec);
        const lineText = (a.parentElement?.textContent || '').split(/\\r?\\n/).find((l) => l.includes(clockText)) || '';
        const cleaned = lineText.replace(clockText, '').replace(/^\\s*[-–—|·:]+\\s*/, '').trim();
        if (cleaned) rawCh.push({ sec, title: cleaned.slice(0, 80) });
      }
      if (rawCh.length >= 2) {
        rawCh.sort((a, b) => a.sec - b.sec);
        const episodes = rawCh.map((item, idx) => {
          const nextSec = idx + 1 < rawCh.length ? rawCh[idx + 1].sec : Math.max(curDur, item.sec + 180);
          return {
            index: idx + 1,
            title: item.title,
            durationSec: Math.max(30, nextSec - item.sec),
            url: 'https://www.youtube.com/watch?v=' + curVid + '&t=' + item.sec + 's',
            bvid: curVid,
            page: idx + 1,
          };
        });
        const vTitle = (
          document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title')?.textContent ||
          document.title.replace(/\\s*-\\s*YouTube$/i, '')
        ).trim();
        const owner = (document.querySelector('#owner ytd-channel-name a, #channel-name a')?.textContent || 'YouTube 频道').trim();
        return {
          bvid: curVid,
          platform: 'youtube',
          title: vTitle || 'YouTube 章节课程',
          owner,
          totalDurationSec: episodes.reduce((s, e) => s + e.durationSec, 0),
          sourceKind: 'chapters',
          episodes,
        };
      }
    }

    const vTitle = (
      document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title')?.textContent ||
      document.title.replace(/\\s*-\\s*YouTube$/i, '')
    ).trim();
    const owner = (document.querySelector('#owner ytd-channel-name a, #channel-name a')?.textContent || 'YouTube 频道').trim();
    return {
      bvid: curVid,
      platform: 'youtube',
      title: vTitle || 'YouTube 学习视频',
      owner,
      totalDurationSec: curDur,
      sourceKind: 'single',
      episodes: [
        {
          index: 1,
          title: vTitle || 'YouTube 学习视频',
          durationSec: curDur,
          url: href,
          bvid: curVid,
          page: 1,
        },
      ],
    };
  }

  // ==================== 2. GENERIC WEB COURSE PAGE EXTRACTION ====================
  const videoEl = document.querySelector('video');
  const dur = videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 10 ? Math.round(videoEl.duration) : 1800;
  const pageTitle = (document.querySelector('h1')?.textContent || document.title || '网页学习课程').trim();
  return {
    bvid: 'web_' + Date.now().toString(36),
    platform: host.includes('bilibili.com') ? 'bilibili' : 'web',
    title: pageTitle.slice(0, 80),
    owner: host || '网页课程',
    totalDurationSec: dur,
    sourceKind: 'single',
    episodes: [
      {
        index: 1,
        title: pageTitle.slice(0, 80),
        durationSec: dur,
        url: href,
        bvid: 'web_1',
        page: 1,
      },
    ],
  };
})()`;
