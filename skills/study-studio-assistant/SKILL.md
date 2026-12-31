---
name: study-studio-assistant
description: 协同管理与扩展 Study Studio v2.0（面向 B 站与本地网课的防分心桌面学习工作台，也是可插拔的模块化学习基座）。用于 1) 通过 MCP 工具 study_get_context / study_get_schedule / study_jump_lesson / study_add_note / study_add_mistake 实时读取学习上下文、跳课、记时间戳笔记与错题；2) 直接读取或更新 data/schedule.json、progress.json、mistakes.json 等本地数据来定制计划、整理复盘；3) 零编译现造 data/plugins/<id>/ 用户插件（manifest.json + index.html，接入主题与学习上下文 postMessage 协议）。兼容 DeepSeek Harness、Claude Code、Codex、Cursor、WorkBuddy 等本地 Agent。
---

# Study Studio Assistant Skill（v2.0）

你正在协助用户使用 **Study Studio v2.0**——一个面向 B 站与本地网课的防分心桌面学习工作台，同时是可插拔的模块化学习基座。它包含四个核心栏目：**计划 / 放映室 / 资料与文档 / 复盘库**，以及「工作台工坊」插件系统。

当用户请你**查看此刻学到哪了、跳转课程、记时间戳笔记、收错题、生成 / 调整学习计划、整理复盘**，或者**在 Study Studio 里造一个新的学习小工具**时，请遵循本技能。

## 三种协作通道（优先用更实时、更安全的那一个）

| 通道 | 何时用 | 实时性 |
|---|---|---|
| **MCP 工具**（推荐） | 用户已安装 MCP 配置且正在运行 Study Studio（DSH 联动引擎已开启） | 实时：读写主进程内存中的最新状态与秒数 |
| **直接读写 `data/` 文件** | 没有 / 不用 MCP 时；批量生成计划、整理复盘、读取上下文 | `schedule.json` / `config.json` 自动热重载；`progress.json` / `mistakes.json` 不监听外部修改 |
| **零编译用户插件** | 用户想要一个新的小工具 / 面板 / 可视化 | 写入 `data/plugins/<id>/`，保存后 350ms 防抖自动热加载 |

**原则**：能用 MCP 就用 MCP；要造新工具先写用户插件、不要改源码；只有确实需要新原生能力（文件系统、新导入来源、新 IPC 等）时才改 `src/` / `electron/`（见文末第 5 节）。

---

## 1. 定位项目与数据目录

1. Study Studio 项目根目录包含 `package.json`、`AGENTS.md`、`ARCHITECTURE.md`、`electron/`、`src/`、`scripts/`、`skills/`。
2. 运行时数据默认在 `<项目目录>/data/`；如果用户设置了环境变量 `STUDY_STUDIO_DATA_DIR`，则以该路径为准。
3. 先读 `data/config.json` 确认：`scene`（`general` / `language` / `skill` / `exam` / `research`）、`startDate`、`targetDate`、`dailyMinutes`、`workspaceName`、`goalTitle` 等。**不要改动 `ai.apiKey`**（磁盘上是加密值），也不要把任何密钥 / Token 输出给用户或写进文档。

| 路径 | 内容 | 外部写入后 |
|---|---|---|
| `data/config.json` | 场景、起止日期、每日时长、自定义栏目 `customTabs`、外观、AI 配置、`plugins`（插件开关）、`dshBridge`（默认 `enabled:false`） | 自动热重载（监听，260ms 防抖） |
| `data/schedule.json` | `ScheduleData`：`version`、`updatedAt`、`updatedBy`、`summary`、`days[]` | 自动热重载（监听） |
| `data/schedule-undo.json` | 上一次排期的撤销快照 | 由客户端维护，不要手动改 |
| `data/progress.json` | `ProgressData`：`videoPositions`、`pdfPages`、`notes[]`（时间戳笔记）、`dailyFocusSec` | **不监听**；优先用 MCP `study_add_note` 实时写入 |
| `data/mistakes.json` | 复盘库 `MistakeItem[]`（错题 / 生词 / 难点） | **不监听**；优先用 MCP `study_add_mistake` 实时写入 |
| `data/custom-tabs.json` | 自定义笔记板卡片 `Record<tabId, CustomBoardCard[]>` | **不监听**；建议由客户端写入 |
| `data/catalog.json`、`data/ai-chats.json` | 扫描出的本地课程目录、AI 抽屉最近对话 | 一般只读 |
| `data/plugins/<id>/` | 用户插件：`manifest.json` + `index.html`（可再带插件自有文件） | **自动热重载**（递归监听，350ms 防抖） |
| `data/dsh-bridge-runtime.json` | **临时**运行时文件：`{ port, token, pid, projectDir, dataDir, updatedAt }`，仅在 DSH 本地 Bridge 运行时存在 | 不要手动编辑，**绝不要把 `token` 告诉用户或写进日志 / 文档 / 提交** |

