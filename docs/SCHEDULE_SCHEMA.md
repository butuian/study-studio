# Study Studio · AI 学习计划 JSON 协议 (`SCHEDULE_SCHEMA.md`)

Study Studio 的排期引擎对 AI 完全开放。任意 AI（内置对话模型、网页聊天机器人，或本地 Coding Agent 如 Claude Code / Codex / Cursor / DeepSeek Harness）只要输出符合以下规范的 JSON，即可：
1. 在右侧 **AI 侧栏原生对话** 中，用 ```` ```study-plan-json ```` 代码块包裹 → 前端自动出现「一键应用为我的学习计划」按钮；
2. 在 **外部 Agent 模式** 下，直接写入 `data/schedule.json` → 客户端自动热重载并保留撤销快照。

---

## 最小合法输入结构（AI 生成只需输出这些字段）

```json
{
  "days": [
    {
      "date": "2027-01-10",
      "phase": "foundation",
      "title": "当天学习主题",
      "isBufferDay": false,
      "isLowEnergy": false,
      "blocks": [
        {
          "type": "lecture",
          "title": "任务标题",
          "subtitle": "具体章节、视频或题号范围",
          "estimatedMin": 60
        },
        {
          "type": "exercise",
          "title": "配套习题练习",
          "subtitle": "完成第 1 章课后 1-10 题",
          "estimatedMin": 45
        }
      ]
    }
  ]
}
```

## 字段枚举与自动补全规则

| 字段 | 必填 | 允许值 / 说明 | 缺失时客户端自动补全 |
|---|---|---|---|
| `days[].date` | 推荐 | `YYYY-MM-DD` | 从 `config.startDate` 起按索引顺延 |
| `days[].phase` | 推荐 | `"warmup"` \| `"foundation"` \| `"intensive"` \| `"practice"` \| `"review"` | 默认 `"foundation"` |
| `days[].title` | 推荐 | 当日主题短标题 | `"第 N 天学习"` |
| `days[].weekday` | 可选 | `"周一"` ~ `"周日"` | 按 `date` 自动计算 |
| `days[].blocks[].type` | 推荐 | `"lecture"`（主课）\| `"exercise"`（练习）\| `"drill"`（巩固）\| `"review"`（复盘） | 默认 `"lecture"` |
| `days[].blocks[].title` | 必填 | 单块任务标题 | `"学习任务 N"` |
| `days[].blocks[].subtitle` | 可选 | 副标题说明 | `""` |
| `days[].blocks[].estimatedMin` | 推荐 | 预计耗时（正整数分钟） | 默认 `45` |
| `days[].blocks[].unitId / videoIds / bookId` | 可选 | 可引用 `data/catalog.json` 中扫描出的真实 ID，实现点击任务直跳对应视频/PDF | 可省略（纯日程任务） |

> 完整示例见 [templates/schedule.example.json](../templates/schedule.example.json)。
