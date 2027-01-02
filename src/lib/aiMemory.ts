/**
 * ============================================================================
 * [PART P09b · AI Study Memory Pure Engine]  src/lib/aiMemory.ts
 * ----------------------------------------------------------------------------
 * 职责：官方内置插件 `ai-memory` 的纯逻辑核心（零 DOM / 零 Electron 依赖）：
 *   1. 防御性数据清洗与规范化（normalizeAiMemoryData）；
 *   2. 去重增删改、置顶切换（upsert / remove / togglePin）；
 *   3. 基于置顶 + 关键词/双字切片相关度 + 时效性的预算注入器（buildAiMemoryPromptBlock）；
 *   4. 从对话消息一键提取记忆候选与自动分类（extractMemoryCandidateFromText）。
 * ============================================================================
 */

import type {
  AiMemoryCategory,
  AiMemoryData,
  AiMemoryItem,
  AppLanguage,
} from '../types/studio';

export const AI_MEMORY_CATEGORIES: Array<{
  id: AiMemoryCategory;
  label: string;
  labelEn: string;
  hint: string;
  hintEn: string;
}> = [
  {
    id: 'profile',
    label: '学习画像',
    labelEn: 'Profile',
    hint: '专业背景、基础水平、每日作息与节奏',
    hintEn: 'Background, baseline level, daily schedule & pace',
  },
  {
    id: 'weakness',
    label: '易错薄弱点',
    labelEn: 'Weak Points',
    hint: '反复卡壳的知识点、常见计算或概念失误',
    hintEn: 'Recurring weak spots, tricky concepts, common mistakes',
  },
  {
    id: 'preference',
    label: '讲解偏好',
    labelEn: 'Preferences',
    hint: '希望 AI 怎么讲题（如先给直觉再推导、公式规范等）',
    hintEn: 'How you want AI to explain (concise, step-by-step, examples)',
  },
  {
    id: 'goal',
    label: '阶段目标',
    labelEn: 'Goals',
    hint: '目标考试、截止节点与阶段计划重点',
    hintEn: 'Target exams, milestones, and current sprint focus',
  },
  {
    id: 'knowledge',
    label: '重要沉淀',
    labelEn: 'Key Takeaways',
    hint: '希望跨对话一直记住的核心结论或方法论',
    hintEn: 'Core takeaways or frameworks to recall across sessions',
  },
];

const VALID_CATEGORIES = new Set<AiMemoryCategory>([
  'profile',
  'weakness',
  'preference',
  'goal',
  'knowledge',
]);

const MAX_ITEMS = 120;
const MAX_CONTENT_LEN = 360;

export function createDefaultAiMemory(): AiMemoryData {
  return { version: 1, items: [] };
}

export function normalizeAiMemoryData(raw: unknown): AiMemoryData {
  if (!raw || typeof raw !== 'object') return createDefaultAiMemory();
  const obj = raw as Partial<AiMemoryData>;
  if (!Array.isArray(obj.items)) return createDefaultAiMemory();
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const items: AiMemoryItem[] = [];

  for (const entry of obj.items) {
    if (!entry || typeof entry !== 'object') continue;
    const content = typeof entry.content === 'string' ? entry.content.trim().slice(0, MAX_CONTENT_LEN) : '';
    if (!content) continue;
    const id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 64)
        : `mem_${Date.now().toString(36)}_${items.length}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const category: AiMemoryCategory = VALID_CATEGORIES.has(entry.category as AiMemoryCategory)
      ? (entry.category as AiMemoryCategory)
      : 'knowledge';
    const tags = Array.isArray(entry.tags)
      ? entry.tags
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 24))
          .slice(0, 6)
      : undefined;

    items.push({
      id,
      category,
      content,
      tags: tags && tags.length > 0 ? tags : undefined,
      pinned: Boolean(entry.pinned),
      source: entry.source === 'chat' ? 'chat' : 'user',
      createdAt: typeof entry.createdAt === 'string' && entry.createdAt ? entry.createdAt : now,
      updatedAt: typeof entry.updatedAt === 'string' && entry.updatedAt ? entry.updatedAt : now,
    });
    if (items.length >= MAX_ITEMS) break;
  }

  return { version: 1, items };
}

function dedupeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？、；：,.!?;:'"`~()（）[\]【】-]+/g, '');
}

