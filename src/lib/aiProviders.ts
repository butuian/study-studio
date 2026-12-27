/**
 * ============================================================================
 * [PART P09 · Universal OpenAI-Compatible AI Provider & Plan Protocol]
 * File: src/lib/aiProviders.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 提供各大主流模型厂商（DeepSeek / OpenAI / OpenRouter / SiliconFlow / Ollama 本地模型）
 *      的一键 BaseURL + Model 预设；
 *   2. 实现零依赖、标准 OpenAI `/chat/completions` SSE 流式对话客户端（支持多模态截题图输入）；
 *   3. 从 AI 回复中提取 ```study-plan-json 代码块，支持「一键应用为学习计划」；
 *   4. 生成面向外部 Agent / 任意 AI 聊天窗的结构化定制计划提示词。
 * 改造指南：
 *   - 新增厂商只需往 AI_PROVIDER_PRESETS 追加一条即可；
 *   - 如需接入 Anthropic 原生或 MCP，可在此文件新增适配器并由 AiDrawer.tsx 调用。
 * ============================================================================
 */

import type {
  AiChatMessage,
  AiConfig,
  AiProviderPreset,
  CatalogData,
  ScheduleData,
  StudioConfig,
} from '../types/studio';

export interface AiProviderPresetMeta {
  id: AiProviderPreset;
  name: string;
  apiBaseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
  hint: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPresetMeta[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresKey: true,
    hint: '性价比极高，支持 deepseek-chat / deepseek-reasoner',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    apiBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    hint: '原生支持多模态识图（gpt-4o / gpt-4o-mini）',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    apiBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    requiresKey: true,
    hint: '一个 Key 调用 Claude / Gemini / GPT / DeepSeek 全模型',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    apiBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    requiresKey: true,
    hint: '国内直连，支持 Qwen / DeepSeek / GLM 等开源与视觉模型',
  },
  {
    id: 'ollama',
    name: 'Ollama（本地离线）',
    apiBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    requiresKey: false,
    hint: '零费用本地运行，先在终端执行 ollama serve 即可连接',
  },
  {
    id: 'custom',
    name: '自定义兼容接口',
    apiBaseUrl: 'http://127.0.0.1:8000/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false,
    hint: '支持任何 OpenAI 协议代理、OneAPI、vLLM、LM Studio',
  },
];

export const WEBVIEW_AI_PRESETS: Array<{ name: string; url: string; desc: string }> = [
  { name: 'DeepSeek 网页版', url: 'https://chat.deepseek.com', desc: '官方网页对话' },
  { name: 'ChatGPT', url: 'https://chatgpt.com', desc: 'OpenAI 网页版' },
  { name: 'Claude', url: 'https://claude.ai', desc: 'Anthropic 网页版' },
  { name: 'Kimi', url: 'https://kimi.moonshot.cn', desc: '长文档理解' },
  { name: '本地 Open WebUI', url: 'http://127.0.0.1:3000', desc: '本地私有部署前端' },
  { name: '本地 Agent Web GUI', url: 'http://127.0.0.1:51788', desc: 'DSH / 本地 Agent 端口' },
];

export const DEFAULT_SYSTEM_PROMPT = `你是 Study Studio 内置的 AI 学习规划师与答疑助手。
职责：
1. 讲解题目、梳理概念时条理清晰、直击关键步骤；
2. 当用户让你“制定/调整学习计划”时，请先用简洁中文说明排期思路，再严格输出一个可被客户端一键导入的 \`\`\`study-plan-json 代码块：
\`\`\`study-plan-json
{
  "days": [
    {
      "date": "YYYY-MM-DD",
      "phase": "foundation",
      "title": "当天主题",
      "isBufferDay": false,
      "isLowEnergy": false,
      "blocks": [
        {
          "type": "lecture",
          "title": "任务标题",
          "subtitle": "具体章节或练习范围",
          "estimatedMin": 60
        }
      ]
    }
  ]
}
\`\`\`
字段说明：
- phase 仅可取: "warmup" | "foundation" | "intensive" | "practice" | "review"
- block.type 仅可取: "lecture" | "exercise" | "drill" | "review"
- estimatedMin 为正整数分钟数。`;

