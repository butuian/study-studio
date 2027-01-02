/**
 * ============================================================================
 * [PART P20 · Disk User Plugin Loader]  electron/services/pluginLoader.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 扫描 data/plugins/<id>/manifest.json，做严格字段校验并返回 UserPluginRecord[]；
 *   2. 为 html-widget 插件生成本地 mediaServer 只读入口 entryUrl（防路径穿越）；
 *   3. 脚手架生成用户插件（manifest.json + 适配 Study Studio 主题变量的 index.html）；
 *   4. 安全删除用户插件目录；监听插件目录变化（350ms 防抖）触发前端热重载。
 * 约束：所有写操作都被限制在 PLUGINS_DIR 的直接子目录内，绝不触碰外部路径。
 * ============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  PluginCategory,
  PluginIconId,
  PluginSlotId,
  StudyPluginManifest,
  UserPluginRecord,
} from '../../src/types/studio';
import { ensureDataDirs, PLUGINS_DIR } from '../store';

const VALID_SLOTS = new Set<PluginSlotId>([
  'sidebar',
  'player-toolbar',
  'reader-toolbar',
  'task-action',
  'importer',
  'ai-drawer',
  'workshop-card',
]);

const VALID_CATEGORIES = new Set<PluginCategory>([
  'core-extension',
  'learning-tool',
  'ai-bridge',
  'importer',
  'user',
]);

const VALID_ICONS = new Set<PluginIconId>([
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

const VALID_ENTRY_TYPES = new Set<StudyPluginManifest['entryType']>([
  'builtin',
  'board',
  'web',
  'html-widget',
]);

const SAFE_PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export interface ScaffoldUserPluginInput {
  id: string;
  name: string;
  description: string;
  entryType: 'html-widget' | 'web' | 'board';
  webUrl?: string;
}

export interface InstallAiHtmlPluginInput {
  id: string;
  name: string;
  sidebarTitle?: string;
  description?: string;
  icon?: PluginIconId;
  html: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isDirectChild(rootDir: string, targetPath: string): boolean {
  const rootResolved = path.resolve(rootDir);
  const targetResolved = path.resolve(targetPath);
  if (targetResolved.toLowerCase() === rootResolved.toLowerCase()) return false;
  return path.dirname(targetResolved).toLowerCase() === rootResolved.toLowerCase();
}

/** target 是否位于 parentDir 内部（不含 parentDir 本身），同时防护 ../ 与绝对路径 */
function isInsideDirectory(parentDir: string, targetPath: string): boolean {
  const parentResolved = path.resolve(parentDir);
  const targetResolved = path.resolve(targetPath);
  const rel = path.relative(parentResolved, targetResolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return !rel.split(path.sep).includes('..');
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function fallbackManifest(dirName: string, raw: Record<string, unknown>): StudyPluginManifest {
  const rawCategory = typeof raw.category === 'string' ? raw.category : '';
  const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : dirName,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : dirName,
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.0.0',
    description: typeof raw.description === 'string' ? raw.description : '',
    author: typeof raw.author === 'string' ? raw.author : undefined,
    builtin: false,
    defaultEnabled: typeof raw.defaultEnabled === 'boolean' ? raw.defaultEnabled : true,
    category: VALID_CATEGORIES.has(rawCategory as PluginCategory)
      ? (rawCategory as PluginCategory)
      : 'user',
    slots: rawSlots.filter((s): s is PluginSlotId => typeof s === 'string' && VALID_SLOTS.has(s as PluginSlotId)),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : undefined,
  };
}

function invalidRecord(
  dirPath: string,
  dirName: string,
  raw: Record<string, unknown>,
  error: string,
  loadedAt: string,
): UserPluginRecord {
  return {
    manifest: fallbackManifest(dirName, raw),
    dirPath,
    valid: false,
    error,
    loadedAt,
  };
}

/**
 * 读取并校验单个插件目录。任何校验失败都会返回 valid:false 的记录（不会抛出）。
 */
function scanPluginDirectory(dirPath: string, dirName: string, mediaOrigin: string): UserPluginRecord {
  const loadedAt = new Date().toISOString();
  let raw: Record<string, unknown> = {};

  try {
    const manifestPath = path.join(dirPath, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      return invalidRecord(dirPath, dirName, raw, '缺少 manifest.json', loadedAt);
    }
    const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!isPlainObject(parsed)) {
      return invalidRecord(dirPath, dirName, raw, 'manifest.json 顶层必须是 JSON 对象', loadedAt);
    }
    raw = parsed;
  } catch (error) {
    return invalidRecord(
      dirPath,
      dirName,
      raw,
      `manifest.json 读取或解析失败：${error instanceof Error ? error.message : String(error)}`,
      loadedAt,
    );
  }

  const errors: string[] = [];

  // ---- 必填字段：id ----
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!rawId) errors.push('缺少必填字段 id');
  else if (!SAFE_PLUGIN_ID_RE.test(rawId)) errors.push('id 只能包含字母、数字、点、下划线与短横线（≤64 字符）');

  // ---- 必填字段：name ----
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!rawName) errors.push('缺少必填字段 name');

  // ---- 必填字段：version ----
  const rawVersion = typeof raw.version === 'string' ? raw.version.trim() : '';
  if (!rawVersion) errors.push('缺少必填字段 version');

  // ---- 必填字段：description ----
  if (typeof raw.description !== 'string') errors.push('缺少必填字段 description（字符串）');
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';

  // ---- 必填字段：category ----
  const rawCategory = typeof raw.category === 'string' ? raw.category.trim() : '';
  if (!rawCategory) errors.push('缺少必填字段 category');
  else if (!VALID_CATEGORIES.has(rawCategory as PluginCategory)) {
    errors.push(`category 不合法：${rawCategory}`);
  }

  // ---- 必填字段：slots ----
  if (!Array.isArray(raw.slots)) {
    errors.push('缺少必填字段 slots（数组）');
  } else {
    for (const slot of raw.slots) {
      if (typeof slot !== 'string' || !VALID_SLOTS.has(slot as PluginSlotId)) {
        errors.push(`slots 中存在不合法的插槽：${String(slot)}`);
      }
    }
  }
  const slots = Array.isArray(raw.slots)
    ? [...new Set(raw.slots.filter((s): s is PluginSlotId => typeof s === 'string' && VALID_SLOTS.has(s as PluginSlotId)))]
    : [];

  // ---- 可选字段 ----
  let entryType: StudyPluginManifest['entryType'];
  if (raw.entryType !== undefined) {
    if (typeof raw.entryType !== 'string' || !VALID_ENTRY_TYPES.has(raw.entryType as StudyPluginManifest['entryType'])) {
      errors.push(`entryType 不合法：${String(raw.entryType)}`);
    } else {
      entryType = raw.entryType as StudyPluginManifest['entryType'];
    }
  }

  const webUrl = typeof raw.webUrl === 'string' ? raw.webUrl.trim() : '';
  const htmlFile = typeof raw.htmlFile === 'string' ? raw.htmlFile.trim() : '';
  if (!entryType) {
    entryType = htmlFile ? 'html-widget' : webUrl ? 'web' : 'board';
  }

  let icon: PluginIconId | undefined;
  if (typeof raw.icon === 'string' && VALID_ICONS.has(raw.icon as PluginIconId)) {
    icon = raw.icon as PluginIconId;
  }

  const manifest: StudyPluginManifest = {
    id: rawId || dirName,
    name: rawName || dirName,
    version: rawVersion || '0.0.0',
    description,
    author: typeof raw.author === 'string' && raw.author.trim() ? raw.author.trim() : undefined,
    // 磁盘用户插件永远不可能是内置插件
    builtin: false,
    defaultEnabled: typeof raw.defaultEnabled === 'boolean' ? raw.defaultEnabled : true,
    category: VALID_CATEGORIES.has(rawCategory as PluginCategory)
      ? (rawCategory as PluginCategory)
      : 'user',
    slots,
    icon,
    sidebarTitle:
      typeof raw.sidebarTitle === 'string' && raw.sidebarTitle.trim()
        ? raw.sidebarTitle.trim().slice(0, 40)
        : undefined,
    keepAlive: typeof raw.keepAlive === 'boolean' ? raw.keepAlive : undefined,
    entryType,
    webUrl: webUrl || undefined,
    htmlFile: htmlFile || undefined,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim()).slice(0, 16)
      : undefined,
  };

  let entryUrl: string | undefined;
  const origin = typeof mediaOrigin === 'string' ? mediaOrigin.replace(/\/+$/, '') : '';

  if (entryType === 'html-widget') {
    if (!htmlFile) {
      errors.push('html-widget 插件必须提供 htmlFile');
    } else if (path.isAbsolute(htmlFile)) {
      errors.push('htmlFile 必须位于插件目录内（禁止路径穿越）');
    } else {
      const htmlPath = path.resolve(dirPath, htmlFile);
      if (!isInsideDirectory(dirPath, htmlPath)) {
        errors.push('htmlFile 必须位于插件目录内（禁止路径穿越）');
      } else {
        let stat: fs.Stats | null = null;
        try {
          stat = fs.lstatSync(htmlPath);
        } catch {
          stat = null;
        }
        if (!stat || stat.isSymbolicLink() || !stat.isFile()) {
          errors.push(`htmlFile 指向的入口文件不存在：${htmlFile}`);
        } else if (origin) {
          entryUrl = `${origin}/media?path=${encodeURIComponent(htmlPath)}`;
        }
      }
    }
  } else if (entryType === 'web') {
    if (!webUrl || !isHttpUrl(webUrl)) {
      errors.push('web 插件必须提供合法的 http(s) webUrl');
    } else {
      entryUrl = webUrl;
    }
  }

  if (errors.length > 0) {
    return {
      manifest,
      dirPath,
      entryUrl,
      valid: false,
      error: errors.join('；'),
      loadedAt,
    };
  }

  return {
    manifest,
    dirPath,
    entryUrl,
    valid: true,
    loadedAt,
  };
}