> `config.json` 与 `schedule.json` 由主进程监听并在外部修改后 260ms 内通知界面热刷新。直接修改前先备份原文件；写入必须是合法 UTF-8 JSON；如果客户端正在运行，先读最新文件、只做**最小字段变更**，不要把旧内容整体覆盖回去。

---

## 2. 用 MCP 工具实时联动（推荐）

### 2.1 连接前提

- 仓库自带零依赖 MCP Server：`scripts/study-dsh-mcp.mjs`（只用 Node.js 内置模块，要求 Node.js ≥ 20；stdio JSON-RPC 2.0；诊断信息只写 stderr）。
- 它读取 `STUDY_STUDIO_DATA_DIR` 下的 `dsh-bridge-runtime.json`（未设置则读仓库 `../data/dsh-bridge-runtime.json`），自动发现本地 Token Bridge 的 `port` 与会话 `token`，**不需要用户手填 Token**。
- 本地 Bridge 仅在用户于 **Study Studio →「工作台工坊」→「DSH 联动引擎」** 打开总开关「启用 DeepSeek Harness 联动」且本地 Bridge 开关开启时才运行（只监听 `127.0.0.1`，默认端口 `17862`，带会话随机 Bearer Token）。

MCP 配置（路径按用户的真实目录替换；面板里也可一键复制）：

```json
{
  "mcpServers": {
    "study-studio": {
      "command": "node",
      "args": ["<项目目录>/scripts/study-dsh-mcp.mjs"],
      "env": { "STUDY_STUDIO_DATA_DIR": "<项目目录>/data" }
    }
  }
}
```

### 2.2 可用工具

| 工具 | 参数（`*` 必填） | 作用 |
|---|---|---|
| `study_get_context` | 无 | 读取当前学习上下文：当前栏目、聚焦任务、正在播放的本地 / B 站课程与**精确秒数**、正在读的 PDF 与页码、今日专注秒数与任务完成情况 |
| `study_get_schedule` | `date?`（`YYYY-MM-DD`）、`maxDays?`（1–60，默认 14） | 读取学习计划；可精确查看某一天或从今天起若干天 |
| `study_jump_lesson` | `source?`（`local` / `bilibili`）、`videoId?`、`webUrl?`、`seekSec?`（≥0）；`videoId` 与 `webUrl` 至少给一个 | 让 Study Studio 放映室立即打开指定课程并跳到精确秒数 |
| `study_add_note` | `text*`、`timestampSec?`、`videoId?`、`source?`、`webUrl?`、`lessonTitle?` | 在当前课程时间轴写入带时间戳的笔记；省略 `timestampSec` 取当前播放秒数，省略 `videoId` / `lessonTitle` 自动关联当前课程 |
| `study_add_mistake` | `title*`、`note?`、`category?`、`unitLabel?`、`source?`、`tags?[]`、`stage?` | 把错题 / 易错知识点收进复盘本并排入复习节奏；`source` 为 `课后练习` / `专题刷题` / `真题/模拟` / `讲义例题` / `其他`，`stage` 为 `warmup` / `foundation` / `intensive` / `practice` / `review`（默认 `foundation`） |

### 2.3 典型用法

- **「我现在学到哪了 / 接下来做什么？」** → 先调 `study_get_context`，用用户能懂的话概括：当前任务、课程名、`currentSec`（换算成 `mm:ss` 或 `h:mm:ss`）、PDF 页码、今日进度；不要编造没有返回的字段。
- **「帮我跳到第 3 讲 12 分 30 秒」** → 先用 `study_get_context` / `study_get_schedule` 找到对应的 `webUrl`（B 站）或 `videoId`（本地），再调 `study_jump_lesson`，传 `seekSec: 750`。
- **「在这儿记一条笔记：……」** → 调 `study_add_note`，只传 `text` 即可自动落在当前课程与当前秒数；用户明确说了某个时间点时再传 `timestampSec`。
- **「把这道题收进复盘本」** → 调 `study_add_mistake`，带上简洁 `title` 与用户提供的解析 / 错因；缺省字段交给工具补全。
- **「今天学了什么，帮我复盘」** → 先 `study_get_context` 拿今日统计，必要时再 `study_get_schedule` 看今天的任务；若还能直接读取 `data/progress.json` / `data/mistakes.json`，补充时间戳笔记与未掌握错题。**只基于真实数据复盘**，信息不足就写「信息不足」。

