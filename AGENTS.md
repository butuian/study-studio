# AGENTS.md — Study Studio v2.0 AI 编码助手扩展指南

> 面向 **DeepSeek Harness (DSH) / Claude Code / Codex / Cursor / Aider / WorkBuddy** 等一切会在这个仓库里干活的 AI 编码助手。  
> 动手前请先读 [README.md](./README.md) 与 [ARCHITECTURE.md](./ARCHITECTURE.md)。本文件只讲**怎么扩展、边界在哪、交付前怎么验**。

Study Studio 是面向 B 站与本地网课的防分心桌面学习工作台，也是可插拔的模块化学习基座：四个核心栏目（计划 / 放映室 / 资料与文档 / 复盘库）+「工作台工坊」插件系统 + 默认关闭的可选 DSH 联动引擎。

**第一条决策规则**：用户想要的是一个新的学习小工具 / 面板时，**先走零编译用户插件**（`data/plugins/<id>/`），不要改源码。只有确实需要新原生能力（文件系统、新 IPC、新导入来源、新核心视图）时才动 `src/` 与 `electron/`。

---

## 1. 一分钟命令与校验

```bash
npm install
npm run typecheck   # 同时检查 Renderer (tsconfig.json) 与 Electron (tsconfig.electron.json)
npm test            # Node 原生 node:test 核心逻辑单元测试
npm run build       # Vite 构建 dist/ + esbuild 构建 dist-electron/{main,preload}.cjs
npm start           # 启动生产构建桌面端
npm run dev         # 开发模式：主进程 esbuild + Vite HMR + Electron
npm run dist:win    # electron-builder 构建 Windows 安装包 / 便携包到 release/
npm run icon        # 由 assets/icon.svg 重生成 512px PNG 与 Windows 原生 .ico
```

- **只写 `data/plugins/<id>/` 时无需任何构建命令**——保存即热加载。
- 仅改 `src/` 里的前端代码：`npm run typecheck && npm run build:renderer`。
- 改了 `electron/` 或内核契约：`npm run typecheck && npm run build`。
- 改了排期、顺延、B 站解析、导入器等核心逻辑：再跑 `npm test`。

---

## 2. 零编译快速造小工具（首选）

### 2.1 两步交付

直接在项目的数据目录里新建一个**目录 + 两个 UTF-8 文件**（目录名 = 插件 `id`）：

```
data/plugins/my-study-tool/
├── manifest.json   ← 插件清单（告诉宿主它叫什么、挂在哪、入口是什么）
└── index.html      ← 单文件工具（内联 CSS / JS，离线可用）
```

- Study Studio 递归监听 `data/plugins/`，**350ms 防抖**后自动重扫并热重载；不需要 `npm install`、打包、重启或手动注册。
- 如果想先看宿主生成的默认模板：打开「工作台工坊 → 扩展与插件 → 新建空白 HTML 插件」，再改 `data/plugins/<id>/index.html` 即可。
- 用户在「工作台工坊 → 扩展与插件」里可以看到它、一键启用 / 禁用、打开目录、删除。

### 2.2 `manifest.json` 标准模板

```json
{
  "id": "my-study-tool",
  "name": "我的学习小工具",
  "version": "1.0.0",
  "description": "一句话说明这个小工具帮我解决什么学习问题。",
  "author": "你",
  "defaultEnabled": true,
  "category": "user",
  "icon": "puzzle",
  "slots": ["sidebar", "workshop-card"],
  "sidebarTitle": "学习小工具",
  "keepAlive": false,
  "entryType": "html-widget",
  "htmlFile": "index.html",
  "tags": ["自建"]
}
```

字段约束（主进程 `electron/services/pluginLoader.ts` 严格校验）：

