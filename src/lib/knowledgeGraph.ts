/**
 * ============================================================================
 * [PART P10d · Wiki-Links, Backlinks & Cross-Module Knowledge Graph]
 * File: src/lib/knowledgeGraph.ts
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 唯一知识图谱与全局搜索纯逻辑引擎：
 *   1. 提取 [[页面名]] 与 [[页面名|别名]] 双链（自动忽略代码块与行内代码）；
 *   2. 构建任意笔记页的反向链接（Incoming Backlinks）、关联 FSRS 闪卡/错题、
 *      以及本页挂载的 PDF / 视频 / 外链出站锚点；
 *   3. 构建 Ctrl+K 全局快跳面板的跨模块统一检索索引。
 * ============================================================================
 */

import type {
  MistakeItem,
  NoteBlock,
  NotePage,
  PdfBook,
  ScheduleData,
} from '../types/studio';
import { isMistakeDue } from './fsrs';

export interface ParsedWikiLink {
  raw: string;
  target: string;
  alias?: string;
}

/** 剥离行内代码与围栏代码后再提取 [[...]]，避免误把数组下标或代码当成双链 */
function stripCodeSegments(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ');
}

export function extractWikiLinks(text: string): ParsedWikiLink[] {
  if (!text || !text.includes('[[')) return [];
  const cleaned = stripCodeSegments(text);
  const re = /\[\[([^\]\n|]{1,120})(?:\|([^\]\n]{1,120}))?\]\]/g;
  const out: ParsedWikiLink[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned)) !== null) {
    const target = match[1].trim();
    const alias = match[2]?.trim();
    if (!target) continue;
    out.push({
      raw: match[0],
      target,
      ...(alias ? { alias } : {}),
    });
  }
  return out;
}

