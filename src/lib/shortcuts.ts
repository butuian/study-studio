/**
 * ============================================================================
 * [PART P10c · Customizable Global Shortcuts Engine]       src/lib/shortcuts.ts
 * ----------------------------------------------------------------------------
 * 职责：统一管理 Study Studio 全局快捷键的默认映射、规范化、录制转换、匹配与冲突检测。
 * 规则：
 *   - 规范格式：Ctrl+Alt+Shift+<Key>（macOS Meta 键统一视作 Ctrl）；
 *   - 仅允许带修饰键（Ctrl / Alt）或功能键（F1–F12），绝不劫持日常文字输入；
 *   - 用户配置中某项设为 `'disabled'` 表示明确关闭该快捷键，空串表示恢复默认。
 * ============================================================================
 */

export type ShortcutActionId =
  | 'capture_region'
  | 'toggle_quick_note'
  | 'command_palette'
  | 'toggle_ai_drawer'
  | 'open_settings'
  | 'toggle_sidebar'
  | 'nav_plan'
  | 'nav_notes'
  | 'nav_video'
  | 'nav_study'
  | 'nav_mistakes';

export type ShortcutCategory = 'capture' | 'workspace' | 'navigation';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  defaultCombo: string;
  category: ShortcutCategory;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
}

export const SHORTCUT_DISABLED = 'disabled';

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'capture_region',
    defaultCombo: 'Ctrl+Shift+S',
    category: 'capture',
    labelZh: '框选截屏',
    labelEn: 'Region Snip',
    descZh: '随时框选视频、PDF 或任意画面，发给 AI、贴进笔记或存入复盘库',
    descEn: 'Snip video, PDF, or screen region to send to AI, Notes, or Review Deck',
  },
  {
    id: 'toggle_quick_note',
    defaultCombo: 'Alt+N',
    category: 'capture',
    labelZh: '呼出记笔记浮窗',
    labelEn: 'Toggle Quick Notes',
    descZh: '在放映室或任意界面侧滑记要点、插当前视频秒数书签或建回忆卡',
    descEn: 'Slide out the compact notes dock with timestamp bookmarks from any view',
  },
  {
    id: 'command_palette',
    defaultCombo: 'Ctrl+K',
    category: 'workspace',
    labelZh: '全局命令面板',
    labelEn: 'Command Palette',
    descZh: '快速搜索全部任务、笔记页、PDF、复盘卡与操作指令',
    descEn: 'Search tasks, notes, PDFs, review cards, and actions instantly',
  },
  {
    id: 'toggle_ai_drawer',
    defaultCombo: 'Ctrl+J',
    category: 'workspace',
    labelZh: '开关 AI 伴学抽屉',
    labelEn: 'Toggle AI Drawer',
    descZh: '展开或收起右侧 AI 对话与软件答疑抽屉',
    descEn: 'Open or close the right-hand AI companion drawer',
  },
  {
    id: 'toggle_sidebar',
    defaultCombo: 'Ctrl+\\',
    category: 'workspace',
    labelZh: '折叠 / 展开主侧边栏',
    labelEn: 'Toggle Main Sidebar',
    descZh: '在宽屏专注模式与完整侧栏之间一键切换',
    descEn: 'Collapse or expand the left workspace rail',
  },
  {
    id: 'open_settings',
    defaultCombo: 'Ctrl+,',
    category: 'workspace',
    labelZh: '打开偏好设置',
    labelEn: 'Open Settings',
    descZh: '随时打开悬浮设置面板调整外观、笔记、AI 与快捷键',
    descEn: 'Open the floating preferences panel',
  },
  {
    id: 'nav_plan',
    defaultCombo: 'Ctrl+1',
    category: 'navigation',
    labelZh: '切换到「计划」',
    labelEn: 'Go to Plan',
    descZh: '直达今日执行、计划总览与月历视图',
    descEn: 'Jump to the Plan workspace',
  },
  {
    id: 'nav_notes',
    defaultCombo: 'Ctrl+2',
    category: 'navigation',
    labelZh: '切换到「笔记」',
    labelEn: 'Go to Notes',
    descZh: '直达全宽 Notion 块级笔记与双链知识库',
    descEn: 'Jump to the connected block Notes workspace',
  },
  {
    id: 'nav_video',
    defaultCombo: 'Ctrl+3',
    category: 'navigation',
    labelZh: '切换到「放映室」',
    labelEn: 'Go to Cinema',
    descZh: '直达本地与 B 站统一看课放映室',
    descEn: 'Jump to the Local & Bilibili Cinema',
  },
  {
    id: 'nav_study',
    defaultCombo: 'Ctrl+4',
    category: 'navigation',
    labelZh: '切换到「资料与文档」',
    labelEn: 'Go to Materials',
    descZh: '直达 PDF 讲义与多文档阅读器',
    descEn: 'Jump to PDFs and study materials',
  },
  {
    id: 'nav_mistakes',
    defaultCombo: 'Ctrl+5',
    category: 'navigation',
    labelZh: '切换到「复盘库」',
    labelEn: 'Go to Review Deck',
    descZh: '直达 FSRS 间隔重复闪卡与错题本',
    descEn: 'Jump to the FSRS Review Deck',
  },
];