- 必填：`id`、`name`、`version`、`description`（字符串）、`category`、`slots`（数组）。
- `id`：`/^[a-z0-9][a-z0-9._-]{0,63}$/i`；约定小写 kebab-case 且与目录名一致；同名内置插件优先，用户插件会被忽略。
- `category`：用户插件用 `user`；其余可用 `core-extension` / `learning-tool` / `ai-bridge` / `importer`。
- `slots`：只能从 `sidebar`、`player-toolbar`、`reader-toolbar`、`task-action`、`importer`、`ai-drawer`、`workshop-card` 中选；建议保留 `sidebar` 与 `workshop-card`。
- `entryType`：用 `html-widget`；此时 `htmlFile` 必填，且必须是插件目录内真实存在的普通文件（如 `index.html`，禁止绝对路径与 `..`）。`web` 类型需要合法的 `http(s)` `webUrl`。不要用 `builtin` / `board`（由宿主直接挂载，不独立渲染）。
- `icon`：`bookmark` / `languages` / `code` / `notebook` / `globe` / `sparkles` / `checklist` / `layers` / `bot` / `puzzle` / `terminal` / `clock` / `video` / `file-text`。
- 可选：`author`、`defaultEnabled`（缺省 `true`）、`sidebarTitle`（≤40 字符）、`keepAlive`、`tags`（≤16 个）。
- JSON 必须合法（不要尾逗号、不要注释）；缺字段 / 入口文件不存在时，插件会以 `valid:false` 出现在工坊里并显示具体错误，改好后保存即自动恢复。

### 2.3 `index.html` 标准模板（主题同步 + 上下文感知，可直接运行）

把下面的文件保存为 `data/plugins/my-study-tool/index.html`。它已经监听 `study-studio:theme` / `study-studio:context`，发送 `study-studio:ready` 握手，并用沙箱允许的 `localStorage` 保存计数。

```html
<!doctype html>
<html lang="zh-CN" data-theme="ink">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>我的学习小工具</title>
  <style>
    :root {
      --ss-bg: var(--surface-base, #050507);
      --ss-card: var(--surface-solid, #141519);
      --ss-ink: var(--ink-primary, #F7F7F9);
      --ss-muted: var(--ink-muted, #7C7F88);
      --ss-accent: var(--accent-primary, #6B9BF5);
      --ss-soft: var(--accent-soft, rgba(107, 155, 245, 0.14));
      --ss-border: var(--border-subtle, rgba(255, 255, 255, 0.08));
      --ss-radius: var(--radius-card, 18px);
      --ss-font: var(--font-sans, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', sans-serif);
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; }
    body {
      padding: 16px;
      background: var(--ss-bg);
      color: var(--ss-ink);
      font-family: var(--ss-font);
      overflow-x: hidden;
    }
    .card {
      display: grid;
      gap: 12px;
      padding: 16px;
      background: var(--ss-card);
      border: 1px solid var(--ss-border);
      border-radius: var(--ss-radius);
    }
    h1 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
    .muted { margin: 0; color: var(--ss-muted); font-size: 12.5px; line-height: 1.6; overflow-wrap: anywhere; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .count { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; }
    button {
      padding: 8px 14px;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--ss-accent);
      background: var(--ss-soft);
      border: 1px solid var(--ss-border);
      border-radius: 999px;
      cursor: pointer;
    }
    button:active { transform: scale(0.97); }
  </style>
</head>
<body>
  <main class="card">
    <h1>我的学习小工具</h1>
    <p class="muted" id="context-line">等待 Study Studio 推送学习上下文…</p>
    <div class="row">
      <span class="count" id="count">0</span>
      <button type="button" id="inc">完成一次，+1</button>
      <button type="button" id="reset">重置</button>
    </div>
  </main>

  <script>
    (function () {
      'use strict';
      // 键名加插件 id 前缀，避免与其他插件冲突
      var STORAGE_KEY = 'my-study-tool:state';
      var latestContext = null;
      var count = 0;

      function applyTheme(message) {
        var vars = (message && message.variables) || {};
        Object.keys(vars).forEach(function (name) {
          if (name.indexOf('--') === 0) document.documentElement.style.setProperty(name, vars[name]);
        });
        document.documentElement.dataset.theme = (message && message.theme) || 'ink';
      }

      function renderContext() {
        var el = document.getElementById('context-line');
        if (!el) return;
        var ctx = latestContext;
        if (!ctx) { el.textContent = '等待 Study Studio 推送学习上下文…'; return; }
        var parts = [];
        if (ctx.activeTask && ctx.activeTask.title) parts.push('任务：' + ctx.activeTask.title);
        if (ctx.activeLesson && ctx.activeLesson.title) {
          parts.push('课程：' + ctx.activeLesson.title + ' @ ' + Math.floor(ctx.activeLesson.currentSec || 0) + 's');
        }
        if (ctx.activePdf && ctx.activePdf.title) parts.push('PDF：' + ctx.activePdf.title + ' 第 ' + ctx.activePdf.page + ' 页');
        el.textContent = parts.length ? parts.join(' · ') : ('当前栏目：' + (ctx.activeNav || '未知'));
      }

      function renderCount() {
        document.getElementById('count').textContent = String(count);
      }

      function saveCount() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ count: count })); } catch (e) { /* 忽略 */ }
      }

      try {
        var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        count = Number(saved && saved.count) || 0;
      } catch (e) { count = 0; }

      document.getElementById('inc').addEventListener('click', function () {
        count += 1; renderCount(); saveCount();
      });
      document.getElementById('reset').addEventListener('click', function () {
        count = 0; renderCount(); saveCount();
      });

      window.addEventListener('message', function (event) {
        var data = event.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'study-studio:theme') applyTheme(data);
        if (data.type === 'study-studio:context') {
          latestContext = data.activeContext || null;
          renderContext();
        }
      });

      renderCount();
      renderContext();
      // 握手：告诉宿主页面已就绪，宿主会补发主题变量与上下文
      window.parent.postMessage({ type: 'study-studio:ready' }, '*');
    })();
  </script>
</body>
</html>
```

