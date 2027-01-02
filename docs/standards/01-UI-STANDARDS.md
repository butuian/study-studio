# UI 设计与视觉统一细则 (`docs/standards/01-UI-STANDARDS.md`)

## 一、设计令牌与表面层级（严禁硬编码纯黑/纯白）

- **表面阶梯**：页面基底 `var(--surface-base)` → 实心卡片 `var(--surface-solid)` → 浮层弹窗 `var(--surface-elevated)` → 轻量悬停/芯片 `var(--surface-subtle)`。
- **文字阶梯**：主文本 `var(--ink-primary)` → 次级 `var(--ink-secondary)` → 弱化元信息 `var(--ink-muted)`。
- **强调与状态色**：主强调 `var(--accent-primary)` / `var(--accent-soft)`；成功 `var(--tone-sage)`；警示/待复盘 `var(--tone-ochre)`；危险/遗忘 `var(--m3-danger)` / `var(--m3-danger-soft)`。
- **边框与圆角**：弱边框 `var(--border-subtle)`、强边框 `var(--border-strong)`、卡片圆角遵循现有 `rounded-[14px]` / `rounded-[18px]` / `var(--radius-card)` 体系。
- **Windows `<select>` 防白底白字**：禁止对 `<select>` 或 `<option>` 覆盖透明背景，沿用 `src/index.css` 全局 `color-scheme` 与实心选项底色。

## 二、克制交互与动效纪律

- **禁止 `transition-all`**：统一使用显式属性过渡（`transition-colors`、`transition-opacity`、`transition-transform`）和 `.pressable` 微按压反馈。
- **无障碍与低耗模式**：遵循 `<MotionConfig reducedMotion>`，避免高频输入区域使用重型 `backdrop-filter` 导致掉帧。
- **悬停态克制**：低频辅助按钮（如 Toggle 同步胶囊、AI 消息操作行）平时低对比度收敛，悬停或激活态再显现清晰边界，保持阅读面安静。

## 三、Toast 与空态/报错态规范

- **Toast 克制原则**（`sonner`）：
  - 只在「写入成功可跳转（如已精简入笔记 → 查看）」「可撤销操作」「错误/降级提示」时弹出；
  - 绝不对肉眼可见的开关切换（主题、折叠面板、视图切换）弹无意义 Toast。
- **空态**：图标 + 一句明确说明 + 1 个主动作按钮（不堆 4 个并行 CTA）。
- **失效引用降级态**：当点击的双链页、原笔记块、关联 PDF 或视频已被删/移走时，弹温和 Toast 说明并保持当前视图可用，绝不抛未捕获异常。

## 四、富文本与数学公式排版 (`RichContent`)

- 所有 AI 气泡、笔记公式渲染预览、FSRS 闪卡正反面共享同一套 `RichContent` 排版规范：
  - 行内公式 `$...$` 与块级公式 `$$...$$` 使用离线 `katex` 渲染（`throwOnError: false`），块级公式居中可横向滚动不撑破窄容器；
  - 代码块带语言角标 + 一键复制按钮；
  - `[[双链]]` 渲染为统一可点击胶囊（`bg-[var(--accent-soft)] text-[var(--accent-primary)]`）；
  - Markdown 表格包在 `overflow-x-auto` 内防止溢出。

## 五、中英文双语对等

- 所有新增用户可见文案必须通过 `useI18n().t(zh, en)` 提供地道中英文双版本；
- 底层数据枚举键保持稳定兼容，显示层按语言映射，不让中文硬编码泄露到英文界面。