export const VALID_SHORTCUT_ACTION_IDS = new Set<ShortcutActionId>(
  SHORTCUT_DEFINITIONS.map((d) => d.id),
);

const MODIFIER_ONLY_KEYS = new Set([
  'control',
  'ctrl',
  'meta',
  'cmd',
  'command',
  'alt',
  'option',
  'shift',
  'os',
  'process',
  'dead',
  'unidentified',
]);

function normalizeKeyToken(rawKey: string, code?: string): string {
  const k = rawKey.trim();
  if (!k) return '';
  const lower = k.toLowerCase();
  if (MODIFIER_ONLY_KEYS.has(lower)) return '';

  // 优先按 code 解析字母/数字键，避免 Alt / Shift 产生奇怪的符号字符
  if (code) {
    const keyMatch = /^Key([A-Z])$/.exec(code);
    if (keyMatch) return keyMatch[1];
    const digitMatch = /^Digit([0-9])$/.exec(code);
    if (digitMatch) return digitMatch[1];
    if (code === 'Comma') return ',';
    if (code === 'Period') return '.';
    if (code === 'Slash') return '/';
    if (code === 'Backslash') return '\\';
    if (code === 'BracketLeft') return '[';
    if (code === 'BracketRight') return ']';
    if (code === 'Minus') return '-';
    if (code === 'Equal') return '=';
    if (code === 'Backquote') return '`';
    if (code === 'Space') return 'Space';
  }

  if (/^[a-z]$/i.test(k)) return k.toUpperCase();
  if (/^[0-9]$/.test(k)) return k;
  if (/^f([1-9]|1[0-2])$/i.test(k)) return k.toUpperCase();
  if (k === ' ' || lower === 'spacebar' || lower === 'space') return 'Space';
  if (lower === 'comma') return ',';
  if (lower === 'period') return '.';
  if (lower === 'backslash') return '\\';
  if (lower === 'slash') return '/';
  if (lower === 'escape' || lower === 'esc') return 'Escape';
  if (lower === 'enter' || lower === 'return') return 'Enter';
  if (lower === 'tab') return 'Tab';
  if (lower === 'backspace') return 'Backspace';
  if (lower === 'delete') return 'Delete';
  if (lower === 'arrowup' || lower === 'up') return 'ArrowUp';
  if (lower === 'arrowdown' || lower === 'down') return 'ArrowDown';
  if (lower === 'arrowleft' || lower === 'left') return 'ArrowLeft';
  if (lower === 'arrowright' || lower === 'right') return 'ArrowRight';
  if (k.length === 1 && /[,./\\[\]\-=`';]/.test(k)) return k;
  return '';
}

function isFunctionKey(token: string): boolean {
  return /^F([1-9]|1[0-2])$/.test(token);
}

/**
 * 规范化任意快捷键字符串；非法或纯修饰键返回空串，明确关闭返回 `'disabled'`。
 */
export function normalizeShortcutCombo(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase() === SHORTCUT_DISABLED) return SHORTCUT_DISABLED;

  // 允许单独的 '+' 以外的组合，按 '+' 拆分（处理 Ctrl++ 情况较少，本场景不支持裸 + 键）
  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta' || low === 'mod') {
      hasCtrl = true;
    } else if (low === 'alt' || low === 'option') {
      hasAlt = true;
    } else if (low === 'shift') {
      hasShift = true;
    } else {
      const normalized = normalizeKeyToken(part);
      if (!normalized) return '';
      if (mainKey) return ''; // 不允许多个主键
      mainKey = normalized;
    }
  }

  if (!mainKey) return '';
  // 全局快捷键必须包含 Ctrl 或 Alt，或者是 F1-F12，防止误截获正常打字
  if (!hasCtrl && !hasAlt && !isFunctionKey(mainKey)) return '';

  const out: string[] = [];
  if (hasCtrl) out.push('Ctrl');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  out.push(mainKey);
  return out.join('+');
}

export interface ShortcutKeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * 把实时按键事件转换为规范快捷键组合；纯修饰键或无修饰普通字符返回空串。
 */
export function keyboardEventToCombo(e: ShortcutKeyEventLike): string {
  const mainKey = normalizeKeyToken(e.key, e.code);
  if (!mainKey) return '';
  const hasCtrl = Boolean(e.ctrlKey || e.metaKey);
  const hasAlt = Boolean(e.altKey);
  const hasShift = Boolean(e.shiftKey);
  if (!hasCtrl && !hasAlt && !isFunctionKey(mainKey)) return '';

  const out: string[] = [];
  if (hasCtrl) out.push('Ctrl');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  out.push(mainKey);
  return out.join('+');
}

/**
 * 合并用户覆盖配置与默认快捷键表。
 */
export function resolveShortcutMap(
  overrides?: Record<string, string>,
): Record<ShortcutActionId, string> {
  const resolved = {} as Record<ShortcutActionId, string>;
  for (const def of SHORTCUT_DEFINITIONS) {
    const raw = overrides?.[def.id];
    const norm = raw !== undefined ? normalizeShortcutCombo(raw) : '';
    resolved[def.id] = norm || def.defaultCombo;
  }
  return resolved;
}

/**
 * 判断一次按键事件是否精确命中某条快捷键组合。
 */
export function matchesShortcut(e: ShortcutKeyEventLike, combo: string): boolean {
  if (!combo || combo === SHORTCUT_DISABLED) return false;
  const canonical = normalizeShortcutCombo(combo);
  if (!canonical || canonical === SHORTCUT_DISABLED) return false;
  const actual = keyboardEventToCombo(e);
  return Boolean(actual) && actual === canonical;
}

/**
 * 检出当前快捷键映射中存在重复绑定的冲突项。
 */
export function findShortcutConflicts(
  map: Record<ShortcutActionId, string>,
): Array<{ combo: string; actions: ShortcutActionId[] }> {
  const buckets = new Map<string, ShortcutActionId[]>();
  for (const def of SHORTCUT_DEFINITIONS) {
    const combo = map[def.id];
    if (!combo || combo === SHORTCUT_DISABLED) continue;
    const list = buckets.get(combo) ?? [];
    list.push(def.id);
    buckets.set(combo, list);
  }
  const conflicts: Array<{ combo: string; actions: ShortcutActionId[] }> = [];
  for (const [combo, actions] of buckets.entries()) {
    if (actions.length > 1) {
      conflicts.push({ combo, actions });
    }
  }
  return conflicts;
}

/**
 * 格式化给界面展示的快捷键标签文本。
 */
export function formatShortcutBadge(combo: string, isEn = false): string {
  if (!combo || combo === SHORTCUT_DISABLED) {
    return isEn ? 'Disabled' : '已禁用';
  }
  return combo;
}