### 2.4 写用户工具时必须遵守

1. **单文件、零构建、离线可用**：CSS / JS / SVG 内联进 `index.html`；不引用 CDN、npm 包、打包器或本地服务器。入口经 `/media?path=...` 返回，不要依赖相对路径的外链资源。
2. **沙箱 iframe**：宿主以 `sandbox="allow-scripts allow-forms allow-same-origin"` 渲染，没有 Node / Electron / `require` / 文件系统权限；需要原生能力只能升级为源码方案（第 3 节）并先向用户说明。
3. **主题适配**：所有颜色使用 `--surface-*` / `--ink-*` / `--accent-*` / `--border-*` 等注入变量或基于它们的 `color-mix()`，并写兜底值；不要硬编码纯黑 / 纯白底色。完整变量表见 `ARCHITECTURE.md` 第 6.4 节或 `src/plugins/dsh-bridge/dshPromptBuilder.ts` 的 `STUDY_PLUGIN_THEME_VARIABLES`。
4. **消息协议不可改名**：`study-studio:theme`、`study-studio:context`、`study-studio:ready`；`activeContext` 除 `activeNav`、`updatedAt` 外都可能缺省，必须防御。
5. **窄容器布局**：宽度自适应 320px–760px、高度撑满、不要横向滚动条；长文本 `overflow-wrap: anywhere`。
6. **持久化**：`localStorage` 键名加插件 id 前缀；本地媒体服务每次启动端口随机，不要把 `localStorage` 当作跨重启唯一存储。需要真正长期保存数据时，改为源码级持久化。
7. **不碰边界外的东西**：只写 `data/plugins/<id>/` 内的文件；不修改源码、不读写其他用户数据。核心功能要完整可用，带示例数据 / 空状态 / 即时反馈，而不是只给骨架。

### 2.5 交付前自检（用户插件）

- [ ] `manifest.json` 是合法 JSON，必填字段齐全，`id` 与目录名一致，`entryType=html-widget`、`htmlFile=index.html`。
- [ ] 保存后「工作台工坊 → 扩展与插件」里显示启用、无「校验失败」提示；侧栏出现入口且能打开。
- [ ] 内联资源，无外部网络请求；控制台无报错。
- [ ] 已监听 `study-studio:theme` 与 `study-studio:context`，并发送过 `study-studio:ready`；切换深 / 浅主题后文字与背景仍清晰可读。
- [ ] 没有改动 `data/plugins/<id>/` 之外的任何文件。最后用 2–3 句话汇报：插件名、怎么用、文件写在哪，不要粘贴整份 HTML。