export function upsertAiMemoryItem(
  data: AiMemoryData,
  input: {
    id?: string;
    category: AiMemoryCategory;
    content: string;
    tags?: string[];
    pinned?: boolean;
    source?: 'user' | 'chat';
  },
): { data: AiMemoryData; item: AiMemoryItem; deduplicated: boolean } {
  const clean = input.content.trim().slice(0, MAX_CONTENT_LEN);
  const now = new Date().toISOString();
  const base = normalizeAiMemoryData(data);

  if (input.id) {
    const existing = base.items.find((i) => i.id === input.id);
    if (existing) {
      const updated: AiMemoryItem = {
        ...existing,
        category: VALID_CATEGORIES.has(input.category) ? input.category : existing.category,
        content: clean || existing.content,
        tags: input.tags !== undefined ? input.tags : existing.tags,
        pinned: input.pinned !== undefined ? input.pinned : existing.pinned,
        updatedAt: now,
      };
      return {
        data: {
          version: 1,
          items: base.items.map((i) => (i.id === existing.id ? updated : i)),
        },
        item: updated,
        deduplicated: false,
      };
    }
  }

  const key = dedupeKey(clean);
  const dup = base.items.find((i) => dedupeKey(i.content) === key);
  if (dup) {
    const merged: AiMemoryItem = {
      ...dup,
      category: input.category,
      pinned: input.pinned ?? dup.pinned,
      updatedAt: now,
    };
    return {
      data: {
        version: 1,
        items: [merged, ...base.items.filter((i) => i.id !== dup.id)],
      },
      item: merged,
      deduplicated: true,
    };
  }

  const created: AiMemoryItem = {
    id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    category: VALID_CATEGORIES.has(input.category) ? input.category : 'knowledge',
    content: clean,
    tags: input.tags?.filter(Boolean).slice(0, 6),
    pinned: Boolean(input.pinned),
    source: input.source === 'chat' ? 'chat' : 'user',
    createdAt: now,
    updatedAt: now,
  };

  return {
    data: {
      version: 1,
      items: [created, ...base.items].slice(0, MAX_ITEMS),
    },
    item: created,
    deduplicated: false,
  };
}

export function removeAiMemoryItem(data: AiMemoryData, id: string): AiMemoryData {
  return {
    version: 1,
    items: data.items.filter((i) => i.id !== id),
  };
}

export function togglePinAiMemoryItem(data: AiMemoryData, id: string): AiMemoryData {
  const now = new Date().toISOString();
  return {
    version: 1,
    items: data.items.map((i) =>
      i.id === id ? { ...i, pinned: !i.pinned, updatedAt: now } : i,
    ),
  };
}

function tokenizeForMatch(text: string): Set<string> {
  const lower = (text || '').toLowerCase();
  const tokens = new Set<string>();
  // 英文/数字词元
  const words = lower.match(/[a-z0-9_]{2,}/g) ?? [];
  for (const w of words) tokens.add(w);
  // 中文双字切片（无分词依赖，精准度高）
  const cjkChunks = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const chunk of cjkChunks) {
    for (let i = 0; i < chunk.length - 1; i += 1) {
      tokens.add(chunk.slice(i, i + 2));
    }
  }
  return tokens;
}

/**
 * 按「置顶优先 + 与当前问题/学科相关度 + 更新时间」精选最相关的长期记忆
 */
