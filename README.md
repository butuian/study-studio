# Study Studio

> **Universal, Local-First, AI-Extensible Desktop Learning Workbench** — built with Electron, React 19, TypeScript, Tailwind CSS v4, and Motion.  
> **不只是应试——面向语言学习、技能编程、学术科研、考试考证与个人成长的通用 AI 桌面学习工作台。开箱支持豆包、WorkBuddy、DeepSeek、Kimi、通义千问、腾讯元宝与 Ollama，支持自由加栏目或让 AI 自主定制新窗口。**

![Study Studio 4 步交互式新手引导与通用多场景工作台](./docs/screenshots/onboarding.png)

![Study Studio 豆包/国内主流 AI 侧栏与自定义栏目工作台](./docs/screenshots/ai-drawer.png)

---

## 核心特性 / Highlights

### 1. 通用多场景工作台（不限于应试）
内置 **5 套学习场景预设**，在首次新手引导或设置中随时切换，侧边栏名称、任务标签、复盘库文案与 7 天示例日程自动贴合你的学习方式：
- **语言学习（Language Studio）**：视听放映室 / 精读材料 / 生词与句型复盘库 + 推荐「词句速记板」与内嵌「剑桥词典」
- **技能与编程实战（Dev & Skill Studio）**：教程放映室 / 文档手册 / 踩坑笔记 + 推荐「项目任务看板」与内嵌「MDN 文档」
- **阅读与学术科研（Research Studio）**：讲座放映室 / 文献书库 / 摘录与灵感 + 推荐「论文大纲与灵感」与内嵌「Google Scholar」
- **考试与考证冲刺（Exam Studio）**：放映室 / 讲义与习题 / 错题本 + 艾宾浩斯 3→7→14→30 天二刷提醒
- **通用自驱学习（Study Studio）**：跨学科自学、副业技能与个人成长管理