---

## 3. 源码级扩展：导入器与内置插件

### 3.1 新增任务导入器（向 `src/importers/` 注册）

1. 在 `src/importers/tasks/` 新建描述符，实现 `TaskImporterDescriptor`（见 `src/types/plugin.ts`）：`id / name / description / badge / inputKind / canHandle / resolve`；`resolve(input)` 返回标准化 `TaskImportDraft`（`sourceId / sourceLabel / courseTitle / items[] / totalMinutes`，条目字段 `title / estimatedMin / type / subtitle? / webUrl? / videoIds? / unitId? / bookId?`）。
2. 在 `src/importers/index.ts` 导出并注册；**匹配顺序重要**：专用识别器放前面，兜底的 `textPlanTaskImporter` 保持最后，否则 B 站等链接会被文本导入器抢先匹配。
3. 落盘与界面是解耦的：只要返回标准草稿，`scheduler.buildScheduleFromTaskDraft()` 就能排期；若需要新的输入 Tab / 预览交互，再到 `src/components/UnifiedImportModal.tsx` 增加 Tab 与草稿状态（`IMPORT_TABS`、`drafts`、`setDraftForTab`）。
4. 需要抓外部网页时，把网络 / 解析逻辑放到 `electron/` 侧并通过新 IPC 暴露（见第 4 节），不要在渲染进程直接访问 Node API。

```ts
// src/importers/tasks/mySourceImporter.ts
import type { TaskImportDraft, TaskImporterDescriptor } from '../../types/plugin';

export const mySourceTaskImporter: TaskImporterDescriptor = {
  id: 'my-source',
  name: '我的课程来源',
  description: '识别 example.com 课程链接并拆成标准任务草稿',
  badge: '自定义',
  inputKind: 'url',
  placeholder: '粘贴课程链接',
  canHandle: (input) => /^https?:\/\/(?:www\.)?example\.com\//i.test(input.trim()),
  resolve: async (input): Promise<TaskImportDraft> => {
    const items = [
      {
        title: '第 1 讲 · 示例课程',
        subtitle: '来源：example.com',
        estimatedMin: 45,
        type: 'lecture' as const,
        webUrl: input.trim(),
      },
    ];
    return {
      sourceId: 'my-source',
      sourceLabel: '我的课程来源',
      courseTitle: '示例课程',
      items,
      totalMinutes: items.reduce((sum, item) => sum + item.estimatedMin, 0),
    };
  },
};
```

```ts
// src/importers/index.ts —— 只示意注册顺序
import { importerRegistry } from '../core/importerRegistry';
import { bilibiliTaskImporter } from './tasks/bilibiliImporter';
import { localCourseTaskImporter } from './tasks/localCourseImporter';
import { textPlanTaskImporter } from './tasks/textPlanImporter';
import { mySourceTaskImporter } from './tasks/mySourceImporter';
import { defaultFileImporters } from './files/defaultFileImporters';

export * from './tasks/mySourceImporter';

export function registerBuiltinImporters(): void {
  importerRegistry.registerTaskImporter(bilibiliTaskImporter);
  importerRegistry.registerTaskImporter(localCourseTaskImporter);
  importerRegistry.registerTaskImporter(mySourceTaskImporter); // 专用识别器在兜底之前
  importerRegistry.registerTaskImporter(textPlanTaskImporter); // 兜底，保持最后
  for (const descriptor of defaultFileImporters) importerRegistry.registerFileImporter(descriptor);
}
```

### 3.2 新增文件导入器

