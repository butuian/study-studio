/**
 * ============================================================================
 * [PART P13j · Native Notion AI Engine & Markdown Block Parser]
 * File: src/lib/notionAi.ts
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 笔记工作台原生 Notion AI 写作引擎：
 *   1. 定义写作生成 / 编辑润色 / 学习提炼三大类快捷动作预设（NOTION_AI_PRESETS）；
 *   2. 提供零依赖、高精度 `markdownToNoteBlocks(markdown)` 解析器，将模型流式输出
 *      直接映射为原生 `NoteBlock[]`（标题 / 待办 / 列表 / 折叠回忆卡 / 提示框 /
 *      引用 / 代码块 / 分割线 / 正文）；
 *   3. 提供 `canUseInlineApi(ai)` 就绪度判断（支持 API Key 与本地免费 Ollama）；
 *   4. 提供 `streamNotionInlineAi(options)` 原地流式写作客户端（复用通用 OpenAI
 *      兼容流式通道，支持首轮生成与二次追改微调）。
 * ============================================================================
 */

import type {
  AiChatMessage,
  AiConfig,
  AppLanguage,
  NoteBlock,
  NoteCalloutTone,
} from '../types/studio';
import { streamOpenAiCompatibleChat } from './aiProviders';
import { getCurrentLanguage } from './langState';

/* -------------------------------------------------------------------------- */
/*  Action Types & Presets                                                    */
/* -------------------------------------------------------------------------- */

export type NotionAiActionId =
  | 'continue'
  | 'summarize'
  | 'flashcards'
  | 'polish'
  | 'academic'
  | 'simplify'
  | 'todos'
  | 'explain'
  | 'translate'
  | 'custom';

export type NotionAiPresetGroup = 'write' | 'edit' | 'study';

export interface NotionAiPreset {
  id: NotionAiActionId;
  label: string;
  desc: string;
  group: NotionAiPresetGroup;
  selectionOnly?: boolean;
}

export const NOTION_AI_GROUP_LABELS: Record<NotionAiPresetGroup, string> = {
  write: '写作生成',
  edit: '编辑润色',
  study: '学习提炼',
};

export const NOTION_AI_GROUP_LABELS_EN: Record<NotionAiPresetGroup, string> = {
  write: 'Drafting',
  edit: 'Editing',
  study: 'Study Synthesis',
};

export function getNotionAiGroupLabels(
  lang: AppLanguage = getCurrentLanguage(),
): Record<NotionAiPresetGroup, string> {
  return lang === 'en' ? NOTION_AI_GROUP_LABELS_EN : NOTION_AI_GROUP_LABELS;
}

export const NOTION_AI_PRESETS: NotionAiPreset[] = [
  {
    id: 'continue',
    label: '续写下文',
    desc: '承接当前语境顺畅延展思路',
    group: 'write',
  },
  {
    id: 'summarize',
    label: '提炼核心总结',
    desc: '提炼结构化要点与关键结论',
    group: 'study',
  },
  {
    id: 'flashcards',
    label: '生成主动回忆折叠卡',
    desc: '输出可折叠问答卡，适合复习背诵',
    group: 'study',
  },
  {
    id: 'todos',
    label: '提取行动待办清单',
    desc: '把内容转为可勾选的待办事项',
    group: 'study',
  },
  {
    id: 'polish',
    label: '润色与表达优化',
    desc: '优化行文节奏，使表达更流畅清晰',
    group: 'edit',
    selectionOnly: true,
  },
  {
    id: 'academic',
    label: '改写为学术/专业风格',
    desc: '增强论证严谨性与专业术语规范度',
    group: 'edit',
    selectionOnly: true,
  },
  {
    id: 'simplify',
    label: '精简压缩要点',
    desc: '去除冗余表述，保留核心信息',
    group: 'edit',
    selectionOnly: true,
  },
  {
    id: 'explain',
    label: '深度解释与举例',
    desc: '拆解原理机制并配直观类比或示例',
    group: 'study',
    selectionOnly: true,
  },
  {
    id: 'translate',
    label: '中英互译',
    desc: '自动识别语种，自然精准中英互译',
    group: 'edit',
    selectionOnly: true,
  },
];