### 2.4 工具不可用 / 返回「Bridge 未启用或未运行」时

- 如实转告用户，并引导：打开 Study Studio 的 **「工作台工坊」→「DSH 联动引擎」**，打开总开关「启用 DeepSeek Harness 联动」，确认本地 Bridge 在运行，再重试。不要谎称已经读取或写入。
- 同时检查 MCP 配置里的 `STUDY_STUDIO_DATA_DIR` 是否就是 Study Studio 正在使用的数据目录。
- 如果用户没有 DSH、也不打算开启，降级为第 3 节的文件方式（直接读 `data/`），并说明实时性差异。

---

## 3. 直接读取 / 更新 `data/` 文件

### 3.1 `data/schedule.json`（学习计划）

1. 先读 `data/config.json`（场景、起止日期、目标日期、每日时长）与现有 `data/schedule.json`；**务必保留用户已完成的 `done: true` 记录、已有任务 `id` 与历史日期**（除非用户明确要求重排）。
2. 直接改写 `data/schedule.json` 时，必须写出**完整的 `ScheduleData`**——`loadSchedule()` 要求同时存在 `days` 数组与 `summary` 对象，否则该文件会被视为无效、外部修改不会热更新：

```json
{
  "version": 1,
  "updatedAt": "2026-12-28T12:00:00.000Z",
  "updatedBy": "ai",
  "summary": {
    "totalDays": 7,
    "estimatedFinishDate": "2027-01-03",
    "daysBeforeTarget": 118,
    "completedBlocks": 0,
    "totalBlocks": 9
  },
  "days": [
    {
      "date": "2026-12-28",
      "weekday": "周一",
      "phase": "foundation",
      "title": "主题名称",
      "isBufferDay": false,
      "isLowEnergy": false,
      "totalEstMin": 135,
      "blocks": [
        {
          "id": "day_2026-12-28_1",
          "type": "lecture",
          "title": "任务标题",
          "subtitle": "具体材料、章节或行动步骤",
          "estimatedMin": 45,
          "done": false
        }
      ]
    }
  ]
}
```

