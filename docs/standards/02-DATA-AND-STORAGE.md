# 数据契约与存储容错细则 (`docs/standards/02-DATA-AND-STORAGE.md`)

## 一、核心领域模型扩展（100% 向后兼容旧 `data/*.json`）

### 1. 笔记块 `NoteBlock` (`src/types/studio.ts`)
- 新增块类型：`'image'`（用于 `Ctrl+V` 贴图或插入图片，绝不把 base64 写进 `notes.json`）。
- 新增可选字段：
  - `imageFile?: string`（存储在 `data/note-images/` 下的文件名，通过 `/note-image?file=...` 访问）；
  - `imageCaption?: string`（图片说明文字）；
  - `bookId?: string`、`pdfPage?: number`、`bookTitle?: string`（PDF 页码锚点书签）；
  - `mistakeId?: string`（Toggle 折叠块或 AI 沉淀块关联的 FSRS 闪卡/错题 ID）；
  - `origin?: 'ai' | 'pdf' | 'video' | 'user'`（轻量来源标识）。

### 2. FSRS 间隔重复状态与复盘卡 `MistakeItem`
- `FsrsRating = 1 | 2 | 3 | 4`（`1=忘了 Again`、`2=模糊 Hard`、`3=掌握 Good`、`4=秒答 Easy`）。
- `FsrsCardState`：
  - `stability: number`（记忆稳定性，单位天）
  - `difficulty: number`（难度系数，范围 `[1, 10]`）
  - `elapsedDays: number`、`scheduledDays: number`
  - `reps: number`、`lapses: number`
  - `state: 'new' | 'learning' | 'review' | 'relearning'`
  - `lastReviewDate?: string`（`YYYY-MM-DD`）
- `MistakeItem` 新增可选字段：
  - `cardKind?: 'mistake' | 'flashcard' | 'excerpt'`（默认 `'mistake'`，Toggle 同步为 `'flashcard'`）
  - `answer?: string`（主动回忆闪卡背面答案；缺省时回退展示 `note`）
  - `fsrs?: FsrsCardState`（老数据缺失时由 `hydrateFsrsFromLegacyMistake` 无感迁移）
  - 跨模块溯源指针：`sourceNotePageId?: string`、`sourceNoteBlockId?: string`、`sourceBookId?: string`、`sourcePdfPage?: number`、`sourceVideoId?: string`、`sourceVideoSec?: number`、`sourceWebUrl?: string`。

### 3. 跨模块聚焦目标 `FocusTarget`
- 扩展 `pdfPage?: number` 与 `jumpNonce?: number`，用于解决“当前已打开同一本 PDF 时无法再次空降新页码”的缺陷。

### 4. AI 伴学长期记忆 `AiMemoryData`（官方内置插件 `ai-memory`）
- 独立持久化于 `data/ai-memory.json`（不污染 `config.json` 与 `notes.json`），随完整备份自动导出/恢复。
- `AiMemoryItem`：`id`、`category`（`profile` / `weakness` / `preference` / `goal` / `knowledge`）、`content`（≤360 字）、`pinned?: boolean`、`source?: 'user' | 'chat'`、`createdAt`、`updatedAt`。
- 仅当 `ai-memory` 插件启用时生效；按置顶优先 + 关键词/双字切片相关度 + 严格字符预算（≤1200 字）注入 `AiDrawer` 与 `NotionInlineAiBar`，关闭插件后零注入。

## 二、IPC 与媒体服务边界

- 新增 `window.study.saveNoteImage(dataUrl: string): Promise<string | null>`（通道 `study:saveNoteImage`），校验 `data:image/(png|jpeg|jpg|webp|gif);base64,...` 并将文件写入 `data/note-images/`。
- 新增 `window.study.loadAiMemory()` / `window.study.saveAiMemory(data)`（通道 `study:loadAiMemory` / `study:saveAiMemory`）。
- `window.study.windowControl` 扩展 `'focus-main'`，供切离 `<webview>` 时强制将 OS 级 WebContents 焦点交回主渲染进程。
- `electron/main.ts` 媒体服务新增只读路由 `/note-image?file=<name>`（严格拒绝 `..` / 路径分隔符），并把 `NOTE_IMAGES_DIR` 加入白名单。
- 备份导出时排除 API Key；个人数据目录 `data/` 绝不进 Git 仓库。

## 三、防丢失与防并发覆写协议

1. **原子写入 + `.bak` 滚动快照**（`electron/store.ts`）：
   - `writeJsonFile` 覆盖前先把现有有效文件复制为 `<file>.bak`（best-effort），再走 `.tmp` + `renameSync` 原子落盘；
   - `readJsonFile` 解析主文件失败时，自动尝试读取 `<file>.bak` 恢复，避免一次异常写盘清空用户全部笔记或错题。
2. **启动字段清洗**：
   - `loadMistakes()` 与 `loadNotesWorkspace()` 对每条记录执行字段规范化，剔除损坏项并补齐缺省值，绝不把脏数据放进 React 渲染树。
3. **笔记防抖保存并发安全**（`NotionNotesView` ↔ `useStudioData`）：
   - 笔记工作区采用**单一事实来源（SSOT）**：`NotionNotesView` 直接读写 `useStudioData.notesWorkspace`，不再私自维护第二份 `localWorkspace` 状态副本或二层防抖，彻底消除编辑器打字与 `QuickNoteDrawer` / `AI 精简` / `PDF 记页` 互相覆写丢字的竞态；
   - `useStudioData` 负责单层 180ms 防抖落盘 + `beforeunload` 关窗兜底刷盘，且外部写入走 `mutateNotesWorkspace` 基于最新 `notesWorkspaceRef.current` 原子合并。
