/**
 * ============================================================================
 * [PART P09b · AI Programmable Workspace Action Protocol]
 * File: src/lib/aiWorkspaceActions.ts
 * ----------------------------------------------------------------------------
 * 职责：让接入的 AI 不仅能回答问题与排期，还能安全、结构化、可预览地「编程定制」
 *       整个 Study Studio 工作台：
 *   - 修改空间名称 / 目标 / 主题 / 笔记宽度 / 侧栏名称与顺序 / 快捷键 / 插件开关；
 *   - 新增常驻网页工具或自由笔记清单板；
 *   - 写入结构化 AI 长期记忆（画像 / 薄弱点 / 偏好）；
 *   - 生成带标题、标签与 Markdown 内容的起始 Notion 块级笔记页；
 *   - 生成并安装零编译沙箱 HTML 侧栏小工具（写进 data/plugins/<id>/ 立即热加载）。
 * 安全约束：
 *   - 严格白名单校验每个动作字段、URL 协议（仅 http/https）、插件 ID 规范与体积上限；
 *   - 绝不自动静默执行：所有方案必须经由前端预览卡片由用户点击「一键应用」确认。
 * ============================================================================
 */

import type {
  AiMemoryCategory,
  AppLanguage,
  CustomTabIconId,
  PluginIconId,
  StudioConfig,
  ThemeMode,
} from '../types/studio';
import { normalizeShortcutCombo, VALID_SHORTCUT_ACTION_IDS, type ShortcutActionId } from './shortcuts';

export interface WorkspaceUpdateConfigAction {
  type: 'update_config';
  workspaceName?: string;
  goalTitle?: string;
  dailyMinutes?: number;
  targetDate?: string;
  theme?: ThemeMode;
  noteDefaultWidth?: 'standard' | 'wide' | 'full';
  sidebarLabels?: Record<string, string>;
  sidebarOrder?: string[];
  shortcuts?: Record<string, string>;
  enabledPlugins?: Record<string, boolean>;
}

export interface WorkspaceAddCustomTabAction {
  type: 'add_custom_tab';
  kind: 'board' | 'web';
  title: string;
  icon?: CustomTabIconId;
  url?: string;
  description?: string;
}

export interface WorkspaceAddMemoryAction {
  type: 'add_memory';
  category: AiMemoryCategory;
  content: string;
  tags?: string[];
  pinned?: boolean;
}

export interface WorkspaceCreateNotePageAction {
  type: 'create_note_page';
  title: string;
  icon?: string;
  tags?: string[];
  markdown: string;
}

export interface WorkspaceInstallHtmlPluginAction {
  type: 'install_html_plugin';
  id: string;
  name: string;
  sidebarTitle?: string;
  description?: string;
  icon?: PluginIconId;
  html: string;
}

export type WorkspaceAction =
  | WorkspaceUpdateConfigAction
  | WorkspaceAddCustomTabAction
  | WorkspaceAddMemoryAction
  | WorkspaceCreateNotePageAction
  | WorkspaceInstallHtmlPluginAction;

export interface WorkspaceActionPlan {
  summary?: string;
  actions: WorkspaceAction[];
}

const MAX_ACTIONS = 14;
const MAX_HTML_BYTES = 120_000;

const VALID_CUSTOM_ICONS = new Set<CustomTabIconId>([
  'bookmark',
  'languages',
  'code',
  'notebook',
  'globe',
  'sparkles',
  'checklist',
  'layers',
]);

const VALID_PLUGIN_ICONS = new Set<PluginIconId>([
  'bookmark',
  'languages',
  'code',
  'notebook',
  'globe',
  'sparkles',
  'checklist',
  'layers',
  'bot',
  'puzzle',
  'terminal',
  'clock',
  'video',
  'file-text',
]);

const VALID_MEMORY_CATEGORIES = new Set<AiMemoryCategory>([
  'profile',
  'preference',
  'weakness',
  'goal',
  'knowledge',
]);

const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizePluginSlug(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return '';
  }
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!SAFE_SLUG_RE.test(slug)) return '';
  return slug;
}