3. 约束与建议：
   - 字段含义与完整协议见 `docs/SCHEDULE_SCHEMA.md` 与 `templates/schedule.example.json`。
   - `phase` 仅允许 `warmup` / `foundation` / `intensive` / `practice` / `review`；`block.type` 仅允许 `lecture` / `exercise` / `drill` / `review`。
   - `summary` 按 `days[].blocks[]` 实际重算：`totalDays = days.length`、`totalBlocks = 全部 blocks 数`、`completedBlocks = done 的 blocks 数`、`estimatedFinishDate = 最后一天的 date`、`daysBeforeTarget = estimatedFinishDate 距 targetDate 的天数差`（目标日 − 预计完成日，按 `computeScheduleSummary` 的 `diffDays(estimatedFinishDate, targetDate)` 口径；不确定时保持与现有文件一致、别乱改）。每个 day 的 `totalEstMin` = 该日 `blocks[].estimatedMin` 之和；`weekday` 如 `周一`。
   - `days` 按日期升序、日期 `YYYY-MM-DD`；每条 block 的 `id` 在全局保持唯一；引用本地课程 / PDF 时可带 `videoIds` / `unitId` / `bookId` / `webUrl`。
   - **只写 `{ "days": [...] }` 的简版计划不会通过 `loadSchedule()` 校验**。简版只适合：在 AI 抽屉对话里用 ```` ```study-plan-json ```` 代码块输出让用户点「一键应用」，或保存为 `.json` 用统一导入器导入——那时由 `parseAndNormalizeAiSchedule()` 自动补全 `version / updatedAt / summary / id / weekday / totalEstMin` 等字段。
   - 保存后客户端在约 260ms 后热重载排期。直接外部写入不会自动生成新的 `schedule-undo.json` 快照，建议动手前先留一份原文件备份。

### 3.2 `data/progress.json`（视频进度、时间戳笔记、PDF 页码、专注时长）

结构：

```json
{
  "videoPositions": {
    "video_id": { "currentSec": 123, "durationSec": 900, "completed": false, "updatedAt": "2026-12-28T12:00:00.000Z" }
  },
  "pdfPages": { "book_id": 12 },
  "notes": [
    {
      "id": "note_20261228_abcd",
      "videoId": "video_id",
      "timestampSec": 123,
      "text": "关键结论……",
      "createdAt": "2026-12-28T12:00:00.000Z",
      "source": "local",
      "webUrl": "可选：B 站 / 网页课程链接",
      "lessonTitle": "可选：课程标题"
    }
  ],
  "dailyFocusSec": { "2026-12-28": 3600 }
}
```

- **读取**：任何时候都可以只读它来了解视频断点、PDF 记忆页码、今日专注秒数与时间戳笔记（复盘、总结学习进度）。
- **更新**：
  - 客户端运行时，新增笔记优先用 MCP **`study_add_note`**（主进程会同步写入 `progress.json` 并刷新界面，自动带上当前课程的 `source / webUrl / lessonTitle`）。不要直接手改一个客户端内存里已经加载的 `progress.json`——主进程只在启动时读取该文件，下一次保存进度时可能覆盖你的改动。
  - 只有在客户端未运行、或用户明确要求直接改文件时，才读完整文件 → 修改 → 写回；保留原有 `videoPositions` / `pdfPages` / `dailyFocusSec` 与其他笔记，`notes` 中不要出现重复 `id`。

### 3.3 `data/mistakes.json`（复盘库 / 错题 / 生词 / 难点）

- 文件是一个 `MistakeItem[]` 数组。字段：

  | 字段 | 说明 |
  |---|---|
  | `id` | 唯一字符串，如 `mis_1735...` |
  | `createdAt` | ISO 时间 |
  | `title` | 标题（必填） |
  | `stage` | `warmup` / `foundation` / `intensive` / `practice` / `review` |
  | `category` | 学科 / 分类（任意字符串，如「高等数学」） |
  | `unitLabel` | 章节 / 单元标签 |
  | `source` | `课后练习` / `专题刷题` / `真题/模拟` / `讲义例题` / `其他` |
  | `tags` | 字符串数组 |
  | `note` | 解析、错因或心得 |
  | `imageFile?` | 截图文件名（位于 `data/mistakes/`） |
  | `reviewCount` | 已复盘次数 |
  | `nextReviewDate` | 下次复习日期 `YYYY-MM-DD` |
  | `mastered` | 是否已掌握 |

- **运行时新增错题优先用 MCP `study_add_mistake`**：主进程会生成 `id` / `createdAt` / 初始复习节奏并同步刷新界面。直接手改 `mistakes.json` 不会被客户端监听；请在客户端关闭时读完整数组 → 追加 / 修改 → 写回，或改完提示用户重启客户端。保留既有条目的 `id`、`reviewCount`、`nextReviewDate`、`mastered`。

### 3.4 `data/config.json` 与 `data/custom-tabs.json`

- `config.json` 被外部修改后自动热重载；只做最小字段修改，**永远不要改动 `ai.apiKey`**（磁盘上可能是 `enc:v1:...` 加密值），不要写死本机路径或把 `roots` 改成非用户指定的目录。
- 自定义侧栏栏目：`config.customTabs`（`{ id, title, kind: 'board' | 'web', icon, description, url? }`），卡片数据在 `custom-tabs.json`（`Record<tabId, CustomBoardCard[]>`，卡片字段 `id / title / content / tag / done / createdAt`）。这两处不监听外部修改，建议优先让用户在「工作台工坊 → 添加侧栏小工具」或栏目界面里操作；若确需直接写文件，请在客户端关闭时进行并保留原有数据。
- 常用栏目图标：`bookmark` / `languages` / `code` / `notebook` / `globe` / `sparkles` / `checklist` / `layers`。

---

## 4. 零编译现造 Study Studio 插件（标准模板）

当用户说「帮我在 Study Studio 里造一个 XX 小工具 / 单词翻卡机 / 番茄统计图表 / 错题速览面板」时，**默认走这里**，不要改源码。

### 4.1 交付位置与规则

- 在 `data/plugins/<id>/` 下写入两个 UTF-8 文件：`manifest.json` 与 `index.html`。`<id>` 用小写字母、数字、短横线（kebab-case），并与 `manifest.id` 一致。
- **无需 `npm install`、打包、重启或手动注册**：Study Studio 递归监听 `data/plugins/`，保存后约 **350ms** 防抖自动热重载。用户可在「工作台工坊 → 扩展与插件」里启用 / 禁用 / 打开目录 / 删除它。
- 如果用户已经在工坊里建好了空脚手架，直接覆盖 / 补全该目录下的两个文件即可（保持 `manifest.id` 与目录名不变）。
- 只写这个插件目录内的文件，不要改动源码或其他用户数据。

### 4.2 `manifest.json` 模板（把 `my-study-tool` 换成你的 id）

```json
{
  "id": "my-study-tool",
  "name": "我的学习小工具",
  "version": "1.0.0",
  "description": "一句话说明这个小工具帮我解决什么学习问题。",
  "author": "Study Studio × 用户",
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

字段约束：

- **必填**：`id`（`/^[a-z0-9][a-z0-9._-]{0,63}$/i`，约定小写 kebab-case 且等于目录名）、`name`、`version`、`description`（字符串）、`category`、`slots`（数组）。
- `category` 固定用 `user`；`slots` 取值仅限 `sidebar`、`player-toolbar`、`reader-toolbar`、`task-action`、`importer`、`ai-drawer`、`workshop-card`（建议保留 `sidebar` 与 `workshop-card`）。
- `entryType` 固定用 `html-widget`，`htmlFile` 填目录内真实存在的相对路径（如 `index.html`；不能是绝对路径、`..` 或符号链接）。不要用 `builtin` / `board`。
- `icon` 可选：`bookmark` / `languages` / `code` / `notebook` / `globe` / `sparkles` / `checklist` / `layers` / `bot` / `puzzle` / `terminal` / `clock` / `video` / `file-text`。
- 可选：`author`、`defaultEnabled`（缺省 `true`）、`sidebarTitle`（≤40 字符）、`keepAlive`、`tags`（≤16 个）。JSON 必须合法。

### 4.3 `index.html` 标准模板（可直接保存运行）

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

### 4.4 主题与上下文协议速查（必须保留）

- **宿主 → 插件**（`iframe.contentWindow.postMessage(message, '*')`）：
  1. `{ "type": "study-studio:theme", "theme": "ink" | "paper", "variables": { "--surface-solid": "…", "--ink-primary": "…", … } }`
  2. `{ "type": "study-studio:context", "activeContext": { … } | null }`
- **插件 → 宿主**：页面就绪后发送 `{ "type": "study-studio:ready" }`，宿主会补发一次主题与上下文；之后主题 / 外观切换、学习上下文变化时宿主还会继续推送。
- **注入的 CSS 变量（18 个）**：`--surface-solid`、`--surface-base`、`--surface-elevated`、`--surface-subtle`、`--ink-primary`、`--ink-secondary`、`--ink-muted`、`--accent-primary`、`--accent-soft`、`--accent-success`、`--border-subtle`、`--border-strong`、`--m3-danger`、`--m3-danger-soft`、`--tone-sage`、`--tone-ochre`、`--radius-card`、`--font-sans`。未收到时使用 `:root` 里的兜底值；禁止硬编码纯黑 / 纯白底色，保证深色（`ink` / 纯黑）与浅色（`paper`）都清晰可读。
- **`activeContext` 结构**（除 `activeNav`、`updatedAt` 外均可缺省，必须防御）：

```json
{
  "activeNav": "plan | video | study | mistakes | custom:xxx | plugin:xxx",
  "activeTask": { "date": "2026-12-28", "blockId": "…", "title": "…", "subtitle": "…", "webUrl": "…", "videoIds": ["…"], "bookId": "…" },
  "activeLesson": { "source": "local | bilibili", "id": "…", "title": "…", "url": "…", "currentSec": 123, "durationSec": 900 },
  "activePdf": { "bookId": "…", "title": "…", "page": 12 },
  "updatedAt": "2026-12-28T12:00:00.000Z"
}
```

- 协议常量与变量清单的唯一事实来源是 `<项目目录>/src/plugins/dsh-bridge/dshPromptBuilder.ts`（`STUDY_PLUGIN_PROTOCOL`、`STUDY_PLUGIN_THEME_VARIABLES`）；如果那里和本文不一致，以源码为准并提醒用户同步文档。

### 4.5 插件硬性约束（违反会导致体验破损或无法加载）

1. **单文件、零构建、离线可用**：CSS / JS / SVG 全部内联在 `index.html`；不使用 CDN、npm、打包器或本地服务器；入口经 `/media?path=...` 返回，不要依赖相对路径外链资源。
2. **沙箱 iframe**：`sandbox="allow-scripts allow-forms allow-same-origin"`，没有 Node / Electron / `require` / 文件系统权限；不要尝试读写本地文件或调用 `window.study`。
3. **窄容器**：宽度自适应 320px–760px、高度撑满、无横向滚动条；长文本 `overflow-wrap: anywhere`。
4. **持久化**：`localStorage` 键名加 `<plugin-id>:` 前缀；本地媒体服务每次启动端口随机，`localStorage` 不保证跨重启保留，不要当作唯一长期存储。
5. **功能完整**：把用户想法的核心交互做完整、可直接上手——带示例数据或一键载入示例、操作有即时反馈、空状态友好，而不是只给空壳或伪代码。代码保持原生 JS，不引入构建依赖。
6. 如果用户的想法确实超出单文件 HTML 的能力（需要读写本地文件、新 IPC、原生视图），先说明原因，再按第 5 节改源码；能用单文件插件交付时优先单文件。

### 4.6 交付与自检

- [ ] `data/plugins/<id>/manifest.json` 与 `index.html` 已写入；JSON 合法；`manifest.id` 与目录名一致；`entryType: "html-widget"`、`htmlFile: "index.html"`。
- [ ] 文本中已监听 `study-studio:theme` 与 `study-studio:context`，并发送过 `study-studio:ready`；所有颜色走 CSS 变量 / 兜底值。
- [ ] 单文件离线可用、无外部请求、宽度自适应、控制台无报错。
- [ ] 未改动插件目录以外的任何文件或用户数据。
- [ ] 用 2–3 句话向用户汇报：插件名称、怎么用、文件写在哪；提醒到「工作台工坊 → 扩展与插件」确认已启用（保存后会自动热加载）。不要粘贴整份 `index.html`。

---

## 5. 超出单文件能力时：源码级扩展（仅必要时）

只有当用户明确需要**新的原生能力**（新导入来源、文件系统 / 系统 API、新核心视图、新 IPC）时才改源码，并先向用户说明为什么单文件插件做不到，然后：

1. 完整阅读 `<项目目录>/AGENTS.md` 与 `<项目目录>/ARCHITECTURE.md`，遵循模块地图 `P01..P25`、Electron 三层安全边界与 `data/` 运行态约束。
2. **新增导入器**：任务导入器放 `src/importers/tasks/` 并在 `src/importers/index.ts` 的 `registerBuiltinImporters()` 注册（专用识别器在兜底的文本导入器之前）；文件导入器追加到 `src/importers/files/defaultFileImporters.ts` 的 `defaultFileImporters`，并在 `electron/services/fileImporter.ts` 补落盘分支。
3. **新增内置插件**：在 `src/plugins/builtinPlugins.ts` 的 `BUILTIN_PLUGIN_MANIFESTS` 追加清单（`builtin: true`、`entryType: 'builtin'`），并由宿主按 id 挂载视图，或用 `pluginRegistry.registerBuiltin({ manifest, renderSidebar, … })` 注册代码级渲染函数；默认开关加到 `electron/store.ts` 的 `createDefaultPluginsConfig().enabledPlugins`。
4. **新增本地能力**：严格三步同步 `src/types/ipc.ts` → `electron/preload.ts` → `electron/ipc/registerHandlers.ts`；渲染进程 `src/` 禁止直接 `import fs` / `path` / `child_process`。不要破坏 `pluginLoader` 的目录白名单、`DSH Bridge` 默认关闭与 `127.0.0.1` + Bearer Token 约束。
5. **交付前必须运行**：`npm run typecheck && npm run build` 零报错；改了排期 / 导入器等核心逻辑再跑 `npm test`；并把 `README.md`、`ARCHITECTURE.md`、`AGENTS.md`、本 `SKILL.md` 中受影响的契约同步更新。

---

## 6. 底线

- 不编造：没有实际调用成功的工具、没有写入成功的文件，不要汇报为已完成；保留用户历史（`done: true`、笔记、错题进度）与原有 ID。
- 不泄露：`dsh-bridge-runtime.json` 的 `token`、`config.json` 的 API Key、`~/.dsh` 下的用户配置，都不输出、不写日志、不提交仓库。
- 不破坏：不把 `data/` 或测试临时文件加入版本库；不手改 `data/schedule-undo.json` 与 `data/electron-profile/`；不覆盖与本次任务无关的字段；清除用户数据前必须获得明确授权。
- 不越界：用户要小工具 → 先零编译插件；DSH 专属能力永远以 `dshBridge.enabled` 为前提、默认关闭。
