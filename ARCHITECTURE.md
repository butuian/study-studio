# ARCHITECTURE.md — 客户端入门与代码拆解指南（告别黑箱）

> 如果你是第一次接触 Electron + React 桌面客户端开发，这篇文档就是专门写给你的「拆机说明书」。  
> 看完它，你能完全搞懂这个软件是怎么跑起来的，并且知道想改任何一个细节该打开哪个文件。

---

## 一、先建立一个心智模型：Electron 客户端 = 「管家 + 传话筒 + 网页」

一个网页在浏览器里是不能直接读你 `D:\` 盘的视频和修改本地文件的（安全限制）。  
**Electron** 的本质就是把 **Node.js（能读写电脑文件）** 和 **Chromium（能画漂亮界面）** 打包成一个桌面程序，分成三个分工明确的角色：

```
┌────────────────────────────────────────────────────────────────────┐
│  1. 主进程 Main Process  (electron/main.ts + store/scanner/scheduler) │
│     身份：拥有电脑全部权限的「大管家」                                │
│     职责：创建桌面窗口、读写 data/*.json、扫描本地硬盘、              │
│          起一个 127.0.0.1 本地流媒体服务器给视频/PDF 供流            │
└───────────────────────────────▲────────────────────────────────────┘
                                │  IPC 安全通信（只允许走白名单通道）
┌───────────────────────────────┴────────────────────────────────────┐
│  2. 预加载脚本 Preload  (electron/preload.ts)                       │
│     身份：隔离在中间的「安全传话筒」                                  │
│     职责：把主进程允许的能力挂成 window.study.xxx() 给前端调用       │
└───────────────────────────────▲────────────────────────────────────┘
                                │  普通函数调用：await window.study.bootstrap()
┌───────────────────────────────┴────────────────────────────────────┐
│  3. 渲染进程 Renderer  (src/ 下的 React + TypeScript + Tailwind CSS) │
│     身份：一个去掉了地址栏的「专属极简浏览器」                        │
│     职责：画界面、响应点击、调样式变量、发起 AI 对话流式渲染          │
└────────────────────────────────────────────────────────────────────┘
```

**记住这一条铁律就能看懂 90% 的代码**：
- 只要涉及**读硬盘、选文件夹、写 JSON、截屏、关窗口** → 都在 `electron/` 里干；
- 只要涉及**长什么样、按钮怎么排、颜色字体、AI 对话框显示** → 都在 `src/` 里干；
- 两者之间靠 `window.study.*` 传话（接口清单就在 `src/types/ipc.ts`）。

---

## 二、一次点击背后的完整数据流（以「打卡完成一个任务」为例）

1. 你在 **`TodayView.tsx`** 点击任务左侧的圆圈按钮 → 调用 `onToggleBlock(date, blockId, true)`；
2. **`src/hooks/useStudioData.ts`** 收到调用：
   - 先做**乐观更新（Optimistic Update）**：不等硬盘写完，先在 React 内存里立刻把勾打上（所以你感觉 0 延迟）；
   - 同时通过传话筒调用 `window.study.toggleBlockDone(...)`；
3. **`electron/preload.ts`** 把请求转给主进程通道 `'study:toggleBlockDone'`；
4. **`electron/main.ts`** 调用 **`electron/scheduler.ts`** 计算新的进度摘要，再交给 **`electron/store.ts`** 原子写入 `data/schedule.json`（先写 `.tmp` 再 `rename`，断电也不会把 JSON 写坏）；
5. 主进程把最新 `ScheduleData` 返回给前端，完成闭环。

---

## 三、为什么软件里还要起一个「本地 HTTP 媒体服务器」？

你在 `electron/main.ts` 里会看到 `startMediaServer()`，它只在你本机 `127.0.0.1` 随机空闲端口监听（外网完全连不到）。  
原因有两个：
1. **视频拖动进度条（Range 请求）**：浏览器 `<video>` 标签直接读 `file://` 本地大文件时，跨源绘制到 `<canvas>`（做放映室边缘氛围光！）会触发安全 taint 报错；走本地 `http://127.0.0.1:端口/media?path=...` 并加上 `206 Partial Content` 分片响应，既能丝滑拖动 2GB 高清视频，又能无阻绘制实时氛围光晕；
2. **安全白名单**：`isPathAllowedForMedia()` 会严格核对请求路径必须位于你主动添加的学习文件夹或 `data/mistakes/` 内，拒绝读取电脑其它隐私文件。

---

## 四、改代码实操速查：「我想改 XX，打开哪个文件？」

| 我想改什么 | 直接打开哪个文件 | 找哪一块 |
|---|---|---|
| 改左侧导航名字或学习场景预设 | `src/lib/scenes.ts` & `src/components/SidebarRail.tsx` | `STUDY_SCENES` 里的 `navLabels` 与 `SIDEBAR_WIDTH_EXPANDED` |
| 改 5 步新手引导、部署指南或常驻网页预设 | `src/components/OnboardingWizard.tsx` & `AddTabModal.tsx` | `FEATURE_CARDS`、`PINNABLE_WEB_APPS` 与 `QUICK_AI_CHOICES` |
| 改资料搜索源或网盘口令解析规则 | `src/components/ResourceHubPanel.tsx` | `SEARCH_ENGINES` 与 `parseShareText()` |
| 改任务推后顺延与修改逻辑 | `electron/scheduler.ts` & `src/components/TaskRescheduleModal.tsx` | `mutateSchedulePlan()` 与弹窗快捷顺延按钮 |
| 改 B 站链接解析、自动拆课或环境光效果 | `electron/bilibili.ts` & `src/lib/bilibiliAmbient.ts` | `resolveBiliCourse()`、`buildScheduleFromBiliCourse()` 与 3 层 `layerConfigs` |
| 改外观默认颜色/新增色板 | `src/lib/appearance.ts` | `LIGHT_PALETTES` / `DARK_PALETTES` / `ACCENT_PRESETS` |
| 改全局玻璃模糊度/按钮手感 | `src/index.css` | `.glass-panel` / `.cta-pill` / `.cinema-ambient-*` |
| 改顶部栏按钮或品牌 Logo | `src/components/TitleBar.tsx` | 左侧品牌锚点与右侧图标按钮区 |
| 改放映室倍速选项或快捷键 | `src/components/VideoCinemaView.tsx` | `SPEED_OPTIONS` 与 `onKeyDown` |
| 改通用 AI 默认厂商/提示词 | `src/lib/aiProviders.ts` | `AI_PROVIDER_PRESETS` 与 `DEFAULT_SYSTEM_PROMPT` |
| 改 AI 聊天框界面 | `src/components/AiDrawer.tsx` | 按 3 个模式分块（`api` / `webview` / `agent`） |
| 改文件夹扫描归类规则 | `electron/scanner.ts` | `inferStage()` / `inferVideoKind()` / `inferBookCategory()` |
| 改自动排期算法或示例日程 | `electron/scheduler.ts` | `generateSchedule()` / `createSampleSchedule()` |
| 改客户端图标 | `assets/icon.svg` | 改完后终端跑 `npm run icon` 自动重生成 `.png` 和 `.ico` |

---

## 五、改完代码后怎么让改动生效？

- **平时调试改 UI**：终端跑 `npm run dev`，改完 `src/` 里任何代码保存即自动热刷新（几百毫秒生效）。
- **改完打包正式运行**：
  ```bash
  npm run typecheck   # 先让 TypeScript 帮你查拼写和类型错（0 报错再打包）
  npm run build       # 编译前端到 dist/，编译主进程到 dist-electron/
  npm start           # 启动最新客户端
  ```
- **关于 Windows 打包 `.exe` 弹 SmartScreen 蓝屏提示**：
  任何本机自己编译、没有花钱买商业代码签名证书（EV Code Signing）的 `.exe`，首次双击时 Windows Defender SmartScreen 都会弹「Windows 已保护你的电脑」。点一次「更多信息 → 仍要运行」后，Windows 会记住这个文件的哈希值，之后就不会再弹。
