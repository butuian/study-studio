# AGENTS.md — AI Deployment & Autonomous Customization Playbook

> 本文件专为 AI Agents（腾讯 WorkBuddy / OpenClaw / DeepSeek Harness / Claude Code / Codex / Cursor / Aider 等）编写。  
> 当用户让你「部署 Study Studio」或「把 Study Studio 改造成某门学科/考试/技能专属客户端」时，**请先完整阅读本文件再动代码**。

> **WorkBuddy / OpenClaw 用户提示**：仓库已内置标准技能文件 `skills/study-studio-assistant/SKILL.md`，可直接导入使用。

---

## 1. 一分钟部署与校验命令

```bash
npm install
npm run typecheck   # 同时检查 Renderer (tsconfig.json) 与 Electron Main (tsconfig.electron.json)
npm test            # 运行核心逻辑单元测试（Node 原生 node:test，无需额外依赖）
npm run build       # Vite 构建 dist/ + esbuild 构建 dist-electron/{main,preload}.cjs
npm run dist:win    # 使用 electron-builder 构建 Windows 独立安装包与便携版到 release/
npm start           # 启动生产构建桌面端
```

- 仅改前端样式或 React 组件：`npm run typecheck && npm run build:renderer`
- 改了 `electron/*.ts`：`npm run typecheck && npm run build`
- 改了 `assets/icon.svg`：`npm run icon`（自动生成 512px PNG 与 Windows 原生 32 位 DIB+PNG 混合 `.ico`）

---

## 2. 零踩坑架构铁律（修改前必读）

1. **严格遵守 Electron 三层边界**：
   - 渲染进程 (`src/`) 禁用 `nodeIntegration`，**绝不要**在 `src/` 里直接 `import fs`。
   - 新增本地文件/系统能力时，严格按 3 步同步修改：
     `src/types/ipc.ts` → `electron/preload.ts` (`window.study.*`) → `electron/main.ts` (`ipcMain.handle('study:...')`)。
2. **个人数据绝不进仓库**：
   - 运行时数据全部存放在 `data/`（已被 `.gitignore` 忽略）：`config.json` / `catalog.json` / `schedule.json` / `schedule-undo.json` / `progress.json` / `mistakes.json` / `ai-chats.json` / `custom-tabs.json` / `resources.json`。
   - 默认 `config.roots` 必须保持 `[]`，不得写死本机磁盘路径或 API Key。
3. **Windows 原生 `<select>` 防白底白字**：
   - `src/index.css` 已全局声明 `color-scheme` 与 `select option` 实心背景色，新增 `<select>` 时不要用行内透明背景覆盖 `<option>`。
4. **Windows `.ico` 编码规范**：
   - `scripts/build-icon.mjs` 已为 `<256px` 帧写入 32 位 BGRA DIB、为 `256px` 帧写入 PNG；如需改图标只需改 `assets/icon.svg` 再跑 `npm run icon`。
5. **外部 Agent 改写排期协议**：
   - 你无需改代码即可帮用户定制学习计划：直接按 `docs/SCHEDULE_SCHEMA.md` 写入 `data/schedule.json`，`electron/store.ts` 的 `watchExternalData()` 会自动检测并通知前端热刷新（且自动保留撤销快照）。

---

## 3. 常见自主改造场景速查表（Recipe Map）

