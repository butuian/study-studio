# 跨模块跳转、快捷键总表与浮层优先级 (`docs/standards/03-NAVIGATION-AND-SHORTCUTS.md`)

> 任何模块新增快捷键或弹窗，必须先核对本表，**严禁抢键、严禁在中文输入法组合态（`isComposing`）下误触发**。

## 一、全向跳转协议（统一由 `App.tsx` 协调）

| 跳转入口 | 目标视图 | 定位行为 | 缺失目标降级策略 |
|---|---|---|---|
| `onJumpToNote(pageId, blockId?)` | `notes`（Keep-Alive） | 切到对应页；若有 `blockId`，平滑滚到该块并高亮闪烁 1.6s | 页面已删 → Toast 提示，留在当前页 |
| `onJumpToPdf(bookId, pdfPage?)` | `study`（Keep-Alive） | 切到目标书；若提供 `pdfPage`，写入 `pdfPages` 并递增 `jumpNonce` 强制 iframe 翻页 | 书已移走 → Toast 提示 |
| `onJumpToVideo({ videoId?, webUrl?, seekSec? })` | `video`（Keep-Alive） | 本地/B 站自动切子 Tab 并空降 `seekSec` | 视频不存在 → Toast 提示 |
| `onJumpToMistake(mistakeId, startSession?)` | `mistakes` | 切到复盘库，高亮定位目标卡（或直接进入刷卡） | 卡片已删 → Toast 提示 |

## 二、全局与局部快捷键总表

### 全局快捷键（`App.tsx` 注册）
| 快捷键 | 作用域 | 功能 | 输入框内是否拦截 |
|---|---|---|---|
| `Ctrl/Cmd + Shift + S` | 全局（含 `<webview>` 透传） | 直达当前画面自由框选截屏（放映室自动识别 `<video>` 区域提供「一键框住纯视频画面」，并可切去「抓桌面外部窗口」；三出口：问 AI / 贴笔记 / 存复盘） | 否 |
| `Alt + N` | 全局（含 `<webview>` 透传） | 打开 / 收起「随看随记」浮层笔记抽屉（全屏 / 网页全屏看 B 站时可直接写当前笔记、贴图或建 FSRS 闪卡） | 否 |
| `F11` | 全局 | 切换沉浸全屏模式（无边框透明窗口走主进程 `seamlessFullScreen` 精确记忆并还原窗口尺寸；B 站播放器全屏按钮统一联动「网页全屏 + 应用沉浸全屏」，1 次点击或 1 次 `Esc` 同时退出） | 否 |
| `Ctrl/Cmd + K` | 全局（含 `<webview>` 透传） | 打开 / 关闭极速快跳面板 (`CommandPalette`) | 否（随时可用，呼出时自动聚焦搜索框） |
| `Ctrl/Cmd + J` | 全局（含 `<webview>` 透传） | 展开 / 收起右侧 AI 伴学抽屉 | 否 |
| `Ctrl/Cmd + ,` | 全局 | 打开 / 关闭悬浮设置面板 | 否 |
| `Ctrl/Cmd + 1..5` | 全局 | 速切核心 5 栏（计划 / 笔记 / 放映室 / 资料 / 复盘库） | 仅在非模态框且未按 Shift/Alt 时触发 |

### 视图内局部快捷键（仅对应视图可见且焦点合法时生效）
| 视图 | 快捷键 | 功能 | 防冲突规则 |
|---|---|---|---|
| `NotionBlockEditor` | `Ctrl/Cmd+Shift+A`、`/`、`[[` | 原地 AI / 斜杠块菜单 / 双链页联想（空行 `Space` 绝不劫持正常空格输入） | 严格判断 `!e.nativeEvent.isComposing`；点击外部统一关闭斜杠与双链菜单 |
| `NotionBlockEditor` | `Ctrl+Z` / `Ctrl+Shift+Z` | 块级 50 步撤销 / 重做 | 仅编辑器内生效 |
| `NotionBlockEditor` | `Ctrl+V`（图片） | 自动保存图片到 `data/note-images/` 并插入图片块 | 仅剪贴板含图片文件时接管 |
| `AiDrawer` | `Enter` / `Shift+Enter` | 发送消息 / 换行 | **必须检查 `!e.nativeEvent.isComposing`** |
| `MistakesView`（刷卡模式） | `Space`、`1` / `2` / `3` / `4`、`Esc` | 翻看答案 / 四档 FSRS 打分 / 退出刷卡 | 焦点在 `<input>/<textarea>` 时绝不劫持 |
| `VideoCinemaView` | `Space`、`←/→`、`F`（本地双击亦可全屏） | 播放暂停、快进退、无缝沉浸全屏切换 | 仅在本地视频模式且非输入框时生效；`N` 仅在 `timestamp-notes` 插件开启时生效 |

## 三、浮层 `z-index` 与 `Esc` 关闭优先级栈

按下 `Esc` 时，由高到低每次只关闭最顶层一个浮层：
1. `z-[75]`：`InfoHint` 隐藏式补充说明气泡（独立 Portal，Esc 或点外部立即关闭）
2. `z-60`：`CommandPalette`（`Ctrl+K` 快跳面板）
3. `z-55`：`RegionCaptureOverlay`（框选截题遮罩）
4. `z-50`：模态框（`SettingsModal` / `WorkshopModal` / `AiMemoryModal` / `OnboardingWizard` / `UnifiedImportModal` / `TaskRescheduleModal` / 复盘新建与沉浸刷卡弹窗）
5. `z-[45]`：`QuickNoteDrawer`（`Alt+N` 随看随记浮层笔记抽屉，自动感知当前课程任务笔记）
6. `z-40`：编辑器内浮窗（`[[双链]]` 联想、`/` 斜杠菜单、`NotionInlineAiBar`、TOC 浮窗）与全屏悬浮控制条
7. 底部回落：当以上浮层都关闭时，按 `Esc`（即使焦点在 B 站 `<webview>` 内也会由主进程 `before-input-event` 透传）一步同时退出 B 站网页全屏与 Study Studio 沉浸全屏。
8. 视图保活与焦点交接：`video`、`study`、`notes` 三大高频视图 Keep-Alive；切到原生输入视图或打开浮层时自动 `blur()` 离场 `<webview>` 并调用 `windowControl('focus-main')`，彻底杜绝 Windows Electron 下跨 webview 焦点滞留导致无法输入的问题。