1. 在 `src/importers/files/defaultFileImporters.ts` 写一个 `FileImporterDescriptor`（`id / name / kind / extensions / acceptDirectory? / description`）并追加进 `defaultFileImporters`。
2. **顺序有含义**：`videoCourseFileImporter` 必须保持第一且是第一个声明 `acceptDirectory: true` 的导入器（无扩展名路径会被归为目录类型）；同扩展名按注册顺序先匹配者生效。`registerBuiltinImporters()` 自动完成注册。
3. 若引入新的 `FileImportKind`：同步扩展 `src/types/plugin.ts` 的 `FileImportKind` 联合类型，并在 `electron/services/fileImporter.ts` 的 `importFilesIntoStudio()` 里补上真正的落盘分支（注意该文件还有自己的 `VIDEO_IMPORT_EXTS` / `PLAN_IMPORT_EXTS` / `IMAGE_IMPORT_EXTS` 集合与 `pickAndImportFiles` 的文件过滤器需要同步）。
4. 若新类型要出现在统一导入弹窗的「导入资料文件」Tab，更新 `UnifiedImportModal.tsx` 的 `FilePickKind` / 文件选择过滤器，以及 `electron/ipc/registerHandlers.ts` 中 `study:pickAndImportFiles` 的 `filterMap`。

### 3.3 新增源码级内置插件（向 `src/plugins/` 注册）

1. 在 `src/plugins/builtinPlugins.ts` 的 `BUILTIN_PLUGIN_MANIFESTS` 追加清单：`id` 稳定、`builtin: true`、`version: '2.0.0'`、`defaultEnabled`（默认是否开启）、`category`、`slots`、`icon`、`sidebarTitle`、`entryType: 'builtin'`、`tags`。
2. 视图两种挂法（任选其一，与现有实现保持一致）：
   - **清单 + 宿主按 id 挂载**（当前 5 个官方插件的做法）：`registerBuiltinPlugins()` 已注册清单，在 `App.tsx` / 对应核心视图里按 `manifest.id` 渲染组件；组件放 `src/components/` 或 `src/plugins/<id>/`。
   - **代码级渲染函数**：构造 `StudyPluginDefinition`，调用 `pluginRegistry.registerBuiltin({ manifest, renderSidebar, renderPlayerToolbarAction, renderWorkshopPanel })`（类型见 `src/types/plugin.ts` 的 `StudyPluginDefinition`；渲染函数签名 `({ ctx }: { ctx: StudyPluginContext }) => ReactNode`）。
3. 让默认开关生效：在 `electron/store.ts` 的 `createDefaultPluginsConfig().enabledPlugins` 加默认值；工坊的图标映射在 `src/components/WorkshopModal.tsx` 的 `BUILTIN_ICON_MAP`（可选）。
4. 组件读学习上下文用 `useStudyContext()`（`src/core/studyContext.ts`），订阅事件用 `studyEventBus.on(...)`，不要把状态硬塞进全局单例。
5. 若插件需要私有设置：持久化到 `config.plugins.pluginSettings[pluginId]`（经 `study:updateConfig` / `patch.plugins`），不要新开散落的 JSON 文件。
6. `dsh-bridge` 是可选扩展，**必须保持默认关闭**；任何新 DSH 专属入口都只能在 `dshBridge.enabled` 为真时出现。

### 3.4 新增持久化数据（四件套）

需要把新数据写入 `data/` 时，按下面链路同步：

`src/types/studio.ts`（或 `plugin.ts`）→ `src/types/ipc.ts` → `electron/store.ts`（`createDefault*`、`normalize*`、加载 / 保存函数）→ `electron/ipc/registerHandlers.ts`（重扫 / 运行态 scope + `ipcMain.handle`）→ `electron/preload.ts` → `src/hooks/useStudioData.ts`。

- 全部使用原子写入（`store.ts` 的 `writeJsonFile`：tmp + rename）；新文件必须纳入 `ensureDataDirs()` 与 `STUDY_STUDIO_DATA_DIR` 的 DATA_DIR 约束；备份 / 恢复（`study:exportBackup` / `study:importBackup`）按需登记，且**永远排除 API Key**。
- 新 `window.study` 方法时记得同步 `electron/preload.ts` 与主进程通道名（`study:xxx`），并确保 `src/types/ipc.ts` 的 `StudyApi` 更新；类型检查会帮你抓到遗漏。

---

## 4. 零踩坑架构铁律（修改前必读）

