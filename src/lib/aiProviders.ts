/**
 * ============================================================================
 * [PART P09 · Universal AI Provider Engine (China + Global) & Plan Protocol]
 * File: src/lib/aiProviders.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 内置国内外常用 AI 一键预设：
 *      - 原生 OpenAI 兼容 API：DeepSeek、豆包（火山方舟 Ark）、通义千问（百炼）、
 *        Kimi（月之暗面）、智谱 GLM、硅基流动、OpenAI、OpenRouter、Ollama 本地离线；
 *      - 网页/本地内嵌：豆包网页版、DeepSeek 网页版、Kimi、通义千问、腾讯元宝、智谱清言、
 *        ChatGPT、Claude、本地 Open WebUI、本地 Agent GUI；
 *      - 桌面/本地 Agent 文件协议：WorkBuddy（腾讯版小龙虾）、DeepSeek Harness、
 *        Claude Code、Codex、Cursor（直接读写 data/schedule.json 热重载 + 内置 SKILL.md）。
 *   2. 实现标准 OpenAI `/chat/completions` SSE 流式客户端（支持多模态截题图输入）；
 *   3. 提供 ```study-plan-json 自动提取与「让 AI 定制学习计划 / 自主开发新窗口」提示词生成器。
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
import { getSceneMeta } from './scenes';

export interface AiProviderPresetMeta {
  id: AiProviderPreset;
  name: string;
  region: 'cn' | 'global' | 'local';
  apiBaseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
  hint: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPresetMeta[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    region: 'cn',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresKey: true,
    hint: '国内直连高性价比，支持 deepseek-chat / deepseek-reasoner',
  },
  {
    id: 'doubao',
    name: '豆包 · 火山方舟',
    region: 'cn',
    apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-2-2-turbo-261215',
    requiresKey: true,
    hint: '字节火山引擎方舟 OpenAI 兼容接口（model 填模型 ID 或自己的推理接入点 ep-xxx）',
  },
  {
    id: 'qwen',
    name: '通义千问 · 百炼',
    region: 'cn',
    apiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    requiresKey: true,
    hint: '阿里云百炼兼容模式，支持 qwen-plus / qwen-max / qwen-vl-max（识图）',
  },
  {
    id: 'kimi',
    name: 'Kimi · 月之暗面',
    region: 'cn',
    apiBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-auto',
    requiresKey: true,
    hint: '长文本大纲与文献总结极强',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    region: 'cn',
    apiBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    requiresKey: true,
    hint: '提供免费/低价 glm-4-flash 及多模态 glm-4v 模型',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    region: 'cn',
    apiBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    requiresKey: true,
    hint: '一站聚合国内开源文本与视觉模型',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地离线',
    region: 'local',
    apiBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    requiresKey: false,
    hint: '无需 Key，零费用纯离线运行',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    region: 'global',
    apiBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    hint: '原生多模态识图（gpt-4o / gpt-4o-mini）',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    region: 'global',
    apiBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    requiresKey: true,
    hint: '一个 Key 切换 Claude / Gemini / GPT / DeepSeek',
  },
  {
    id: 'custom',
    name: '自定义兼容接口',
    region: 'local',
    apiBaseUrl: 'http://127.0.0.1:8000/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false,
    hint: '支持任意 OneAPI / NewAPI / LM Studio / vLLM',
  },
];

export const WEBVIEW_AI_PRESETS: Array<{ name: string; url: string; desc: string }> = [
  { name: '豆包网页版', url: 'https://www.doubao.com/chat/', desc: '字节豆包官方网页，免费免 Key、支持传文件与图片' },
  { name: 'DeepSeek 网页版', url: 'https://chat.deepseek.com', desc: 'DeepSeek 官方免费网页对话' },
  { name: 'Kimi', url: 'https://kimi.moonshot.cn', desc: '擅长上传超长 PDF 大纲/书单定制计划' },
  { name: '通义千问', url: 'https://tongyi.aliyun.com/qianwen/', desc: '阿里通义官方网页版' },
  { name: '腾讯元宝', url: 'https://yuanbao.tencent.com/', desc: '混元 + DeepSeek 双引擎网页版' },
  { name: '智谱清言', url: 'https://chatglm.cn/', desc: '智谱官方网页助手' },
  { name: 'ChatGPT', url: 'https://chatgpt.com', desc: 'OpenAI 网页版' },
  { name: 'Claude', url: 'https://claude.ai', desc: 'Anthropic 网页版' },
  { name: '本地 Open WebUI', url: 'http://127.0.0.1:3000', desc: '本地私有部署前端' },
  { name: '本地 Agent Web', url: 'http://127.0.0.1:51788', desc: 'DeepSeek Harness / 本地 Agent 端口' },
];

export const DEFAULT_SYSTEM_PROMPT = `你是 Study Studio 的通用 AI 学习规划师与私人导师。
支持任意学习领域（语言学习、技能与编程、考试考证、学术科研、自由阅读等）。

职责：
1. 讲解知识点、语言表达、代码或题目时清晰直观、循序渐进；
2. 当用户上传课程表、书单、大纲或让你“制定/调整学习计划”时，请先用简洁中文说明排期思路，再严格输出一个可被 Study Studio 一键导入的 \`\`\`study-plan-json 代码块：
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
          "subtitle": "具体章节、材料或行动清单",
          "estimatedMin": 45
        }
      ]
    }
  ]
}
\`\`\`
字段约束：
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
  const sceneMeta = getSceneMeta(config.scene);
  const unitSummary = catalog.units
    .slice(0, 12)
    .map((u) => `- ${u.title}（${u.category}，${u.lectureVideoIds.length} 节视频）`)
    .join('\n');

  return [
    `请帮我为「${config.workspaceName}」（场景：${sceneMeta.name}，目标：${config.goalTitle}）定制一份可执行的学习计划：`,
    `- 启动日期：${config.startDate}｜目标日期：${config.targetDate}`,
    `- 每日预计投入：${config.dailyMinutes} 分钟｜每周缓冲复盘日：周${'日一二三四五六'[config.bufferWeekday] ?? '日'}`,
    focusDate ? `- 当前关注日期：${focusDate}` : '',
    `- 如你是可操作本地文件的桌面 AI（如 WorkBuddy / DeepSeek Harness / Claude Code / Codex / Cursor），可直接按项目 docs/SCHEDULE_SCHEMA.md 将结果写入：${dataDir}\\schedule.json（客户端会自动热刷新）；`,
    `- 如你是网页对话 AI（如豆包 / DeepSeek / Kimi / 通义千问 / 元宝），请直接输出一个 \`\`\`study-plan-json 代码块（或可下载的 .json 文件），我会在 Study Studio 里一键导入！`,
    catalog.units.length > 0
      ? `- 我本地已导入 ${catalog.units.length} 个课程单元（部分目录）：\n${unitSummary}`
      : `- 我可以先向你上传我的大纲 / 书单 / 课程表截图或文字说明。`,
    ``,
    `输出 JSON 格式要求：顶层对象含 days 数组，每天含 date (YYYY-MM-DD)、phase (warmup/foundation/intensive/practice/review)、title、isBufferDay、blocks 数组（每项含 type: lecture/exercise/drill/review、title、subtitle、estimatedMin）。`,
    `我的具体学习目标、基础水平与资料如下（你可以直接补充或附带文件）：`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 生成发给 WorkBuddy / Claude Code / Codex / Cursor / DSH 的「AI 自主定制新窗口/新模块」指令
 */