export function normalizePageTitleKey(title: string): string {
  return (title || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function resolveWikiTargetPage(
  linkTarget: string,
  pages: NotePage[],
): NotePage | undefined {
  const key = normalizePageTitleKey(linkTarget);
  if (!key) return undefined;
  return pages.find((p) => normalizePageTitleKey(p.title) === key);
}

export interface IncomingBacklink {
  sourcePageId: string;
  sourcePageTitle: string;
  sourcePageIcon: string;
  blockId: string;
  snippet: string;
}

export interface OutgoingResourceLink {
  id: string;
  kind: 'pdf' | 'video' | 'url' | 'page';
  label: string;
  sublabel?: string;
  blockId: string;
  bookId?: string;
  pdfPage?: number;
  videoId?: string;
  timestampSec?: number;
  webUrl?: string;
  targetPageId?: string;
  targetPageTitle?: string;
}

export interface PageConnectionsSummary {
  incomingBacklinks: IncomingBacklink[];
  linkedMistakes: MistakeItem[];
  outgoingResources: OutgoingResourceLink[];
}

function collectBlockText(block: NoteBlock): string {
  return block.childrenText ? `${block.content}\n${block.childrenText}` : block.content;
}

/**
 * 为指定笔记页构建完整的「双向知识连接」摘要（入链 + 关联 FSRS 卡片 + 出站资料锚点）。
 */
export function buildPageConnections(
  activePage: NotePage,
  allPages: NotePage[],
  mistakes: MistakeItem[],
): PageConnectionsSummary {
  const activeKey = normalizePageTitleKey(activePage.title);
  const incomingBacklinks: IncomingBacklink[] = [];
  const seenIncoming = new Set<string>();

  if (activeKey) {
    for (const page of allPages) {
      if (page.id === activePage.id) continue;
      for (const block of page.blocks) {
        const text = collectBlockText(block);
        const links = extractWikiLinks(text);
        if (links.some((l) => normalizePageTitleKey(l.target) === activeKey)) {
          const dedupeKey = `${page.id}:${block.id}`;
          if (seenIncoming.has(dedupeKey)) continue;
          seenIncoming.add(dedupeKey);
          incomingBacklinks.push({
            sourcePageId: page.id,
            sourcePageTitle: page.title || '无标题页面',
            sourcePageIcon: page.icon || '📝',
            blockId: block.id,
            snippet: text.replace(/\s+/g, ' ').trim().slice(0, 140),
          });
        }
      }
    }
  }

  // 双向收集本页关联的 FSRS 闪卡 / 错题（按 sourceNotePageId 或块内 mistakeId）
  const blockMistakeIds = new Set(
    activePage.blocks
      .map((b) => b.mistakeId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const linkedMistakes = mistakes.filter(
    (m) => m.sourceNotePageId === activePage.id || blockMistakeIds.has(m.id),
  );

  // 收集本页内的出站锚点（PDF 页码 / 视频秒数 / 外链 / 双链目标页）
  const outgoingResources: OutgoingResourceLink[] = [];
  const seenOut = new Set<string>();

  for (const block of activePage.blocks) {
    if (block.type === 'bookmark') {
      if (block.bookId) {
        const key = `pdf:${block.bookId}:${block.pdfPage ?? 1}`;
        if (!seenOut.has(key)) {
          seenOut.add(key);
          outgoingResources.push({
            id: `${block.id}_pdf`,
            kind: 'pdf',
            label: block.bookTitle || block.content || 'PDF 资料',
            sublabel: block.pdfPage ? `P.${block.pdfPage}` : undefined,
            blockId: block.id,
            bookId: block.bookId,
            pdfPage: block.pdfPage ?? 1,
          });
        }
      } else if (block.videoId || typeof block.timestampSec === 'number') {
        const key = `video:${block.videoId ?? block.url ?? ''}:${block.timestampSec ?? 0}`;
        if (!seenOut.has(key)) {
          seenOut.add(key);
          outgoingResources.push({
            id: `${block.id}_video`,
            kind: 'video',
            label: block.content || '视频时间点',
            blockId: block.id,
            videoId: block.videoId,
            timestampSec: block.timestampSec,
            webUrl: block.url,
          });
        }
      } else if (block.url) {
        const key = `url:${block.url}`;
        if (!seenOut.has(key)) {
          seenOut.add(key);
          outgoingResources.push({
            id: `${block.id}_url`,
            kind: 'url',
            label: block.content || block.url,
            sublabel: block.url,
            blockId: block.id,
            webUrl: block.url,
          });
        }
      }
    }

    const wikiLinks = extractWikiLinks(collectBlockText(block));
    for (const wl of wikiLinks) {
      const resolved = resolveWikiTargetPage(wl.target, allPages);
      if (resolved && resolved.id === activePage.id) continue;
      const key = `page:${normalizePageTitleKey(wl.target)}`;
      if (seenOut.has(key)) continue;
      seenOut.add(key);
      outgoingResources.push({
        id: `${block.id}_wl_${key}`,
        kind: 'page',
        label: resolved?.title || wl.target,
        sublabel: resolved ? undefined : '未创建',
        blockId: block.id,
        targetPageId: resolved?.id,
        targetPageTitle: wl.target,
      });
    }
  }

  return {
    incomingBacklinks,
    linkedMistakes,
    outgoingResources,
  };
}

export type GlobalSearchKind = 'note' | 'card' | 'pdf' | 'task' | 'action';

export interface GlobalSearchItem {
  id: string;
  kind: GlobalSearchKind;
  title: string;
  subtitle: string;
  badge?: string;
  keywords: string;
  priority: number;
  payload:
    | { kind: 'note'; pageId: string }
    | { kind: 'card'; mistakeId: string; due: boolean }
    | { kind: 'pdf'; bookId: string; page?: number }
    | { kind: 'task'; date: string; blockId: string }
    | { kind: 'action'; actionId: 'new-note' | 'start-review' | 'toggle-ai' | 'toggle-theme' };
}

export function buildGlobalSearchItems(params: {
  pages: NotePage[];
  books: PdfBook[];
  mistakes: MistakeItem[];
  schedule: ScheduleData | null;
  pdfPages?: Record<string, number>;
  todayIso: string;
  query: string;
}): GlobalSearchItem[] {
  const { pages, books, mistakes, schedule, pdfPages, todayIso, query } = params;
  const q = query.trim().toLowerCase();
  const items: GlobalSearchItem[] = [];

  for (const page of pages) {
    const bodySnippet = page.blocks
      .slice(0, 8)
      .map((b) => `${b.content} ${b.childrenText ?? ''}`)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const keywords = `${page.title} ${page.tags.join(' ')} ${bodySnippet}`.toLowerCase();
    if (!q || keywords.includes(q)) {
      const titleHit = q && page.title.toLowerCase().includes(q) ? 20 : 0;
      items.push({
        id: `note:${page.id}`,
        kind: 'note',
        title: page.title || '无标题页面',
        subtitle: page.tags.length > 0 ? `#${page.tags.join(' #')}` : bodySnippet.slice(0, 60),
        badge: page.pinned ? '置顶' : undefined,
        keywords,
        priority: 80 + titleHit + (page.pinned ? 5 : 0),
        payload: { kind: 'note', pageId: page.id },
      });
    }
  }

  for (const m of mistakes) {
    const due = isMistakeDue(m, todayIso);
    const keywords = `${m.title} ${m.answer ?? ''} ${m.note} ${m.category} ${m.tags.join(' ')}`.toLowerCase();
    if (!q || keywords.includes(q)) {
      const titleHit = q && m.title.toLowerCase().includes(q) ? 20 : 0;
      items.push({
        id: `card:${m.id}`,
        kind: 'card',
        title: m.title,
        subtitle: (m.answer || m.note || m.category).replace(/\s+/g, ' ').slice(0, 65),
        badge: due ? '待复习' : m.mastered ? '已掌握' : undefined,
        keywords,
        priority: 75 + titleHit + (due ? 12 : 0),
        payload: { kind: 'card', mistakeId: m.id, due },
      });
    }
  }

  for (const book of books) {
    const savedPage = pdfPages?.[book.id];
    const keywords = `${book.title} ${book.fileName} ${book.categoryName}`.toLowerCase();
    if (!q || keywords.includes(q)) {
      const titleHit = q && book.title.toLowerCase().includes(q) ? 20 : 0;
      items.push({
        id: `pdf:${book.id}`,
        kind: 'pdf',
        title: book.title,
        subtitle: savedPage && savedPage > 1 ? `上次读到第 ${savedPage} 页` : book.fileName,
        badge: 'PDF',
        keywords,
        priority: 70 + titleHit,
        payload: { kind: 'pdf', bookId: book.id, page: savedPage },
      });
    }
  }

  if (schedule) {
    // 优先索引今日及前后 14 天任务，控制数量保持 0ms 响应
    for (const day of schedule.days) {
      for (const block of day.blocks) {
        const keywords = `${block.title} ${block.subtitle} ${day.date}`.toLowerCase();
        if (q && !keywords.includes(q)) continue;
        if (!q && day.date !== todayIso) continue;
        const titleHit = q && block.title.toLowerCase().includes(q) ? 18 : 0;
        items.push({
          id: `task:${day.date}:${block.id}`,
          kind: 'task',
          title: block.title,
          subtitle: `${day.date}${block.subtitle ? ` · ${block.subtitle}` : ''}`,
          badge: block.done ? '已完成' : day.date === todayIso ? '今日' : undefined,
          keywords,
          priority: 65 + titleHit + (day.date === todayIso ? 10 : 0),
          payload: { kind: 'task', date: day.date, blockId: block.id },
        });
      }
    }
  }

  items.sort((a, b) => b.priority - a.priority);
  return items.slice(0, 32);
}
