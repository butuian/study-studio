# ARCHITECTURE.md — Study Studio v2.0 架构与模块地图

> 给第一次接触这个仓库的人，也给准备改造它的 AI 编码助手。  
> 读完你能弄清三件事：**软件怎么跑起来、每个文件负责什么、想加一个功能该动哪里。**

---

## 一、先建立心智模型：三层 Electron + 一个模块化内核 + 一个可选外挂

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. 主进程 Main Process（Node.js 全权限，electron/）                            │
│                                                                             │
│   electron/main.ts               窗口生命周期、WebView 会话安全、              │
│                                  只读本地媒体服务（127.0.0.1 随机端口）        │
│   electron/ipc/registerHandlers.ts  全部 IPC 通道 + 运行态托管                │
│   electron/services/             pluginLoader · dshBridge · fileImporter      │
│   electron/store.ts              data/*.json 原子读写 + 外部修改监听           │
│   electron/scanner.ts / scheduler.ts / bilibili.ts / mp4Duration.ts           │
└───────────────▲──────────────────────────────────────────────┬──────────────┘
                │ ipcMain.handle（白名单通道）                  │ webContents.send 推送
┌───────────────┴──────────────────────────────────────────────▼──────────────┐
│ 2. 预加载 Preload（electron/preload.ts）                                      │
│    contextBridge 把允许的能力挂成 window.study.*（契约见 src/types/ipc.ts）    │
└───────────────▲──────────────────────────────────────────────┬──────────────┘
                │ await window.study.xxx()                      │ 事件订阅
┌───────────────┴──────────────────────────────────────────────▼──────────────┐
│ 3. 渲染进程 Renderer（src/，React 19 + TypeScript + Tailwind CSS v4）         │
│                                                                             │
│   App.tsx + components/          外壳与四个核心栏目（计划 / 放映室 /           │
│                                  资料与文档 / 复盘库）                         │
│   hooks/useStudioData.ts         单一前端状态中枢（乐观更新、撤销、热刷新）     │
│   src/core/                      内核：事件总线、学习上下文、插件注册表、        │
│                                  导入器注册表、插件错误边界                     │
│   src/importers/                 任务导入器 / 文件导入器描述符                 │
│   src/plugins/                   官方内置插件清单、用户插件沙箱视图、DSH 面板    │
│   src/lib/                       外观、环境光、AI 引擎、场景预设、格式化         │
└───────────────────────────────────────┬─────────────────────────────────────┘
                                        │ 仅当用户开启 dsh-bridge 插件后
                          ┌─────────────▼──────────────┐
                          │ 本机 HTTP Bridge（Token 鉴权）│  electron/services/dshBridge.ts
                          │ 127.0.0.1:<bridgePort>      │  ↕ data/dsh-bridge-runtime.json（临时）
                          └─────────────▲──────────────┘
                                        │ 读取端口 + 会话令牌
                          scripts/study-dsh-mcp.mjs（零依赖 · stdio JSON-RPC）
                                        ↕
                          DeepSeek Harness (DSH)
```

**三条铁律**：

1. **读硬盘、写 JSON、选文件、截屏、开端口** → 全部在 `electron/` 里做；`src/` 禁用 `nodeIntegration`，绝不在渲染进程 `import fs`。
2. **渲染进程要用新能力** → 按 `src/types/ipc.ts` → `electron/preload.ts` → `electron/ipc/registerHandlers.ts` 三步同步登记。
3. **用户插件（`data/plugins/<id>/index.html`）** → 运行在沙箱 iframe 中，没有 Node / Electron / 文件系统权限，只通过 `postMessage` 拿主题与学习上下文。

---

## 二、两次关键点击背后的数据流

### 1. 打卡完成一个任务

1. 你在 **`PlanWorkspaceView.tsx`**（计划 → 今日执行）点击任务圆圈 → 调用状态中枢的回调；
2. **`src/hooks/useStudioData.ts`** 做**乐观更新**（先在 React 内存里打勾，0 延迟），同时调用 `window.study.toggleBlockDone(date, blockId, true)`；并广播事件总线事件 `task:toggled`；
3. **`electron/preload.ts`** 通过 `ipcRenderer.invoke('study:toggleBlockDone', ...)` 转给主进程；
4. **`electron/ipc/registerHandlers.ts`** 的 `registerCoreHandlers` 调用 **`electron/scheduler.ts`** 的 `toggleBlockDone` 重算进度摘要，再交给 **`electron/store.ts`** 原子写入 `data/schedule.json`（先写临时文件再 `rename`，断电不坏档）；
5. 主进程把最新 `ScheduleData` 返回前端，完成闭环。

### 2. 从统一导入器到每日排期

1. 打开 **`src/components/UnifiedImportModal.tsx`**，四个 Tab：`B 站课程` / `本地课程` / `清单 / JSON` / `导入资料文件`；
2. 前三个 Tab 调用 **`src/importers/tasks/`** 中的任务导入器，产出标准化 **`TaskImportDraft`**（`items[]`、`totalMinutes`、`courseTitle`…）；这些导入器由 `src/importers/index.ts` 的 `registerBuiltinImporters()` 登记进 `importerRegistry`（`matchTaskImporter(input)` 可按 `canHandle` 注册顺序匹配：专用识别器如 B 站在前，兜底文本导入器在最后）；
3. 在共用确认区勾选条目、设置开始日期 / 每天时长（15–480 分钟）/ 追加或替换模式，点击主按钮 → `window.study.importTaskDraft(options)`；
4. **`registerImporterHandlers`** → **`scheduler.buildScheduleFromTaskDraft()`** 把草稿写进每日排期（携带 `rawSchedule` 的完整计划 JSON 走原始日期归一化落盘），**`store.saveSchedule()`** 落盘并保留撤销快照，前端广播 `plan:imported`；
5. 「导入资料文件」Tab 或拖拽文件走 `window.study.importFiles(paths)` → **`electron/services/fileImporter.ts`** 的 `importFilesIntoStudio()`：目录 / 视频 → 追加资料根目录并重扫；PDF → 追加所在目录并刷新书目；`.json/.md/.txt` → 提取 `study-plan-json` 并应用为计划；图片 → 转 dataUrl 交还前端，用于收进复盘本或问 AI。

---

## 三、为什么还要起一个「本地 HTTP 媒体服务器」？

`electron/main.ts` 的 `startMediaServer()` 只在本机 `127.0.0.1` 的**随机空闲端口**监听（外网连不到），原因有两个：

1. **视频拖动进度条需要 Range 请求**：`<video>` 直接读 `file://` 大文件时，跨源绘制到 `<canvas>`（实时氛围光）会触发安全 taint；走 `http://127.0.0.1:<port>/media?path=...` 并返回 `206 Partial Content`，既丝滑拖动大文件，又能无阻绘制环境光；
2. **严格路径白名单**：`isPathAllowedForMedia()` 只允许读取 用户添加的资料根目录（`config.roots`）、`data/mistakes/`、`data/plugins/` 与 `assets/`；另提供 `/mistake-image?file=...`（拒绝 `..` 与路径分隔符）。只接受 `GET` / `HEAD`。

它同时承担**用户插件 HTML 入口**的只读分发：`pluginLoader` 为 `html-widget` 生成的 `entryUrl` 就是 `${mediaOrigin}/media?path=${encodeURIComponent(htmlPath)}`，`MEDIA_MIME_MAP` 已注册 `.html/.css/.js/.mjs/.json/.woff2` 等类型。

> 这个媒体服务随应用始终启动，是视频/PDF/插件运行所必需；它与可选的 DSH Bridge 无关。DSH Bridge 默认关闭时不会额外监听任何端口。

---

## 四、模块地图 `[PART P01..P25]`

> 说明：这是文档层面的 25 个模块分区，与 `README.md`、`AGENTS.md`、`SKILL.md` 的编号一致；源码文件顶部的 `[PART ...]` 注释可能使用更细的编号（例如 `IMP-1…IMP-6`、`P26…P30`、`P01b`），以文件注释为准。

| 编号 | 文件 | 核心职责 |
|---|---|---|
| **P01** | `src/types/studio.ts`、`src/types/plugin.ts` | 领域数据模型（场景/目录/排期/进度/复盘库/外观/AI）与 v2.0 插件、导入器、DSH Bridge 契约；`studio.ts` 统一转出 `plugin.ts` |
| **P02** | `src/types/ipc.ts`、`src/types/webview.d.ts` | `window.study.*` 安全通信接口契约与 `<webview>` 类型声明 |
| **P03** | `electron/main.ts` | 主进程入口：无边框窗口、单实例锁、WebView 会话权限与导航限制、只读本地媒体服务；把 IPC 注册与运行态托管交给 `registerAllIpcHandlers` |
| **P04** | `electron/preload.ts` | `contextBridge` 安全桥接层：`invoke` 白名单通道 + 事件订阅（插件变化、Bridge 指令、窗口状态、外部排期更新） |
| **P05** | `electron/store.ts` | `data/*.json` 原子持久化（tmp + rename）、`ensureDataDirs()`、`safeStorage` 加密 API Key、监听 `schedule.json` / `config.json` 外部修改（260ms 防抖） |
| **P06** | `electron/scanner.ts`、`electron/mp4Duration.ts`、`electron/bilibili.ts` | 本地视频 / PDF 递归扫描与归类；MP4 时长解析；B 站单视频 / 多 P / 合集 / `b23.tv` 链接解析与直达链接 |
| **P07** | `electron/scheduler.ts` | 自动排期、5 场景示例计划、AI JSON 计划校验导入、`mutateSchedulePlan` 顺延 / 改期、`buildScheduleFromTaskDraft` 草稿落盘 |
| **P08** | `src/lib/appearance.ts`、`src/lib/bilibiliAmbient.ts`、`src/index.css` | 实时外观引擎（明暗各 5 套配色、强调色、玻璃质感、圆角、字号密度）+ B 站 3 层动态环境光与专注净化注入器 + 全局视觉令牌 |
| **P09** | `src/lib/aiProviders.ts` | 通用 AI 引擎：OpenAI 兼容 SSE 流式客户端、网页 AI 预设、系统提示词、```` ```study-plan-json ```` 提取 |
| **P10** | `src/lib/scenes.ts`、`src/lib/format.ts`、`src/lib/motion.ts` | 5 大学习场景预设、常用网页学习工具预设、格式化与动效参数 |
| **P11** | `src/hooks/useStudioData.ts`、`src/hooks/useGestureDrawer.ts` | 前端单一状态中枢（乐观更新、自定义栏目、插件启用表、热重载、撤销）与抽屉手势 |
| **P12** | `src/App.tsx`、`src/components/TitleBar.tsx`、`src/components/SidebarRail.tsx` | 无边框应用外壳、可折叠导航（计划 / 放映室 / 资料与文档 / 复盘库 + 自定义栏目 + 用户插件）、工坊入口 |
| **P13** | `src/components/PlanWorkspaceView.tsx`、`VideoCinemaView.tsx`、`StudyReaderView.tsx`、`MistakesView.tsx`、`CustomTabView.tsx`、`RegionCaptureOverlay.tsx` | 四个核心栏目的视图：计划工作台（今日执行 / 计划总览 / 计划月历）、双模放映室、双栏 PDF 阅读器、复盘库、自定义栏目工作台与框选截屏 |
| **P14** | `src/components/AiDrawer.tsx` | 可拖拽调宽的通用 AI 助手抽屉：原生 API 流式对话、内嵌网页 / 本地 Agent、外部 Agent 文件协议三种接入 |
| **P15** | `src/components/SettingsView.tsx` | 悬浮毛玻璃偏好设置弹窗（外观工坊、排期目标、本地资料库、AI 接入、备份恢复） |
| **P16** | `src/components/OnboardingWizard.tsx` | 首次打开的一屏极简引导：选场景胶囊 + 贴 B 站链接 / 选本地文件夹 / 载入示例三选一，可直接跳过 |
| **P17** | `src/components/UnifiedImportModal.tsx` | 统一导入弹窗（四个 Tab + 共用排期确认区 + 草稿提交）；替代旧版多个独立导入弹窗 |
| **P18** | `src/components/TaskRescheduleModal.tsx` | 任务推后顺延、整体顺延、单条改期与任务增删改面板 |
| **P19** | `src/core/eventBus.ts`、`src/core/index.ts` | 强类型发布 / 订阅事件总线（单个订阅者异常被隔离）；`src/core/index.ts` 统一导出内核 |
| **P20** | `src/core/studyContext.ts` | 全局「当前学习上下文」（`activeNav / activeTask / activeLesson / activePdf / updatedAt`）；仅在 `dshAutoSync=true` 时以 400ms 节流同步给 DSH |
| **P21** | `src/core/pluginRegistry.ts`、`src/core/PluginErrorBoundary.tsx` | 内置插件定义与磁盘用户插件记录的注册表（槽位过滤、启用规则、React Hook）与插件级错误边界 |
| **P22** | `src/core/importerRegistry.ts` | 任务导入器按输入能力匹配（`matchTaskImporter`）、文件导入器按扩展名 / 目录能力分类（`classifyFileKind`） |
| **P23** | `src/importers/tasks/bilibiliImporter.ts`、`localCourseImporter.ts`、`textPlanImporter.ts`、`src/importers/files/defaultFileImporters.ts`、`src/importers/index.ts` | 内置任务导入器（B 站 / 本地课程 / 文本与 JSON 清单）与文件导入器（视频课程 / PDF / 计划文件 / 错题截图）；`registerBuiltinImporters()` 幂等注册 |
| **P24** | `electron/ipc/registerHandlers.ts`、`electron/services/fileImporter.ts`、`electron/services/pluginLoader.ts` | 主进程 IPC 注册中心（`registerCoreHandlers` / `registerImporterHandlers` / `registerPluginHandlers` / `registerDshBridgeHandlers` 与运行态托管）；文件导入路由；用户插件扫描 / 校验 / 脚手架 / 删除 / 350ms 目录监听 |
| **P25** | `src/plugins/builtinPlugins.ts`、`src/plugins/UserPluginView.tsx`、`src/components/WorkshopModal.tsx`、`src/plugins/dsh-bridge/dshPromptBuilder.ts`、`DshBridgePanel.tsx`、`dshWebviewPolish.ts`、`electron/services/dshBridge.ts`、`scripts/study-dsh-mcp.mjs` | 插件生态与可选 DSH 联动：5 个内置插件清单、用户插件沙箱视图（主题 / 上下文 `postMessage`）、工作台工坊、DSH 提示词构建（现造插件 / 今日复盘）、独立 Bridge 管理器与零依赖 MCP Server |

> 旧版 `TodayView` / `RoadmapView` 已合并为 `PlanWorkspaceView`，旧版独立导入弹窗由 `UnifiedImportModal` 取代，旧版「添加栏目」弹窗由 `WorkshopModal` 统一承载；新代码请不要再引用旧入口。

### 内置插件与事件

- `src/plugins/builtinPlugins.ts` 声明 5 个官方内置插件：`custom-boards`、`web-embeds`、`ai-assistant`、`timestamp-notes`（以上 `defaultEnabled: true`）、`dsh-bridge`（`defaultEnabled: false`）。`registerBuiltinPlugins()` 幂等注册。
- 启用优先级：`config.plugins.enabledPlugins[id]` 显式布尔值 > `manifest.defaultEnabled` > `builtin === true`。内置插件 id 永远优先于同名用户插件。
- 事件总线事件表（`StudyEventMap`）：`context:changed`、`task:toggled`、`lesson:seek`、`lesson:completed`、`note:added`、`mistake:added`、`plan:imported`、`files:dropped`、`dsh:send-context`、`plugin:reloaded`。

---

## 五、数据目录 `data/`

运行态数据全部位于 `data/`（可由环境变量 `STUDY_STUDIO_DATA_DIR` 覆盖，默认项目根目录下 `data/`；已被 `.gitignore` 忽略，**绝不提交**）。`ensureDataDirs()` 启动时创建 `data/`、`data/mistakes/`、`data/plugins/`。

| 路径 | 内容 | 写入方 / 监听行为 |
|---|---|---|
| `data/config.json` | `StudioConfig`：工作空间 / 场景 / 起止日期 / 每日时长 / `ratios` / `roots`（默认 `[]`）/ 外观 / `ai`（API Key 以 `enc:v1:` 前缀经 `safeStorage` 加密）/ `plugins{enabledPlugins, pluginSettings}` / `dshBridge{enabled:false, …}` | 主进程 + 前端；**外部修改自动热重载**（`watchExternalData`，260ms 防抖，忽略 1.2s 内的自身写入） |
| `data/catalog.json` | 扫描出的课程目录：`units`、`videos`、`books`、`stats` | 主进程扫描后写入 |
| `data/schedule.json` | `ScheduleData`：`days[].blocks[]`、`summary`、`updatedAt`、`updatedBy` | 主进程与外部 Agent；**外部修改自动热重载**（同上） |
| `data/schedule-undo.json` | 排期撤销快照 | 主进程（每次计划变更 / 外部导入前保存） |
| `data/progress.json` | `ProgressData`：`videoPositions`、`pdfPages`、`notes[]`（时间戳笔记，含 `source/webUrl/lessonTitle`）、`dailyFocusSec` | 主进程（播放进度、页码、笔记、专注秒数、MCP 写笔记）；**不监听外部修改** |
| `data/mistakes.json` + `data/mistakes/` | 复盘库条目 `MistakeItem[]` 与错题截图文件 | 主进程（界面与 MCP 写错题）；**不监听外部修改** |
| `data/ai-chats.json` | 通用 AI 抽屉最近对话（最多保留 80 条） | 主进程 |
| `data/custom-tabs.json` | 用户自定义笔记板的卡片：`Record<tabId, CustomBoardCard[]>` | 主进程（自定义侧栏栏目本体在 `config.json` 的 `customTabs`） |
| `data/plugins/<id>/` | **用户插件目录**：`manifest.json` + 入口文件（通常是 `index.html`，可带插件自有静态资源，但页面须自包含） | 用户 / AI 直接写入；主进程递归监听，**350ms 防抖后自动重扫并热重载**；也支持「工坊 → 新建空白 HTML 插件」生成脚手架 |
| `data/dsh-bridge-runtime.json` | **临时运行时文件**：`{ port, token, pid, projectDir, dataDir, updatedAt }`（仅本地 DSH Bridge 监听期间存在） | `DshBridgeManager` 启动时原子写入（权限 `0600`），停止 / 关闭联动 / 退出时删除；MCP 脚本据此发现端口与令牌 |
| `data/electron-profile/` | Chromium `userData`（WebView 登录态、缓存等） | 主进程在 `app.setPath('userData', …)` 中隔离到本地 |

> 注意：v2.0 的运行时数据只有上表这些。外部 Agent 修改 `progress.json` / `mistakes.json` 时请优先使用 MCP 工具（`study_add_note` / `study_add_mistake`）让主进程内存同步更新；若直接改文件，建议在客户端关闭时进行，避免被运行中的内存状态覆盖。

---

## 六、用户插件规范（`data/plugins/<id>/`）

### 6.1 生命周期

1. **扫描**：`electron/services/pluginLoader.ts` 的 `scanUserPlugins(mediaOrigin)` 遍历 `data/plugins/` 的**直接子目录**（跳过 `.` 开头目录、`node_modules`、符号链接），读取 `manifest.json` 并严格校验；无效插件也会返回记录（`valid:false` + `error`），在工作台展示失败原因。
2. **生成入口**：`html-widget` 的 `entryUrl` 指向本地媒体服务的只读 `/media?path=<index.html>` 地址（HTML 必须位于该插件目录内、为真实存在的普通文件，禁止符号链接与路径穿越）；`web` 的 `entryUrl` 即其 `http(s)` 的 `webUrl`。
3. **热加载**：`watchUserPlugins()` 用 `fs.watch(..., { recursive: true })` 监听插件目录（降级为非递归），**350ms 防抖**后重扫，主进程发送 `study:plugins-changed` → 渲染进程 `pluginRegistry.syncUserPlugins(records)` → 侧栏 / 工坊自动刷新。
4. **启用**：`config.plugins.enabledPlugins[id]` 显式值 > `manifest.defaultEnabled`（缺省 `true`）> 内置默认；只有 `valid === true` 且已启用的插件才会被槽位挂载。
5. **脚手架 / 删除**：`study:scaffoldUserPlugin` 仅能在 `data/plugins/<safeId>/` 下创建（`html-widget` 同时写入一个适配主题变量的默认 `index.html`）；`deleteUserPlugin` 只允许删除 `data/plugins/` 的直接子目录，拒绝 `..`、路径分隔符、符号链接；同时支持按目录名或 `manifest.id` 定位。

### 6.2 `manifest.json` 字段

| 字段 | 必填 | 规则 / 说明 |
|---|---|---|
| `id` | 是 | 字符串，正则 `/^[a-z0-9][a-z0-9._-]{0,63}$/i`（字母、数字、点、下划线、短横线，≤64 字符）。**约定用小写 kebab-case，并与目录名一致**；与内置插件同名会被跳过（内置优先） |
| `name` | 是 | 非空显示名 |
| `version` | 是 | 非空版本号，如 `"1.0.0"` |
| `description` | 是 | 字符串（可为空串，但字段必须存在） |
| `category` | 是 | `user`（用户插件固定用这个）/ `core-extension` / `learning-tool` / `ai-bridge` / `importer` |
| `slots` | 是 | 字符串数组，取值仅限：`sidebar`、`player-toolbar`、`reader-toolbar`、`task-action`、`importer`、`ai-drawer`、`workshop-card`；建议用户插件声明 `["sidebar", "workshop-card"]` |
| `entryType` | 否 | `html-widget`（推荐）/ `web` / `board` / `builtin`。缺省推断：有 `htmlFile` → `html-widget`；否则有 `webUrl` → `web`；否则 `board`。磁盘用户插件实际可独立渲染的入口为 `html-widget` 与 `web` |
| `htmlFile` | `html-widget` 必填 | 相对插件目录的入口 HTML，如 `"index.html"`；禁止绝对路径与 `..`，目标须为目录内真实存在的普通文件 |
| `webUrl` | `web` 必填 | 合法的 `http://` 或 `https://` 地址 |
| `author` | 否 | 作者字符串 |
| `defaultEnabled` | 否 | 布尔，缺省 `true` |
| `icon` | 否 | `bookmark` / `languages` / `code` / `notebook` / `globe` / `sparkles` / `checklist` / `layers` / `bot` / `puzzle` / `terminal` / `clock` / `video` / `file-text`（不合法会被忽略并回退默认图标） |
| `sidebarTitle` | 否 | 侧栏短标题（截断到 40 字符） |
| `keepAlive` | 否 | 布尔；页面切换时是否希望保持挂载（由宿主按需处理） |
| `tags` | 否 | 字符串数组（最多保留 16 个） |
| `builtin` | 否 | 磁盘插件上即使写了也会被强制置为 `false` |

示例（`data/plugins/vocab-flashcards/manifest.json`）：

```json
{
  "id": "vocab-flashcards",
  "name": "单词翻卡机",
  "version": "1.0.0",
  "description": "翻卡背单词：正面单词、背面释义与例句，可标记已掌握。",
  "author": "你",
  "defaultEnabled": true,
  "category": "user",
  "icon": "languages",
  "slots": ["sidebar", "workshop-card"],
  "sidebarTitle": "单词翻卡",
  "keepAlive": false,
  "entryType": "html-widget",
  "htmlFile": "index.html",
  "tags": ["单词", "翻卡"]
}
```

### 6.3 `html-widget` 运行环境与约束

- 宿主 **`src/plugins/UserPluginView.tsx`** 用 `<iframe sandbox="allow-scripts allow-forms allow-same-origin" src={entryUrl}>` 渲染，外层包裹 `PluginErrorBoundary`；无效插件显示校验原因与修复入口。
- **没有 Node / Electron / `require` / 文件系统权限**；不要尝试读写本地文件。需要新原生能力时只能走源码级插件（见 `AGENTS.md`）。
- **单文件、零构建、离线可用**：CSS / JS / SVG / 小图标请内联进 `index.html`，不依赖 npm、CDN、打包器或本地服务器。入口经 `/media?path=...` 返回，相对路径的额外资源文件不可依赖。
- 宽度自适应 **320px–760px** 的窄容器，高度撑满；不要出现横向滚动条。所有颜色使用注入的 CSS 变量（或 `color-mix()`），禁止硬编码纯黑 / 纯白底色，保证纯黑与浅色主题都可读。
- 轻量状态可用 `localStorage`（键名加插件 id 前缀，如 `vocab-flashcards:state`）。注意本地媒体服务每次启动使用随机端口，来源（origin）随之变化，**不要把 `localStorage` 当作跨重启的唯一持久化**；需要长期保存的数据请提示用户记录，或改走源码级持久化方案。

### 6.4 主题 CSS 变量与 `postMessage` 协议

协议常量与变量清单的唯一事实来源是 **`src/plugins/dsh-bridge/dshPromptBuilder.ts`**（`STUDY_PLUGIN_PROTOCOL`、`STUDY_PLUGIN_THEME_VARIABLES`），`UserPluginView.tsx` 与其共用。

**消息一览**（宿主 `iframe.contentWindow.postMessage(message, '*')`；消息只含主题变量与学习上下文，不含任何密钥 / Token）：

| 方向 | `type` | 载荷 | 时机 |
|---|---|---|---|
| 宿主 → 插件 | `study-studio:theme` | `{ type, theme: 'ink' \| 'paper', variables: Record<string,string> }` | iframe `load`、插件发 `ready`、外观 / 主题切换（监听根元素 `data-theme` / `data-surface` / `data-corners` / `data-reduced-effects` / `style` 变化）、以及加载后 120ms / 520ms 兜底重发 |
| 宿主 → 插件 | `study-studio:context` | `{ type, activeContext: ActiveStudyContextState \| null }` | iframe `load`、插件发 `ready`、学习上下文变化时、兜底重发 |
| 插件 → 宿主 | `study-studio:ready` | `{ type }` | 插件页面脚本就绪后发送，宿主收到后补发一次主题与上下文 |

**注入的 CSS 变量（18 个，以实际收到的键为准）**：

```
--surface-solid      卡片 / 面板实心底色
--surface-base       页面底色
--surface-elevated   浮层底色
--surface-subtle     轻量底色 / 悬停底
--ink-primary        主文字
--ink-secondary      次级文字
--ink-muted          弱化文字
--accent-primary     强调色
--accent-soft        强调色浅底
--accent-success     成功色
--border-subtle      弱边框
--border-strong      强边框
--m3-danger          危险色
--m3-danger-soft     危险色浅底
--tone-sage          鼠尾草绿辅助色
--tone-ochre         赭黄辅助色
--radius-card        卡片圆角
--font-sans          字体族
```

`theme` 取值：`ink`（深色 / 纯黑默认）或 `paper`（浅色），由宿主根元素 `data-theme` 决定。

**`activeContext` 结构**（除 `activeNav`、`updatedAt` 外均可缺省，插件必须做防御）：

```json
{
  "activeNav": "plan | video | study | mistakes | custom:xxx | plugin:xxx",
  "activeTask": {
    "date": "2026-12-28",
    "blockId": "day_2026-12-28_1",
    "title": "当前任务标题",
    "subtitle": "可选说明",
    "webUrl": "可选课程链接",
    "videoIds": ["可选本地视频 id"],
    "bookId": "可选 PDF id"
  },
  "activeLesson": {
    "source": "local | bilibili",
    "id": "视频 / 课程 id",
    "title": "课程标题",
    "url": "可选链接",
    "currentSec": 123,
    "durationSec": 900
  },
  "activePdf": { "bookId": "book_xxx", "title": "讲义标题", "page": 12 },
  "updatedAt": "2026-12-28T12:00:00.000Z"
}
```

**插件端接入模板**（把 `my-plugin` 换成你的插件 id；完整可运行示例见 `AGENTS.md` 与 `SKILL.md`）：

```html
<style>
  :root {
    --ss-bg: var(--surface-base, #050507);
    --ss-card: var(--surface-solid, #141519);
    --ss-ink: var(--ink-primary, #F7F7F9);
    --ss-muted: var(--ink-muted, #7C7F88);
    --ss-accent: var(--accent-primary, #6B9BF5);
    --ss-soft: var(--accent-soft, rgba(107, 155, 245, 0.14));
    --ss-border: var(--border-subtle, rgba(255, 255, 255, 0.075));
    --ss-radius: var(--radius-card, 18px);
    --ss-font: var(--font-sans, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', sans-serif);
  }
  html, body { height: 100%; margin: 0; background: var(--ss-bg); color: var(--ss-ink); font-family: var(--ss-font); }
</style>
<script>
  (function () {
    'use strict';
    var latestContext = null;

    function applyTheme(payload) {
      var vars = (payload && payload.variables) || {};
      Object.keys(vars).forEach(function (key) {
        if (key.indexOf('--') === 0) document.documentElement.style.setProperty(key, vars[key]);
      });
      document.documentElement.dataset.theme = (payload && payload.theme) || 'ink';
    }

    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'study-studio:theme') applyTheme(data);
      if (data.type === 'study-studio:context') {
        latestContext = data.activeContext || null;
        if (typeof window.updateFromContext === 'function') window.updateFromContext(latestContext);
      }
    });

    window.studyPlugin = { get context() { return latestContext; } };
    window.parent.postMessage({ type: 'study-studio:ready' }, '*');
  })();
</script>
```

> 约定：在 `<head>` 或 `:root` 中给所有 `--ss-*` 自定义属性写好 `${宿主变量, 兜底值}`，这样即使首帧消息还没到达也能正确显示；收到 `study-studio:theme` 后把 `variables` 里的 `--*` 写到 `document.documentElement.style`。

---

## 七、可选扩展：DSH 联动引擎是怎么接的

- **默认静默**：`createDefaultDshBridgeConfig()` 为 `{ enabled: false, mode: 'auto-detect', manualUrl: '', workspacePath: '', enableLocalBridge: true, bridgePort: 17862, autoSyncContext: true }`。`DshBridgeManager.syncWithConfig()` 只在 `enabled && enableLocalBridge` 时启动；否则关闭监听并清理本项目遗留的陈旧运行时文件。`dsh-bridge` 内置插件默认 `defaultEnabled: false`。
- **本地 Token Bridge**（`electron/services/dshBridge.ts`）：仅监听 `127.0.0.1`；每次启动生成 `crypto.randomBytes(24)` 的会话 Token；请求端口被占用 / 无权限时自动改用随机空闲端口；所有 `/api/*` 要求 `Authorization: Bearer <token>`，仅 `/health` 公开。端点：

  | 方法 | 路径 | 作用 |
  |---|---|---|
  | GET | `/health` | 公开存活检查 `{ ok: true, app: 'study-studio' }` |
  | GET | `/api/context` | 当前学习上下文 + 今日统计（专注秒数、完成块数、任务列表） |
  | GET | `/api/schedule` | 完整 `ScheduleData` |
  | GET | `/api/plugins` | 用户插件记录列表与 `pluginsDir` |
  | POST | `/api/command` | 下发 `jump-lesson` / `add-note` / `open-tab` / `toast` 指令给渲染进程 |
  | POST | `/api/notes` | 直接写入一条时间戳笔记（缺省使用当前课程与播放秒数） |
  | POST | `/api/mistakes` | 直接写入一条复盘库条目（缺省 `stage=foundation`、`source=其他`、`unitLabel=DSH 助手`） |
- **运行时文件**：`data/dsh-bridge-runtime.json`（`DATA_DIR` 下），字段 `port / token / pid / projectDir / dataDir / updatedAt`；先写临时文件再 `rename`，POSIX 下 `chmod 0600`；`stop()` 时只有确认文件属于本次会话（或属于已退出的旧进程）才删除。
- **上下文同步**：`StudyContextProvider` 的 `dshAutoSync` 为 `true` 时，上下文变化以 400ms 节流经 `window.study.syncActiveContext()` → `registerDshBridgeHandlers` → `bridge.syncActiveContext()`；只保存在主进程内存中。
- **MCP Server**（`scripts/study-dsh-mcp.mjs`）：零第三方依赖，Node.js ≥ 20；stdio JSON-RPC 2.0；工具：`study_get_context`、`study_get_schedule`、`study_jump_lesson`、`study_add_note`、`study_add_mistake`。它只读取 `STUDY_STUDIO_DATA_DIR`（若设置）下的 `dsh-bridge-runtime.json`，否则读仓库 `../data/dsh-bridge-runtime.json`；找不到文件或 Bridge 未运行时会返回可读的中文提示而不是崩溃；诊断日志只写 `stderr`。
- **Skill 安装**：`installDshSkill(projectDir)` 把 `skills/study-studio-assistant/SKILL.md` 复制到 `~/.dsh/skills/study-studio-assistant/SKILL.md`；`uninstallDshSkill()` 只删除这个技能目录（符号链接仅删除链接本身）。
- **DSH 面板与提示词**：`src/plugins/dsh-bridge/DshBridgePanel.tsx` 是嵌入工坊的受控面板；`dshPromptBuilder.ts` 生成两类指令——`buildDshCreatePluginPrompt()`（让 DSH 现造一个零编译 `html-widget` 用户插件，包含主题 / 上下文协议与完成自检清单）与 `buildDshDailyReviewPrompt()`（基于今日上下文、时间戳笔记、错题生成 600 字以内复盘，只读不写文件）。`dshWebviewPolish.ts` 只对嵌入的 DSH 抽屉当前 WebView 会话注入样式与防打扰脚本，不改 DSH 源码与安装目录。

---

## 八、改造速查：「我想改 XX，打开哪个文件？」

| 我想改什么 | 打开哪个文件 | 找哪一块 |
|---|---|---|
| 导航名称 / 学习场景预设 / 推荐栏目 | `src/lib/scenes.ts`、`src/components/SidebarRail.tsx` | `STUDY_SCENES` 的 `navLabels` 与侧栏导航项（v2.0 核心四栏目：`plan` / `video` / `study` / `mistakes`） |
| 一屏新手引导 | `src/components/OnboardingWizard.tsx` | `SCENE_PILLS`、三张开始卡片与跳过回调 |
| 统一导入器（来源 / 确认区 / 新 Tab） | `src/components/UnifiedImportModal.tsx`、`src/importers/`、`src/core/importerRegistry.ts` | `IMPORT_TABS`、各导入器描述符、`registerBuiltinImporters()` |
| 导入器或文件导入行为 | `src/importers/tasks/*.ts`、`src/importers/files/defaultFileImporters.ts`、`electron/services/fileImporter.ts` | `TaskImporterDescriptor.resolve`、`FileImporterDescriptor`、`importFilesIntoStudio()` |
| 用户插件校验、脚手架、热加载 | `electron/services/pluginLoader.ts`、`src/plugins/UserPluginView.tsx` | `scanPluginDirectory()`、`watchUserPlugins()`（350ms）、`STUDY_PLUGIN_PROTOCOL` 使用方 |
| 用户插件主题变量 / 上下文消息协议 / DSH 提示词 | `src/plugins/dsh-bridge/dshPromptBuilder.ts` | `STUDY_PLUGIN_THEME_VARIABLES`、`STUDY_PLUGIN_PROTOCOL`、`buildDshCreatePluginPrompt()`、`buildDshDailyReviewPrompt()` |
| 内置插件清单 / 工坊界面 | `src/plugins/builtinPlugins.ts`、`src/components/WorkshopModal.tsx` | `BUILTIN_PLUGIN_MANIFESTS`、`tabs`（扩展与插件 / 添加侧栏小工具 / DSH 联动引擎）、`BUILTIN_ICON_MAP` |
| DSH 联动开关 / 端口 / 面板 / MCP | `electron/services/dshBridge.ts`、`src/plugins/dsh-bridge/DshBridgePanel.tsx`、`scripts/study-dsh-mcp.mjs` | `DshBridgeManager`、端点处理、`TOOLS`、`runtimeFileCandidates()` |
| 任务推后顺延与改期 | `electron/scheduler.ts`、`src/components/TaskRescheduleModal.tsx` | `mutateSchedulePlan()` 与弹窗快捷顺延按钮 |
| B 站链接解析、自动拆课或环境光 | `electron/bilibili.ts`、`src/lib/bilibiliAmbient.ts` | `resolveBiliCourse()`、`buildScheduleFromBiliCourse()`、注入脚本中的 3 层 `layerConfigs` |
| 放映室倍速 / 快捷键 / 时间戳笔记 / 本地氛围光 | `src/components/VideoCinemaView.tsx` | `SPEED_OPTIONS`、`onKeyDown`（`N` 打开笔记、Space、←/→）、`noteTarget`、两块 ambient canvas |
| 外观默认颜色 / 新增色板 | `src/lib/appearance.ts`、`src/index.css` | `LIGHT_PALETTES` / `DARK_PALETTES` / `ACCENT_PRESETS` 与全局 CSS 变量 |
| 通用 AI 默认厂商 / 提示词 / 计划提取 | `src/lib/aiProviders.ts` | `AI_PROVIDER_PRESETS`、`WEB_AI_PRESETS`、`DEFAULT_SYSTEM_PROMPT`、`extractStudyPlanJson()` |
| AI 聊天框界面 | `src/components/AiDrawer.tsx` | 按 `api` / `webview` / `agent` 三种模式分块 |
| 文件夹扫描归类规则 | `electron/scanner.ts` | `inferStage()` / `inferVideoKind()` / `inferBookCategory()` |
| 自动排期算法或示例日程 | `electron/scheduler.ts` | `generateSchedule()` / `createSampleSchedule()` / `buildScheduleFromTaskDraft()` |
| 新增 IPC / 主进程能力 | `src/types/ipc.ts` → `electron/preload.ts` → `electron/ipc/registerHandlers.ts` | 契约 → `invoke` 桥接 → `ipcMain.handle`（按 core / importer / plugin / dshBridge 域注册） |
| 媒体服务白名单 / MIME / WebView 权限 | `electron/main.ts` | `isPathAllowedForMedia()`、`MEDIA_MIME_MAP`、`ALLOWED_WEBVIEW_PERMISSIONS` |
| 客户端图标 | `assets/icon.svg` | 改完终端跑 `npm run icon` 重生成 `.png` / `.ico` |

---

## 九、改完代码后怎么让改动生效？

- **平时调试改 UI / 主进程**：`npm run dev`（先用 esbuild 构建主进程与 preload，再并行 Vite HMR 与 Electron）。
- **只改用户插件（`data/plugins/<id>/`）**：保存即可，350ms 防抖后自动热重载，无需构建或重启。
- **改完源码打包正式运行**：

  ```bash
  npm run typecheck   # 同时检查 Renderer（tsconfig.json）与 Electron Main（tsconfig.electron.json）
  npm test            # Node 原生 node:test 核心逻辑测试
  npm run build       # Vite 构建 dist/，esbuild 构建 dist-electron/{main,preload}.cjs
  npm start           # 启动最新客户端
  ```

- **Windows 独立安装包**：`npm run dist:win`（electron-builder）。自编译、未购买商业代码签名证书的 `.exe`，首次运行 SmartScreen 可能提示「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」即可。
