/**
 * ============================================================================
 * [PART P10e · AI Q&A -> Review Note Distiller]  src/lib/aiDistill.ts
 * ----------------------------------------------------------------------------
 * 职责：把右侧 AI 问答（单条、整轮对话或网页 AI 剪贴板回复）一键精简提炼为
 *       可直接复盘的结构化块级笔记（标题 + 核心结论 + Toggle 回忆卡 + 上下文溯源）：
 *   1. 已配置 API 时，调用极速结构化提炼提示词并复用 `markdownToNoteBlocks`；
 *   2. 未配置 API 或网络失败时，自动降级为确定性本地启发式精简器，绝不中断用户心流；
 *   3. 提供纯函数 `appendDistilledBlocksToWorkspace`，安全合并到当前页或「AI 答疑复盘」页。
 * ============================================================================
 */

import type {
  ActiveStudyContextState,
  AiConfig,
  AppLanguage,
  NoteBlock,
  NotePage,
  NotesWorkspaceData,
} from '../types/studio';
import { streamOpenAiCompatibleChat } from './aiProviders';
import { canUseInlineApi, markdownToNoteBlocks } from './notionAi';
import { formatTimecode } from './format';

export interface DistillSourceContext {
  bookId?: string;
  bookTitle?: string;
  pdfPage?: number;
  videoId?: string;
  lessonTitle?: string;
  timestampSec?: number;
  webUrl?: string;
}

export function extractDistillSourceFromStudyContext(
  ctx: ActiveStudyContextState | null | undefined,
): DistillSourceContext | undefined {
  if (!ctx) return undefined;
  if (ctx.activePdf && ctx.activePdf.bookId) {
    return {
      bookId: ctx.activePdf.bookId,
      bookTitle: ctx.activePdf.title,
      pdfPage: ctx.activePdf.page || 1,
    };
  }
  if (ctx.activeLesson && (ctx.activeLesson.id || ctx.activeLesson.url)) {
    return {
      videoId: ctx.activeLesson.source === 'local' ? ctx.activeLesson.id : undefined,
      lessonTitle: ctx.activeLesson.title,
      timestampSec: Math.max(0, Math.floor(ctx.activeLesson.currentSec || 0)),
      webUrl: ctx.activeLesson.url,
    };
  }
  return undefined;
}