export function buildAiCustomizeWindowPrompt(
  projectDir: string,
  dataDir: string,
  idea = '例如：新增一个带艾宾浩斯翻转卡片的「英语单词背诵」侧栏窗口',
): string {
  return [
    `请帮我二次定制本地开源项目 Study Studio：`,
    `- 项目目录：${projectDir}`,
    `- 数据目录：${dataDir}`,
    `- 请先完整阅读项目根目录的 AGENTS.md 与 ARCHITECTURE.md，严格遵循 [PART P01..P17] 的零件结构与 Electron IPC 规范；`,
    `- 改完后请运行 npm run typecheck && npm run build 验证零报错。`,
    ``,
    `我想新增或改造的功能 / 自定义窗口是：`,
    idea,
  ].join('\n');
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
  /** 由 AI 伴学记忆插件等按需附加的系统上下文（关闭插件时为空） */
  extraSystemPrompt?: string;
  signal?: AbortSignal;
  onDelta: (chunkText: string) => void;
}): Promise<string> {
  const { ai, messages, extraSystemPrompt, signal, onDelta } = options;
  const baseUrl = (ai.apiBaseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const apiMessages: Array<{ role: string; content: unknown }> = [];
  const systemParts: string[] = [];
  if (ai.systemPrompt.trim()) systemParts.push(ai.systemPrompt.trim());
  if (extraSystemPrompt && extraSystemPrompt.trim()) systemParts.push(extraSystemPrompt.trim());
  if (systemParts.length > 0) {
    apiMessages.push({ role: 'system', content: systemParts.join('\n\n') });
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
  if (!reader) throw new Error('响应流为空');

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
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // ignore partial keepalive frames
      }
    }
  }

  return fullText;
}