1. **严格遵守 Electron 三层安全边界**
   - 渲染进程 `src/` 禁用 `nodeIntegration`，**绝不要**在 `src/` 里直接 `import fs` / `path` / `child_process` 或访问 Node API。
   - 新增本地 / 系统能力，严格按三步同步：`src/types/ipc.ts`（`StudyApi` 契约）→ `electron/preload.ts`（`ipcRenderer.invoke`）→ `electron/ipc/registerHandlers.ts`（`ipcMain.handle('study:...')`，按 core / importer / plugin / dshBridge 域落位）。`electron/main.ts` 只保留应用生命周期、窗口、WebView 会话安全和本地媒体服务。
   - `<webview>` 只允许 `http(s)` 导航；沙箱 iframe 不获得额外权限；`pluginLoader` 的写入 / 删除只能落在 `data/plugins/` 的直接子目录内，拒绝路径穿越与符号链接；DSH Bridge 只监听 `127.0.0.1` 且 `/api/*` 强制 Bearer Token，默认关闭。
2. **个人数据绝不进仓库**
   - 运行时数据全部存放在 `data/`（可用 `STUDY_STUDIO_DATA_DIR` 覆盖；已被 `.gitignore` 忽略）：`config.json` / `catalog.json` / `schedule.json` / `schedule-undo.json` / `progress.json` / `mistakes.json` / `ai-chats.json` / `custom-tabs.json` / `plugins/<id>/`，以及**仅运行时存在的临时文件** `dsh-bridge-runtime.json`。
   - 默认 `config.roots` 保持 `[]`；不得写死本机磁盘路径、API Key 或 DSH Token；默认 `dshBridge.enabled === false`、`dsh-bridge` 插件默认关闭。`dsh-bridge-runtime.json` 含会话令牌，不得复制进日志 / 文档 / 提交。
   - 用户插件使用 `localStorage` 时键名带插件 id 前缀；不要向 `data/` 以外写运行态文件（Chromium profile 由 `main.ts` 隔离在 `data/electron-profile/`）。
3. **UI 视觉令牌**
   - 新组件统一用 `var(--surface-solid)`、`var(--surface-base)`、`var(--surface-elevated)`、`var(--surface-subtle)`、`var(--ink-primary)`、`var(--ink-secondary)`、`var(--ink-muted)`、`var(--accent-primary)`、`var(--accent-soft)`、`var(--border-subtle)`、`var(--border-strong)`、`var(--radius-card)` 等现有令牌与 `glass-panel` / `cta-pill` / `soft-pill-inset` / `surface-float` 等类，不硬编码黑白底色。
   - Windows 原生 `<select>` 防白底白字：`src/index.css` 已全局声明 `color-scheme` 与 `select option` 实心背景色，新增 `<select>` 时不要用行内透明背景覆盖 `<option>`。
   - 新增 `window.study.*` 或 `manifest.json` 字段 / 协议时，同步更新本文件、`README.md`、`ARCHITECTURE.md`、`skills/study-studio-assistant/SKILL.md`，并保持 `dshPromptBuilder.ts`（协议唯一来源）与 `UserPluginView.tsx` 一致。
4. **事件与上下文解耦**
   - 核心视图之间、插件与桥接之间优先走 `studyEventBus`（`src/core/eventBus.ts`）与 `StudyContextProvider`；新增事件先写进 `src/types/plugin.ts` 的 `StudyEventMap`。
   - DSH 同步只在 `dshAutoSync` 为真时发生（400ms 节流）；不要无条件向 `window.study.syncActiveContext` 推数据。

---

## 5. 常见改造速查（Recipe Map）