let distillSeq = 0;
function makeDistillBlockId(): string {
  distillSeq = (distillSeq + 1) % 1000000;
  return `blk_dst_${Date.now().toString(36)}_${distillSeq.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/** 去除常见 AI 对话寒暄废话，保留真正有信息密度的句子 */
const CHIT_CHAT_LINE_RE =
  /^(?:好的[，,！!。.\s]*|当然(?:可以)?[，,！!。.\s]*|没问题[，,！!。.\s]*|这是一个很好的问题[，,！!。.\s]*|下面(?:我|我们)?为你[详逐]细?(?:解答|分析|总结|说明)[：:，,\s]*|希望(?:以上|这个)?(?:回答|解释|总结)?对你有帮助[！!。.\s]*|如果(?:你)?还有(?:其他)?问题[，,]?随时问我[！!。.\s]*|Sure[!,. ]*|Of course[!,. ]*|Great question[!,. ]*|Hope this helps[!,. ]*|Let me know if you have.*)/i;

function cleanFluff(raw: string): string {
  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (kept.length > 0 && kept[kept.length - 1] !== '') kept.push('');
      continue;
    }
    const stripped = trimmed.replace(CHIT_CHAT_LINE_RE, '').trim();
    if (!stripped) continue;
    kept.push(stripped === trimmed ? line : stripped);
  }
  return kept.join('\n').trim();
}

function deriveShortTopic(question: string, answer: string, lang: AppLanguage): string {
  const q = (question || '')
    .replace(/^请帮我(?:复盘|解析|分析|解释|总结)[：:\s]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (q && q.length >= 2) {
    return q.length > 42 ? `${q.slice(0, 42)}…` : q;
  }
  const firstMeaningful = cleanFluff(answer)
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\d.\s]+/, '').trim())
    .find((l) => l.length >= 2);
  if (firstMeaningful) {
    return firstMeaningful.length > 42 ? `${firstMeaningful.slice(0, 42)}…` : firstMeaningful;
  }
  return lang === 'en' ? 'AI Study Takeaway' : 'AI 答疑精简复盘';
}

function buildSourceAnchorBlock(
  source: DistillSourceContext | undefined,
  lang: AppLanguage,
): NoteBlock | null {
  if (!source) return null;
  if (source.bookId) {
    const pageNum = Math.max(1, Math.floor(source.pdfPage || 1));
    return {
      id: makeDistillBlockId(),
      type: 'bookmark',
      content: `${source.bookTitle || (lang === 'en' ? 'PDF Material' : 'PDF 资料')} · ${
        lang === 'en' ? `Page ${pageNum}` : `第 ${pageNum} 页`
      }`,
      bookId: source.bookId,
      bookTitle: source.bookTitle,
      pdfPage: pageNum,
      origin: 'ai',
    };
  }
  if (source.videoId || source.webUrl) {
    const sec = Math.max(0, Math.floor(source.timestampSec || 0));
    return {
      id: makeDistillBlockId(),
      type: 'bookmark',
      content: `${source.lessonTitle || (lang === 'en' ? 'Lecture' : '课程视频')} · ${formatTimecode(sec)}`,
      videoId: source.videoId,
      url: source.webUrl,
      timestampSec: sec,
      origin: 'ai',
    };
  }
  return null;
}

/**
 * 零依赖确定性本地精简器：无需调用模型也能把一段 AI 问答压缩为「标题 + 核心要点 + Toggle 主动回忆卡 + 来源锚点」。
 */
export function heuristicDistillQaToBlocks(params: {
  question: string;
  answer: string;
  source?: DistillSourceContext;
  lang?: AppLanguage;
}): { topic: string; blocks: NoteBlock[]; flashcardFront: string; flashcardBack: string } {
  const lang = params.lang ?? 'zh-CN';
  const cleanedAnswer = cleanFluff(params.answer);
  const topic = deriveShortTopic(params.question, cleanedAnswer, lang);

  // 把清洗后的回答先用成熟解析器拆成结构块，并截取核心密度块（最多 8 个要点块，避免把整篇废话搬进笔记）
  const parsed = markdownToNoteBlocks(cleanedAnswer);
  const keyBlocks: NoteBlock[] = [];
  for (const b of parsed) {
    if (keyBlocks.length >= 7) break;
    if (b.type === 'divider') continue;
    if (!b.content.trim() && !b.childrenText?.trim()) continue;
    keyBlocks.push({
      ...b,
      id: makeDistillBlockId(),
      origin: 'ai',
    });
  }

  // 提炼精简背诵答案供 Toggle 折叠回忆卡使用（优先取前 4 条核心句/要点）
  const conciseSummaryLines = keyBlocks
    .map((b) => {
      const txt = b.content.trim();
      if (!txt) return '';
      return b.type === 'toggle' && b.childrenText ? `${txt}：${b.childrenText.trim()}` : txt;
    })
    .filter(Boolean)
    .slice(0, 4);
  const flashcardBack =
    conciseSummaryLines.join('\n') || cleanedAnswer.slice(0, 420) || (lang === 'en' ? '(See notes above)' : '（见上方要点）');
  const flashcardFront =
    params.question.trim().length >= 3
      ? params.question.trim().replace(/\s+/g, ' ').slice(0, 120)
      : topic;

  const blocks: NoteBlock[] = [
    {
      id: makeDistillBlockId(),
      type: 'heading3',
      content: topic,
      origin: 'ai',
    },
  ];

  // 若原解析结果已经包含至少 1 张 toggle 卡，则保留结构；否则自动补 1 张便于一键入 FSRS 闪卡的折叠回忆卡
  const hasToggle = keyBlocks.some((b) => b.type === 'toggle');
  blocks.push(...keyBlocks);
  if (!hasToggle) {
    blocks.push({
      id: makeDistillBlockId(),
      type: 'toggle',
      collapsed: true,
      content: lang === 'en' ? `Recall: ${flashcardFront}` : `主动回忆：${flashcardFront}`,
      childrenText: flashcardBack,
      origin: 'ai',
    });
  }

  const anchor = buildSourceAnchorBlock(params.source, lang);
  if (anchor) blocks.push(anchor);

  return { topic, blocks, flashcardFront, flashcardBack };
}

export function buildAiDistillPrompt(
  question: string,
  answer: string,
  lang: AppLanguage = 'zh-CN',
): string {
  const q = (question || '').trim().slice(0, 1200);
  const a = (answer || '').trim().slice(0, 6000);
  if (lang === 'en') {
    return [
      'Distill the following study Q&A into ultra-concise, review-ready Markdown notes.',
      'Strict rules:',
      '1. Start with ONE `### Short Topic Title` (<= 10 words).',
      '2. Follow with 3-5 crisp bullet points covering only the essential concept, derivation, or pitfall. Keep math in clean LaTeX (`$...$` / `$$...$$`).',
      '3. End with 1-2 active-recall flashcards using exact `<details><summary>Question</summary>Concise answer</details>` format.',
      '4. ZERO greetings, ZERO meta-commentary, ZERO filler.',
      '',
      `User Question:\n${q || '(Not provided)'}`,
      '',
      `AI Answer:\n${a}`,
    ].join('\n');
  }
  return [
    '请把下面这段学习问答精简压缩为「高密度、可直接复盘」的 Markdown 笔记。',
    '严格要求：',
    '1. 第一行只写 1 个精炼的 `### 主题标题`（≤18字）；',
    '2. 紧接着写 3–5 条精简要点（`- ` 无序列表），只留核心结论、推导关键步和易错点，公式用规范 LaTeX（`$...$` 或 `$$...$$`）；',
    '3. 最后生成 1–2 张主动回忆折叠卡，严格使用 `<details><summary>提问</summary>精简答案</details>` 格式；',
    '4. 严禁寒暄、解释或多余套话，直接输出 Markdown。',
    '',
    `【原问题】\n${q || '（未提供）'}`,
    '',
    `【AI 原回答】\n${a}`,
  ].join('\n');
}

