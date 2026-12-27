/**
 * ============================================================================
 * [PART P08b · Bilibili Multi-Layer Ambient Light & Focus Mode]  bilibiliAmbient.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   为内嵌在 Study Studio 放映室中的 B 站视频页提供原生级增强体验：
 *   1. 多层动态环境光（3 层同心投影 Canvas + 自动黑边裁剪 + 时域平滑过渡 +
 *      B 站暗色透明页面适配 + 磨砂顶栏），复刻浏览器环境光插件的沉浸氛围；
 *   2. 专注学习净化模式（Focus Mode）：一键隐藏右侧相关推荐、广告、评论区与诱惑卡片，
 *      只保留高清播放器、视频标题与分 P / 课程合集目录；
 *   3. 幂等可热切换：页面内挂载 window.__studyBiliAmbientUpdate()，开关即时生效无需刷新。
 * ============================================================================
 */

import type { CinemaGlowStrength } from '../types/studio';

export interface BiliAmbientOptions {
  ambient: boolean;
  focus: boolean;
  strength: CinemaGlowStrength;
}

const BILI_AMBIENT_CSS = `
/* ==================== Study Studio Bilibili Dark-Transparent Ambient Adaptation ==================== */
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

#ss-bili-ambient-root {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  transition: opacity 280ms ease;
}

#ss-bili-ambient-root canvas {
  position: fixed;
  pointer-events: none;
  will-change: transform, opacity;
  transform-origin: center center;
}

/* ==================== Study Studio Bilibili Focus Mode (Zero Distraction) ==================== */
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
`;

/**
 * 构造注入到 B 站 <webview> 里的幂等初始化 + 热更新脚本
 */
export function buildBiliAmbientScript(opts: BiliAmbientOptions): string {
  const serializedOpts = JSON.stringify(opts);
  const serializedCss = JSON.stringify(BILI_AMBIENT_CSS);

  return `(() => {
    const OPTS = ${serializedOpts};
    const CSS_TEXT = ${serializedCss};
    const STYLE_ID = 'ss-bili-ambient-style';
    const ROOT_ID = 'ss-bili-ambient-root';

    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS_TEXT;
      (document.head || document.documentElement).appendChild(style);
    }

    const isVideoPage = () => {
      const p = location.pathname || '';
      return p.startsWith('/video/') || p.startsWith('/bangumi/play/');
    };

    if (!window.__studyBiliAmbientEngine) {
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
        crop: { top: 0, bottom: 0, left: 0, right: 0 },
        lastCropCheck: 0,
      };

      const strengthMul = () =>
        state.strength === 'soft' ? 0.62 : state.strength === 'vivid' ? 1.28 : 1.0;

      const findVideo = () =>
        document.querySelector('#bilibili-player video') ||
        document.querySelector('.bpx-player-video-wrap video') ||
        document.querySelector('video');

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
          state.crop = { top, bottom, left: 0, right: 0 };
        } catch {
          state.crop = { top: 0, bottom: 0, left: 0, right: 0 };
        }
      };

      const syncFlags = () => {
        const onVideo = isVideoPage();
        const showAmbient = state.ambient && onVideo && !document.fullscreenElement;
        if (showAmbient) {
          document.documentElement.setAttribute('data-ss-bili-ambient', '1');
        } else {
          document.documentElement.removeAttribute('data-ss-bili-ambient');
          root.style.opacity = '0';
        }
        if (state.focus && onVideo) {
          document.documentElement.setAttribute('data-ss-bili-focus', '1');
        } else {
          document.documentElement.removeAttribute('data-ss-bili-focus');
        }
      };

      const tick = (now) => {
        state.rafId = requestAnimationFrame(tick);
        const onVideo = isVideoPage();
        if (!state.ambient || !onVideo || document.hidden || document.fullscreenElement) {
          root.style.opacity = '0';
          return;
        }
        if (now - state.lastDraw < 42) return; // ~24fps smooth & lightweight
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

          // Temporal smoothing to avoid harsh flicker on cuts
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
          // Video frame temporarily unavailable during buffer switch
        }
      };

      document.addEventListener('fullscreenchange', syncFlags);
      window.addEventListener('popstate', syncFlags);

      // Watch SPA navigation on Bilibili (clicking another episode or video)
      let lastHref = location.href;
      setInterval(() => {
        if (location.href !== lastHref) {
          lastHref = location.href;
          state.hasDrawn = false;
          syncFlags();
        }
      }, 450);

      window.__studyBiliAmbientEngine = { state, syncFlags };
      window.__studyBiliAmbientUpdate = (next) => {
        state.ambient = Boolean(next.ambient);
        state.focus = Boolean(next.focus);
        state.strength = next.strength || 'standard';
        syncFlags();
      };
      state.rafId = requestAnimationFrame(tick);
    }

    window.__studyBiliAmbientUpdate(OPTS);
    return true;
  })()`;
}
