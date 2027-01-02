/**
 * ============================================================================
 * [PART P13h-1 · Block Editor Helpers & Catalog]
 * File: src/components/notion/blockHelpers.ts
 * ----------------------------------------------------------------------------
 * 职责：从 NotionBlockEditor 抽离的纯块工厂、目录元数据、Markdown 导出与
 *       稳定防抖的光标/高度测量工具，避免 4000 行巨石文件互相缠绕。
 * ============================================================================
 */

import type React from 'react';
import {
  Bookmark,
  CheckSquare,
  ChevronRight,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Lightbulb,
  List,
  ListOrdered,
  MessageSquareQuote,
  Minus,
  Type,
} from 'lucide-react';
import type {
  AppLanguage,
  NoteBlock,
  NoteBlockType,
  NoteCalloutTone,
  NotePage,
} from '../../types/studio';
import { formatTimecode } from '../../lib/format';
import { getCurrentLanguage } from '../../lib/i18n';

let blockUidCounter = 0;

export function createBlockId(): string {
  blockUidCounter = (blockUidCounter + 1) % 100000;
  return `blk_${Date.now().toString(36)}_${blockUidCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createNoteBlock(
  type: NoteBlockType = 'paragraph',
  partial?: Partial<NoteBlock>,
): NoteBlock {
  const base: NoteBlock = {
    id: createBlockId(),
    type,
    content: '',
  };
  if (type === 'todo') {
    base.checked = false;
    base.indent = 0;
  } else if (type === 'bullet' || type === 'numbered') {
    base.indent = 0;
  } else if (type === 'toggle') {
    base.collapsed = false;
    base.childrenText = '';
  } else if (type === 'callout') {
    base.icon = '💡';
    base.calloutTone = 'neutral';
  } else if (type === 'code') {
    base.language = 'text';
  }
  return { ...base, ...partial };
}

export interface BlockTypeMeta {
  type: NoteBlockType;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
  description: string;
  descriptionEn: string;
  shortcut?: string;
  keywords: string[];
  icon: React.ComponentType<{ className?: string }>;
}

export const BLOCK_TYPE_CATALOG: BlockTypeMeta[] = [
  {
    type: 'paragraph',
    label: '正文段落',
    labelEn: 'Text',
    shortLabel: '正文',
    shortLabelEn: 'Text',
    description: '普通文本，支持行内 Markdown 与公式',
    descriptionEn: 'Plain text with inline Markdown & LaTeX',
    keywords: ['paragraph', 'text', 'p', 'body', 'plain', '正文', '段落', '文本', 'duanluo'],
    icon: Type,
  },
  {
    type: 'heading1',
    label: '一级标题',
    labelEn: 'Heading 1',
    shortLabel: 'H1',
    shortLabelEn: 'H1',
    description: '大章节标题',
    descriptionEn: 'Prominent section heading',
    shortcut: '# ',
    keywords: ['h1', 'heading1', 'heading', 'title', 'big', '标题', '一级标题', '大标题', 'biaoti'],
    icon: Heading1,
  },
  {
    type: 'heading2',
    label: '二级标题',
    labelEn: 'Heading 2',
    shortLabel: 'H2',
    shortLabelEn: 'H2',
    description: '中级小节标题',
    descriptionEn: 'Medium subsection heading',
    shortcut: '## ',
    keywords: ['h2', 'heading2', 'heading', 'subtitle', 'section', '标题', '二级标题', '小节', 'biaoti'],
    icon: Heading2,
  },
  {
    type: 'heading3',
    label: '三级标题',
    labelEn: 'Heading 3',
    shortLabel: 'H3',
    shortLabelEn: 'H3',
    description: '紧凑知识点标题',
    descriptionEn: 'Compact topic heading',
    shortcut: '### ',
    keywords: ['h3', 'heading3', 'heading', 'subheading', '标题', '三级标题', '小标题', 'biaoti'],
    icon: Heading3,
  },
  {
    type: 'todo',
    label: '待办事项',
    labelEn: 'To-do',
    shortLabel: '待办',
    shortLabelEn: 'To-do',
    description: '可勾选任务项，支持 Tab 缩进',
    descriptionEn: 'Checkable task item with Tab indentation',
    shortcut: '[] ',
    keywords: ['todo', 'to-do', 'task', 'check', 'checkbox', '待办', '任务', '清单', 'daiban'],
    icon: CheckSquare,
  },
  {
    type: 'bullet',
    label: '无序列表',
    labelEn: 'Bulleted list',
    shortLabel: '无序',
    shortLabelEn: 'Bullet',
    description: '圆点要点列表，支持多级缩进',
    descriptionEn: 'Dot list with multi-level indentation',
    shortcut: '- ',
    keywords: ['bullet', 'ul', 'list', 'unordered', '无序', '列表', '要点', '圆点', 'liebiao'],
    icon: List,
  },
  {
    type: 'numbered',
    label: '有序列表',
    labelEn: 'Numbered list',
    shortLabel: '有序',
    shortLabelEn: 'Numbered',
    description: '自动连续编号 1. 2. 3.，支持缩进',
    descriptionEn: 'Auto-numbered 1. 2. 3. with indentation',
    shortcut: '1. ',
    keywords: ['numbered', 'ol', 'order', 'ordered', 'list', '123', '有序', '编号', '步骤', 'bianhao'],
    icon: ListOrdered,
  },
  {
    type: 'toggle',
    label: '折叠块',
    labelEn: 'Toggle',
    shortLabel: '折叠',
    shortLabelEn: 'Toggle',
    description: '收起答案或推导细节，支持自动同步 FSRS 闪卡',
    descriptionEn: 'Collapse answers for active recall & auto-sync FSRS',
    keywords: ['toggle', 'collapse', 'fold', 'flashcard', 'recall', '折叠', '自测', '展开', '回忆', 'zhedie'],
    icon: ChevronRight,
  },
  {
    type: 'callout',
    label: '高亮提示框',
    labelEn: 'Callout',
    shortLabel: '提示框',
    shortLabelEn: 'Callout',
    description: '带图标与 5 种克制色阶的重点标注',
    descriptionEn: 'Highlighted note with an icon and 5 muted tones',
    keywords: ['callout', 'tip', 'note', 'alert', 'highlight', '提示', '高亮', '重点', '结论', 'tishi'],
    icon: Lightbulb,
  },
  {
    type: 'quote',
    label: '引用块',
    labelEn: 'Quote',
    shortLabel: '引用',
    shortLabelEn: 'Quote',
    description: '定理原文、金句摘录或解题思路',
    descriptionEn: 'Theorem statements, memorable lines, or reasoning',
    shortcut: '> ',
    keywords: ['quote', 'blockquote', 'citation', '引用', '摘录', '定理', 'yinyong'],
    icon: MessageSquareQuote,
  },
  {
    type: 'code',
    label: '代码块',
    labelEn: 'Code',
    shortLabel: '代码',
    shortLabelEn: 'Code',
    description: '等宽字体代码或公式片段，支持一键复制',
    descriptionEn: 'Monospace code or formula with one-click copy',
    shortcut: '```',
    keywords: ['code', 'snippet', 'math', 'pre', '代码', '公式', '脚本', 'daima'],
    icon: Code2,
  },
  {
    type: 'divider',
    label: '分割线',
    labelEn: 'Divider',
    shortLabel: '分割线',
    shortLabelEn: 'Divider',
    description: '细腻视觉分隔线，划分逻辑段落',
    descriptionEn: 'Subtle visual separator between sections',
    shortcut: '---',
    keywords: ['divider', 'hr', 'line', 'div', 'separator', '分割', '分隔线', '横线', 'fengexian'],
    icon: Minus,
  },
  {
    type: 'bookmark',
    label: '书签 / 资料锚点',
    labelEn: 'Bookmark / Anchor',
    shortLabel: '书签',
    shortLabelEn: 'Bookmark',
    description: '外部链接、PDF 页码或视频秒数精准跳转卡',
    descriptionEn: 'External link, PDF page, or video timestamp jump card',
    keywords: ['bookmark', 'book', 'link', 'url', 'pdf', 'video', 'timestamp', '书签', '链接', '锚点', 'shuqian'],
    icon: Bookmark,
  },
  {
    type: 'image',
    label: '图片块',
    labelEn: 'Image',
    shortLabel: '图片',
    shortLabelEn: 'Image',
    description: '插入本地图片，或在任意处直接 Ctrl+V 粘贴截图',
    descriptionEn: 'Insert an image or press Ctrl+V anywhere to paste screenshots',
    keywords: ['image', 'img', 'pic', 'photo', 'screenshot', '图片', '截图', '插图', 'tupian'],
    icon: ImageIcon,
  },
];

