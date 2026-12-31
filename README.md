<p align="right">
  <a href="./README.en.md">English</a> &nbsp;|&nbsp; <strong>简体中文</strong>
</p>

# Study Studio

> **纯本地优先、开源、极简可定制的一体化桌面学习工作台。**
>
> 面向考研考公、B 站与本地网课刷课及其他自学场景 · Electron 36 · React 19 · TypeScript · Tailwind CSS v4 · 零遥测。

<p align="center">
  <a href="https://www.bilibili.com/video/BV1xE2tzoEfa" target="_blank">
    <img src="./docs/preview-cover.png" alt="Study Studio 开源极简学习工作台 演示视频" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://www.bilibili.com/video/BV1xE2tzoEfa"><strong>▶ 观看 73 秒实机演示视频（Bilibili）</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/butuian/study-studio/releases/download/v1.0.0-beta/StudyStudio-Intro-1080p.mp4"><strong>下载 1080p 演示原片（MP4）</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/butuian/study-studio/issues"><strong>测试版问题反馈与建议（Issues）</strong></a>
</p>

Study Studio 把「计划排期、块级笔记、防分心看课、PDF 精读、错题复盘、通用 AI 伴学与模块化插件工坊」收进同一个极简、高一体感的桌面窗口里：
贴一个 B 站课程链接、选一个网盘下好的本地网课文件夹或贴一份大纲，自动拆成 Notion 风格每日数据库排期；在块编辑器里空行敲空格就能原地流式 AI 写作与生成主动回忆折叠卡；进放映室带实时环境光防分心看课，按 `N` 记下可回跳的时间戳笔记；左侧边栏每一项都能自由上下拖动排序，还支持放进自定义小插件保存即生效。

---

## 五大核心栏目

| 栏目 | 一句话 | 里面有什么 |
|---|---|---|
| **计划** | Notion 风格数据库排期工作台 | 今日执行（内联编辑、底部 `+ 新建任务`、`COUNT/SUM` 汇总）、计划总览（表格 / 看板 / 课程分组三视图）、计划月历与右侧 **Side-Peek 详情面板**；顺延改期与一键撤销 |
| **笔记** | Notion 级块编辑器知识库 + 原地 AI | 多层级嵌套页面树、13 种内容块（三级标题 / 待办 / 列表 / **Toggle 折叠回忆卡** / 5 色 Callout / 引用 / 代码块 / 视频时间戳书签）、`/` 斜杠菜单、Markdown 瞬时触发、拖拽排序、50 步撤销重做、导出 `.md`；**空行按空格或 `/ai` 或划词原地流式 AI 生成** |
| **放映室** | 本地视频 + B 站双模，防分心看课 | 实时边缘环境光、专注净化、倍速与断点续播、时间戳笔记（快捷键 `N`，点击秒级回跳）、配套 PDF 直达、截帧问 AI |
| **资料与文档** | 本地 PDF 学习阅读器 | 按讲义 / 习题 / 题库 / 解析 / 速查分类浏览；单栏 / 双栏对照、页码记忆、框选截题，一键发给 AI 或收进复盘本 |
| **复盘库** | 错题、生词、难点不再「看过就忘」 | 记录、搜索、标签筛选；按 3 → 7 → 14 → 30 天艾宾浩斯节奏提醒复盘；一键让 AI 再讲一遍 |

> 左侧边栏所有导航项、自定义栏目、用户插件与底部工具均支持**直接按住上下拖动调整顺序**，自动持久化保存。

---

## 30 秒快速开始

环境只需 **Node.js >= 20**，不需要安装数据库、Python 或本地大模型环境：

```bash
git clone https://github.com/butuian/study-studio.git
cd study-studio
npm install
npm start
```

> `npm start` 会自动检测首次构建状态（缺产物时自动编译），并自动规避 Windows 中文用户名目录与终端环境变量冲突，开箱直起。

### 首次接入 AI（推荐 API 密钥，零环境门槛）

在笔记中空行按 **`Space`（空格）**、打开右侧 **AI 侧栏**（`Ctrl+J`），或进入 **设置（`Ctrl+,`）→ AI 助手**：

1. **添加云端 API 密钥（推荐 · 方便稳定 · 零部署）**：内置 DeepSeek、豆包火山方舟、通义千问百炼、Kimi、智谱 GLM、硅基流动、OpenAI、OpenRouter 等一键预设，粘贴密钥即可同时启用「笔记原地流式 AI 生成」与「右侧 AI 伴学对话」，内置 **测试连接** 一秒验通；密钥通过 Electron `safeStorage` 加密存在本机，绝不上传。
2. **免 Key 网页版**：右侧 AI 侧栏可直接内嵌豆包、DeepSeek、Kimi、通义千问、腾讯元宝等网页版，后台常驻零延迟展开。
3. **本地 AI（Ollama · 可选）**：如本机已安装并运行 Ollama，可在 AI 设置里一键切换至本地地址（默认 `http://127.0.0.1:11434/v1`）纯离线使用。

