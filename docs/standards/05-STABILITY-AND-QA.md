# 极限稳定性与交付验收门禁 (`docs/standards/05-STABILITY-AND-QA.md`)

> 任何改动合入前必须通过本文件全部条目。宁可少加一个花哨按钮，绝不留一个丢数据或白屏隐患。

## 一、稳定性红线清单

1. **输入法零误发**：所有按 `Enter` 提交的 `<input>` / `<textarea>`（含 `AiDrawer`、快捷搜索、块编辑器、弹窗表单）必须拦截 `e.nativeEvent.isComposing || e.keyCode === 229`。
2. **保存零丢失与防覆盖**：
   - `NotionNotesView` 注册 `beforeunload` 立即刷盘；
   - 外部写入笔记（AI 沉淀、PDF 记页、闪卡关联）与本地防抖编辑绝不互相覆写；
   - `electron/store.ts` 原子落盘前生成 `.bak` 快照，主文件损坏时自动从 `.bak` 恢复；
   - `loadMistakes()` / `loadNotesWorkspace()` 严格清洗残缺字段。
3. **防整窗白屏与主进程自愈**：
   - `src/main.tsx` 包裹根级 `ErrorBoundary`，`App.tsx` 核心功能区各自包裹局部 `ErrorBoundary`；
   - `electron/main.ts` 监听 `render-process-gone` 与 `unresponsive`，异常崩溃可恢复重载。
4. **跨模块跳转绝对可靠**：
   - PDF 跳转携带 `pdfPage` 与 `jumpNonce`，同一本 PDF 已打开时也能强制刷新到目标页；
   - 目标笔记/块/PDF/视频不存在时温和 Toast 提示，不崩溃、不黑屏。
5. **笔记工作区保活**：
   - `NotionNotesView` 纳入 Keep-Alive 层，切去 PDF/视频/复盘库再回来，保留当前滚动位置、目录树展开态与 50 步撤销历史。

## 二、自动化单测覆盖底线 (`tests/core.test.ts`)

每次改动必须保证以下纯逻辑用例全绿：
- **FSRS 引擎**：4 档评分单调性（忘了 < 模糊 ≤ 掌握 < 秒答）、遗忘重学（lapses 递增且间隔缩短）、旧版固定天数记录无感迁移、记忆保持率边界 `[0, 1]`；
- **双链与图谱引擎**：`[[页面]]` 与 `[[页面|别名]]` 提取、忽略代码块内双括号、反向链接聚合、关联闪卡映射、全局搜索匹配；
- **AI 精简提炼器**：去除寒暄废话、保留公式与核心要点、生成 Toggle 回忆卡、附带 PDF/视频溯源书签块、安全追加合并到笔记工作区；
- **存储容错**：残缺 `MistakeItem` / `NotePage` 清洗规范化、`timestamp-notes` 默认关闭、既有排期/导入器回归用例全部通过。

## 三、交付验收命令（零报错门槛）

```bash
npm run typecheck   # Renderer + Electron 双 TS 检查零错误
npm test            # 核心逻辑与边界单测 100% 通过
npm run build       # Vite + esbuild 生产构建零错误
```