export function getBlockTypeCatalog(
  lang: AppLanguage = getCurrentLanguage(),
): BlockTypeMeta[] {
  if (lang !== 'en') return BLOCK_TYPE_CATALOG;
  return BLOCK_TYPE_CATALOG.map((item) => ({
    ...item,
    label: item.labelEn,
    shortLabel: item.shortLabelEn,
    description: item.descriptionEn,
  }));
}

export const CODE_LANGUAGES = [
  { id: 'text', label: 'Plain Text' },
  { id: 'js', label: 'JavaScript' },
  { id: 'ts', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'sql', label: 'SQL' },
  { id: 'math', label: 'Math / LaTeX' },
  { id: 'bash', label: 'Bash / Shell' },
] as const;

export const CALLOUT_ICONS = ['💡', '📌', '⚠️', '✅', '🧠', '📝', '🔥', '🎯', '📐', '💬', '⭐', '🔍'];

export const CALLOUT_TONES: Array<{
  id: NoteCalloutTone;
  label: string;
  labelEn: string;
  shortEn: string;
  swatch: string;
  bg: string;
  border: string;
}> = [
  {
    id: 'neutral',
    label: '中性灰',
    labelEn: 'Neutral Gray',
    shortEn: 'Neutral',
    swatch: '#7B8494',
    bg: 'var(--surface-subtle)',
    border: 'var(--border-subtle)',
  },
  {
    id: 'blue',
    label: '晴雾蓝',
    labelEn: 'Misty Blue',
    shortEn: 'Blue',
    swatch: '#3B6FD8',
    bg: 'color-mix(in srgb, var(--accent-primary) 9%, transparent)',
    border: 'color-mix(in srgb, var(--accent-primary) 22%, transparent)',
  },
  {
    id: 'amber',
    label: '暖琥珀',
    labelEn: 'Warm Amber',
    shortEn: 'Amber',
    swatch: '#C48332',
    bg: 'color-mix(in srgb, var(--tone-ochre) 10%, transparent)',
    border: 'color-mix(in srgb, var(--tone-ochre) 24%, transparent)',
  },
  {
    id: 'sage',
    label: '松烟绿',
    labelEn: 'Pine Sage',
    shortEn: 'Sage',
    swatch: '#3D8B68',
    bg: 'color-mix(in srgb, var(--tone-sage) 10%, transparent)',
    border: 'color-mix(in srgb, var(--tone-sage) 24%, transparent)',
  },
  {
    id: 'rose',
    label: '浅陶红',
    labelEn: 'Soft Terracotta',
    shortEn: 'Rose',
    swatch: '#C25343',
    bg: 'color-mix(in srgb, var(--tone-terracotta) 9%, transparent)',
    border: 'color-mix(in srgb, var(--tone-terracotta) 22%, transparent)',
  },
];