/**
 * 调用已配置 API 进行智能精简；无 API Key 或失败时自动平滑降级到本地启发式精简器。
 */
export async function distillQaToNoteBlocks(params: {
  ai?: AiConfig;
  question: string;
  answer: string;
  source?: DistillSourceContext;
  lang?: AppLanguage;
  signal?: AbortSignal;
}): Promise<{
  topic: string;
  blocks: NoteBlock[];
  flashcardFront: string;
  flashcardBack: string;
  usedAi: boolean;
}> {
  const lang = params.lang ?? 'zh-CN';
  const fallback = () => ({
    ...heuristicDistillQaToBlocks({
      question: params.question,
      answer: params.answer,
      source: params.source,
      lang,
    }),
    usedAi: false,
  });

  if (!params.ai || !canUseInlineApi(params.ai)) {
    return fallback();
  }

  try {
    const prompt = buildAiDistillPrompt(params.question, params.answer, lang);
    const distilledMd = await streamOpenAiCompatibleChat({
      ai: {
        ...params.ai,
        temperature: 0.25,
        systemPrompt:
          lang === 'en'
            ? 'You are a ruthless study-note distiller. Output only clean Markdown.'
            : '你是极致精炼的学习笔记提炼助手，只输出高密度复盘 Markdown，不写任何寒暄。',
      },
      messages: [
        {
          id: `dst_${Date.now()}`,
          role: 'user',
          content: prompt,
          createdAt: new Date().toISOString(),
        },
      ],
      onDelta: () => {},
      signal: params.signal,
    });

    const parsed = markdownToNoteBlocks(distilledMd).map((b) => ({
      ...b,
      id: makeDistillBlockId(),
      origin: 'ai' as const,
    }));

    if (parsed.length === 0) return fallback();

    const heading = parsed.find(
      (b) => b.type === 'heading1' || b.type === 'heading2' || b.type === 'heading3',
    );
    const topic = heading?.content.trim() || deriveShortTopic(params.question, params.answer, lang);

    const firstToggle = parsed.find((b) => b.type === 'toggle');
    const flashcardFront =
      firstToggle?.content.trim() || deriveShortTopic(params.question, params.answer, lang);
    const flashcardBack =
      firstToggle?.childrenText?.trim() ||
      parsed
        .filter((b) => b.type === 'bullet' || b.type === 'paragraph')
        .map((b) => b.content.trim())
        .filter(Boolean)
        .slice(0, 4)
        .join('\n') ||
      cleanFluff(params.answer).slice(0, 360);

    const anchor = buildSourceAnchorBlock(params.source, lang);
    const blocks = anchor ? [...parsed, anchor] : parsed;

    return {
      topic,
      blocks,
      flashcardFront,
      flashcardBack,
      usedAi: true,
    };
  } catch {
    return fallback();
  }
}