| 用户需求 | 改哪里 | 关键点 |
|---|---|---|
| **定制成某考试 / 课程专属版** | `src/lib/scenes.ts`、`electron/scanner.ts`、`src/lib/format.ts` | 场景文案、`inferStage/inferVideoKind/inferBookCategory` 归类规则；默认工作空间名在 `electron/store.ts` 的 `createDefaultConfig()` |
| **新增一个学习场景预设** | `src/types/studio.ts`、`src/lib/scenes.ts`、`electron/store.ts`、`electron/scheduler.ts` | 扩展 `StudySceneId` 联合类型，登录 `STUDY_SCENES`（含 `navLabels` / `recommendedTabs`），`VALID_SCENES` 白名单，`createSampleSchedule` 示例 |
| **新增自定义侧栏栏目** | 无需改代码；或 `WorkshopModal.tsx` 的预设列表 | 轻量笔记板 / 网页工具由用户在「工作台工坊 → 添加侧栏小工具」写入 `config.customTabs`；新形态才需改 `CustomTabView.tsx` |
| **新增一个用户小工具** | `data/plugins/<id>/manifest.json` + `index.html` | 见第 2 节；零编译、保存即热加载；不要为此改源码 |
| **接入新 AI 厂商 / 本地模型** | `src/lib/aiProviders.ts`、`src/types/studio.ts`、`electron/store.ts` | 往 `AI_PROVIDER_PRESETS` 添加 `{ id, name, apiBaseUrl, defaultModel, … }`，同步 `AiProviderPreset` 与 `VALID_AI_PRESETS` |
| **新增页面配色预设** | `src/lib/appearance.ts`、`src/types/studio.ts`、`electron/store.ts` | 追加 `LIGHT_PALETTES` / `DARK_PALETTES` 变量表，并登记 `LightPaletteId` / `DarkPaletteId` 与 `VALID_LIGHT_PALETTES` / `VALID_DARK_PALETTES` |
| **修改排期算法 / 顺延** | `electron/scheduler.ts` | 保持返回结构满足 `ScheduleData` 并调用 `computeScheduleSummary()`；改核心逻辑后跑 `npm test` |
| **新增可扫描文件类型** | `electron/scanner.ts`、`electron/main.ts`、`src/importers/files/defaultFileImporters.ts` | 扩展扫描后缀、`MEDIA_MIME_MAP`（如需经媒体服务提供）与文件导入器 / `fileImporter.ts` 路由 |
| **调整 B 站环境光 / 专注净化** | `src/lib/bilibiliAmbient.ts`、`src/components/VideoCinemaView.tsx` | 3 层 `layerConfigs` 与注入脚本；本地双层氛围光在 `VideoCinemaView.tsx` 的两块 ambient canvas |
| **调整时间戳笔记 / 快捷键** | `src/components/VideoCinemaView.tsx`、`src/lib/format.ts` | `onKeyDown`（`N` 打开笔记、Space、←/→）、`noteTarget`、`formatTimecode`、`SPEED_OPTIONS` |
| **调整 DSH 面板 / MCP 工具 / Skill** | `src/plugins/dsh-bridge/DshBridgePanel.tsx`、`electron/services/dshBridge.ts`、`scripts/study-dsh-mcp.mjs`、`skills/study-studio-assistant/SKILL.md` | 新端点 / 新工具需令牌鉴权；保持零第三方依赖与兼容 Node ≥ 20；脚本找不到 Bridge 时返回可读提示 |
| **调整内置插件清单 / 工坊** | `src/plugins/builtinPlugins.ts`、`src/components/WorkshopModal.tsx` | `BUILTIN_PLUGIN_MANIFESTS`、`tabs`、`BUILTIN_ICON_MAP`、插件开关写回 `config.plugins.enabledPlugins` |
| **调整用户插件主题 / 上下文协议** | `src/plugins/dsh-bridge/dshPromptBuilder.ts`、`src/plugins/UserPluginView.tsx` | `STUDY_PLUGIN_THEME_VARIABLES`、`STUDY_PLUGIN_PROTOCOL` 是唯一事实来源，两处必须一起改并同步文档 |

---

## 6. 模块编号索引（与 ARCHITECTURE.md 一致）