export const NOTION_AI_PRESETS_EN: NotionAiPreset[] = [
  {
    id: 'continue',
    label: 'Continue writing',
    desc: 'Extend naturally from your current context',
    group: 'write',
  },
  {
    id: 'summarize',
    label: 'Summarize key points',
    desc: 'Distill structured takeaways and conclusions',
    group: 'study',
  },
  {
    id: 'flashcards',
    label: 'Active-recall flashcards',
    desc: 'Generate collapsible Q&A toggles for review',
    group: 'study',
  },
  {
    id: 'todos',
    label: 'Extract action items',
    desc: 'Turn notes into checkable to-do items',
    group: 'study',
  },
  {
    id: 'polish',
    label: 'Improve writing',
    desc: 'Refine flow, clarity, and rhythm',
    group: 'edit',
    selectionOnly: true,
  },
  {
    id: 'academic',
    label: 'Academic tone',
    desc: 'Tighten precision and scholarly register',
    group: 'edit',
    selectionOnly: true,
  },
  {
    id: 'simplify',
    label: 'Make concise',
    desc: 'Cut fluff while preserving core ideas',
    group: 'edit',
    selectionOnly: true,
  },
  {
    id: 'explain',
    label: 'Explain in depth',
    desc: 'Break down mechanisms with concrete examples',
    group: 'study',
    selectionOnly: true,
  },
  {
    id: 'translate',
    label: 'Translate EN ↔ ZH',
    desc: 'Auto-detect language and translate faithfully',
    group: 'edit',
    selectionOnly: true,
  },
];

export function getNotionAiPresets(
  lang: AppLanguage = getCurrentLanguage(),
): NotionAiPreset[] {
  return lang === 'en' ? NOTION_AI_PRESETS_EN : NOTION_AI_PRESETS;
}

/* -------------------------------------------------------------------------- */
/*  Unique Block ID Generator                                                 */
/* -------------------------------------------------------------------------- */

let aiBlockSeq = 0;

function createAiBlockId(): string {
  aiBlockSeq = (aiBlockSeq + 1) % 1000000;
  const rand = Math.random().toString(36).slice(2, 7);
  return `blk_ai_${Date.now().toString(36)}_${aiBlockSeq.toString(36)}_${rand}`;
}

/* -------------------------------------------------------------------------- */
/*  Markdown -> Native NoteBlock[] Parser                                     */
/* -------------------------------------------------------------------------- */

function computeIndentLevel(leadingWhitespace: string): number {
  let spaces = 0;
  for (const ch of leadingWhitespace) {
    spaces += ch === '\t' ? 2 : 1;
  }
  return Math.max(0, Math.min(3, Math.floor(spaces / 2)));
}

function normalizeCodeLanguage(raw: string): string {
  const lang = raw.trim().toLowerCase();
  if (!lang || lang === 'plain' || lang === 'plaintext' || lang === 'txt') {
    return 'text';
  }
  if (lang === 'javascript' || lang === 'jsx') return 'js';
  if (lang === 'typescript' || lang === 'tsx') return 'ts';
  if (lang === 'py' || lang === 'python3') return 'python';
  if (lang === 'sh' || lang === 'shell' || lang === 'zsh') return 'bash';
  if (lang === 'latex' || lang === 'tex') return 'math';
  return lang;
}

function unwrapOuterMarkdownFence(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Match outer ```markdown ... ``` or ```md ... ```
  const openMatch = trimmed.match(/^```(?:markdown|md)[ \t]*\n([\s\S]*)$/i);
  if (!openMatch) return trimmed;

  const rest = openMatch[1];
  const closeMatch = rest.match(/^([\s\S]*?)\n```[ \t]*$/);
  if (closeMatch) {
    return closeMatch[1].trim();
  }
  // Support partial streaming output where closing fence hasn't arrived yet
  return rest.trim();
}

function mapAlertToCallout(tag: string): { icon: string; tone: NoteCalloutTone } {
  switch (tag.toUpperCase()) {
    case 'NOTE':
      return { icon: '📌', tone: 'blue' };
    case 'TIP':
      return { icon: '💡', tone: 'sage' };
    case 'IMPORTANT':
      return { icon: '✨', tone: 'amber' };
    case 'WARNING':
    case 'CAUTION':
      return { icon: '⚠️', tone: 'rose' };
    default:
      return { icon: '💡', tone: 'neutral' };
  }
}

function mapEmojiToCallout(emoji: string): { icon: string; tone: NoteCalloutTone } {
  switch (emoji) {
    case '💡':
    case '✨':
    case '🎯':
      return { icon: emoji, tone: 'amber' };
    case '⚠️':
    case '⚠':
    case '❗':
    case '🔥':
      return { icon: emoji === '⚠' ? '⚠️' : emoji, tone: 'rose' };
    case '📌':
    case '📖':
    case '📝':
    case 'ℹ️':
      return { icon: emoji, tone: 'blue' };
    case '✅':
    case '🧠':
      return { icon: emoji, tone: 'sage' };
    default:
      return { icon: emoji, tone: 'neutral' };
  }
}