/**
 * 扫描 PLUGINS_DIR 下的全部用户插件目录（损坏/无效的也会返回，便于工作台展示原因）。
 */
export function scanUserPlugins(mediaOrigin = ''): UserPluginRecord[] {
  try {
    ensureDataDirs();
  } catch {
    // ignore
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(PLUGINS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  const records: UserPluginRecord[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const dirPath = path.join(PLUGINS_DIR, entry.name);
    try {
      records.push(scanPluginDirectory(dirPath, entry.name, mediaOrigin));
    } catch (error) {
      records.push(
        invalidRecord(
          dirPath,
          entry.name,
          {},
          `扫描插件失败：${error instanceof Error ? error.message : String(error)}`,
          new Date().toISOString(),
        ),
      );
    }
  }
  records.sort((a, b) => {
    const byName = a.manifest.name.localeCompare(b.manifest.name, 'zh-Hans-CN');
    return byName !== 0 ? byName : a.dirPath.localeCompare(b.dirPath);
  });
  return records;
}

export function sanitizePluginId(input: string): string {
  const safe = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+/, '')
    .replace(/[-._]+$/, '')
    .slice(0, 48);
  if (!safe || safe === '.' || safe === '..' || !SAFE_PLUGIN_ID_RE.test(safe)) {
    throw new Error('插件 ID 无效：仅支持字母、数字、短横线、下划线与点（≤48 字符）');
  }
  return safe;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 生成适配 Study Studio 主题变量（同时带独立明暗回退）的精致默认 HTML 组件模板 */
function buildDefaultWidgetHtml(name: string, description: string): string {
  const safeName = escapeHtml(name);
  const safeDescription = escapeHtml(description);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName}</title>
  <style>
    :root {
      color-scheme: light dark;
      --ss-bg: var(--surface-solid, #f5f7fb);
      --ss-card: var(--surface-raised, #ffffff);
      --ss-ink: var(--ink-primary, #111827);
      --ss-muted: var(--ink-muted, #6b7280);
      --ss-accent: var(--accent-primary, #3b6fd8);
      --ss-accent-soft: color-mix(in srgb, var(--ss-accent) 14%, transparent);
      --ss-border: var(--border-subtle, rgba(15, 23, 42, 0.1));
      --ss-radius: var(--radius-card, 18px);
      --ss-shadow: 0 18px 48px -24px rgba(15, 23, 42, 0.28);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --ss-bg: var(--surface-solid, #0c0f16);
        --ss-card: var(--surface-raised, #151a24);
        --ss-ink: var(--ink-primary, #eef2ff);
        --ss-muted: var(--ink-muted, #98a2b3);
        --ss-border: var(--border-subtle, rgba(148, 163, 184, 0.18));
        --ss-shadow: 0 18px 48px -24px rgba(0, 0, 0, 0.65);
      }
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; }
    body {
      min-height: 100vh;
      padding: 28px;
      font-family: "Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      color: var(--ss-ink);
      background:
        radial-gradient(1100px 520px at 12% -10%, var(--ss-accent-soft), transparent 62%),
        var(--ss-bg);
      -webkit-font-smoothing: antialiased;
    }
    .shell { max-width: 860px; margin: 0 auto; display: grid; gap: 18px; }
    .hero {
      position: relative;
      overflow: hidden;
      padding: 28px 28px 26px;
      border: 1px solid var(--ss-border);
      border-radius: calc(var(--ss-radius) + 4px);
      background: var(--ss-card);
      box-shadow: var(--ss-shadow);
    }
    .hero::after {
      content: "";
      position: absolute;
      inset: auto -60px -90px auto;
      width: 240px;
      height: 240px;
      border-radius: 999px;
      background: var(--ss-accent-soft);
      filter: blur(8px);
      pointer-events: none;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 650;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--ss-accent);
      background: var(--ss-accent-soft);
    }
    h1 { margin: 14px 0 8px; font-size: clamp(22px, 3vw, 30px); line-height: 1.2; letter-spacing: -0.02em; }
    .lede { margin: 0; max-width: 62ch; font-size: 14px; line-height: 1.7; color: var(--ss-muted); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; }
    .tile {
      padding: 18px;
      border: 1px solid var(--ss-border);
      border-radius: var(--ss-radius);
      background: var(--ss-card);
      transition: transform 180ms ease, border-color 180ms ease;
    }
    .tile:hover { transform: translateY(-2px); border-color: var(--ss-accent); }
    .tile .label { font-size: 12px; color: var(--ss-muted); }
    .tile .value { margin-top: 8px; font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .panel {
      padding: 20px;
      border: 1px solid var(--ss-border);
      border-radius: var(--ss-radius);
      background: var(--ss-card);
    }
    .panel h2 { margin: 0 0 12px; font-size: 15px; letter-spacing: -0.01em; }
    .checklist { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .checklist label {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--ss-border);
      border-radius: 12px;
      font-size: 13px;
      cursor: pointer;
      transition: border-color 160ms ease, background 160ms ease;
    }
    .checklist label:hover { border-color: var(--ss-accent); background: var(--ss-accent-soft); }
    .checklist input { width: 16px; height: 16px; accent-color: var(--ss-accent); }
    .checklist input:checked + span { color: var(--ss-muted); text-decoration: line-through; }
    .footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--ss-muted); }
    .btn {
      appearance: none;
      border: 1px solid var(--ss-border);
      background: var(--ss-card);
      color: var(--ss-ink);
      border-radius: 999px;
      padding: 8px 14px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 160ms ease, color 160ms ease, transform 160ms ease;
    }
    .btn:hover { border-color: var(--ss-accent); color: var(--ss-accent); }
    .btn:active { transform: scale(0.97); }
    code { font-family: "JetBrains Mono", "Cascadia Code", Consolas, monospace; font-size: 11.5px; }
  </style>
</head>
<body>
  <main class="shell">
    <header class="hero">
      <span class="badge">Study Studio · User Plugin</span>
      <h1>${safeName}</h1>
      <p class="lede">${safeDescription}</p>
    </header>

    <section class="grid" aria-label="学习概览">
      <article class="tile">
        <div class="label">今日已完成</div>
        <div class="value" id="done-count">0</div>
      </article>
      <article class="tile">
        <div class="label">今日待办</div>
        <div class="value" id="todo-count">3</div>
      </article>
      <article class="tile">
        <div class="label">本周专注</div>
        <div class="value" id="focus-min">25<small style="font-size:13px;font-weight:500;color:var(--ss-muted)"> min</small></div>
      </article>
    </section>

    <section class="panel" aria-label="今日清单">
      <h2>今日清单</h2>
      <ul class="checklist" id="checklist">
        <li><label><input type="checkbox" data-key="step-1" /><span>回顾昨天学过的核心概念</span></label></li>
        <li><label><input type="checkbox" data-key="step-2" /><span>完成今天的主课 / 精读任务</span></label></li>
        <li><label><input type="checkbox" data-key="step-3" /><span>整理一条复盘笔记或错题</span></label></li>
      </ul>
    </section>

    <footer class="footer">
      <span>这是自动生成的默认模板，可直接编辑 <code>index.html</code>；保存后 Study Studio 会自动热重载。</span>
      <button class="btn" type="button" id="reset-btn">重置今日清单</button>
    </footer>
  </main>

  <script>
    (function () {
      var storageKey = 'study-studio-user-plugin:${escapeHtml(safeName)}';
      var boxes = Array.prototype.slice.call(document.querySelectorAll('#checklist input[type="checkbox"]'));
      var doneEl = document.getElementById('done-count');
      var todoEl = document.getElementById('todo-count');
      var resetBtn = document.getElementById('reset-btn');

      function readState() {
        try { return JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (e) { return {}; }
      }
      function writeState(state) {
        try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (e) { /* ignore */ }
      }
      function render() {
        var done = boxes.filter(function (box) { return box.checked; }).length;
        if (doneEl) doneEl.textContent = String(done);
        if (todoEl) todoEl.textContent = String(boxes.length - done);
      }
      var state = readState();
      boxes.forEach(function (box) {
        box.checked = Boolean(state[box.getAttribute('data-key')]);
        box.addEventListener('change', function () {
          state[box.getAttribute('data-key')] = box.checked;
          writeState(state);
          render();
        });
      });
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          state = {};
          writeState(state);
          boxes.forEach(function (box) { box.checked = false; });
          render();
        });
      }
      render();
    })();
  </script>
</body>
</html>
`;
}

/**
 * 在 PLUGINS_DIR/<safeId>/ 生成一个用户插件；html-widget 会同时生成默认 index.html。
 */
export function scaffoldUserPlugin(
  input: ScaffoldUserPluginInput,
  mediaOrigin: string,
): UserPluginRecord {
  if (!input || typeof input !== 'object') throw new Error('插件信息无效');
  ensureDataDirs();

  const safeId = sanitizePluginId(input.id);
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
  if (!name) throw new Error('插件名称不能为空');

  const entryType = input.entryType;
  if (entryType !== 'html-widget' && entryType !== 'web' && entryType !== 'board') {
    throw new Error('插件类型仅支持 html-widget / web / board');
  }

  const rawDescription = typeof input.description === 'string' ? input.description.trim() : '';
  const description = (rawDescription || `${name} · 由用户创建的自定义学习插件`).slice(0, 240);

  let webUrl: string | undefined;
  if (entryType === 'web') {
    webUrl = typeof input.webUrl === 'string' ? input.webUrl.trim() : '';
    if (!webUrl || !isHttpUrl(webUrl)) {
      throw new Error('网页插件需要填写合法的 http(s) 链接');
    }
  }

  const root = path.resolve(PLUGINS_DIR);
  const targetDir = path.join(root, safeId);
  if (!isDirectChild(root, targetDir)) {
    throw new Error('插件目录无效');
  }
  if (fs.existsSync(targetDir)) {
    throw new Error(`插件 "${safeId}" 已存在，请更换 ID 或先删除旧插件`);
  }

  const manifest: StudyPluginManifest = {
    id: safeId,
    name,
    version: '1.0.0',
    description,
    author: 'Study Studio User',
    builtin: false,
    defaultEnabled: true,
    category: 'user',
    slots: ['sidebar'],
    icon: entryType === 'web' ? 'globe' : entryType === 'board' ? 'notebook' : 'puzzle',
    sidebarTitle: name.slice(0, 24),
    keepAlive: false,
    entryType,
    webUrl: entryType === 'web' ? webUrl : undefined,
    htmlFile: entryType === 'html-widget' ? 'index.html' : undefined,
    tags: ['user'],
  };

  fs.mkdirSync(targetDir, { recursive: false });
  try {
    fs.writeFileSync(
      path.join(targetDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    if (entryType === 'html-widget') {
      fs.writeFileSync(
        path.join(targetDir, 'index.html'),
        buildDefaultWidgetHtml(name, description),
        'utf8',
      );
    }
  } catch (error) {
    try {
      fs.rmSync(targetDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    throw error;
  }

  return scanPluginDirectory(targetDir, safeId, mediaOrigin);
}

/**
 * 由 AI 可编程工作台安全安装/更新一个零编译 HTML 侧栏小工具到 PLUGINS_DIR/<safeId>/。
 * 强制校验插件 ID 合法、目录为 PLUGINS_DIR 直接子目录且体积 <= 120KB。
 */
export function installAiHtmlPlugin(
  input: InstallAiHtmlPluginInput,
  mediaOrigin: string,
): UserPluginRecord {
  if (!input || typeof input !== 'object') throw new Error('插件信息无效');
  ensureDataDirs();

  const safeId = sanitizePluginId(input.id);
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 48) : '';
  if (!name) throw new Error('插件名称不能为空');

  const rawHtml = typeof input.html === 'string' ? input.html.trim() : '';
  if (!rawHtml || rawHtml.length > 120_000) {
    throw new Error('HTML 内容为空或超过 120KB 安全限制');
  }

  const root = path.resolve(PLUGINS_DIR);
  const targetDir = path.join(root, safeId);
  if (!isDirectChild(root, targetDir)) {
    throw new Error('插件目录无效');
  }

  const icon: PluginIconId =
    input.icon && VALID_ICONS.has(input.icon) ? input.icon : 'puzzle';
  const sidebarTitle = (input.sidebarTitle || name).trim().slice(0, 20) || name.slice(0, 20);
  const description =
    (input.description || `${name} · 由 AI 为你定制的侧栏学习小工具`).trim().slice(0, 200);

  const manifest: StudyPluginManifest = {
    id: safeId,
    name,
    version: '1.0.0',
    description,
    author: 'Study Studio AI',
    builtin: false,
    defaultEnabled: true,
    category: 'user',
    slots: ['sidebar'],
    icon,
    sidebarTitle,
    keepAlive: true,
    entryType: 'html-widget',
    htmlFile: 'index.html',
    tags: ['ai-widget', 'user'],
  };

  const themeBridge = rawHtml.includes('study-studio:theme')
    ? ''
    : `<script>(function(){window.addEventListener('message',function(e){if(e.data&&e.data.type==='study-studio:theme'&&e.data.vars){Object.entries(e.data.vars).forEach(function(kv){document.documentElement.style.setProperty(kv[0],String(kv[1]));});}});})();</script>`;
  const finalHtml = rawHtml.includes('</body>')
    ? rawHtml.replace('</body>', `${themeBridge}</body>`)
    : `${rawHtml}\n${themeBridge}`;

  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(
    path.join(targetDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(path.join(targetDir, 'index.html'), finalHtml, 'utf8');

  return scanPluginDirectory(targetDir, safeId, mediaOrigin);
}

/**
 * 安全删除 PLUGINS_DIR 内的一个用户插件目录；支持按目录名或 manifest.id 匹配。
 * 仅允许删除 PLUGINS_DIR 的直接子目录，拒绝路径分隔符 / .. / 符号链接。
 */
export function deleteUserPlugin(pluginId: string): boolean {
  const rawId = String(pluginId ?? '').trim();
  if (
    !rawId ||
    rawId === '.' ||
    rawId === '..' ||
    rawId.includes('/') ||
    rawId.includes('\\') ||
    rawId.includes('..') ||
    rawId.includes('\0')
  ) {
    throw new Error('插件 ID 无效');
  }
  ensureDataDirs();
  const root = path.resolve(PLUGINS_DIR);

  const candidates: string[] = [];
  const direct = path.resolve(root, rawId);
  if (isDirectChild(root, direct)) candidates.push(direct);

  // 目录名与 manifest.id 不一致时，允许按 manifest.id 定位
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const dir = path.join(root, entry.name);
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
        if (isPlainObject(parsed) && typeof parsed.id === 'string' && parsed.id.trim() === rawId) {
          candidates.push(dir);
        }
      } catch {
        // ignore unreadable manifests
      }
    }
  } catch {
    // ignore
  }

  let removed = false;
  for (const candidate of [...new Set(candidates)]) {
    const resolved = path.resolve(candidate);
    if (!isDirectChild(root, resolved)) continue;
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(resolved);
    } catch {
      continue;
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
    fs.rmSync(resolved, { recursive: true, force: true });
    removed = true;
  }
  return removed;
}

/**
 * 监听 PLUGINS_DIR（递归）变化，350ms 防抖后重新扫描并回调最新插件列表。
 * 返回取消监听函数。
 */
export function watchUserPlugins(
  onChange: (plugins: UserPluginRecord[]) => void,
  mediaOrigin = '',
): () => void {
  try {
    ensureDataDirs();
  } catch {
    // ignore
  }

  let timer: NodeJS.Timeout | null = null;
  let watcher: fs.FSWatcher | null = null;
  let closed = false;

  const emit = () => {
    if (closed) return;
    try {
      onChange(scanUserPlugins(mediaOrigin));
    } catch {
      // 不让监听回调异常冒泡到主进程
    }
  };

  const schedule = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      emit();
    }, 350);
  };

  try {
    watcher = fs.watch(PLUGINS_DIR, { recursive: true, persistent: false }, () => schedule());
  } catch {
    try {
      watcher = fs.watch(PLUGINS_DIR, { persistent: false }, () => schedule());
    } catch {
      watcher = null;
    }
  }
  if (watcher) {
    watcher.on('error', () => {
      // 目录被外部移除等场景下保持静默
    });
  }

  return () => {
    closed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
      watcher = null;
    }
  };
}
