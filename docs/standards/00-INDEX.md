# Study Studio 统一工程标准总纲 (`docs/standards/00-INDEX.md`)

> 本目录是 Study Studio 的**模块契约单一事实来源（SSOT）**。只锁死跨模块容易打架的硬边界（UI 令牌、数据 Schema、跳转与快捷键占用、知识闭环协议、稳定性门禁），不抄内部私有实现。

## 一、产品主脊柱与减法原则

1. **第一主脊柱**：`输入学习（PDF / 课程 / 计划） → 右侧 AI 答疑 → 一键精简沉淀进块级笔记 → [[双链]] 与跨模块双向回跳 → Toggle 同步 FSRS 闪卡长期记住`。
2. **单一事实来源**：
   - 知识正文与结构留在 `data/notes.json`（块级笔记）；
   - 复习调度与主动回忆卡片留在 `data/mistakes.json`（FSRS 闪卡 / 错题），与笔记 Toggle 块双向绑定 ID，不做失联拷贝；
   - 低频或与主脊柱重叠的扩展（如 `timestamp-notes` 视频时间戳笔记）默认关闭并退居工坊按需开启，底层保留时间点跳转兼容。
3. **拒绝巨石膨胀**：新增算法、图谱索引、AI 提炼、富文本/公式渲染、全局面板等能力，一律抽离为 `src/lib/` 或 `src/components/common/` 下的独立模块，单文件尽量 ≤ 600–800 行。

## 二、标准文档分块索引（改哪块读哪份）

| 文档 | 管什么边界 | 修改以下目录前必读 |
|---|---|---|
| [01-UI-STANDARDS.md](./01-UI-STANDARDS.md) | CSS 视觉令牌、交互态、弹窗/Toast 克制规则、Markdown/KaTeX 排版、中英对等 | 任意 `src/components/` |
| [02-DATA-AND-STORAGE.md](./02-DATA-AND-STORAGE.md) | `NoteBlock`/`MistakeItem`/`FsrsCardState`/`FocusTarget` 契约、图片落盘、`.bak` 防损与并发写规则 | `src/types/`、`electron/store.ts`、`electron/ipc/`、`useStudioData.ts` |
| [03-NAVIGATION-AND-SHORTCUTS.md](./03-NAVIGATION-AND-SHORTCUTS.md) | 全向跳转协议、全局快捷键总表、浮层 `z-index` 与 `Esc` 关闭栈 | `src/App.tsx`、弹窗组件、编辑器快捷键 |
| [04-KNOWLEDGE-LOOP.md](./04-KNOWLEDGE-LOOP.md) | AI 一键精简入笔记、双链/反链规则、Toggle ↔ FSRS 闪卡同步与刷卡心流 | `AiDrawer`、`NotionNotesView`、`NotionBlockEditor`、`MistakesView` |
| [05-STABILITY-AND-QA.md](./05-STABILITY-AND-QA.md) | IME、防丢刷盘、ErrorBoundary、崩溃恢复、失效引用降级、单测与构建门禁 | 所有提交与发版前 |

## 三、模块所有权矩阵

- `src/lib/fsrs.ts`：唯一 FSRS 调度算法与旧版 `3/7/14/30` 迁移实现，UI 禁止手写间隔天数。
- `src/lib/knowledgeGraph.ts`：唯一 `[[双链]]` 解析、反向链接索引与 `Ctrl+K` 全局搜索数据源。
- `src/lib/aiDistill.ts`：唯一 AI 问答精简提示词、离线启发式提炼与写入笔记工作区合并器。
- `src/components/common/RichContent.tsx`：唯一 Markdown + KaTeX 公式 + `[[双链]]` 胶囊安全渲染器（AI 气泡、笔记公式/预览、闪卡正反面共用）。
- `src/components/common/ErrorBoundary.tsx`：全局与分视图统一容错隔离壳。
- `src/components/common/CommandPalette.tsx`：`Ctrl+K` 唯一全局快跳面板。
- `electron/store.ts`：唯一 JSON 原子读写、`.bak` 滚动防损备份、字段清洗规范化与图片文件落盘入口。

## 四、改前 / 改后检查清单

- **改前**：确认不引入重复数据结构、不抢占 [03-NAVIGATION-AND-SHORTCUTS.md](./03-NAVIGATION-AND-SHORTCUTS.md) 中已有快捷键、不绕过单一事实模块。
- **改后**：跑通 `npm run typecheck`、`npm test`、`npm run build`，若契约或快捷键有新增，立即回填对应标准文档。
