/**
 * ============================================================================
 * [PART P29 · Embedded DSH Drawer Polish & Direct Prompt Engine]
 *   src/plugins/dsh-bridge/dshWebviewPolish.ts
 * ----------------------------------------------------------------------------
 * 职责：为嵌入在 Study Studio 侧边栏里的 DeepSeek Harness 桌面版对话栏提供
 *       完全非侵入式的原生一体化美化、防打扰清理与「直接提问自动发送」引擎：
 *
 *         const el = webviewRef.current;
 *         await el.insertCSS(DSH_DRAWER_POLISH_CSS);
 *         await el.executeJavaScript(DSH_DRAWER_POLISH_JS, false);
 *
 *       绝不修改 DSH app.asar 源码或安装目录，只在当前 webview 页面会话内生效。
 * 核心能力：
 *   1. 紧凑人设选择器：.__sm_switchSelect 限宽 84px，缩写「自动（...）」为「自动」；
 *   2. 静默隐藏并忽略跨实例会话自动恢复弹窗（绝不点「恢复/继续」打断学习）；
 *   3. 窄侧栏（< 560px）极简一体化适配：收紧顶部冗余留白、优化极细滚动条与微影质感；
 *   4. window.__studyStudioDshFocusComposer() 与
 *      window.__studyStudioDshSubmitPrompt(autoSend)：
 *      定位底部真实输入框并聚焦把光标放末尾；autoSend=true 时在粘贴稳定后
 *      优先点击发送按钮（延迟 80ms），未命中时回退派发 Enter keydown，返回
 *      { submitted: boolean, method: 'button' | 'enter' | 'none' }。
 * ============================================================================
 */

export const DSH_DRAWER_POLISH_CSS = `
/* ===== Study Studio · DSH 侧栏原生一体化美化（非侵入式，仅作用于当前 webview） ===== */

/* 1. 紧凑人设选择器：限宽 84px，避免在窄侧栏右侧被裁切 */
.__sm_switch {
  gap: 4px !important;
  margin-right: 0 !important;
  min-width: 0 !important;
  max-width: 100% !important;
  flex-shrink: 1 !important;
}
.__sm_switchLabel {
  font-size: 11.5px !important;
  white-space: nowrap !important;
}
.__sm_switchSelect,
.__sm_switchHero .__sm_switchSelect {
  max-width: 84px !important;
  min-width: 0 !important;
  padding: 2px 6px !important;
  font-size: 11.5px !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  white-space: nowrap !important;
}

/* 2. 跨实例会话自动恢复浮层：静默隐藏（JS 同时自动点击关闭/忽略） */
section.nAwbUW_panel,
section[aria-label*="恢复"],
section[aria-label*="继续会话"],
section[aria-label*="自动恢复"],
section[aria-label*="Session recovery"],
section[aria-label*="Resume"],
section[aria-label*="recovery" i],
[role="dialog"][aria-label*="恢复"],
[role="alertdialog"][aria-label*="恢复"],
[data-study-dsh-suppressed="true"] {
  display: none !important;
  visibility: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
}

/* 3. 极细滚动条与平滑滚动，和 Study Studio 保持一体质感 */
* {
  scrollbar-width: thin;
}
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  background: rgba(128, 134, 148, 0.24);
  border-radius: 999px;
}
::-webkit-scrollbar-thumb:hover {
  background: rgba(128, 134, 148, 0.42);
}

/* 4. 窄侧栏（< 560px）收紧冗余顶部与四周留白，增强原生微影层次 */
@media (max-width: 560px) {
  body {
    overflow-x: hidden !important;
  }
  [data-window-drag="true"] {
    max-height: 10px !important;
    min-height: 0 !important;
    padding-top: 0 !important;
    padding-bottom: 0 !important;
  }
  main {
    padding-left: 10px !important;
    padding-right: 10px !important;
  }
  header {
    min-height: 36px !important;
    padding-top: 4px !important;
    padding-bottom: 4px !important;
  }
  form,
  [data-testid*="composer"],
  [class*="composer" i],
  [class*="inputBox" i] {
    box-shadow: 0 2px 10px -4px rgba(15, 23, 42, 0.12) !important;
  }
}
`;