### 2. 4 步交互式新手引导 + AI 一键上传/创建计划
首次打开自动弹出 **4 步引导向导**（随时可点左下角指南针图标重新打开）：
1. **选学习场景** → 工作台瞬间切换到对应领域术语；
2. **一键接入顺手的 AI** → 免 Key 网页版、API 或本地 Agent 任选；
3. **通过 AI 上传 / 创建你的第一份计划**：
   - **① 一键复制标准提示词**（自动带好你的场景、日期与 JSON 格式约定）；
   - **② 发给豆包 / Kimi / DeepSeek / 通义千问 / WorkBuddy**，顺手把你的课表截图、PDF 教材目录或书单直接上传给 AI；
   - **③ 上传计划文件（支持 `.json` / `.md` / `.txt`）或直接整段粘贴 AI 回复**，客户端自动提取 ```` ```study-plan-json ```` 并导入日程（支持一键撤销）；
   - 同时也支持**导入本地视频/PDF 文件夹自动排期**或**载入场景 7 天示例**立即体验。
4. **自由定制工作台** → 一键添加场景推荐栏目，或复制指令让 AI 替你开发专属新窗口。

### 3. 全面适配中国常用 AI（豆包 / WorkBuddy / DeepSeek / Kimi / 通义 / 元宝）
右侧可拖拽调宽的 **通用三模 AI 侧栏** 零厂商锁定，支持三种最顺手的接入方式：

| 接入方式 | 适合哪些 AI | 核心体验 |
|---|---|---|
| **网页内嵌（零配置免 API Key）** | **豆包网页版**、**DeepSeek 网页版**、**Kimi**、**通义千问**、**腾讯元宝**、智谱清言、ChatGPT、Claude、Open WebUI | 右侧栏顶部一键切换国内常用网页 AI，免费登录、可直接上传大纲 PDF/截图，配「复制计划提示词」+「上传计划文件」快捷条 |
| **原生 OpenAI 兼容 API** | **豆包（火山方舟 Ark）**、**DeepSeek**、**通义千问（百炼）**、**Kimi（月之暗面）**、**智谱 GLM**、**硅基流动**、**Ollama 本地离线**、OpenAI、OpenRouter | 原生流式对话 + 截题图多模态识图 + 自动识别 AI 回复里的学习计划**一键写入日程** |
| **本地 Agent 协同（直改文件 + 写新功能）** | **腾讯 WorkBuddy（国产小龙虾）**、**DeepSeek Harness**、**Claude Code**、**Codex**、**Cursor** | 内置标准技能文件 [`skills/study-studio-assistant/SKILL.md`](./skills/study-studio-assistant/SKILL.md)，支持直接读写 `data/schedule.json` 自动热重载，甚至可在微信里给 WorkBuddy 发消息改电脑上的学习计划 |

### 4. 像搭积木一样扩展工作台（手动加栏目 + AI 自主定制窗口）
- **自己手动添加栏目（3 秒搞定）**：点击左侧导航栏 **「+ 添加栏目」**，随时新增两种通用形态：
  - **自由清单 / 笔记板**：单词速记、口语打卡、项目任务看板、论文灵感卡片（持久化到 `data/custom-tabs.json`，支持一键「问 AI 展开」）；
  - **内嵌任意网页工具**：内置一键预设（剑桥词典、AnkiWeb 闪卡、多邻国、Excalidraw 白板、B 站学习区、飞书文档、Notion、GitHub），也可填任意网址常驻侧栏。
- **让 AI 自主开发专属新窗口**：每个源文件都标好了 `[PART P01..P17]` 并配有 [AGENTS.md](./AGENTS.md) 与 [ARCHITECTURE.md](./ARCHITECTURE.md)。点击新手引导、侧栏或设置里的 **「复制 AI 定制窗口指令」** 发给 WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor，AI 就能按统一液态玻璃视觉体系直接替你开发「背单词翻卡机」「番茄统计图表」「代码练习沙盒」等全新原生窗口！

### 5. 沉浸式放映室、双栏 PDF 阅读器与悬浮外观工坊
- **放映室**：本地 HTTP Range 流媒体播放，支持倍速/断点续播、**双层 64×36 Canvas 实时边缘氛围光**与「截当前帧问 AI」。
- **双栏资料阅读器 + 艾宾浩斯复盘库**：支持 PDF 单/双栏对照、框选区域截屏问 AI 并自动收入复盘库（3 → 7 → 14 → 30 天节奏）。
- **悬浮外观工坊（`Ctrl+,`）**：浅色 5 套 + 深色 5 套独立页面配色 + 自定义调色盘、6 套强调色、3 档玻璃材质、圆角/字号/密度与「按住预览」透视。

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

## WorkBuddy / 本地 Agent 技能接入指南

如果你正在使用 **腾讯 WorkBuddy（国产小龙虾）**、OpenClaw、DeepSeek Harness 或 Claude Code：
1. 将本仓库中的 [`skills/study-studio-assistant/SKILL.md`](./skills/study-studio-assistant/SKILL.md) 导入或放到 Agent 的技能目录；
2. 告诉 Agent 你的 `study-studio` 项目路径（软件里的「复制提示词」和「复制 AI 定制窗口指令」已自动附带路径）；
3. 此后你可以直接对 WorkBuddy 说：
   - *“把这份雅思阅读大纲排成未来 14 天的学习计划写入 Study Studio”*
   - *“今天有点累，帮我把 Study Studio 今天的任务砍掉一半并顺延到明天”*
   - *“帮我往 Study Studio 左侧新增一个带翻转卡片和发音按钮的「英语单词本」窗口”*

---

## 项目零件地图 / Modular Parts Map

| 零件编号 | 文件路径 | 核心职责 |
|---|---|---|
| **P01** | `src/types/studio.ts` | 前后端共享的领域数据结构（多场景/自定义栏目/排期/复盘库/外观/AI） |
| **P02** | `src/types/ipc.ts` | `window.study.*` 安全通信接口契约 |
| **P03** | `electron/main.ts` | Electron 主进程、本地流媒体 HTTP 服务、系统选目录/上传计划文件、文件热更新 |
| **P04** | `electron/preload.ts` | `contextBridge` 隔离安全桥接层 |
| **P05** | `electron/store.ts` | 本地 `data/*.json`（含 `custom-tabs.json`）原子持久化与外部修改监听 |
| **P06** | `electron/scanner.ts` | 通用本地视频/PDF 递归扫描与目录自动分组 |
| **P07** | `electron/scheduler.ts` | 自动排期、5 场景差异化示例计划、AI JSON 计划校验导入 |
| **P08** | `src/lib/appearance.ts` & `src/index.css` | 实时外观引擎（页面配色/自定义色盘/玻璃质感/圆角/光晕） |
| **P09** | `src/lib/aiProviders.ts` | 国内外 AI 预设（豆包/DeepSeek/通义/Kimi/智谱/元宝/Ollama）、SSE 流式客户端与提示词生成器 |
| **P10** | `src/lib/scenes.ts`, `format.ts`, `motion.ts` | 5 大学习场景预设、常用网页学习工具预设、格式化与动效参数 |
| **P11** | `src/hooks/useStudioData.ts` | 前端单一状态中枢（乐观更新、自定义栏目、热重载、撤销） |
| **P12** | `src/App.tsx`, `TitleBar.tsx`, `SidebarRail.tsx` | 无边框桌面外壳、可折叠动态侧栏（含「+ 添加栏目」与新手引导入口） |
| **P13** | `TodayView` / `VideoCinemaView` / `StudyReaderView` / `RoadmapView` / `MistakesView` / `CustomTabView` | 五大核心学习页面 + 通用自定义栏目工作台（笔记板/网页内嵌） |
| **P14** | `src/components/AiDrawer.tsx` | 三模通用 AI 助手右侧抽屉（含国内网页 AI 快捷切换条与一键上传计划） |
| **P15** | `src/components/SettingsView.tsx` | 悬浮毛玻璃偏好设置窗口（含场景切换、外观工坊与多 AI 接入） |
| **P16** | `src/components/OnboardingWizard.tsx` | 首次启动 4 步交互式新手引导弹窗 |
| **P17** | `src/components/AddTabModal.tsx` | 「+ 添加栏目」弹窗（笔记板 / 网页工具预设 / AI 定制窗口指令） |

---

## 进阶文档 / Documentation

- **[ARCHITECTURE.md](./ARCHITECTURE.md)**：给新手看的客户端理论入门与代码拆解地图（彻底告别黑箱）。
- **[AGENTS.md](./AGENTS.md)**：给 AI Agent（WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor）看的一键部署与自主二次改造手册。
- **[skills/study-studio-assistant/SKILL.md](./skills/study-studio-assistant/SKILL.md)**：可直接导入 WorkBuddy / OpenClaw 等桌面智能体的标准 Skill 文件。
- **[docs/SCHEDULE_SCHEMA.md](./docs/SCHEDULE_SCHEMA.md)**：AI 定制学习计划的标准 JSON 协议与示例（见 `templates/schedule.example.json`）。

---

## License

[MIT](./LICENSE)
