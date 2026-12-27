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

### 2. 5 步交互式新手引导 + AI 一键上传/创建计划
首次打开自动弹出 **5 步引导向导**（默认沉浸纯黑界面，随时可点左下角指南针图标重新打开）：
1. **选学习场景** → 工作台瞬间切换到对应领域术语；
2. **核心功能一览** → 30 秒看懂任务顺延、双模放映室、网盘导入、复盘库与外观工坊；
3. **接入顺手的 AI & Agent 部署指南** → 保留豆包网页版 / WorkBuddy 等推荐，并内置 **DeepSeek Harness (DSH) / Claude Code / Codex** 一键复制部署与协同指令；
4. **通过 AI 上传 / 创建你的第一份计划**：
   - **① 一键复制标准提示词**（自动带好你的场景、日期与 JSON 格式约定）；
   - **② 发给豆包 / Kimi / DeepSeek / 通义千问 / WorkBuddy**，顺手把你的课表截图、PDF 教材目录或书单直接上传给 AI；
   - **③ 上传计划文件（支持 `.json` / `.md` / `.txt`）或直接整段粘贴 AI 回复**，客户端自动提取 ```` ```study-plan-json ```` 并导入日程（支持一键撤销）；
   - 同时也支持**导入本地视频/PDF 文件夹自动排期**或**载入自带 12 秒演示视频的 7 天示例**立即体验。
5. **常驻网页端勾选 & 自由定制** → 默认可一键勾选 **B 站学习区（后台 Keep-Alive 常驻不重载）**、剑桥词典、AnkiWeb、Excalidraw、飞书、Notion、中国大学 MOOC 等常驻侧栏，并可复制指令让 AI 替你开发专属新窗口。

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

### 5. 三模放映室（本地 + bilibili + YouTube）、资料搜索与网盘导入、任务顺延修改
- **三模放映室 + bilibili / YouTube 原生多层环境光、专注净化与一键打卡闭环**：最顶层 TitleBar 一键切换 **`本地视频` | `bilibili` | `YouTube`**（后台常驻不重载）。本地视频自带 **7 天示例演示视频** `assets/sample-lesson.webm` 与实时边缘氛围光；**bilibili 与 YouTube 视频页**原生注入 **3 层同心实时投影动态环境光（含黑边检测与暗色透明适配）** + 一键 **「专注净化」**；从「今日」或「计划」点入任意课程任务后，放映室顶部会出现 **「当前任务：看完打卡 ✓ / 完成并看下一项 →」** 闭环条。YouTube 支持通过共享 Session 的独立登录小窗登录（若个别高风控账号仍被 Google 拦截，可免登录观看或点右侧按钮在系统浏览器打开）。
- **bilibili / YouTube 链接解析 + 当前网页提取排期（同步进「今日」与「计划」）**：支持粘贴 bilibili 多 P/合集或 YouTube 播放列表/长视频章节链接（走 Chromium `net.fetch` 自动遵循系统代理），也支持在放映室点 **「提取本页排期」** 从当前网页 DOM 实时抓取；全部同步展示在 **「今日」** 与 **「计划（总览/月历）」**，点「直达播放」绕过首页推荐直接空降该集。
- **双栏 PDF 阅读（含页码记忆）+ 独立「搜索与网盘」侧栏**：支持 PDF 单/双栏对照、**「第 N 页 · 记页」断点续读**与框选截题；左侧独立 **「搜索与网盘」** 常驻栏支持一键内嵌搜索并收藏当前页，粘贴百度/夸克/阿里云盘/115/蓝奏云分享口令可**自动提取链接与提取码**（保存在 `data/resources.json`）。
- **安全加密与一键档案迁移**：设置里的 AI API Key 通过 Electron 原生 **`safeStorage`**（Windows DPAPI / macOS Keychain）加密落盘；支持在「设置 → 本地资料库」一键**导出/恢复学习档案备份**（自动剔除 API Key）。
- **任务修改与推后顺延面板**：点击今日页「调整/顺延」或左下角日程图标，可一键将今日未完成任务推后 1/2/3/7 天或移至指定日期、整体计划向后顺延 N 天、或对单条任务改期/编辑/新增/删除（全程支持一键撤销）。
- **默认纯黑界面 + 悬浮外观工坊（`Ctrl+,`）**：开箱即默认纯黑深色模式（`obsidian`），同时支持浅/深各 5 套配色、自定义调色盘、玻璃质感、字号密度与「按住预览」透视。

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

类型检查、单元测试、打包独立安装包与重绘图标：

```bash
npm run typecheck
npm test            # 运行核心排期、顺延、bilibili/YouTube 与网盘解析单元测试
npm run dist:win    # 使用 electron-builder 构建独立 Windows 安装包与便携压缩包到 release/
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
| **P06** | `electron/scanner.ts` & `electron/bilibili.ts` | 本地视频/PDF 递归扫描 + B 站多 P/合集链接解析与自动排期引擎 |
| **P07** | `electron/scheduler.ts` | 自动排期、5 场景差异化示例计划、AI JSON 计划校验导入 |
| **P08** | `src/lib/appearance.ts`, `bilibiliAmbient.ts` & `src/index.css` | 实时外观引擎 + B 站 3 层实时投影动态环境光与专注净化注入器 |
| **P09** | `src/lib/aiProviders.ts` | 国内外 AI 预设（豆包/DeepSeek/通义/Kimi/智谱/元宝/Ollama）、SSE 流式客户端与提示词生成器 |
| **P10** | `src/lib/scenes.ts`, `format.ts`, `motion.ts` | 5 大学习场景预设、常用网页学习工具预设、格式化与动效参数 |
| **P11** | `src/hooks/useStudioData.ts` | 前端单一状态中枢（乐观更新、自定义栏目、热重载、撤销） |
| **P12** | `src/App.tsx`, `TitleBar.tsx`, `SidebarRail.tsx` | 无边框桌面外壳、可折叠动态侧栏（含「+ 添加栏目」与新手引导入口） |
| **P13** | `TodayView` / `VideoCinemaView` / `StudyReaderView` / `ResourceHubPanel` / `RoadmapView` / `MistakesView` / `CustomTabView` | 核心学习页面 + 资料搜索与网盘导入 + 自定义栏目工作台（笔记板/网页常驻） |
| **P14** | `src/components/AiDrawer.tsx` | 三模通用 AI 助手右侧抽屉（含国内网页 AI 快捷切换条与一键上传计划） |
| **P15** | `src/components/SettingsView.tsx` | 悬浮毛玻璃偏好设置窗口（含场景切换、外观工坊与多 AI 接入） |
| **P16** | `src/components/OnboardingWizard.tsx` | 首次启动 5 步交互式新手引导弹窗（含功能导览、Agent 部署指南与 B 站等常驻勾选） |
| **P17** | `src/components/AddTabModal.tsx` | 「+ 添加栏目」弹窗（笔记板 / 网页工具预设 / AI 定制窗口指令） |
| **P18** | `src/components/TaskRescheduleModal.tsx` | 可推后延迟的任务修改与顺延弹窗（支持整体顺延、单条改期与增删改任务） |
| **P19** | `src/components/BiliImportModal.tsx` | B 站课程/合集链接解析与自动拆解排期弹窗 |