export const DSH_DRAWER_POLISH_JS = `(() => {
  const w = window;
  const PATCH_VERSION = 2;

  const SELECT_SELECTOR = 'select.__sm_switchSelect';
  const PANEL_SELECTOR = [
    'section.nAwbUW_panel',
    'section[aria-label*="恢复"]',
    'section[aria-label*="继续会话"]',
    'section[aria-label*="自动恢复"]',
    'section[aria-label*="Session recovery"]',
    'section[aria-label*="Resume"]',
    'section[aria-label*="recovery" i]',
    '[role="dialog"][aria-label*="恢复"]',
    '[role="alertdialog"][aria-label*="恢复"]'
  ].join(',');
  const DISMISS_WORDS = [
    '关闭', '关闭提示', '关闭通知', '全部忽略', '忽略全部', '忽略', '跳过', '稍后', '稍后再说', '取消',
    'dismiss', 'close', 'later', 'ignore', 'ignore all', 'dismiss all', 'not now'
  ];
  const RESTORE_WORDS = ['恢复', '继续', 'resume', 'restore', 'recover'];
  const EXCLUDED_BTN_WORDS = [
    '停止', '取消', '附件', '上传', '图片', '文件', '语音', '麦克风', '清除', '清空', '关闭', '更多', '模型', '人设', '切换', '新建', '历史', '设置', '折叠', '展开',
    'stop', 'cancel', 'attach', 'upload', 'image', 'file', 'voice', 'mic', 'clear', 'close', 'more', 'model', 'persona', 'switch', 'new', 'history', 'settings', 'expand', 'collapse'
  ];

  const isVisibleElement = (el) => {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  };

  /* ---------- 1. 人设选择器：缩写「自动（...）」为「自动」 ---------- */
  const shortenPersonaSelect = () => {
    const selects = document.querySelectorAll(SELECT_SELECTOR);
    for (const sel of Array.from(selects)) {
      for (const opt of Array.from(sel.options || [])) {
        const label = (opt.textContent || '').trim();
        if (label.indexOf('自动（') === 0 || label.indexOf('自动(') === 0) {
          if (!opt.title) opt.title = label;
          opt.textContent = '自动';
        }
      }
      const selected = sel.options && sel.options[sel.selectedIndex];
      if (selected && selected.title && !sel.title) {
        sel.title = selected.title;
      }
    }
  };

  /* ---------- 2. 静默隐藏并忽略跨实例会话自动恢复浮层 ---------- */
  const isDismissButton = (btn) => {
    const raw = (
      (btn.getAttribute('aria-label') || '') + ' ' +
      (btn.getAttribute('title') || '') + ' ' +
      (btn.textContent || '')
    ).trim().toLowerCase();
    if (!raw) return false;
    if (RESTORE_WORDS.some((word) => raw.indexOf(word) !== -1)) return false;
    return DISMISS_WORDS.some((word) => raw.indexOf(word) !== -1);
  };

  const suppressAutoResume = () => {
    const panels = document.querySelectorAll(PANEL_SELECTOR);
    for (const panel of Array.from(panels)) {
      try {
        panel.setAttribute('data-study-dsh-suppressed', 'true');
        panel.style.setProperty('display', 'none', 'important');
      } catch (error) {}
      if (panel.dataset.studyDshDismissed === '1') continue;
      const buttons = Array.from(panel.querySelectorAll('button, [role="button"]'));
      const dismissBtn = buttons.find(isDismissButton);
      if (dismissBtn) {
        panel.dataset.studyDshDismissed = '1';
        try { dismissBtn.click(); } catch (error) {}
      }
    }
  };

  const applyAll = () => {
    try { shortenPersonaSelect(); } catch (error) {}
    try { suppressAutoResume(); } catch (error) {}
  };
  w.__studyStudioDshPolishApply = applyAll;

  /* ---------- 3. 查找并聚焦底部真实可见输入框，光标放末尾 ---------- */
  const findComposerElement = () => {
    const nodes = [
      ...document.querySelectorAll('[contenteditable="true"]'),
      ...document.querySelectorAll('textarea'),
      ...document.querySelectorAll('[role="textbox"]')
    ].filter((el) => {
      if (el.disabled || el.readOnly) return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      if (!isVisibleElement(el)) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 80 && rect.height > 16;
    });
    if (nodes.length === 0) return null;
    nodes.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    return nodes[0];
  };

  const focusElementAtEnd = (target) => {
    if (!target) return false;
    try { target.focus({ preventScroll: true }); } catch (error) { try { target.focus(); } catch (error2) {} }
    if (target.isContentEditable) {
      try {
        const range = document.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        const selection = window.getSelection();
        if (selection) {
          selection.removeAllRanges();
          selection.addRange(range);
        }
      } catch (error) {}
    } else if (typeof target.setSelectionRange === 'function') {
      try {
        const len = (target.value || '').length;
        target.setSelectionRange(len, len);
      } catch (error) {}
    }
    return true;
  };

  const focusComposer = () => {
    const target = findComposerElement();
    return focusElementAtEnd(target);
  };
  w.__studyStudioDshFocusComposer = focusComposer;

  /* ---------- 4. 直接提问自动发送引擎 ---------- */
  const isButtonEnabled = (btn) => {
    if (!isVisibleElement(btn)) return false;
    if (btn.disabled) return false;
    if (btn.getAttribute('aria-disabled') === 'true') return false;
    const style = getComputedStyle(btn);
    if (style.pointerEvents === 'none') return false;
    return true;
  };

  const buttonLabelText = (btn) => (
    (btn.getAttribute('aria-label') || '') + ' ' +
    (btn.getAttribute('title') || '') + ' ' +
    (btn.textContent || '')
  ).trim().toLowerCase();

  const isExcludedButton = (btn) => {
    const raw = buttonLabelText(btn);
    if (!raw) return false;
    return EXCLUDED_BTN_WORDS.some((word) => raw.indexOf(word) !== -1);
  };

  const findSendButtonNear = (composer) => {
    if (!composer) return null;
    const explicitSelectors = [
      'button[type="submit"]',
      'button[aria-label*="发送"]',
      'button[aria-label*="Send" i]',
      'button[title*="发送"]',
      'button[title*="Send" i]',
      '[role="button"][aria-label*="发送"]',
      '[role="button"][aria-label*="Send" i]',
      '[role="button"][title*="发送"]',
      '[role="button"][title*="Send" i]'
    ].join(',');

    const composerRect = composer.getBoundingClientRect();
    let container = composer.parentElement;
    for (let depth = 0; depth < 6 && container && container !== document.body; depth += 1) {
      const cRect = container.getBoundingClientRect();
      // 避免扩到整页大容器误点无关按钮
      if (cRect.height > window.innerHeight * 0.55 && depth >= 2) break;

      const explicitCandidates = Array.from(container.querySelectorAll(explicitSelectors))
        .filter((btn) => isButtonEnabled(btn) && !isExcludedButton(btn));
      if (explicitCandidates.length > 0) {
        explicitCandidates.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
        return explicitCandidates[0];
      }

      // 回退：在输入框容器内查找最右侧的紧凑/圆形发送按钮（需含 SVG 或发送文案）
      const allButtons = Array.from(container.querySelectorAll('button, [role="button"]'))
        .filter((btn) => {
          if (!isButtonEnabled(btn) || isExcludedButton(btn)) return false;
          const r = btn.getBoundingClientRect();
          if (r.width < 22 || r.width > 76 || r.height < 22 || r.height > 48) return false;
          // 必须位于输入框附近（垂直方向贴近输入框，且在输入框右半区）
          const nearVertically = r.top <= composerRect.bottom + 72 && r.bottom >= composerRect.top - 24;
          const onRightSide = r.right >= cRect.right - 84;
          const hasIconOrSend = Boolean(btn.querySelector('svg')) || /发送|send/i.test(buttonLabelText(btn));
          return nearVertically && onRightSide && hasIconOrSend;
        });
      if (allButtons.length > 0) {
        allButtons.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          if (Math.abs(rb.right - ra.right) > 4) return rb.right - ra.right;
          return rb.bottom - ra.bottom;
        });
        return allButtons[0];
      }

      container = container.parentElement;
    }

    // 全局最后兜底：仅匹配显式标注发送语义的按钮，且在下半屏
    const globalExplicit = Array.from(document.querySelectorAll(explicitSelectors))
      .filter((btn) => {
        if (!isButtonEnabled(btn) || isExcludedButton(btn)) return false;
        return btn.getBoundingClientRect().top >= window.innerHeight * 0.45;
      });
    if (globalExplicit.length > 0) {
      globalExplicit.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
      return globalExplicit[0];
    }
    return null;
  };

  const dispatchEnterKey = (target) => {
    if (!target) return false;
    focusElementAtEnd(target);
    const eventInit = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
      composed: true
    };
    try {
      target.dispatchEvent(new KeyboardEvent('keydown', eventInit));
      target.dispatchEvent(new KeyboardEvent('keypress', eventInit));
      target.dispatchEvent(new KeyboardEvent('keyup', eventInit));
      return true;
    } catch (error) {
      return false;
    }
  };

  const submitPrompt = (autoSend) => {
    const target = findComposerElement();
    if (!target) return Promise.resolve({ submitted: false, method: 'none' });
    focusElementAtEnd(target);
    if (autoSend !== true) {
      return Promise.resolve({ submitted: false, method: 'none' });
    }
    return new Promise((resolve) => {
      w.setTimeout(() => {
        try {
          const liveTarget = findComposerElement() || target;
          const sendBtn = findSendButtonNear(liveTarget);
          if (sendBtn && isButtonEnabled(sendBtn)) {
            sendBtn.click();
            resolve({ submitted: true, method: 'button' });
            return;
          }
          if (dispatchEnterKey(liveTarget)) {
            resolve({ submitted: true, method: 'enter' });
            return;
          }
          resolve({ submitted: false, method: 'none' });
        } catch (error) {
          resolve({ submitted: false, method: 'none' });
        }
      }, 80);
    });
  };
  w.__studyStudioDshSubmitPrompt = submitPrompt;

  if (w.__studyStudioDshPolishVersion === PATCH_VERSION) {
    applyAll();
    return;
  }
  w.__studyStudioDshPatched = true;
  w.__studyStudioDshPolishVersion = PATCH_VERSION;
  w.__studyStudioDshUserInteracted = false;

  /* ---------- 5. 轻量自动聚焦：用户一操作就让位 ---------- */
  const markInteracted = () => { w.__studyStudioDshUserInteracted = true; };
  try {
    w.addEventListener('pointerdown', markInteracted, { once: true, capture: true, passive: true });
    w.addEventListener('keydown', markInteracted, { once: true, capture: true });
    w.addEventListener('touchstart', markInteracted, { once: true, capture: true, passive: true });
  } catch (error) {}

  const focusWithRetry = (attemptsLeft) => {
    if (w.__studyStudioDshUserInteracted) return;
    let ok = false;
    try { ok = focusComposer(); } catch (error) {}
    if (!ok && attemptsLeft > 0) {
      w.setTimeout(() => focusWithRetry(attemptsLeft - 1), 350);
    }
  };

  const armAutoFocus = () => {
    focusWithRetry(7);
    [350, 900, 1600, 2600, 4000].forEach((delay) => {
      w.setTimeout(() => { try { suppressAutoResume(); } catch (error) {} }, delay);
    });
  };

  /* ---------- 6. DOM 变化时只做清理，不重复聚焦，避免和用户抢焦点 ---------- */
  if (!w.__studyStudioDshObserver) {
    let scheduled = false;
    const scheduleApply = () => {
      if (scheduled) return;
      scheduled = true;
      const raf = w.requestAnimationFrame || ((cb) => w.setTimeout(cb, 16));
      raf(() => {
        scheduled = false;
        applyAll();
      });
    };
    try {
      const observer = new MutationObserver(scheduleApply);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-label', 'class']
      });
      w.__studyStudioDshObserver = observer;
    } catch (error) {}
  }

  applyAll();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', armAutoFocus, { once: true });
  } else {
    armAutoFocus();
  }
})();`;