export function selectRelevantMemories(
  items: AiMemoryItem[],
  queryText: string,
  maxItems = 10,
): AiMemoryItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const queryTokens = tokenizeForMatch(queryText);

  const scored = items.map((item, idx) => {
    let score = 0;
    if (item.pinned) score += 100;
    if (item.category === 'preference' || item.category === 'profile') score += 18;
    if (queryTokens.size > 0) {
      const itemTokens = tokenizeForMatch(
        `${item.content} ${(item.tags ?? []).join(' ')}`,
      );
      let hits = 0;
      for (const tk of queryTokens) {
        if (itemTokens.has(tk)) hits += 1;
      }
      score += Math.min(80, hits * 14);
    }
    const ts = Date.parse(item.updatedAt || item.createdAt || '') || 0;
    // 越新越靠前，同分按原顺序稳定排序
    return { item, score, ts, idx };
  });

  scored.sort((a, b) => b.score - a.score || b.ts - a.ts || a.idx - b.idx);
  return scored.slice(0, Math.max(1, maxItems)).map((s) => s.item);
}

const CATEGORY_LABEL_ZH: Record<AiMemoryCategory, string> = {
  profile: '画像',
  weakness: '薄弱点',
  preference: '偏好',
  goal: '目标',
  knowledge: '沉淀',
};

const CATEGORY_LABEL_EN: Record<AiMemoryCategory, string> = {
  profile: 'Profile',
  weakness: 'Weakness',
  preference: 'Preference',
  goal: 'Goal',
  knowledge: 'Takeaway',
};

/**
 * 组装严格限字的 `<study-memory>` 系统提示块；无有效记忆时返回空串，零冗余注入
 */
export function buildAiMemoryPromptBlock(
  items: AiMemoryItem[],
  queryText: string,
  maxChars = 1200,
  lang: AppLanguage = 'zh-CN',
): string {
  const chosen = selectRelevantMemories(items, queryText, 12);
  if (chosen.length === 0) return '';

  const isEn = lang === 'en';
  const header = isEn
    ? '[Study Memory — apply silently when relevant; current user instructions always take precedence]'
    : '【长期伴学记忆——仅在相关时静默参考，当前对话里的明确要求始终优先】';

  const lines: string[] = [header];
  let budget = maxChars - header.length - 4;

  for (const item of chosen) {
    const tag = isEn ? CATEGORY_LABEL_EN[item.category] : CATEGORY_LABEL_ZH[item.category];
    const line = `- [${tag}] ${item.content}`;
    if (line.length + 1 > budget) {
      if (lines.length === 1 && budget > 24) {
        lines.push(`${line.slice(0, budget - 1)}…`);
      }
      break;
    }
    lines.push(line);
    budget -= line.length + 1;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}

/**
 * 从对话消息一键提取适合长期记忆的简洁条目，并自动判定最合适分类
 */
export function extractMemoryCandidateFromText(
  rawText: string,
  role: 'user' | 'assistant' = 'assistant',
): { category: AiMemoryCategory; content: string } {
  const cleaned = (rawText || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*(好的|当然|没问题|明白了|这里|下面|总结如下)[，,：:\s]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const snippet = cleaned.slice(0, 180).trim();
  const lower = snippet.toLowerCase();

  let category: AiMemoryCategory = role === 'user' ? 'profile' : 'knowledge';
  if (/易错|总是错|分不清|搞混|薄弱|卡壳|容易漏|忘记|weak|mistake|confus/i.test(lower)) {
    category = 'weakness';
  } else if (/偏好|喜欢|不要|别用|请用|希望你|风格|prefer|concise|step by step/i.test(lower)) {
    category = 'preference';
  } else if (/目标|考研|考前|计划|备考|deadline|exam|goal|score|冲刺/i.test(lower)) {
    category = 'goal';
  } else if (/专业|本科|背景|作息|每天|基础|基础薄|student|major/i.test(lower)) {
    category = 'profile';
  }

  return { category, content: snippet };
}
