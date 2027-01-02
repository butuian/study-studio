/**
 * ============================================================================
 * [PART P08b · Bilibili Multi-Layer Ambient Light, Focus Mode & Page Extractor]
 * File: src/lib/bilibiliAmbient.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 为内嵌在 Study Studio 放映室中的 B 站视频页提供原生级增强体验：
 *      - 3 层同心实时投影动态环境光（含自动黑边裁剪、时域平滑与暗色透明页面适配）；
 *      - 专注学习净化模式（一键隐藏右侧推荐流、广告、评论区，保留高清播放器与分集目录）；
 *      - 幂等热切换：window.__studyWebVideoUpdate({ ambient, focus, strength }) 即时生效无需刷新。
 *   2. 提供 PAGE_COURSE_EXTRACT_SCRIPT：
 *      直接从当前正在浏览的 B 站或任意课程网页 DOM 中提取视频信息，一键排进计划。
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
  z-index: 1000 !important;
  background: rgba(6, 8, 12, 0.56) !important;
  border-color: rgba(255, 255, 255, 0.08) !important;
  backdrop-filter: blur(22px) saturate(1.25) !important;
  -webkit-backdrop-filter: blur(22px) saturate(1.25) !important;
}

/* B 站网页全屏 / 原生全屏时彻底让位给播放器，绝不让顶栏漂浮遮挡视频 */
html[data-ss-bili-fullscreen="1"] :is(.bili-header, .bili-header__bar, .mini-header, #ss-web-ambient-root) {
  display: none !important;
  opacity: 0 !important;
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
  .bili-header__channel
) {
  display: none !important;
}
`;

/**
 * 构造注入到 B 站 <webview> 里的幂等初始化 + 热更新脚本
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
      return 'other';
    };

    const isVideoPage = () => {
      const site = getSite();
      const p = location.pathname || '';
      if (site === 'bilibili') return p.startsWith('/video/') || p.startsWith('/bangumi/play/');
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

      const isWebFullScreen = () => {
        if (document.body?.classList.contains('webscreen-fix')) return true;
        const player = document.querySelector('.bpx-player-container');
        if (player?.getAttribute('data-screen') === 'web') return true;
        return Boolean(document.querySelector('.bpx-state-web-fullscreen, .mode-webfullscreen'));
      };

      const isAnyFullScreen = () => {
        if (document.fullscreenElement) return true;
        if (isWebFullScreen()) return true;
        const player = document.querySelector('.bpx-player-container');
        if (player?.getAttribute('data-screen') === 'full') return true;
        return Boolean(document.querySelector('.mode-fullscreen'));
      };

      const isPipOrMini = () => {
        if (document.pictureInPictureElement) return true;
        return Boolean(document.querySelector('.bpx-state-mini, .bpx-player-mini-warp'));
      };

      let lastReportedWebFs = null;

      const syncFlags = () => {
        const site = getSite();
        const onVideo = isVideoPage();
        const webFs = isWebFullScreen();
        const inFull = isAnyFullScreen();
        const pip = isPipOrMini();
        const showAmbient = state.ambient && onVideo && !inFull && !pip;

        if (site === 'bilibili') {
          if (inFull) document.documentElement.setAttribute('data-ss-bili-fullscreen', '1');
          else document.documentElement.removeAttribute('data-ss-bili-fullscreen');
          if (showAmbient) document.documentElement.setAttribute('data-ss-bili-ambient', '1');
          else document.documentElement.removeAttribute('data-ss-bili-ambient');
          if (state.focus && onVideo && !inFull) document.documentElement.setAttribute('data-ss-bili-focus', '1');
          else document.documentElement.removeAttribute('data-ss-bili-focus');

          if (lastReportedWebFs !== webFs) {
            lastReportedWebFs = webFs;
            console.debug('__SS_BILI_WEB_FS__:' + (webFs ? '1' : '0'));
          }
        }

        if (!showAmbient) {
          root.style.opacity = '0';
        }
      };

      const tick = (now) => {
        state.rafId = requestAnimationFrame(tick);
        const onVideo = isVideoPage();
        const webFs = isWebFullScreen();
        const inFull = isAnyFullScreen();
        const pip = isPipOrMini();
        if (
          inFull !== (document.documentElement.getAttribute('data-ss-bili-fullscreen') === '1') ||
          lastReportedWebFs !== webFs
        ) {
          syncFlags();
        }
        if (!state.ambient || !onVideo || document.hidden || inFull || pip) {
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

      // 供 Study Studio 主进程/渲染进程调用：一步干净退出 B 站全屏与网页全屏，绝不需要二次点击
      window.__studyBiliExitAllFull = () => {
        const hadAppFs = document.documentElement.getAttribute('data-ss-app-fs') === '1';
        document.documentElement.removeAttribute('data-ss-app-fs');
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        if (isWebFullScreen()) {
          const wb = document.querySelector('.bpx-player-ctrl-web');
          if (wb) wb.click();
        }
        if (hadAppFs) {
          console.debug('__SS_BILI_APP_FS__:0');
        }
        setTimeout(syncFlags, 50);
      };

      // 拦截 B 站原生「全屏」按钮：改走“网页全屏铺满 webview + Study Studio 无缝铺满显示器”
      // 彻底避免 Chromium Top-Layer 锁死，使全屏看课时依然能框选视频截屏、侧滑记笔记、调 AI 伴学，且点一次/按 Esc 一步彻底退出
      document.addEventListener(
        'click',
        (e) => {
          const target = e.target;
          if (!target || !target.closest) return;

          const fullBtn = target.closest('.bpx-player-ctrl-full');
          if (fullBtn) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const inAppFs = document.documentElement.getAttribute('data-ss-app-fs') === '1';
            const wb = document.querySelector('.bpx-player-ctrl-web');
            if (inAppFs) {
              document.documentElement.removeAttribute('data-ss-app-fs');
              if (isWebFullScreen() && wb) wb.click();
              console.debug('__SS_BILI_APP_FS__:0');
            } else {
              if (!isWebFullScreen() && wb) wb.click();
              document.documentElement.setAttribute('data-ss-app-fs', '1');
              console.debug('__SS_BILI_APP_FS__:1');
            }
            setTimeout(syncFlags, 60);
            return;
          }

          // 若当前处于整屏全屏态，点击网页全屏按钮也一步彻底退出全屏，绝不出现“要点两次”的反逻辑
          const webBtn = target.closest('.bpx-player-ctrl-web');
          if (webBtn && document.documentElement.getAttribute('data-ss-app-fs') === '1') {
            document.documentElement.removeAttribute('data-ss-app-fs');
            console.debug('__SS_BILI_APP_FS__:0');
          }
        },
        true,
      );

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
 * 直接从当前已加载的网页 DOM 中提取课程/单视频结构（返回 BiliCoursePreview 或 null）
 * 适用于 B 站及任意网页课程。
 */
export const PAGE_COURSE_EXTRACT_SCRIPT = `(() => {
  const host = location.hostname || '';
  const href = location.href;

  // ==================== GENERIC WEB COURSE PAGE EXTRACTION ====================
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
