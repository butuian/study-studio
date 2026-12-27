---
name: study-studio-assistant
description: 协同管理与二次定制 Study Studio 通用 AI 学习工作台。用于：1) 根据用户的学习目标、课表、书单或资料自动生成/修改学习计划并热刷新客户端；2) 向用户的自定义侧栏栏目（单词板/项目看板/灵感板/网页工具）增删内容；3) 按 AGENTS.md 规范为 Study Studio 自主开发新的 React/Electron 定制窗口。兼容腾讯 WorkBuddy、OpenClaw、DeepSeek Harness、Claude Code、Codex 与 Cursor。
---

# Study Studio Assistant Skill（WorkBuddy / OpenClaw / 本地 Agent 通用技能）

当用户请你**定制学习计划**、**调整今日任务**、**往侧栏栏目记词句/笔记**，或者**给 Study Studio 开发新功能窗口**时，请严格遵循以下协议。

---

## 1. 定位项目与数据目录

1. Study Studio 项目根目录包含 `package.json`、`AGENTS.md`、`electron/`、`src/`。
2. 所有运行时数据默认保存在项目根目录下的 `data/` 文件夹（若用户设置了 `STUDY_STUDIO_DATA_DIR` 环境变量则以该路径为准）：
   - `data/config.json` — 工作空间名称、学习场景（`general` / `language` / `skill` / `exam` / `research`）、自定义侧栏栏目列表 `customTabs`、AI 接入配置与外观主题。
   - `data/schedule.json` — 学习计划日程（**客户端已开启文件监听，修改保存后界面会自动热刷新，且支持一键撤销**）。
   - `data/custom-tabs.json` — 用户各自定义笔记板栏目的卡片列表（`Record<tabId, CustomBoardCard[]>`）。
   - `data/mistakes.json` — 错题 / 生词 / 踩坑 / 摘录复盘库（遵循 3 → 7 → 14 → 30 天艾宾浩斯节奏）。

---

## 2. 生成或调整学习计划（热刷新）

1. 先读取 `data/config.json`（确认 `scene`、`startDate`、`targetDate`、`dailyMinutes`）和 `data/schedule.json`（如已存在，务必保留用户已完成的 `done: true` 历史记录）。
2. 完整格式规范见 `docs/SCHEDULE_SCHEMA.md`。核心结构如下：

```json
{
  "version": 1,
  "generatedAt": "2026-12-27T12:00:00.000Z",
  "source": "ai",
  "days": [
    {
      "date": "2026-12-28",
      "weekday": "周一",
      "phase": "foundation",
      "title": "主题名称",
      "isBufferDay": false,
      "isLowEnergy": false,
      "blocks": [
        {
          "id": "day_2026-12-28_1",
          "type": "lecture",
          "title": "任务标题",
          "subtitle": "具体材料、章节或行动步骤",
          "estimatedMin": 45,
          "done": false
        }
      ]
    }
  ],
  "summary": {
    "totalDays": 7,
    "studyDays": 6,
    "bufferDays": 1,
    "totalEstimatedHours": 12.5,
    "estimatedFinishDate": "2027-01-03"
  }
}
```

3. 字段约束：
   - `phase` 仅允许：`"warmup" | "foundation" | "intensive" | "practice" | "review"`
   - `block.type` 仅允许：`"lecture" | "exercise" | "drill" | "review"`
   - 若直接修改本地文件，直接写入 `data/schedule.json`；若无法直接写文件（例如在手机端聊天），请将 JSON 包裹在 ```` ```study-plan-json ```` 代码块中发给用户，用户可直接复制粘贴或保存为 `.json` 在客户端一键上传导入。

---

## 3. 为用户添加自定义侧栏栏目或笔记卡片

### 3.1 添加侧栏栏目（改 `data/config.json` 的 `customTabs`）

```json
{
  "id": "tab_vocab_01",
  "title": "每日词句板",
  "kind": "board",
  "icon": "languages",
  "description": "英语/日语高频生词与例句"
}
```

- `kind`: `"board"`（自由笔记清单板）或 `"web"`（内嵌网页工具，需配 `url` 如 `"https://dictionary.cambridge.org/zhs/"`）
- `icon`: `"bookmark" | "languages" | "code" | "notebook" | "globe" | "sparkles" | "checklist" | "layers"`

### 3.2 向某个笔记板写入卡片（改 `data/custom-tabs.json`）

```json
{
  "tab_vocab_01": [
    {
      "id": "card_1",
      "title": "take it with a grain of salt",
      "content": "对某事持保留态度；不要全信。例：I take his advice with a grain of salt.",
      "tag": "地道表达",
      "done": false,
      "createdAt": "2026-12-27T12:00:00.000Z"
    }
  ]
}
```

---

## 4. 为用户自主开发全新的定制窗口 / 模块

当用户提出「帮我在 Study Studio 里加一个背单词翻卡窗口 / 番茄统计图表 / 代码沙盒」等二次开发需求时：

1. **必须先阅读**根目录的 `AGENTS.md` 与 `ARCHITECTURE.md`，遵循 `[PART P01..P17]` 模块编号与液态磨砂玻璃视觉体系（使用 `var(--surface-solid)`、`var(--ink-primary)`、`var(--accent-primary)`、`glass-panel`、`cta-pill` 等现有令牌，禁止硬编码黑白底色）。
2. 新建独立组件到 `src/components/<YourView>.tsx`，在顶部注释标注零件编号，并在 `src/components/SidebarRail.tsx` 与 `src/App.tsx` 中挂载。
3. 如需持久化新数据，按四件套更新：`src/types/studio.ts` → `src/types/ipc.ts` → `electron/store.ts` & `electron/main.ts` & `electron/preload.ts` → `src/hooks/useStudioData.ts`。
4. **交付前必须执行**：`npm run typecheck && npm run build`，确保 TypeScript 与打包零报错。