- `P01` `src/types/studio.ts` & `src/types/plugin.ts` — 领域数据模型、插件 / 导入器 / DSH Bridge 契约
- `P02` `src/types/ipc.ts` & `src/types/webview.d.ts` — `window.study` IPC 契约与 WebView 类型
- `P03` `electron/main.ts` — 主进程窗口、本地媒体服务、WebView 会话安全
- `P04` `electron/preload.ts` — `contextBridge` 安全桥接
- `P05` `electron/store.ts` — `data/*.json` 原子存储、`safeStorage`、外部修改监听
- `P06` `electron/scanner.ts`、`electron/mp4Duration.ts` & `electron/bilibili.ts` — 本地资料扫描、时长解析与 B 站解析
- `P07` `electron/scheduler.ts` — 自动排期、示例计划、AI JSON 校验导入、顺延改期、草稿落盘
- `P08` `src/lib/appearance.ts`、`src/lib/bilibiliAmbient.ts` & `src/index.css` — 外观引擎、B 站 3 层动态环境光与专注净化、全局令牌
- `P09` `src/lib/aiProviders.ts` — AI 预设、流式请求、提示词与计划 JSON 提取
- `P10` `src/lib/scenes.ts`、`src/lib/format.ts` & `src/lib/motion.ts` — 场景预设、网页工具预设、格式化与动效参数
- `P11` `src/hooks/useStudioData.ts` & `src/hooks/useGestureDrawer.ts` — 前端状态中枢与抽屉手势
- `P12` `src/App.tsx`、`src/components/TitleBar.tsx`、`src/components/SidebarRail.tsx` — 桌面外壳与导航
- `P13` `PlanWorkspaceView.tsx`、`VideoCinemaView.tsx`、`StudyReaderView.tsx`、`MistakesView.tsx`、`CustomTabView.tsx`、`RegionCaptureOverlay.tsx` — 四个核心栏目、自定义栏目与框选截屏
- `P14` `src/components/AiDrawer.tsx` — 通用 AI 助手抽屉
- `P15` `src/components/SettingsView.tsx` — 悬浮偏好设置（外观工坊 / 排期 / 资料库 / AI / 备份）
- `P16` `src/components/OnboardingWizard.tsx` — 一屏极简新手引导
- `P17` `src/components/UnifiedImportModal.tsx` — 统一导入弹窗
- `P18` `src/components/TaskRescheduleModal.tsx` — 任务推后顺延与改期面板
- `P19` `src/core/eventBus.ts` & `src/core/index.ts` — 强类型事件总线与内核出口
- `P20` `src/core/studyContext.ts` — 当前学习上下文与 DSH 节流同步
- `P21` `src/core/pluginRegistry.ts` & `src/core/PluginErrorBoundary.tsx` — 插件注册表与错误边界
- `P22` `src/core/importerRegistry.ts` — 导入器注册表
- `P23` `src/importers/tasks/*.ts`、`src/importers/files/defaultFileImporters.ts` & `src/importers/index.ts` — 内置任务 / 文件导入器
- `P24` `electron/ipc/registerHandlers.ts`、`electron/services/fileImporter.ts` & `electron/services/pluginLoader.ts` — IPC 注册中心、文件导入路由、用户插件加载器
- `P25` `src/plugins/builtinPlugins.ts`、`src/plugins/UserPluginView.tsx`、`src/components/WorkshopModal.tsx`、`src/plugins/dsh-bridge/*`、`electron/services/dshBridge.ts` & `scripts/study-dsh-mcp.mjs` — 插件生态、工坊与可选 DSH 联动引擎

> 源码文件顶部注释可能使用更细的子编号（如 `IMP-1…IMP-6`、`P26…P30`），以文件注释为准；上表是文档层面的模块地图。

---

## 7. 交付前总自检

- [ ] **用户插件方案**：只新增 / 修改了 `data/plugins/<id>/`；未运行构建；已按 2.5 自检。
- [ ] **源码方案**：运行了 `npm run typecheck` 与 `npm run build` 且零报错；动了核心逻辑则跑了 `npm test`；没有把 `data/`、`.tmp-core.test.cjs`、Token、API Key 或本机绝对路径带进提交 / 文档。
- [ ] **边界**：没有在 `src/` 引用 Node 模块；新 IPC 三步齐全；新插件不绕过 `pluginRegistry`；DSH 相关入口默认隐藏且默认关闭。
- [ ] **文档**：若更改了 `manifest` 字段、主题变量、`postMessage` 消息、MCP 工具、数据文件结构或零件路径，已同步更新 `README.md`、`ARCHITECTURE.md`、本文件与 `skills/study-studio-assistant/SKILL.md`。
- [ ] **汇报**：说明改了哪些文件、用户怎么用、做了哪些校验；不要粘贴整份生成文件。