function sanitizeAction(raw: unknown): WorkspaceAction | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;

  switch (raw.type) {
    case 'update_config': {
      const act: WorkspaceUpdateConfigAction = { type: 'update_config' };
      let hasAny = false;
      if (typeof raw.workspaceName === 'string' && raw.workspaceName.trim()) {
        act.workspaceName = raw.workspaceName.trim().slice(0, 40);
        hasAny = true;
      }
      if (typeof raw.goalTitle === 'string' && raw.goalTitle.trim()) {
        act.goalTitle = raw.goalTitle.trim().slice(0, 32);
        hasAny = true;
      }
      if (typeof raw.dailyMinutes === 'number' && Number.isFinite(raw.dailyMinutes)) {
        act.dailyMinutes = Math.max(30, Math.min(720, Math.round(raw.dailyMinutes)));
        hasAny = true;
      }
      if (typeof raw.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.targetDate.trim())) {
        act.targetDate = raw.targetDate.trim();
        hasAny = true;
      }
      if (raw.theme === 'auto' || raw.theme === 'paper' || raw.theme === 'ink') {
        act.theme = raw.theme;
        hasAny = true;
      }
      if (
        raw.noteDefaultWidth === 'standard' ||
        raw.noteDefaultWidth === 'wide' ||
        raw.noteDefaultWidth === 'full'
      ) {
        act.noteDefaultWidth = raw.noteDefaultWidth;
        hasAny = true;
      }
      if (isObj(raw.sidebarLabels)) {
        const labels: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw.sidebarLabels)) {
          const key = k.trim().slice(0, 64);
          if (!key || typeof v !== 'string') continue;
          labels[key] = v.trim().slice(0, 20);
        }
        if (Object.keys(labels).length > 0) {
          act.sidebarLabels = labels;
          hasAny = true;
        }
      }
      if (Array.isArray(raw.sidebarOrder)) {
        const order = raw.sidebarOrder
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 64))
          .slice(0, 32);
        if (order.length > 0) {
          act.sidebarOrder = order;
          hasAny = true;
        }
      }
      if (isObj(raw.shortcuts)) {
        const shortcuts: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw.shortcuts)) {
          if (!VALID_SHORTCUT_ACTION_IDS.has(k as ShortcutActionId)) continue;
          if (typeof v !== 'string') continue;
          if (!v.trim()) {
            shortcuts[k] = '';
          } else {
            const norm = normalizeShortcutCombo(v);
            if (norm) shortcuts[k] = norm;
          }
        }
        if (Object.keys(shortcuts).length > 0) {
          act.shortcuts = shortcuts;
          hasAny = true;
        }
      }
      if (isObj(raw.enabledPlugins)) {
        const enabledPlugins: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(raw.enabledPlugins)) {
          const key = k.trim().slice(0, 64);
          if (key && typeof v === 'boolean') enabledPlugins[key] = v;
        }
        if (Object.keys(enabledPlugins).length > 0) {
          act.enabledPlugins = enabledPlugins;
          hasAny = true;
        }
      }
      return hasAny ? act : null;
    }

    case 'add_custom_tab': {
      const kind = raw.kind === 'web' ? 'web' : raw.kind === 'board' ? 'board' : null;
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 24) : '';
      if (!kind || !title) return null;
      if (kind === 'web' && !isSafeHttpUrl(raw.url)) return null;
      const icon =
        typeof raw.icon === 'string' && VALID_CUSTOM_ICONS.has(raw.icon as CustomTabIconId)
          ? (raw.icon as CustomTabIconId)
          : kind === 'web'
            ? 'globe'
            : 'notebook';
      return {
        type: 'add_custom_tab',
        kind,
        title,
        icon,
        url: kind === 'web' ? (raw.url as string).trim() : undefined,
        description:
          typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim().slice(0, 80)
            : undefined,
      };
    }

    case 'add_memory': {
      const content = typeof raw.content === 'string' ? raw.content.trim().slice(0, 240) : '';
      if (!content) return null;
      const category =
        typeof raw.category === 'string' &&
        VALID_MEMORY_CATEGORIES.has(raw.category as AiMemoryCategory)
          ? (raw.category as AiMemoryCategory)
          : 'profile';
      const tags = Array.isArray(raw.tags)
        ? raw.tags
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 24))
            .slice(0, 6)
        : undefined;
      return {
        type: 'add_memory',
        category,
        content,
        tags,
        pinned: Boolean(raw.pinned),
      };
    }

    case 'create_note_page': {
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 60) : '';
      const markdown = typeof raw.markdown === 'string' ? raw.markdown.trim().slice(0, 16_000) : '';
      if (!title) return null;
      const tags = Array.isArray(raw.tags)
        ? raw.tags
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 24))
            .slice(0, 8)
        : undefined;
      return {
        type: 'create_note_page',
        title,
        icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim().slice(0, 8) : '📝',
        tags,
        markdown: markdown || `# ${title}`,
      };
    }

    case 'install_html_plugin': {
      const id = sanitizePluginSlug(raw.id);
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 36) : '';
      const html = typeof raw.html === 'string' ? raw.html.trim() : '';
      if (!id || !name || !html || html.length > MAX_HTML_BYTES) return null;
      const icon =
        typeof raw.icon === 'string' && VALID_PLUGIN_ICONS.has(raw.icon as PluginIconId)
          ? (raw.icon as PluginIconId)
          : 'puzzle';
      return {
        type: 'install_html_plugin',
        id,
        name,
        sidebarTitle:
          typeof raw.sidebarTitle === 'string' && raw.sidebarTitle.trim()
            ? raw.sidebarTitle.trim().slice(0, 16)
            : name.slice(0, 16),
        description:
          typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim().slice(0, 120)
            : undefined,
        icon,
        html,
      };
    }

    default:
      return null;
  }
}