| 用户需求 | 需要修改的零件 | 关键改动点 |
|---|---|---|
| **定制成某考试专属版**（如英语二 / 431 / CPA / CS61B） | `electron/scanner.ts`、`src/lib/format.ts`、`electron/store.ts` | 修改 `STAGE_META` 阶段文案；在 `scanner.ts` 的 `inferStage`/`inferVideoKind`/`inferBookCategory` 加入该课程的目录命名规则；在 `createDefaultConfig()` 调整 `workspaceName`、`goalTitle`、`ratios`。 |
| **新增一个学习场景预设**（如「音乐乐理」/「医学临床」） | `src/types/studio.ts`、`src/lib/scenes.ts`、`electron/store.ts`、`electron/scheduler.ts` | 在 `StudySceneId` 与 `VALID_SCENES` 添加场景 ID，在 `STUDY_SCENES` 配置导航文案/推荐栏目，在 `createSampleSchedule` 增加对应 7 天示例。 |
| **新增一个自定义侧栏页面**（如「单词翻卡机」/「番茄统计」） | `src/types/studio.ts`、`SidebarRail.tsx`、`App.tsx`、新建 `src/components/XxxView.tsx` | 轻量笔记板/网页工具可直接写入 `data/config.json` 的 `customTabs` 无需改代码；如需独立交互页面，在 `CoreNavTab` 加入新 ID，在 `SidebarRail.tsx` 注册图标，并在 `App.tsx` 挂载（统一容器宽 `max-w-[1120px] px-8`）。 |
| **接入新的 AI 厂商或本地模型** | `src/lib/aiProviders.ts` | 往 `AI_PROVIDER_PRESETS` 添加 `{ id, name, apiBaseUrl, defaultModel, requiresKey, hint }`，同步在 `src/types/studio.ts` 的 `AiProviderPreset` 与 `electron/store.ts` 的 `VALID_AI_PRESETS` 加同名 ID。 |
| **改内置 AI 聊天框架（如接入 Vercel AI SDK / MCP / Markdown 渲染器）** | `src/components/AiDrawer.tsx`、`src/lib/aiProviders.ts` | `AiDrawer.tsx` 完全独立于主工作区，只需保留 `AiDrawerProps` 接口即可整块替换为任意聊天 UI 框架。 |
| **新增页面配色预设** | `src/lib/appearance.ts`、`src/types/studio.ts`、`electron/store.ts` | 往 `LIGHT_PALETTES` 或 `DARK_PALETTES` 追加一套 CSS 变量表，并在 `LightPaletteId`/`DarkPaletteId` 及 `store.ts` 白名单登记 ID。 |
| **修改排期算法**（如按周循环/艾宾浩斯自动插复习块） | `electron/scheduler.ts` | 修改 `generateSchedule()`，保持返回结构满足 `ScheduleData` 且调用 `computeScheduleSummary()`。 |
| **新增可扫描的文件类型**（如 `.md` / `.epub` / `.mp3`） | `electron/scanner.ts`、`electron/main.ts` | 在 `scanner.ts` 扩展后缀集合，并在 `electron/main.ts` 的 `MEDIA_MIME_MAP` 注册 MIME 类型。 |

---

## 4. 零件编号全索引

- `P01` `src/types/studio.ts` — 领域数据模型
- `P02` `src/types/ipc.ts` & `src/types/webview.d.ts` — IPC 契约与 Webview 声明
- `P03` `electron/main.ts` — 主进程窗口、HTTP Range 媒体服务、IPC 处理器、文件监听
- `P04` `electron/preload.ts` — `window.study` 安全桥接
- `P05` `electron/store.ts` — `data/*.json` 原子存储与外改检测
- `P06` `electron/scanner.ts`, `electron/mp4Duration.ts` & `electron/bilibili.ts` — 本地音视频/PDF 扫描、MP4 时长解析与 B 站多 P/合集自动排期
- `P07` `electron/scheduler.ts` — 自动排期、示例计划、AI JSON 计划校验导入
- `P08` `src/lib/appearance.ts`, `src/lib/bilibiliAmbient.ts` & `src/index.css` — 主题/配色/玻璃质感 + B 站多层动态环境光与专注净化注入器
- `P09` `src/lib/aiProviders.ts` — OpenAI 兼容流式请求、提示词构造与 `study-plan-json` 提取
- `P10` `src/lib/scenes.ts`, `src/lib/format.ts` & `src/lib/motion.ts` — 5 大学习场景预设、常用网页工具预设、格式化与动效参数
- `P11` `src/hooks/useStudioData.ts` & `useGestureDrawer.ts` — 状态管理与抽屉手势
- `P12` `src/App.tsx`, `TitleBar.tsx`, `SidebarRail.tsx` — 桌面应用外壳
- `P13` `TodayView.tsx`, `VideoCinemaView.tsx`, `StudyReaderView.tsx`, `ResourceHubPanel.tsx`, `RoadmapView.tsx`, `MistakesView.tsx`, `CustomTabView.tsx`, `RegionCaptureOverlay.tsx` — 核心视图、资料搜索与网盘导入、自定义栏目工作台与框选截屏
- `P14` `src/components/AiDrawer.tsx` — 三模通用 AI 助手抽屉
- `P15` `src/components/SettingsView.tsx` — 悬浮偏好设置弹窗
- `P16` `src/components/OnboardingWizard.tsx` — 首次打开 5 步交互式新手引导弹窗（含功能导览、DSH/Claude Code/Codex 部署指南、常驻网页勾选）
- `P17` `src/components/AddTabModal.tsx` — 「+ 添加栏目」弹窗与 AI 自主定制窗口指令入口
- `P18` `src/components/TaskRescheduleModal.tsx` — 可推后延迟的任务修改与顺延面板
- `P19` `src/components/BiliImportModal.tsx` — B 站链接识别与自动拆课排期弹窗