---

## 核心亮点

### 1. Notion 风格任务计划与统一导入
- **多源一键排课**：粘贴 B 站视频 / 多 P / 合集链接、选择本地视频与 PDF 文件夹、或粘贴 Markdown / 文本清单 / JSON，一键按每日学习时长自动拆分到未来排期，并直接绑定每集的直达链接或本地文件。
- **丝滑内联操作**：直接在表格行内修改任务名、切换类型胶囊、调整预计分钟或回车新建任务；点击「打开」从右侧滑出 **Side-Peek 详情面板**，支持改期、改链接、一键新建/打开该任务的专属笔记页。
- **无痛顺延与撤销**：支持今日未完成任务推后 1 / 2 / 3 / 7 天、整体计划顺延与单条调整，所有排期改动自动保留撤销快照。

### 2. Notion 块级笔记 + 原地流式 AI 自动生成
- **完整块级编辑体验**：`/` 斜杠菜单中英文检索、`# ` / `- ` / `[] ` / `> ` / `---` / `` ``` `` 行首瞬时转换、块左侧 `+` 与 `⋮⋮` 拖拽排序、大纲目录（TOC）、放映室时间戳笔记一键插入当前文档。
- **原地 AI 写作**：空段落按 `Space`、输入 `/ai`、划词点「AI 改写」或点顶部「AI 写作」，原地流式生成续写、核心总结、行动待办、学术润色，以及**自动解析为可折叠 Toggle 块的主动回忆闪卡**；一键替换原文或插入下方，支持 `Ctrl+Z` 一步撤回与原地追改。

### 3. 防分心放映室与双栏 PDF 精读
- **双模常驻**：本地视频与 B 站后台常驻切换不中断；内置 7 天示例计划与 12 秒本地演示视频 `assets/sample-lesson.webm`。
- **实时环境光 + 专注净化**：本地视频双层 Canvas 动态边缘环境光、B 站 3 层同心动态环境光与黑边检测，一键弱化推荐流干扰。
- **时间戳与截题联动**：看课按 `N` 冻结当前秒数记笔记，点击时间戳精准回跳；PDF 阅读器支持双栏对照与框选截题，一键发给 AI 或收入复盘库。

### 4. 可扩展工作台工坊
- **内置扩展按需开关**：自由笔记清单板、常驻网页工具栏（剑桥词典 / DeepL / AnkiWeb / Excalidraw 等后台常驻）、通用 AI 伴学抽屉、放映室时间戳笔记均可一秒启停。
- **零编译用户小工具**：在 `data/plugins/<id>/` 下放 `manifest.json` + 单文件 `index.html`，保存后自动热加载进侧边栏，并自动接收宿主明暗主题 CSS 变量与学习上下文。

---

## 开发、测试与打包

开发模式（热更新渲染进程 + 自动编译 Electron 主进程，探测端口就绪后拉起窗口）：

```bash
npm run dev
```

校验、测试与多平台安装包构建：

```bash
npm run typecheck   # 前端 + Electron 主进程双 TypeScript 检查
npm test            # Node 原生测试：排期、顺延、B 站排课、AI 计划提取、Notion 块解析等
npm run build       # 生产构建（内置 Windows 中文临时目录自动规避）
npm run dist:win    # 构建 Windows 安装包与便携版到 release/
npm run dist:mac    # 构建 macOS DMG 到 release/
npm run dist:linux  # 构建 Linux AppImage 到 release/
```

---

## 快捷键速查

| 快捷键 | 作用 |
|---|---|
| `Ctrl + J` | 展开 / 收起右侧 AI 伴学侧栏 |
| `Ctrl + ,` | 打开 / 关闭悬浮外观与系统设置 |
| `Space`（笔记空行） | 原地唤起 Notion AI 写作浮条 |
| `/`（笔记任意行） | 唤起斜杠块命令菜单 |
| `Ctrl + Z` / `Ctrl + Shift + Z` | 笔记块级 50 步撤销 / 重做 |
| `N`（放映室） | 冻结当前秒数记录时间戳笔记 |

---

## 隐私、安全与第三方声明

- **纯本地优先、零遥测**：计划、笔记、错题、进度、自定义栏目与设置均只保存在本机 `data/` 目录（可通过环境变量 `STUDY_STUDIO_DATA_DIR` 自定义位置），不收集、不上传任何数据。
- **凭证安全**：API Key 经 Electron `safeStorage`（系统密钥链）加密落盘；一键备份导出时自动剔除密钥。
- **安全边界**：内嵌网页 `<webview>` 仅允许 `http://` / `https://` 导航并默认拒绝非必要系统权限；用户 HTML 插件运行在受限沙箱 iframe 中，无 Node / 文件系统权限。
- **第三方声明**：本项目为独立开源学习工具，与 bilibili、Notion、豆包、DeepSeek、Kimi、通义千问等平台无任何隶属关系，请遵守各平台用户协议。

---

## License

[MIT](./LICENSE)