export type SlashMenuEntry =
  | {
      kind: 'ai';
      id: '__notion_ai__';
      label: string;
      description: string;
      shortcut: string;
      keywords: string[];
    }
  | {
      kind: 'block';
      meta: BlockTypeMeta;
    };

export const SLASH_AI_ENTRY: Extract<SlashMenuEntry, { kind: 'ai' }> = {
  kind: 'ai',
  id: '__notion_ai__',
  label: 'AI 写作与生成',
  description: '续写下文、提炼总结、生成折叠回忆卡或自由创作',
  shortcut: 'Ctrl+Shift+A',
  keywords: [
    'ai', 'ask', 'write', 'generate', 'continue', '写作', '生成', '续写', '总结', '闪卡', '润色', '翻译', 'xiezuo', 'shengcheng',
  ],
};

export const SLASH_AI_ENTRY_EN: Extract<SlashMenuEntry, { kind: 'ai' }> = {
  kind: 'ai',
  id: '__notion_ai__',
  label: 'AI writing & generation',
  description: 'Continue writing, summarize, create recall flashcards, or draft freely',
  shortcut: 'Ctrl+Shift+A',
  keywords: [
    'ai', 'ask', 'write', 'generate', 'continue', 'draft', 'summary', 'flashcards', 'polish', 'translate', '写作', '生成',
  ],
};