/**
 * 从 AI 回复中安全提取 ```study-studio-actions``` JSON 方案并做字段白名单净化。
 */
export function extractWorkspaceActionPlan(replyText: string): WorkspaceActionPlan | null {
  if (typeof replyText !== 'string' || !replyText.trim()) return null;

  const candidates: string[] = [];
  const taggedRe = /```study-studio-actions\s*\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = taggedRe.exec(replyText)) !== null) {
    candidates.push(m[1].trim());
  }

  if (candidates.length === 0) {
    const jsonRe = /```json\s*\n([\s\S]*?)```/gi;
    while ((m = jsonRe.exec(replyText)) !== null) {
      if (m[1].includes('"actions"')) {
        candidates.push(m[1].trim());
      }
    }
  }

  for (const rawBlock of candidates) {
    try {
      const parsed: unknown = JSON.parse(rawBlock);
      if (!isObj(parsed) || !Array.isArray(parsed.actions)) continue;
      const cleanActions: WorkspaceAction[] = [];
      for (const item of parsed.actions) {
        const sanitized = sanitizeAction(item);
        if (sanitized) cleanActions.push(sanitized);
        if (cleanActions.length >= MAX_ACTIONS) break;
      }
      if (cleanActions.length > 0) {
        return {
          summary:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim().slice(0, 120)
              : undefined,
          actions: cleanActions,
        };
      }
    } catch {
      // ignore invalid JSON block and try next
    }
  }

  return null;
}

const CUSTOMIZATION_RE =
  /(定制|改装|改造|重命名|改名|改叫|侧边栏|侧栏|工作台|小工具|做个工具|做个插件|写个插件|写个小工具|加一个网页|加个网页|常驻网页|添加栏目|快捷键|改成|切换主题|建一页笔记|建几个笔记|初始化工作台|customize|rename sidebar|sidebar label|build a widget|create a plugin|html widget|shortcut|custom tab|configure workspace)/i;

export function isWorkspaceCustomizationQuestion(text: string): boolean {
  if (!text || text.trim().length < 3) return false;
  return CUSTOMIZATION_RE.test(text);
}

export function buildAiWorkspaceCustomizationSystemPrompt(
  lang: AppLanguage,
  config?: Pick<StudioConfig, 'workspaceName' | 'goalTitle' | 'sidebarLabels' | 'theme'>,
): string {
  const currentSummary = config
    ? `workspaceName=${config.workspaceName}, goalTitle=${config.goalTitle}, theme=${config.theme}, sidebarLabels=${JSON.stringify(config.sidebarLabels ?? {})}`
    : '';

  if (lang === 'en') {
    return [
      '[Study Studio Programmable Workspace Protocol]',
      'When the user asks to customize Study Studio (rename sidebar tabs, reorder sidebar, set workspace name/goal/theme/shortcuts, add web tools or boards, save AI memories, create starter note pages, or build a custom HTML sidebar widget), briefly explain your plan and output ONE fenced JSON block tagged ```study-studio-actions```:',
      '```study-studio-actions',
      '{',
      '  "summary": "Short 1-sentence summary",',
      '  "actions": [',
      '    { "type": "update_config", "workspaceName": "...", "goalTitle": "...", "dailyMinutes": 180, "theme": "paper|ink|auto", "noteDefaultWidth": "full|wide|standard", "sidebarLabels": { "plan": "...", "notes": "...", "video": "...", "study": "...", "mistakes": "..." }, "shortcuts": { "capture_region": "Ctrl+Shift+S" }, "enabledPlugins": { "ai-memory": true } },',
      '    { "type": "add_custom_tab", "kind": "web|board", "title": "...", "icon": "globe|notebook|languages|code|sparkles|checklist|layers|bookmark", "url": "https://...", "description": "..." },',
      '    { "type": "add_memory", "category": "profile|preference|weakness|goal|knowledge", "content": "...", "tags": ["..."], "pinned": true },',
      '    { "type": "create_note_page", "title": "...", "icon": "📘", "tags": ["..."], "markdown": "# Heading\\n- bullet" },',
      '    { "type": "install_html_plugin", "id": "kebab-case-slug", "name": "...", "sidebarTitle": "...", "description": "...", "icon": "puzzle|clock|sparkles|code|notebook", "html": "<!doctype html>..." }',
      '  ]',
      '}',
      '```',
      'Rules: Only include actions needed for the request. HTML widgets should be clean, self-contained, offline-friendly single HTML files using CSS variables var(--surface-base), var(--surface-solid), var(--ink-primary), var(--ink-secondary), var(--border-subtle), var(--accent-primary).',
      currentSummary ? `Current workspace state: ${currentSummary}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    '【Study Studio 工作台可编程定制协议】',
    '当用户希望定制 Study Studio（如：重命名侧边栏、调整工作台名称/目标/主题/笔记宽度/快捷键、添加常驻网页工具或清单板、写入学习画像记忆、创建起始笔记模板、或编写一个零编译 HTML 侧栏小工具）时，先用 1–2 句简明说明，然后输出**唯一一个**标记为 ```study-studio-actions``` 的合法 JSON 代码块，用户即可点击「一键应用」：',
    '```study-studio-actions',
    '{',
    '  "summary": "一句话总结本次定制方案",',
    '  "actions": [',
    '    { "type": "update_config", "workspaceName": "...", "goalTitle": "...", "dailyMinutes": 180, "theme": "paper|ink|auto", "noteDefaultWidth": "full|wide|standard", "sidebarLabels": { "plan": "...", "notes": "...", "video": "...", "study": "...", "mistakes": "..." }, "shortcuts": { "capture_region": "Ctrl+Shift+S" }, "enabledPlugins": { "ai-memory": true } },',
    '    { "type": "add_custom_tab", "kind": "web|board", "title": "...", "icon": "globe|notebook|languages|code|sparkles|checklist|layers|bookmark", "url": "https://...", "description": "..." },',
    '    { "type": "add_memory", "category": "profile|preference|weakness|goal|knowledge", "content": "...", "tags": ["..."], "pinned": true },',
    '    { "type": "create_note_page", "title": "...", "icon": "📘", "tags": ["..."], "markdown": "# 标题\\n- 要点" },',
    '    { "type": "install_html_plugin", "id": "kebab-case-id", "name": "...", "sidebarTitle": "...", "description": "...", "icon": "puzzle|clock|sparkles|code|notebook", "html": "<!doctype html>..." }',
    '  ]',
    '}',
    '```',
    '规范：只包含本次需要的 action；核心侧栏 key 固定为 plan / notes / video / study / mistakes；HTML 小工具请写成离线可用的单文件 HTML，配色优先使用宿主 CSS 变量 var(--surface-base)、var(--surface-solid)、var(--ink-primary)、var(--ink-secondary)、var(--border-subtle)、var(--accent-primary) 以自动适配纸墨双主题。',
    currentSummary ? `当前工作台状态：${currentSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function summarizeWorkspaceAction(action: WorkspaceAction, lang: AppLanguage): string {
  const isEn = lang === 'en';
  switch (action.type) {
    case 'update_config': {
      const parts: string[] = [];
      if (action.workspaceName) {
        parts.push(isEn ? `Workspace → ${action.workspaceName}` : `空间名 → ${action.workspaceName}`);
      }
      if (action.goalTitle) {
        parts.push(isEn ? `Goal → ${action.goalTitle}` : `目标 → ${action.goalTitle}`);
      }
      if (action.sidebarLabels) {
        const count = Object.keys(action.sidebarLabels).length;
        parts.push(isEn ? `Rename ${count} sidebar tab(s)` : `重命名 ${count} 个侧栏项`);
      }
      if (action.shortcuts) {
        const count = Object.keys(action.shortcuts).length;
        parts.push(isEn ? `Update ${count} shortcut(s)` : `调整 ${count} 项快捷键`);
      }
      if (action.theme) {
        parts.push(isEn ? `Theme → ${action.theme}` : `主题 → ${action.theme}`);
      }
      if (action.noteDefaultWidth) {
        parts.push(isEn ? `Note width → ${action.noteDefaultWidth}` : `笔记宽度 → ${action.noteDefaultWidth}`);
      }
      if (action.enabledPlugins) {
        const count = Object.keys(action.enabledPlugins).length;
        parts.push(isEn ? `Toggle ${count} plugin(s)` : `切换 ${count} 个插件开关`);
      }
      return parts.join(' · ') || (isEn ? 'Update workspace settings' : '更新工作台配置');
    }
    case 'add_custom_tab':
      return action.kind === 'web'
        ? isEn
          ? `Pin web tool: ${action.title}`
          : `添加常驻网页：${action.title}`
        : isEn
          ? `Add note board: ${action.title}`
          : `添加清单板：${action.title}`;
    case 'add_memory':
      return isEn
        ? `Save AI memory: ${action.content.slice(0, 38)}`
        : `写入 AI 记忆：${action.content.slice(0, 28)}`;
    case 'create_note_page':
      return isEn
        ? `Create note page: ${action.title}`
        : `创建笔记页：${action.title}`;
    case 'install_html_plugin':
      return isEn
        ? `Install sidebar widget: ${action.name}`
        : `安装侧栏小工具：${action.name}`;
  }
}
