# Study Studio

> **Local-first, AI-extensible desktop self-study workbench** — built with Electron, React 19, TypeScript, Tailwind CSS v4, and Motion.  
> **本地优先、零个人数据锁定、支持任意 AI 接入定制学习计划的开源桌面学习工作台。**

![Study Studio 零文件开箱引导](./docs/screenshots/onboarding.png)

![Study Studio 通用三模 AI 助手侧栏](./docs/screenshots/ai-drawer.png)

---

## 核心特性 / Highlights

- **零个人文件开箱即用（Zero-File & Local-First）**：仓库不含任何个人课程或隐私数据。首次打开支持三种起步方式：**一键选择本地课程文件夹自动排期**、**让 AI 定制计划**、或**载入 7 天示例日程体验**。
- **通用三模 AI 助手侧栏（Universal Pluggable AI）**：
  1. **原生 OpenAI 兼容 API 对话**：开箱支持 DeepSeek / OpenAI / OpenRouter / 硅基流动 / **Ollama 本地离线模型** / 任意兼容代理；支持流式输出、**截题图多模态问答**，以及从 AI 回复中自动识别 ` ```study-plan-json ` 代码块并**一键应用为学习计划**（带一键撤销）。
  2. **网页 / 本地 Agent 内嵌（`<webview>`）**：支持预加载任意网页 AI 或本地 Agent GUI（DeepSeek 网页版、ChatGPT、Claude、Kimi、Open WebUI、DeepSeek Harness 等），遇题自动将上下文注入输入框。
  3. **外部 Agent 文件协议桥接**：面向 Claude Code / Codex / Cursor / DeepSeek Harness 等编程 Agent，直接读写 `data/schedule.json` 即时热重载。
- **沉浸式「放映室」**：本地 HTTP Range 流媒体播放，支持倍速/断点续播/快捷键，实装 **双层 64×36 Canvas 实时边缘扩散氛围光（Ambient Edge Glow）** 与「截当前帧问 AI」。
- **双栏资料阅读器 + 艾宾浩斯错题本**：支持 PDF 单/双栏对照、框选区域截题问 AI 并自动收入错题本（3 → 7 → 14 → 30 天复盘节奏）。
- **悬浮外观工坊（`Ctrl+,`）**：浅色 5 套 + 深色 5 套独立页面配色预设 + 自定义调色盘、6 套强调色、3 档玻璃材质、圆角/字号/密度、放映室光晕浓度与「按住预览」透视。
- **全零件模块化标注（AI-Friendly & Beginner-Readable）**：每个源文件顶部都标有 `[PART P01..P15]` 职责与改造指南，并附带 [AGENTS.md](./AGENTS.md) 与 [ARCHITECTURE.md](./ARCHITECTURE.md)，方便人类学习源码或其他 AI 直接部署与二次定制。

---

## 快速启动 / Quick Start

要求：**Node.js >= 20**（Windows / macOS / Linux 均可）

```bash
# 1. 克隆仓库
git clone https://github.com/<your-username>/study-studio.git
cd study-studio

# 2. 安装依赖
npm install

# 3. 编译并启动桌面端
npm run build
npm start
```

开发热更新模式（前端 Vite HMR + Electron）：

```bash
npm run dev
```

类型检查与重绘图标：

```bash
npm run typecheck
npm run icon
```

---

## 项目零件地图 / Modular Parts Map

| 零件编号 | 文件路径 | 核心职责 |
|---|---|---|
| **P01** | `src/types/studio.ts` | 前后端共享的领域数据结构（课程/排期/错题/外观/AI） |
| **P02** | `src/types/ipc.ts` | `window.study.*` 安全通信接口契约 |
| **P03** | `electron/main.ts` | Electron 主进程、本地流媒体 HTTP 服务、系统选目录、文件热更新 |
| **P04** | `electron/preload.ts` | `contextBridge` 隔离安全桥接层 |
| **P05** | `electron/store.ts` | 本地 `data/*.json` 原子持久化与外部修改监听 |
| **P06** | `electron/scanner.ts` | 通用本地视频/PDF 递归扫描与目录自动分组 |
| **P07** | `electron/scheduler.ts` | 自动排期算法、低电量保底、AI JSON 计划校验导入 |
| **P08** | `src/lib/appearance.ts` & `src/index.css` | 实时外观引擎（页面配色/自定义色盘/玻璃质感/圆角/光晕） |
| **P09** | `src/lib/aiProviders.ts` | OpenAI 兼容 SSE 流式客户端、`study-plan-json` 解析器 |
| **P10** | `src/lib/format.ts` & `src/lib/motion.ts` | 阶段标签、日期时长格式化与物理弹簧动效参数 |
| **P11** | `src/hooks/useStudioData.ts` | 前端单一状态中枢（乐观更新、热重载、撤销） |
| **P12** | `src/App.tsx`, `TitleBar.tsx`, `SidebarRail.tsx` | 无边框桌面外壳、可折叠中轴对齐侧栏、精简提示条 |
| **P13** | `TodayView` / `VideoCinemaView` / `StudyReaderView` / `RoadmapView` / `MistakesView` | 五大核心学习页面 + 框选截题遮罩 |
| **P14** | `src/components/AiDrawer.tsx` | 通用三模 AI 助手右侧抽屉 |
| **P15** | `src/components/SettingsView.tsx` | 悬浮毛玻璃偏好设置窗口 |

---

## 进阶文档 / Documentation

- **[ARCHITECTURE.md](./ARCHITECTURE.md)**：给新手看的客户端理论入门与代码拆解地图（彻底告别黑箱）。
- **[AGENTS.md](./AGENTS.md)**：给其他 AI Agent（Claude Code / Codex / Cursor / DeepSeek Harness）看的一键部署与自主二次改造手册。
- **[docs/SCHEDULE_SCHEMA.md](./docs/SCHEDULE_SCHEMA.md)**：AI 定制学习计划的标准 JSON 协议与示例（见 `templates/schedule.example.json`）。

---

## License

[MIT](./LICENSE)