export function buildPlanCustomizationPrompt(
  config: StudioConfig,
  catalog: CatalogData,
  schedule: ScheduleData,
  dataDir: string,
  focusDate?: string,
): string {
  const unitSummary = catalog.units
    .slice(0, 12)
    .map((u) => `- ${u.title}（${u.category}，${u.lectureVideoIds.length} 节视频）`)
    .join('\n');

  return [
    `请帮我定制/调整「${config.workspaceName}」的学习计划（目标：${config.goalTitle}）：`,
    `- 启动日期：${config.startDate}｜目标日期：${config.targetDate}`,
    `- 每日目标时长：${config.dailyMinutes} 分钟｜当前排期进度：${schedule.summary.completedBlocks}/${schedule.summary.totalBlocks} 块`,
    focusDate ? `- 当前关注日期：${focusDate}` : '',
    `- 本地排期文件（外部 Agent 可直接编辑热更新）：${dataDir}\\schedule.json`,
    catalog.units.length > 0
      ? `- 已扫描课程单元（共 ${catalog.units.length} 个，前 12 个示例）：\n${unitSummary}`
      : `- 当前尚未绑定本地课程目录（可先直接按我的目标生成纯文字日程 JSON）。`,
    ``,
    `请按 \`\`\`study-plan-json 格式输出可直接导入的每日计划（包含 date / phase / title / blocks），我的具体需求是：`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 从 AI 回复中提取最后一个合法的 ```study-plan-json 或 ```json 计划代码块
 */
export function extractStudyPlanJson(markdown: string): string | null {
  const tagged = [...markdown.matchAll(/```study-plan-json\s*([\s\S]*?)```/gi)];
  const candidates =
    tagged.length > 0
      ? tagged.map((m) => m[1].trim())
      : [...markdown.matchAll(/```json\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());

  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const raw = candidates[i];
    try {
      const parsed = JSON.parse(raw) as { days?: unknown };
      if (parsed && Array.isArray(parsed.days) && parsed.days.length > 0) {
        return raw;
      }
    } catch {
      // ignore invalid JSON blocks
    }
  }
  return null;
}

/**
 * 标准 OpenAI 兼容 `/chat/completions` 流式请求（支持 SSE delta 回调与可选图片输入）
 */
export async function streamOpenAiCompatibleChat(options: {
  ai: AiConfig;
  messages: AiChatMessage[];
  signal?: AbortSignal;
  onDelta: (chunkText: string) => void;
}): Promise<string> {
  const { ai, messages, signal, onDelta } = options;
  const baseUrl = (ai.apiBaseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const apiMessages: Array<{ role: string; content: unknown }> = [];
  if (ai.systemPrompt.trim()) {
    apiMessages.push({ role: 'system', content: ai.systemPrompt.trim() });
  }

  for (const msg of messages.slice(-24)) {
    if (msg.role === 'user' && msg.imageDataUrl) {
      apiMessages.push({
        role: 'user',
        content: [
          { type: 'text', text: msg.content || '请帮我分析这张学习截图。' },
          { type: 'image_url', image_url: { url: msg.imageDataUrl } },
        ],
      });
    } else {
      apiMessages.push({ role: msg.role, content: msg.content });
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (ai.apiKey.trim()) {
    headers.Authorization = `Bearer ${ai.apiKey.trim()}`;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: ai.model.trim() || 'deepseek-chat',
      temperature: Number.isFinite(ai.temperature) ? ai.temperature : 0.6,
      stream: true,
      messages: apiMessages,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 260) || response.statusText}`);
  }

  // Fallback for non-streaming endpoints returning application/json directly
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json') && !contentType.includes('event-stream')) {
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const full = json.choices?.[0]?.message?.content ?? '';
    if (full) onDelta(full);
    return full;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('响应流为空');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{
            delta?: { content?: string; reasoning_content?: string };
          }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // ignore keepalive / partial chunks
      }
    }
  }

  return fullText;
}