---

## 进阶文档 / Documentation

- **[ARCHITECTURE.md](./ARCHITECTURE.md)**：给新手看的客户端理论入门与代码拆解地图（彻底告别黑箱）。
- **[AGENTS.md](./AGENTS.md)**：给 AI Agent（WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor）看的一键部署与自主二次改造手册。
- **[skills/study-studio-assistant/SKILL.md](./skills/study-studio-assistant/SKILL.md)**：可直接导入 WorkBuddy / OpenClaw 等桌面智能体的标准 Skill 文件。
- **[docs/SCHEDULE_SCHEMA.md](./docs/SCHEDULE_SCHEMA.md)**：AI 定制学习计划的标准 JSON 协议与示例（见 `templates/schedule.example.json`）。

---

## 隐私、安全与第三方服务声明 / Privacy & Disclaimer

- **纯本地优先、零遥测**：所有学习计划、笔记、复盘库、网盘收藏与配置仅保存在本机 `data/` 目录，Study Studio 不收集也不上传任何用户数据。
- **凭证保护**：用户在设置中填写的 AI API Key 仅通过操作系统安全存储（Electron `safeStorage`）加密存于本地 `data/config.json`，且导出学习档案备份时会自动剔除。
- **网络权限收口**：内嵌网页（`<webview>`）仅允许 `http://` / `https://` 协议导航，默认拒绝定位、通知、摄像头、麦克风等非必要权限请求。
- **第三方平台说明**：本项目为独立开源学习工具，与 bilibili、YouTube / Google、豆包、DeepSeek、Kimi、通义千问、腾讯元宝、WorkBuddy 等第三方平台均无隶属或合作关系；「专注净化」仅作为个人学习时的页面视觉简化辅助选项，请遵守各平台用户协议与当地法律法规。

---

## License

[MIT](./LICENSE)