/**
 * 纯函数：把精简好的笔记块安全追加到目标页面（默认追加到当前活动页，或新建/复用「AI 答疑复盘」汇总页）。
 */
export function appendDistilledBlocksToWorkspace(
  workspace: NotesWorkspaceData,
  options: {
    blocks: NoteBlock[];
    targetMode: 'active' | 'ai-inbox';
    lang?: AppLanguage;
  },
): {
  nextWorkspace: NotesWorkspaceData;
  targetPageId: string;
  targetPageTitle: string;
  firstBlockId: string;
} {
  const now = new Date().toISOString();
  const lang = options.lang ?? 'zh-CN';
  const blocksToAppend = options.blocks.length > 0 ? options.blocks : [];
  const firstBlockId = blocksToAppend[0]?.id ?? '';

  const inboxTitle = lang === 'en' ? 'AI Q&A Review Notes' : 'AI 答疑复盘';

  let targetPage: NotePage | undefined;
  if (options.targetMode === 'active' && workspace.activePageId) {
    targetPage = workspace.pages.find((p) => p.id === workspace.activePageId);
  }
  if (!targetPage && options.targetMode === 'ai-inbox') {
    targetPage = workspace.pages.find(
      (p) =>
        p.title === 'AI 答疑复盘' ||
        p.title === 'AI Q&A Review Notes' ||
        p.id === 'note_ai_qa_inbox',
    );
  }
  if (!targetPage && options.targetMode === 'active' && workspace.pages.length > 0) {
    targetPage = workspace.pages[0];
  }

  if (targetPage) {
    const existingBlocks = targetPage.blocks;
    // 去掉末尾空段落避免多留白行，再插一条温和分隔线承接新沉淀块
    const trimmed = [...existingBlocks];
    while (
      trimmed.length > 0 &&
      trimmed[trimmed.length - 1].type === 'paragraph' &&
      !trimmed[trimmed.length - 1].content.trim()
    ) {
      trimmed.pop();
    }
    const separator: NoteBlock[] =
      trimmed.length > 0
        ? [{ id: makeDistillBlockId(), type: 'divider', content: '', origin: 'ai' }]
        : [];
    const trailingParagraph: NoteBlock = {
      id: makeDistillBlockId(),
      type: 'paragraph',
      content: '',
    };
    const updatedPage: NotePage = {
      ...targetPage,
      blocks: [...trimmed, ...separator, ...blocksToAppend, trailingParagraph],
      updatedAt: now,
    };
    return {
      nextWorkspace: {
        ...workspace,
        pages: workspace.pages.map((p) => (p.id === targetPage!.id ? updatedPage : p)),
      },
      targetPageId: updatedPage.id,
      targetPageTitle: updatedPage.title || inboxTitle,
      firstBlockId,
    };
  }

  // 新建「AI 答疑复盘」专页
  const newPage: NotePage = {
    id: 'note_ai_qa_inbox',
    parentId: null,
    title: inboxTitle,
    icon: '✨',
    coverTone: 'slate',
    tags: [lang === 'en' ? 'AI Review' : 'AI复盘'],
    pinned: true,
    blocks: [
      ...blocksToAppend,
      { id: makeDistillBlockId(), type: 'paragraph', content: '' },
    ],
    createdAt: now,
    updatedAt: now,
  };

  return {
    nextWorkspace: {
      pages: [newPage, ...workspace.pages],
      activePageId: workspace.activePageId || newPage.id,
    },
    targetPageId: newPage.id,
    targetPageTitle: newPage.title,
    firstBlockId,
  };
}