export function getSlashAiEntry(
  lang: AppLanguage = getCurrentLanguage(),
): Extract<SlashMenuEntry, { kind: 'ai' }> {
  return lang === 'en' ? SLASH_AI_ENTRY_EN : SLASH_AI_ENTRY;
}

/**
 * 导出标准 Markdown：完整支持全部 14 种块类型
 */
export function blocksToMarkdown(
  page: NotePage,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  const isEn = lang === 'en';
  const lines: string[] = [];
  const title = (page.title || (isEn ? 'Untitled Note' : '未命名笔记')).trim();
  lines.push(`# ${title}`);
  if (page.tags.length > 0) {
    lines.push('');
    lines.push(
      isEn
        ? `> Tags: ${page.tags.map((tag) => `#${tag}`).join(' ')}`
        : `> 标签：${page.tags.map((tag) => `#${tag}`).join(' ')}`,
    );
  }
  lines.push('');

  const numberCounters: Record<number, number> = {};

  for (const block of page.blocks) {
    if (block.type !== 'numbered') {
      Object.keys(numberCounters).forEach((k) => {
        delete numberCounters[Number(k)];
      });
    }

    const indent = Math.max(0, Math.min(3, block.indent ?? 0));
    const indentPrefix = '  '.repeat(indent);

    switch (block.type) {
      case 'paragraph':
        lines.push(block.content);
        lines.push('');
        break;
      case 'heading1':
        lines.push(`# ${block.content}`);
        lines.push('');
        break;
      case 'heading2':
        lines.push(`## ${block.content}`);
        lines.push('');
        break;
      case 'heading3':
        lines.push(`### ${block.content}`);
        lines.push('');
        break;
      case 'todo':
        lines.push(`${indentPrefix}- [${block.checked ? 'x' : ' '}] ${block.content}`);
        break;
      case 'bullet':
        lines.push(`${indentPrefix}- ${block.content}`);
        break;
      case 'numbered': {
        for (const key of Object.keys(numberCounters)) {
          if (Number(key) > indent) delete numberCounters[Number(key)];
        }
        const nextNum = (numberCounters[indent] ?? 0) + 1;
        numberCounters[indent] = nextNum;
        lines.push(`${indentPrefix}${nextNum}. ${block.content}`);
        break;
      }
      case 'toggle': {
        const summary = block.content || (isEn ? 'Collapsible content' : '折叠内容');
        const body = (block.childrenText || '').trim();
        lines.push('<details>');
        lines.push(`<summary>${summary}</summary>`);
        lines.push('');
        if (body) lines.push(body);
        lines.push('</details>');
        lines.push('');
        break;
      }
      case 'callout': {
        const icon = block.icon || '💡';
        const bodyLines = (block.content || '').split('\n');
        lines.push(`> ${icon} ${bodyLines[0] ?? ''}`);
        for (let i = 1; i < bodyLines.length; i += 1) {
          lines.push(`> ${bodyLines[i]}`);
        }
        lines.push('');
        break;
      }
      case 'quote': {
        const bodyLines = (block.content || '').split('\n');
        for (const l of bodyLines) {
          lines.push(`> ${l}`);
        }
        lines.push('');
        break;
      }
      case 'code': {
        const codeLang = block.language && block.language !== 'text' ? block.language : '';
        lines.push(`\`\`\`${codeLang}`);
        lines.push(block.content);
        lines.push('```');
        lines.push('');
        break;
      }
      case 'divider':
        lines.push('---');
        lines.push('');
        break;
      case 'bookmark': {
        const pdfTag = block.bookId && block.pdfPage ? `[PDF P.${block.pdfPage}] ` : '';
        const timeTag =
          typeof block.timestampSec === 'number'
            ? `[${formatTimecode(block.timestampSec)}] `
            : '';
        const label =
          block.content?.trim() || block.bookTitle || block.url || (isEn ? 'Bookmark' : '书签');
        if (block.url) {
          lines.push(`- 🔖 ${pdfTag}${timeTag}[${label}](${block.url})`);
        } else {
          lines.push(`- 🔖 ${pdfTag}${timeTag}${label}`);
        }
        lines.push('');
        break;
      }
      case 'image': {
        const caption = (block.imageCaption || block.content || (isEn ? 'Image' : '笔记图片')).trim();
        if (block.imageFile) {
          lines.push(`![${caption}](./note-images/${block.imageFile})`);
        } else {
          lines.push(`> 🖼 ${caption}`);
        }
        lines.push('');
        break;
      }
      default:
        lines.push(block.content);
        lines.push('');
        break;
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/* -------------------------------------------------------------------------- */
/*  Safe Textarea Height Sync & Caret Visual Metrics                          */
/* -------------------------------------------------------------------------- */

/** 无抖动高度同步：避免隐藏状态或高度未变化时触发重排循环 */
export function syncTextareaHeight(el: HTMLTextAreaElement | null) {
  if (!el) return;
  // 若元素当前不可见（如在隐藏 Tab 内），跳过测量防止高度被压成 24px
  if (el.clientWidth === 0) return;
  const prevHeight = el.style.height;
  el.style.height = 'auto';
  const nextPx = `${Math.max(el.scrollHeight, 24)}px`;
  if (prevHeight !== nextPx) {
    el.style.height = nextPx;
  } else {
    el.style.height = prevHeight;
  }
}

export function getCaretVisualMetrics(
  el: HTMLTextAreaElement,
  pos: number,
): {
  top: number;
  left: number;
  lineHeight: number;
  totalHeight: number;
} {
  const style = window.getComputedStyle(el);
  const mirror = document.createElement('div');
  const props = [
    'boxSizing',
    'width',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'lineHeight',
    'textTransform',
    'wordBreak',
    'overflowWrap',
    'tabSize',
  ] as const;

  mirror.style.position = 'fixed';
  mirror.style.top = '-9999px';
  mirror.style.left = '-9999px';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.pointerEvents = 'none';

  for (const prop of props) {
    mirror.style[prop] = style[prop];
  }
  mirror.style.width = `${el.clientWidth}px`;

  const before = el.value.slice(0, pos);
  mirror.textContent = before;

  const marker = document.createElement('span');
  marker.textContent = el.value.slice(pos, pos + 1) || '\u200b';
  mirror.appendChild(marker);

  document.body.appendChild(mirror);
  const markerTop = marker.offsetTop;
  const markerLeft = marker.offsetLeft;
  const parsedLineHeight =
    parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5 || 22;
  const totalHeight = mirror.scrollHeight;
  document.body.removeChild(mirror);

  return {
    top: markerTop,
    left: markerLeft,
    lineHeight: parsedLineHeight,
    totalHeight,
  };
}

export function isCaretOnFirstVisualLine(el: HTMLTextAreaElement): boolean {
  const pos = el.selectionStart;
  if (pos === 0) return true;
  if (!el.value.slice(0, pos).includes('\n') && el.scrollHeight <= 44) {
    return true;
  }
  const paddingTop = parseFloat(window.getComputedStyle(el).paddingTop) || 0;
  const m = getCaretVisualMetrics(el, pos);
  return m.top <= paddingTop + m.lineHeight * 0.55;
}

export function isCaretOnLastVisualLine(el: HTMLTextAreaElement): boolean {
  const pos = el.selectionEnd;
  if (pos === el.value.length) return true;
  if (!el.value.slice(pos).includes('\n') && el.scrollHeight <= 44) {
    return true;
  }
  const mCur = getCaretVisualMetrics(el, pos);
  const mEnd = getCaretVisualMetrics(el, el.value.length);
  return Math.abs(mEnd.top - mCur.top) < mCur.lineHeight * 0.55;
}