/**
 * 将标准或流式 Markdown 精准转换为 Study Studio 原生 `NoteBlock[]`。
 * 零外部依赖，支持：
 *   - `<details><summary>...</summary>...</details>` 与 `▶ 标题 + 缩进正文` -> `toggle`（默认折叠）
 *   - ```` ```lang ... ``` ```` -> `code`
 *   - `#` / `##` / `###` -> `heading1` / `heading2` / `heading3`
 *   - `- [ ]` / `- [x]` / `* [x]`（含缩进 0..3）-> `todo`
 *   - `- ` / `* ` / `+ `（含缩进 0..3）-> `bullet`
 *   - `1. ` / `2. `（含缩进 0..3）-> `numbered`
 *   - `> [!NOTE|TIP|IMPORTANT|WARNING]` 与 `> 💡/✨/⚠️/📌 ` -> `callout`
 *   - 连续 `> ` -> `quote`
 *   - `---` / `***` / `___` -> `divider`
 *   - 普通文本行 -> `paragraph`
 */
export function markdownToNoteBlocks(markdown: string): NoteBlock[] {
  const normalized = unwrapOuterMarkdownFence(
    markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
  );
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const blocks: NoteBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // 1. Skip blank lines
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 2. Fenced code block: ```lang ... ```
    const fenceOpen = trimmed.match(/^```([a-zA-Z0-9_+-]*)[ \t]*$/);
    if (fenceOpen) {
      const language = normalizeCodeLanguage(fenceOpen[1] ?? '');
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        if (/^```[ \t]*$/.test(lines[i].trim())) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push({
        id: createAiBlockId(),
        type: 'code',
        language,
        content: codeLines.join('\n'),
      });
      continue;
    }

    // 3. HTML <details> / <summary> toggle block (single-line or multi-line)
    if (/^<details(?:\s+[^>]*)?>/i.test(trimmed)) {
      const gathered: string[] = [];
      let closed = false;
      while (i < lines.length) {
        const cur = lines[i];
        gathered.push(cur);
        i += 1;
        if (/<\/details>/i.test(cur)) {
          closed = true;
          break;
        }
      }
      let joined = gathered.join('\n');
      joined = joined.replace(/^<details(?:\s+[^>]*)?>/i, '');
      if (closed) {
        joined = joined.replace(/<\/details>\s*$/i, '');
      }

      let summaryText = '';
      let bodyText = '';
      const summaryMatch = joined.match(/<summary(?:\s+[^>]*)?>([\s\S]*?)<\/summary>/i);
      if (summaryMatch) {
        summaryText = summaryMatch[1].replace(/\s+/g, ' ').trim();
        bodyText = joined
          .slice((summaryMatch.index ?? 0) + summaryMatch[0].length)
          .trim();
      } else {
        // Streaming partial state before </summary> completes
        const partialSummary = joined.match(/<summary(?:\s+[^>]*)?>([^\n]*)/i);
        if (partialSummary) {
          summaryText = partialSummary[1].trim();
          bodyText = joined
            .slice((partialSummary.index ?? 0) + partialSummary[0].length)
            .trim();
        } else {
          const nonEmpty = joined
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          summaryText = nonEmpty[0] || '折叠内容';
          bodyText = nonEmpty.slice(1).join('\n').trim();
        }
      }

      blocks.push({
        id: createAiBlockId(),
        type: 'toggle',
        content: summaryText || '折叠内容',
        childrenText: bodyText,
        collapsed: true,
      });
      continue;
    }

    // 4. Arrow toggle syntax: `▶ 标题` followed by indented (>=2 spaces or tab) lines
    const arrowToggle = rawLine.match(/^\s*(?:▶|▸|▷)\s+(.+)$/);
    if (arrowToggle) {
      const title = arrowToggle[1].trim();
      const childLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          // Keep blank line only if another indented line follows
          if (i + 1 < lines.length && /^(?: {2,}|\t)/.test(lines[i + 1])) {
            childLines.push('');
            i += 1;
            continue;
          }
          break;
        }
        if (/^(?: {2,}|\t)/.test(nextLine)) {
          childLines.push(nextLine.replace(/^(?: {2}|\t)/, ''));
          i += 1;
          continue;
        }
        break;
      }
      blocks.push({
        id: createAiBlockId(),
        type: 'toggle',
        content: title,
        childrenText: childLines.join('\n').trim(),
        collapsed: true,
      });
      continue;
    }

    // 5. Divider: --- / *** / ___
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({
        id: createAiBlockId(),
        type: 'divider',
        content: '',
      });
      i += 1;
      continue;
    }

    // 6. Headings: # / ## / ### (####+ gracefully maps to heading3)
    const headingMatch = rawLine.match(/^\s*(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
      const type =
        level === 1 ? 'heading1' : level === 2 ? 'heading2' : 'heading3';
      blocks.push({
        id: createAiBlockId(),
        type,
        content,
      });
      i += 1;
      continue;
    }

    // 7. Todo list item: - [ ] / - [x] / * [X] / + [ ] (must be checked before bullet)
    const todoMatch = rawLine.match(/^([ \t]*)(?:[-*+])\s+\[([ xX])\]\s*(.*)$/);
    if (todoMatch) {
      blocks.push({
        id: createAiBlockId(),
        type: 'todo',
        checked: todoMatch[2].toLowerCase() === 'x',
        indent: computeIndentLevel(todoMatch[1]),
        content: todoMatch[3].trim(),
      });
      i += 1;
      continue;
    }

    // 8. Bullet list item: - / * / +
    const bulletMatch = rawLine.match(/^([ \t]*)(?:[-*+])\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({
        id: createAiBlockId(),
        type: 'bullet',
        indent: computeIndentLevel(bulletMatch[1]),
        content: bulletMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // 9. Numbered list item: 1. / 2)
    const numberedMatch = rawLine.match(/^([ \t]*)\d+[.)]\s+(.+)$/);
    if (numberedMatch) {
      blocks.push({
        id: createAiBlockId(),
        type: 'numbered',
        indent: computeIndentLevel(numberedMatch[1]),
        content: numberedMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // 10. Blockquote or Callout (> [!NOTE|TIP|IMPORTANT|WARNING] or > 💡/✨/⚠️/📌)
    if (/^\s*>\s?/.test(rawLine)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }

      const firstLine = (quoteLines[0] ?? '').trim();
      const alertMatch = firstLine.match(
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i,
      );
      if (alertMatch) {
        const { icon, tone } = mapAlertToCallout(alertMatch[1]);
        const restLines: string[] = [];
        if (alertMatch[2]?.trim()) restLines.push(alertMatch[2].trim());
        for (let k = 1; k < quoteLines.length; k += 1) {
          restLines.push(quoteLines[k]);
        }
        blocks.push({
          id: createAiBlockId(),
          type: 'callout',
          icon,
          calloutTone: tone,
          content: restLines.join('\n').trim(),
        });
        continue;
      }

      const emojiMatch = firstLine.match(
        /^(💡|✨|⚠️|⚠|📌|🔥|✅|❗|🧠|📝|🎯|📖|ℹ️)\s+(.+)$/,
      );
      if (emojiMatch) {
        const { icon, tone } = mapEmojiToCallout(emojiMatch[1]);
        const restLines = [emojiMatch[2].trim(), ...quoteLines.slice(1)];
        blocks.push({
          id: createAiBlockId(),
          type: 'callout',
          icon,
          calloutTone: tone,
          content: restLines.join('\n').trim(),
        });
        continue;
      }

      blocks.push({
        id: createAiBlockId(),
        type: 'quote',
        content: quoteLines.join('\n').trim(),
      });
      continue;
    }

    // 11. Default: plain paragraph line
    blocks.push({
      id: createAiBlockId(),
      type: 'paragraph',
      content: trimmed,
    });
    i += 1;
  }

  return blocks;
}

/**
 * 为已生成的原生块列表生成直观统计摘要，例如：
 * "已生成 6 个内容块（含 3 张折叠回忆卡）"
 */
export function summarizeGeneratedBlocks(
  blocks: NoteBlock[],
  lang: AppLanguage = getCurrentLanguage(),
): string {
  const isEn = lang === 'en';
  if (blocks.length === 0) return isEn ? 'Nothing to insert yet' : '暂无可插入内容';
  const toggleCount = blocks.filter((b) => b.type === 'toggle').length;
  const todoCount = blocks.filter((b) => b.type === 'todo').length;
  const codeCount = blocks.filter((b) => b.type === 'code').length;
  const calloutCount = blocks.filter((b) => b.type === 'callout').length;

  const highlights: string[] = [];
  if (toggleCount > 0) {
    highlights.push(isEn ? `${toggleCount} flashcard${toggleCount > 1 ? 's' : ''}` : `${toggleCount} 张折叠回忆卡`);
  }
  if (todoCount > 0) {
    highlights.push(isEn ? `${todoCount} to-do${todoCount > 1 ? 's' : ''}` : `${todoCount} 项待办`);
  }
  if (calloutCount > 0) {
    highlights.push(isEn ? `${calloutCount} callout${calloutCount > 1 ? 's' : ''}` : `${calloutCount} 条结论提示`);
  }
  if (codeCount > 0) {
    highlights.push(isEn ? `${codeCount} code block${codeCount > 1 ? 's' : ''}` : `${codeCount} 段代码`);
  }

  if (isEn) {
    const unit = blocks.length === 1 ? 'block' : 'blocks';
    return highlights.length > 0
      ? `Generated ${blocks.length} ${unit} (${highlights.join(', ')})`
      : `Generated ${blocks.length} ${unit}`;
  }
  if (highlights.length > 0) {
    return `已生成 ${blocks.length} 个内容块（含 ${highlights.join('、')}）`;
  }
  return `已生成 ${blocks.length} 个内容块`;
}

/* -------------------------------------------------------------------------- */
/*  API Readiness Check                                                       */
/* -------------------------------------------------------------------------- */

export interface InlineApiStatus {
  ready: boolean;
  reason?: string;
  modelLabel: string;
}

/**
 * 判断当前 AI 配置是否具备原地流式写作能力。
 * 开源默认策略：
 *   1. 首选推荐云端 API 密钥：只要填写了非空 apiKey，即刻可用（方便稳定、零环境门槛）；
 *   2. 本地 AI（Ollama）：仅在用户显式处于原生 API 模式且选择 Ollama 时才直连本机端口，
 *      避免新用户未装 Ollama 时默认尝试请求 127.0.0.1:11434 报错。
 */
export function canUseInlineApi(
  ai?: AiConfig,
  lang: AppLanguage = getCurrentLanguage(),
): InlineApiStatus {
  const isEn = lang === 'en';
  const unconfiguredReason = isEn
    ? 'Connect AI to stream inline: add a cloud API key (recommended, zero setup) or configure local Ollama.'
    : '首次使用请先接入 AI：推荐添加 API 密钥（方便稳定、零环境门槛），也可连接本地 AI';
  const unconfiguredLabel = isEn ? 'AI not configured' : '未配置 AI';

  if (!ai) {
    return {
      ready: false,
      reason: unconfiguredReason,
      modelLabel: unconfiguredLabel,
    };
  }

  const modelLabel =
    ai.model?.trim() ||
    (ai.providerPreset === 'ollama' ? 'qwen2.5:7b' : 'deepseek-chat');

  if (Boolean(ai.apiKey?.trim())) {
    return {
      ready: true,
      modelLabel,
    };
  }

  if (ai.mode === 'api' && ai.providerPreset === 'ollama') {
    return {
      ready: true,
      modelLabel: isEn ? `Local · ${modelLabel}` : `本地 · ${modelLabel}`,
    };
  }

  return {
    ready: false,
    reason: unconfiguredReason,
    modelLabel: unconfiguredLabel,
  };
}

/**
 * 将底层网络/API 异常转换为清晰、可操作的诊断文案，彻底消除干涩的「Failed to fetch」。
 */
export function formatNotionAiError(
  err: unknown,
  ai?: AiConfig,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  const isEn = lang === 'en';
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const trimmed = raw.trim();

  const isNetworkFetchError =
    /failed to fetch|networkerror|load failed|err_connection_refused|econnrefused|fetch failed/i.test(
      trimmed,
    );

  if (isNetworkFetchError) {
    const baseUrl = (ai?.apiBaseUrl || '').trim();
    const isLocalOllama =
      ai?.providerPreset === 'ollama' ||
      /127\.0\.0\.1:11434|localhost:11434/i.test(baseUrl);
    if (isLocalOllama) {
      return isEn
        ? 'Cannot reach local Ollama (127.0.0.1:11434). Start Ollama locally, switch to a cloud API key, or send this prompt to the AI sidebar.'
        : '连不上本机 Ollama 服务（127.0.0.1:11434）：本机未启动 Ollama，请先启动 Ollama，或点右侧去配置云端 API（DeepSeek / Kimi / 通义等），也可改发到右侧 AI 侧栏。';
    }
    let hostHint = baseUrl;
    try {
      if (baseUrl) hostHint = new URL(baseUrl).host;
    } catch {
      // keep raw
    }
    return isEn
      ? `Unable to reach the model endpoint${hostHint ? ` (${hostHint})` : ''}. Check your network connection and API Base URL, or use the AI sidebar.`
      : `无法连接到模型接口${hostHint ? `（${hostHint}）` : ''}：请检查网络连接、接口地址是否正确，或切到右侧 AI 侧栏使用。`;
  }

  if (/401|unauthorized|invalid api key|incorrect api key/i.test(trimmed)) {
    return isEn
      ? 'Invalid or expired API Key. Open AI Settings to verify your key.'
      : 'API Key 无效或已过期，请点击「去配置模型」检查密钥设置。';
  }
  if (/404|not found|model.*not.*found/i.test(trimmed)) {
    return isEn
      ? `Model or endpoint not found (${ai?.model || 'current model'}). Check your model name and base URL in AI Settings.`
      : `模型名称或接口地址不可用（${ai?.model || '当前模型'}），请点击「去配置模型」核对。`;
  }
  if (/429|rate limit|quota/i.test(trimmed)) {
    return isEn
      ? 'Rate limit or quota exceeded (HTTP 429). Retry shortly or switch models.'
      : '请求过于频繁或额度不足（429），请稍后再试或切换其他模型。';
  }

  return trimmed || (isEn ? 'Generation failed. Please check your network or AI settings.' : '生成请求失败，请检查网络或模型配置。');
}

/* -------------------------------------------------------------------------- */
/*  Native Streaming Inline AI Generation                                     */
/* -------------------------------------------------------------------------- */

export interface StreamNotionInlineAiOptions {
  ai: AiConfig;
  action: NotionAiActionId;
  customPrompt?: string;
  pageTitle?: string;
  contextBefore?: string;
  selectedText?: string;
  fullPageMarkdown?: string;
  refineInstruction?: string;
  previousOutput?: string;
  /** 由 AI 伴学记忆插件按需提供的精简记忆背景 */
  extraSystemPrompt?: string;
  signal?: AbortSignal;
  onDelta: (chunkText: string) => void;
}

function buildNotionAiSystemPrompt(
  action: NotionAiActionId,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  if (lang === 'en') {
    const rules = [
      'You are a native AI writing engine embedded inside a minimalist block-based study notes editor.',
      'Strict output rules:',
      '1. Output clean, structured Markdown ready to insert directly—no preamble, filler, or sign-off.',
      '2. Never wrap the entire response in a ```markdown ... ``` fence (only use fenced code blocks for actual code snippets).',
      '3. Use native block syntax: headings (## / ###), bullet lists (- ), numbered lists (1. ), to-dos (- [ ] ), quotes (> ), and callouts (> 💡 Key takeaway).',
      '4. Match the note language (default English) with crisp, high-signal phrasing.',
    ];
    if (action === 'flashcards') {
      rules.push(
        '5. Task: generate 3–6 high-yield active-recall toggle flashcards using exact HTML details syntax:',
        '<details>',
        '<summary>Sharp self-test question</summary>',
        'Clear, structured answer and memory anchor',
        '</details>',
        'Separate each card with a blank line and add no extra intro or outro.',
      );
    } else if (action === 'todos') {
      rules.push(
        '5. Task: extract actionable next steps using standard Markdown checkboxes `- [ ] Concrete action item`.',
      );
    } else if (action === 'summarize') {
      rules.push(
        '5. Task: open with one `> 💡 ` callout summarizing the core takeaway, followed by `### Key Points` and 3–6 concise bullets.',
      );
    }
    return rules.join('\n');
  }

  const baseRules = [
    '你是内置在高级知识库笔记编辑器中的专业 AI 写作引擎。',
    '输出规范（必须严格遵守）：',
    '1. 直接输出可落盘的结构化 Markdown 正文，绝不寒暄、不解释、不添加“好的”“以下是结果”等前后废话。',
    '2. 绝不要用 ```markdown ... ``` 包裹整篇输出（仅在真正需要展示代码片段时使用带语言标注的代码块）。',
    '3. 善用原生块级语法：二级/三级标题（## / ###）、无序列表（- ）、有序列表（1. ）、待办（- [ ] ）、引用（> ）、重点结论提示框（> 💡 结论内容）。',
    '4. 语言默认跟随笔记原文语种（通常为简体中文），表达凝练、准确、高信息密度。',
  ];

  if (action === 'flashcards') {
    baseRules.push(
      '5. 当前任务是生成「主动回忆折叠卡」：请严格输出 3~6 张高质量问答卡，每张卡必须使用以下精确 HTML 折叠语法：',
      '<details>',
      '<summary>简明精准的自测问题</summary>',
      '清晰、结构化的答案与关键记忆锚点（可用简洁要点）',
      '</details>',
      '每张卡之间空一行，不要输出额外开场白或结束语。',
    );
  } else if (action === 'todos') {
    baseRules.push(
      '5. 当前任务是提取行动待办清单：请使用标准 Markdown 复选框 `- [ ] 具体可执行的下一步行动` 输出，按优先级或先后顺序排列，每条简洁具体。',
    );
  } else if (action === 'summarize') {
    baseRules.push(
      '5. 当前任务是提炼核心总结：先用 1 条 `> 💡 ` 提示框给出 1~2 句总括核心结论，再用 `### 核心要点` + 3~6 条高密度列表提炼关键脉络与易错点。',
    );
  }

  return baseRules.join('\n');
}

function buildActionInstruction(
  action: NotionAiActionId,
  customPrompt?: string,
  hasSelection?: boolean,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  if (lang === 'en') {
    switch (action) {
      case 'continue':
        return 'Continue writing naturally in the same voice and structure (2–4 concise blocks) without repeating existing sentences.';
      case 'summarize':
        return hasSelection
          ? 'Summarize the selected text into clear, high-signal takeaways.'
          : 'Summarize this note: open with a `> 💡 ` callout takeaway, then list 3–6 high-density key points.';
      case 'flashcards':
        return 'Create 3–6 progressive active-recall flashcards using exact `<details><summary>Question</summary>\\nAnswer\\n</details>` syntax.';
      case 'todos':
        return 'Extract concrete, actionable to-do items using `- [ ] ` checkboxes.';
      case 'polish':
        return 'Polish clarity, flow, and phrasing while keeping the original meaning intact.';
      case 'academic':
        return 'Rewrite in a crisp, rigorous academic register with precise terminology.';
      case 'simplify':
        return 'Condense the text by removing filler while preserving every key idea.';
      case 'explain':
        return 'Explain the core concept deeply with an intuitive mechanism, a concrete example, and a `> ⚠️ ` pitfall callout if helpful.';
      case 'translate':
        return 'Auto-detect the language and translate faithfully between English and Simplified Chinese while preserving Markdown structure.';
      case 'custom':
      default:
        return customPrompt?.trim() || 'Draft clear, well-structured study notes based on the current page context.';
    }
  }

  switch (action) {
    case 'continue':
      return '请自然承接上文语境与写作风格，继续向下撰写有价值的后续内容（约 2~4 个结构化内容块），不要重复已有句子。';
    case 'summarize':
      return hasSelection
        ? '请提炼选中片段的核心观点与关键结论，输出清晰的结构化总结。'
        : '请基于当前笔记全文提炼核心总结：以 1 条 `> 💡 ` 结论提示框开篇，随后列出 3~6 条高密度核心要点。';
    case 'flashcards':
      return '请基于提供的笔记内容，设计 3~6 张由浅入深的主动回忆折叠问答卡（严格使用 <details><summary>问题</summary>\\n答案\\n</details> 格式）。';
    case 'todos':
      return '请从内容中提取清晰可执行的行动待办清单，全部使用 `- [ ] ` 待办格式输出。';
    case 'polish':
      return '请对原文进行润色与表达优化：保持核心语义不变，理顺逻辑衔接，使行文更流畅、精准、克制优雅。';
    case 'academic':
      return '请将内容改写为严谨的学术/专业风格：术语规范、逻辑递进清晰、去除口语化表述。';
    case 'simplify':
      return '请精简压缩原文：删除冗余修饰与重复信息，用更紧凑直接的表达保留全部关键要点。';
    case 'explain':
      return '请对核心概念或难点做深度解释：先给直观定义与底层机制，再配 1 个具体易懂的示例或类比，必要时附 1 条 `> ⚠️ ` 常见误区提醒。';
    case 'translate':
      return '请自动识别原文语种并完成高质量中英互译（中文译为地道自然的英文，英文译为流畅准确的简体中文），保留原有的 Markdown 结构与专业术语。';
    case 'custom':
    default:
      return (
        customPrompt?.trim() ||
        '请结合当前笔记主题与上下文，生成清晰、结构化的高质量笔记内容。'
      );
  }
}

function buildUserPrompt(
  options: StreamNotionInlineAiOptions,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  const {
    action,
    customPrompt,
    pageTitle,
    contextBefore,
    selectedText,
    fullPageMarkdown,
    refineInstruction,
    previousOutput,
  } = options;
  const isEn = lang === 'en';

  const title = pageTitle?.trim() || (isEn ? 'Untitled Note' : '未命名笔记');
  const sections: string[] = [isEn ? `[Note Title] ${title}` : `【笔记标题】${title}`];

  // Secondary refinement pass
  if (previousOutput?.trim() && refineInstruction?.trim()) {
    if (selectedText?.trim()) {
      sections.push(
        `${isEn ? '[Original Selection]' : '【原始选中文本】'}\n${selectedText.trim().slice(0, 3500)}`,
      );
    }
    sections.push(
      `${isEn ? '[Previous AI Draft]' : '【上一版 AI 生成结果】'}\n${previousOutput.trim().slice(0, 6000)}`,
    );
    sections.push(
      isEn
        ? `[Refinement Request]\n${refineInstruction.trim()}\n\nOutput only the updated final Markdown without commentary.`
        : `【微调修改要求】\n${refineInstruction.trim()}\n\n请直接输出修改后的完整最终版本，不要附带说明。`,
    );
    return sections.join('\n\n');
  }

  const trimmedSelection = selectedText?.trim();
  const trimmedBefore = contextBefore?.trim();
  const trimmedFull = fullPageMarkdown?.trim();

  if (trimmedSelection) {
    sections.push(
      `${isEn ? '[Selected Text]' : '【当前选中内容】'}\n${trimmedSelection.slice(0, 4500)}`,
    );
    if (trimmedBefore) {
      sections.push(
        `${isEn ? '[Surrounding Context]' : '【周边上下文参考】'}\n${trimmedBefore.slice(-1800)}`,
      );
    }
  } else if (trimmedFull) {
    sections.push(
      `${isEn ? '[Full Note]' : '【当前笔记全文】'}\n${trimmedFull.slice(0, 6500)}`,
    );
  } else if (trimmedBefore) {
    sections.push(
      `${isEn ? '[Context Before Cursor]' : '【当前光标前上下文】'}\n${trimmedBefore.slice(-3600)}`,
    );
  }

  const instruction = buildActionInstruction(
    action,
    customPrompt,
    Boolean(trimmedSelection),
    lang,
  );
  sections.push(`${isEn ? '[Instruction]' : '【执行指令】'}\n${instruction}`);

  if (action !== 'custom' && customPrompt?.trim()) {
    sections.push(`${isEn ? '[Additional Notes]' : '【补充要求】'}\n${customPrompt.trim()}`);
  }

  return sections.join('\n\n');
}

/**
 * 构建用于「发送到右侧 AI 侧栏」兜底的清晰提示词（当用户未配置 API Key 时无缝切换）。
 */
export function buildSidebarFallbackPrompt(options: {
  action: NotionAiActionId;
  customPrompt?: string;
  pageTitle?: string;
  selectedText?: string;
  contextBefore?: string;
  fullPageMarkdown?: string;
  lang?: AppLanguage;
}): string {
  const lang = options.lang ?? getCurrentLanguage();
  const isEn = lang === 'en';
  const title = options.pageTitle?.trim() || (isEn ? 'Untitled Note' : '未命名笔记');
  const instruction = buildActionInstruction(
    options.action,
    options.customPrompt,
    Boolean(options.selectedText?.trim()),
    lang,
  );
  const body =
    options.selectedText?.trim() ||
    options.fullPageMarkdown?.trim() ||
    options.contextBefore?.trim() ||
    '';

  if (isEn) {
    if (!body) {
      return `Based on my note "${title}", please help with the following:\n\n${instruction}`;
    }
    return `Based on my note "${title}", please complete the task below:\n${instruction}\n\n---\n${body.slice(0, 5500)}`;
  }

  if (!body) {
    return `请结合我的笔记《${title}》完成以下写作请求：\n\n${instruction}`;
  }

  return `请结合我的笔记《${title}》完成以下任务：\n${instruction}\n\n---\n${body.slice(0, 5500)}`;
}

/**
 * 发起原生 Notion AI 原地流式生成请求，实时透传增量文本并返回完整结果。
 */
export async function streamNotionInlineAi(
  options: StreamNotionInlineAiOptions,
): Promise<string> {
  const { ai, action, signal, onDelta } = options;

  const systemPrompt = buildNotionAiSystemPrompt(action);
  const userContent = buildUserPrompt(options);

  const messages: AiChatMessage[] = [
    {
      id: `notion_ai_${Date.now().toString(36)}`,
      role: 'user',
      content: userContent,
      createdAt: new Date().toISOString(),
    },
  ];

  const scopedAi: AiConfig = {
    ...ai,
    systemPrompt,
  };

  return streamOpenAiCompatibleChat({
    ai: scopedAi,
    messages,
    extraSystemPrompt: options.extraSystemPrompt,
    signal,
    onDelta,
  });
}
