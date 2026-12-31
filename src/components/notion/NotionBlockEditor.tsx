/**
 * ============================================================================
 * [PART P13h · Notion-Grade Block Editor Engine]  src/components/notion/NotionBlockEditor.tsx
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 成熟商业级 Notion 块级编辑器核心引擎：
 *   - 完整支持 13 种块类型（正文 / H1-H3 / 待办 / 无序 / 有序 / 折叠 / 提示框 / 引用 / 代码 / 分割线 / 书签时间戳）
 *   - `/` 中英双语实时过滤斜杠命令菜单 + 键盘上下/回车/Esc 控制
 *   - Markdown 行首语法瞬时自动转换（# / ## / ### / - / 1. / [] / > / --- / ```）
 *   - 无缝跨块键盘流（Enter 拆块与空块退化 / Backspace 退化与跨块合并 / ArrowUp-Down 跨块 / Tab 缩进 / 50 步撤销重做）
 *   - 左侧悬浮双控手柄（+ 插块唤起斜杠菜单 / ⋮⋮ HTML5 拖拽重排 + 块操作菜单）
 *   - 原生原地 AI 写作流（空行按 Space / `/` 斜杠菜单置顶 / 划词 AI 改写 / 整页生成 / 一步撤销）
 *   - 选中文本浮动格式化气泡条（AI 改写 / 加粗 / 斜体 / 行内代码 / 删除线 / 问 AI）
 *   - 标准 Markdown 导出函数 `blocksToMarkdown(page)`
 * ============================================================================
 */

import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  CheckSquare,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  MessageSquareQuote,
  Minus,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Strikethrough,
  Trash2,
  Type,
  Bold,
  Lightbulb,
  CopyPlus,
} from 'lucide-react';
import type {
  AiConfig,
  AppLanguage,
  NoteBlock,
  NoteBlockType,
  NoteCalloutTone,
  NotePage,
} from '../../types/studio';
import { formatTimecode } from '../../lib/format';
import { POPOVER_ENTER, POPOVER_EXIT } from '../../lib/motion';
import { getCurrentLanguage, useI18n } from '../../lib/i18n';
import type { NotionAiActionId } from '../../lib/notionAi';
import { NotionInlineAiBar, type NotionInlineAiMode } from './NotionInlineAiBar';

/* -------------------------------------------------------------------------- */
/*  Public helpers & catalog                                                  */
/* -------------------------------------------------------------------------- */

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
    description: '普通文本，支持行内 Markdown 快捷格式',
    descriptionEn: 'Plain text with inline Markdown formatting',
    keywords: ['paragraph', 'text', 'p', 'body', 'plain', '正文', '段落', '文本', 'duanluo'],
    icon: Type,
  },
  {
    type: 'heading1',
    label: '一级标题',
    labelEn: 'Heading 1',
    shortLabel: 'H1',
    shortLabelEn: 'H1',
    description: '28px 醒目大章节标题',
    descriptionEn: '28px prominent section heading',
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
    description: '21px 中级小节标题',
    descriptionEn: '21px medium subsection heading',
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
    description: '17px 紧凑知识点标题',
    descriptionEn: '17px compact topic heading',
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
    description: '收起答案或推导细节，适合主动回忆自测',
    descriptionEn: 'Collapse answers or derivations for active recall',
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
    label: '书签 / 时间戳',
    labelEn: 'Bookmark / Timestamp',
    shortLabel: '书签',
    shortLabelEn: 'Bookmark',
    description: '外部学习链接或放映室课程精准跳转卡',
    descriptionEn: 'External study link or precise cinema jump card',
    keywords: ['bookmark', 'book', 'link', 'url', 'video', 'timestamp', '书签', '链接', '时间戳', 'shuqian'],
    icon: Bookmark,
  },
];

/** Returns the block-type catalog with display strings localized for the active language. */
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

const CODE_LANGUAGES = [
  { id: 'text', label: 'Plain Text' },
  { id: 'js', label: 'JavaScript' },
  { id: 'ts', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'sql', label: 'SQL' },
  { id: 'math', label: 'Math / LaTeX' },
  { id: 'bash', label: 'Bash / Shell' },
] as const;

const CALLOUT_ICONS = ['💡', '📌', '⚠️', '✅', '🧠', '📝', '🔥', '🎯', '📐', '💬', '⭐', '🔍'];

const CALLOUT_TONES: Array<{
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

/**
 * 导出标准 Markdown：完整支持全部 13 种块类型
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
        const lang = block.language && block.language !== 'text' ? block.language : '';
        lines.push(`\`\`\`${lang}`);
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
        const timeTag =
          typeof block.timestampSec === 'number'
            ? `[${formatTimecode(block.timestampSec)}] `
            : '';
        const label =
          block.content?.trim() || block.url || (isEn ? 'Bookmark' : '书签');
        if (block.url) {
          lines.push(`- 🔖 ${timeTag}[${label}](${block.url})`);
        } else {
          lines.push(`- 🔖 ${timeTag}${label}`);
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
/*  Textarea measurement & caret line detection helpers                       */
/* -------------------------------------------------------------------------- */

function syncTextareaHeight(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = '0px';
  const next = Math.max(el.scrollHeight, 24);
  el.style.height = `${next}px`;
}

function getCaretVisualMetrics(el: HTMLTextAreaElement, pos: number): {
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

function isCaretOnFirstVisualLine(el: HTMLTextAreaElement): boolean {
  const pos = el.selectionStart;
  if (pos === 0) return true;
  if (!el.value.slice(0, pos).includes('\n') && el.scrollHeight <= 44) {
    return true;
  }
  const paddingTop = parseFloat(window.getComputedStyle(el).paddingTop) || 0;
  const m = getCaretVisualMetrics(el, pos);
  return m.top <= paddingTop + m.lineHeight * 0.55;
}

function isCaretOnLastVisualLine(el: HTMLTextAreaElement): boolean {
  const pos = el.selectionEnd;
  if (pos === el.value.length) return true;
  if (!el.value.slice(pos).includes('\n') && el.scrollHeight <= 44) {
    return true;
  }
  const mCur = getCaretVisualMetrics(el, pos);
  const mEnd = getCaretVisualMetrics(el, el.value.length);
  return Math.abs(mEnd.top - mCur.top) < mCur.lineHeight * 0.55;
}

/* -------------------------------------------------------------------------- */
/*  Editor Props & Handle                                                     */
/* -------------------------------------------------------------------------- */

export interface NotionBlockEditorHandle {
  focusLastOrAppendParagraph: () => void;
  insertBlockAtEnd: (block: NoteBlock) => void;
  focusFirstBlock: () => void;
  scrollToBlock: (blockId: string) => void;
}

export interface NotionBlockEditorProps {
  pageId: string;
  pageTitle?: string;
  blocks: NoteBlock[];
  onChange: (nextBlocks: NoteBlock[]) => void;
  onOpenBookmark?: (block: NoteBlock) => void;
  onAskAi?: (prompt: string) => void;
  editorApiRef?: React.MutableRefObject<NotionBlockEditorHandle | null>;
  aiConfig?: AiConfig;
  onOpenAiSettings?: () => void;
  onQuickSaveAiConfig?: (patch: Partial<AiConfig>) => Promise<void> | void;
  externalAiRequest?: {
    id: number;
    action: NotionAiActionId;
    customPrompt?: string;
  } | null;
}

type SlashMenuEntry =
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

const SLASH_AI_ENTRY: Extract<SlashMenuEntry, { kind: 'ai' }> = {
  kind: 'ai',
  id: '__notion_ai__',
  label: 'AI 写作与生成',
  description: '续写下文、提炼总结、生成折叠回忆卡或自由创作',
  shortcut: 'Space',
  keywords: [
    'ai',
    'ask',
    'write',
    'generate',
    'continue',
    '写作',
    '生成',
    '续写',
    '总结',
    '闪卡',
    '润色',
    '翻译',
    'xiezuo',
    'shengcheng',
  ],
};

const SLASH_AI_ENTRY_EN: Extract<SlashMenuEntry, { kind: 'ai' }> = {
  kind: 'ai',
  id: '__notion_ai__',
  label: 'AI writing & generation',
  description: 'Continue writing, summarize, create recall flashcards, or draft freely',
  shortcut: 'Space',
  keywords: [
    'ai',
    'ask',
    'write',
    'generate',
    'continue',
    'draft',
    'summary',
    'flashcards',
    'polish',
    'translate',
    '写作',
    '生成',
    '续写',
    '总结',
    '闪卡',
    '润色',
    '翻译',
    'xiezuo',
    'shengcheng',
  ],
};

function getSlashAiEntry(
  lang: AppLanguage = getCurrentLanguage(),
): Extract<SlashMenuEntry, { kind: 'ai' }> {
  return lang === 'en' ? SLASH_AI_ENTRY_EN : SLASH_AI_ENTRY;
}

interface InlineAiSession {
  key: number;
  anchorBlockId: string;
  mode: NotionInlineAiMode;
  initialAction?: NotionAiActionId | null;
  initialCustomPrompt?: string;
  selection?: {
    field: 'content' | 'childrenText';
    start: number;
    end: number;
    text: string;
  };
}

interface SlashMenuState {
  blockId: string;
  /** `/` 在 content 中的起始索引；若通过 `+` 按钮触发则为 null */
  triggerIndex: number | null;
  query: string;
  top: number;
  left: number;
  selectedIndex: number;
}

interface SelectionBubbleState {
  blockId: string;
  field: 'content' | 'childrenText';
  start: number;
  end: number;
  text: string;
  top: number;
  left: number;
}

interface BlockMenuState {
  blockId: string;
  top: number;
  left: number;
}

interface CalloutPopoverState {
  blockId: string;
  top: number;
  left: number;
}

interface DragIndicatorState {
  targetBlockId: string;
  position: 'before' | 'after';
}

const MAX_HISTORY = 50;

/* -------------------------------------------------------------------------- */
/*  Auto-resizing Borderless Textarea                                         */
/* -------------------------------------------------------------------------- */

interface AutoTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  value: string;
  onValueChange: (val: string) => void;
  inputRef?: (el: HTMLTextAreaElement | null) => void;
}

const AutoTextarea: React.FC<AutoTextareaProps> = ({
  value,
  onValueChange,
  inputRef,
  className = '',
  style,
  ...rest
}) => {
  const localRef = useRef<HTMLTextAreaElement | null>(null);

  const setRefs = useCallback(
    (el: HTMLTextAreaElement | null) => {
      localRef.current = el;
      inputRef?.(el);
      if (el) syncTextareaHeight(el);
    },
    [inputRef],
  );

  useEffect(() => {
    syncTextareaHeight(localRef.current);
  }, [value]);

  useEffect(() => {
    const el = localRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncTextareaHeight(el));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <textarea
      ref={setRefs}
      rows={1}
      value={value}
      onChange={(e) => {
        onValueChange(e.target.value);
        syncTextareaHeight(e.currentTarget);
      }}
      spellCheck={false}
      className={`selectable w-full resize-none overflow-hidden border-0 bg-transparent p-0 outline-none placeholder:text-[var(--ink-muted)]/60 ${className}`}
      style={style}
      {...rest}
    />
  );
};

/* -------------------------------------------------------------------------- */
/*  Main NotionBlockEditor Component                                          */
/* -------------------------------------------------------------------------- */

export const NotionBlockEditor: React.FC<NotionBlockEditorProps> = ({
  pageId,
  pageTitle,
  blocks,
  onChange,
  onOpenBookmark,
  onAskAi,
  editorApiRef,
  aiConfig,
  onOpenAiSettings,
  onQuickSaveAiConfig,
  externalAiRequest,
}) => {
  const { t, lang } = useI18n();

  // Always keep a ref to the latest blocks to avoid stale closures in async focus / keyboard handlers
  const blocksRef = useRef<NoteBlock[]>(blocks);
  blocksRef.current = blocks;

  // Refs for each block row container & primary textarea
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const toggleChildRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  // Focused & selected state
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [selectedDividerId, setSelectedDividerId] = useState<string | null>(null);
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(null);
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  // Floating popovers
  const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null);
  const [selectionBubble, setSelectionBubble] = useState<SelectionBubbleState | null>(null);
  const [blockMenu, setBlockMenu] = useState<BlockMenuState | null>(null);
  const [calloutPopover, setCalloutPopover] = useState<CalloutPopoverState | null>(null);

  // Inline Notion AI state
  const [inlineAi, setInlineAi] = useState<InlineAiSession | null>(null);
  const inlineAiKeyRef = useRef(0);
  const lastExternalAiReqIdRef = useRef<number | null>(null);

  // Drag & drop state
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
  const [dragIndicator, setDragIndicator] = useState<DragIndicatorState | null>(null);

  // 50-step block-level Undo/Redo history stack
  const historyRef = useRef<{
    pageId: string;
    past: NoteBlock[][];
    future: NoteBlock[][];
    lastTypingBlockId: string | null;
    lastTypingTime: number;
  }>({
    pageId,
    past: [],
    future: [],
    lastTypingBlockId: null,
    lastTypingTime: 0,
  });

  useEffect(() => {
    if (historyRef.current.pageId !== pageId) {
      historyRef.current = {
        pageId,
        past: [],
        future: [],
        lastTypingBlockId: null,
        lastTypingTime: 0,
      };
      setSlashMenu(null);
      setSelectionBubble(null);
      setBlockMenu(null);
      setCalloutPopover(null);
      setSelectedDividerId(null);
      setEditingBookmarkId(null);
      setInlineAi(null);
    }
  }, [pageId]);

  const commitBlocks = useCallback(
    (
      next: NoteBlock[],
      options?: {
        coalesceBlockId?: string;
        skipHistory?: boolean;
      },
    ) => {
      const safeNext = next.length > 0 ? next : [createNoteBlock('paragraph')];
      if (!options?.skipHistory) {
        const h = historyRef.current;
        const now = Date.now();
        const shouldCoalesce =
          Boolean(options?.coalesceBlockId) &&
          h.lastTypingBlockId === options?.coalesceBlockId &&
          now - h.lastTypingTime < 650 &&
          h.past.length > 0;

        if (!shouldCoalesce) {
          const snapshot = blocksRef.current.map((b) => ({ ...b }));
          h.past = [...h.past.slice(-(MAX_HISTORY - 1)), snapshot];
        }
        h.future = [];
        h.lastTypingBlockId = options?.coalesceBlockId ?? null;
        h.lastTypingTime = options?.coalesceBlockId ? now : 0;
      }
      blocksRef.current = safeNext;
      onChange(safeNext);
    },
    [onChange],
  );

  const handleUndo = useCallback(() => {
    const h = historyRef.current;
    if (h.past.length === 0) return;
    const previous = h.past[h.past.length - 1];
    h.past = h.past.slice(0, -1);
    h.future = [blocksRef.current.map((b) => ({ ...b })), ...h.future].slice(0, MAX_HISTORY);
    h.lastTypingBlockId = null;
    h.lastTypingTime = 0;
    setSlashMenu(null);
    setSelectionBubble(null);
    blocksRef.current = previous;
    onChange(previous);
  }, [onChange]);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    if (h.future.length === 0) return;
    const next = h.future[0];
    h.future = h.future.slice(1);
    h.past = [...h.past, blocksRef.current.map((b) => ({ ...b }))].slice(-MAX_HISTORY);
    h.lastTypingBlockId = null;
    h.lastTypingTime = 0;
    setSlashMenu(null);
    setSelectionBubble(null);
    blocksRef.current = next;
    onChange(next);
  }, [onChange]);

  const focusBlockCaret = useCallback((blockId: string, caretPos?: number | 'end') => {
    requestAnimationFrame(() => {
      const el = textareaRefs.current.get(blockId);
      if (!el) return;
      el.focus();
      const len = el.value.length;
      const target =
        caretPos === 'end' || caretPos === undefined
          ? len
          : Math.max(0, Math.min(len, caretPos));
      try {
        el.setSelectionRange(target, target);
      } catch {
        // ignore
      }
    });
  }, []);

  // Imperative API for NotionNotesView (TOC scroll, click bottom canvas, insert video timestamp)
  useImperativeHandle(
    editorApiRef,
    () => ({
      focusLastOrAppendParagraph: () => {
        const cur = blocksRef.current;
        const last = cur[cur.length - 1];
        if (last && last.type === 'paragraph') {
          focusBlockCaret(last.id, 'end');
          return;
        }
        const appended = createNoteBlock('paragraph');
        commitBlocks([...cur, appended]);
        focusBlockCaret(appended.id, 0);
      },
      insertBlockAtEnd: (block: NoteBlock) => {
        const cur = blocksRef.current;
        // If last block is an empty paragraph, replace it smoothly and append a fresh paragraph below
        const last = cur[cur.length - 1];
        let next: NoteBlock[];
        if (last && last.type === 'paragraph' && last.content.trim() === '') {
          next = [...cur.slice(0, -1), block, createNoteBlock('paragraph')];
        } else {
          next = [...cur, block, createNoteBlock('paragraph')];
        }
        commitBlocks(next);
        requestAnimationFrame(() => {
          const row = rowRefs.current.get(block.id);
          row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setHighlightedBlockId(block.id);
          window.setTimeout(() => {
            setHighlightedBlockId((prev) => (prev === block.id ? null : prev));
          }, 1300);
        });
      },
      focusFirstBlock: () => {
        const first = blocksRef.current[0];
        if (first) {
          focusBlockCaret(first.id, 'end');
        }
      },
      scrollToBlock: (blockId: string) => {
        const row = rowRefs.current.get(blockId);
        if (!row) return;
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedBlockId(blockId);
        window.setTimeout(() => {
          setHighlightedBlockId((prev) => (prev === blockId ? null : prev));
        }, 1250);
      },
    }),
    [commitBlocks, focusBlockCaret],
  );

  // Global keyboard listener for Undo/Redo when editor or its children have focus
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.nativeEvent.isComposing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    },
    [handleRedo, handleUndo],
  );

  // Close popovers on outside click / scroll
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (slashMenu && !target.closest('[data-notion-slash-menu]')) {
        setSlashMenu(null);
      }
      if (blockMenu && !target.closest('[data-notion-block-menu]')) {
        setBlockMenu(null);
      }
      if (calloutPopover && !target.closest('[data-notion-callout-popover]')) {
        setCalloutPopover(null);
      }
      if (
        selectionBubble &&
        !target.closest('[data-notion-selection-bubble]') &&
        target.tagName !== 'TEXTAREA'
      ) {
        setSelectionBubble(null);
      }
      if (selectedDividerId && !target.closest('[data-notion-divider]')) {
        setSelectedDividerId(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [blockMenu, calloutPopover, selectedDividerId, selectionBubble, slashMenu]);

  // Compute numbered list indices cleanly per indent level
  const numberedMap = useMemo(() => {
    const map = new Map<string, number>();
    const counters: Record<number, number> = {};
    for (const b of blocks) {
      if (b.type !== 'numbered') {
        Object.keys(counters).forEach((k) => delete counters[Number(k)]);
        continue;
      }
      const indent = Math.max(0, Math.min(3, b.indent ?? 0));
      for (const k of Object.keys(counters)) {
        if (Number(k) > indent) delete counters[Number(k)];
      }
      const next = (counters[indent] ?? 0) + 1;
      counters[indent] = next;
      map.set(b.id, next);
    }
    return map;
  }, [blocks]);

  // Filtered slash commands (pinned AI writing entry at top)
  const blockCatalog = useMemo(() => getBlockTypeCatalog(lang), [lang]);
  const slashAiEntry = useMemo(() => getSlashAiEntry(lang), [lang]);
  const filteredSlashItems = useMemo<SlashMenuEntry[]>(() => {
    if (!slashMenu) return [];
    const q = slashMenu.query.trim().toLowerCase();
    const blockEntries: SlashMenuEntry[] = blockCatalog.filter(
      (item) =>
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q)),
    ).map((meta) => ({ kind: 'block', meta }));

    const aiMatches =
      !q ||
      slashAiEntry.label.toLowerCase().includes(q) ||
      slashAiEntry.description.toLowerCase().includes(q) ||
      slashAiEntry.keywords.some((k) => k.toLowerCase().includes(q));

    return aiMatches ? [slashAiEntry, ...blockEntries] : blockEntries;
  }, [blockCatalog, slashAiEntry, slashMenu]);

  // Keep slash selectedIndex in bounds
  useEffect(() => {
    if (!slashMenu) return;
    if (filteredSlashItems.length === 0) return;
    if (slashMenu.selectedIndex >= filteredSlashItems.length) {
      setSlashMenu((prev) => (prev ? { ...prev, selectedIndex: 0 } : null));
    }
  }, [filteredSlashItems.length, slashMenu]);

  /* ------------------------------------------------------------------------ */
  /*  Native Inline Notion AI Session Helpers                                 */
  /* ------------------------------------------------------------------------ */

  const openInlineAi = useCallback(
    (params: Omit<InlineAiSession, 'key'>) => {
      inlineAiKeyRef.current += 1;
      setSlashMenu(null);
      setSelectionBubble(null);
      setBlockMenu(null);
      setCalloutPopover(null);
      setInlineAi({
        ...params,
        key: inlineAiKeyRef.current,
      });
      requestAnimationFrame(() => {
        const row = rowRefs.current.get(params.anchorBlockId);
        row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    },
    [],
  );

  // Respond to external toolbar whole-page AI requests
  useEffect(() => {
    if (!externalAiRequest) return;
    if (lastExternalAiReqIdRef.current === externalAiRequest.id) return;
    lastExternalAiReqIdRef.current = externalAiRequest.id;

    const cur = blocksRef.current;
    if (cur.length === 0) return;
    const anchor = cur[cur.length - 1];
    openInlineAi({
      anchorBlockId: anchor.id,
      mode: 'page',
      initialAction: externalAiRequest.action,
      initialCustomPrompt: externalAiRequest.customPrompt,
    });
  }, [externalAiRequest, openInlineAi]);

  const buildMarkdownSlice = useCallback(
    (slice: NoteBlock[]): string =>
      blocksToMarkdown({
        id: pageId,
        parentId: null,
        title: pageTitle || '',
        icon: '',
        tags: [],
        blocks: slice,
        createdAt: '',
        updatedAt: '',
      }).trim(),
    [pageId, pageTitle],
  );

  const handleAiAcceptInsert = useCallback(
    (markdown: string, generatedBlocks: NoteBlock[]) => {
      if (!inlineAi) return;
      const cur = blocksRef.current;
      const toInsert =
        generatedBlocks.length > 0
          ? generatedBlocks
          : [createNoteBlock('paragraph', { content: markdown.trim() })];

      const anchorIdx = cur.findIndex((b) => b.id === inlineAi.anchorBlockId);
      const next = [...cur];
      if (anchorIdx === -1) {
        next.push(...toInsert);
      } else {
        const anchor = cur[anchorIdx];
        const isEmptyTriggerParagraph =
          inlineAi.mode !== 'selection' &&
          anchor.type === 'paragraph' &&
          anchor.content.trim() === '';
        if (isEmptyTriggerParagraph) {
          next.splice(anchorIdx, 1, ...toInsert);
        } else {
          next.splice(anchorIdx + 1, 0, ...toInsert);
        }
      }

      commitBlocks(next);
      setInlineAi(null);

      const firstInserted = toInsert[0];
      const lastInserted = toInsert[toInsert.length - 1];
      if (firstInserted) {
        setHighlightedBlockId(firstInserted.id);
        window.setTimeout(() => {
          setHighlightedBlockId((prev) => (prev === firstInserted.id ? null : prev));
        }, 1200);
      }
      if (lastInserted && lastInserted.type !== 'divider' && lastInserted.type !== 'bookmark') {
        focusBlockCaret(lastInserted.id, 'end');
      }
    },
    [commitBlocks, focusBlockCaret, inlineAi],
  );

  const handleAiAcceptReplace = useCallback(
    (markdown: string, generatedBlocks: NoteBlock[]) => {
      if (!inlineAi) return;
      const cur = blocksRef.current;
      const anchorIdx = cur.findIndex((b) => b.id === inlineAi.anchorBlockId);
      if (anchorIdx === -1) {
        handleAiAcceptInsert(markdown, generatedBlocks);
        return;
      }

      const anchor = cur[anchorIdx];
      const toInsert =
        generatedBlocks.length > 0
          ? generatedBlocks
          : [createNoteBlock('paragraph', { content: markdown.trim() })];

      const sel = inlineAi.selection;
      if (sel) {
        const field = sel.field;
        const raw = field === 'childrenText' ? anchor.childrenText ?? '' : anchor.content;
        const safeStart = Math.max(0, Math.min(raw.length, sel.start));
        const safeEnd = Math.max(safeStart, Math.min(raw.length, sel.end));

        // Single paragraph rewrite or toggle childrenText rewrite -> splice precisely
        if (
          field === 'childrenText' ||
          (toInsert.length === 1 && toInsert[0].type === 'paragraph')
        ) {
          const replacement =
            field === 'childrenText' ? markdown.trim() : toInsert[0].content;
          const nextText =
            raw.slice(0, safeStart) + replacement + raw.slice(safeEnd);
          const next = [...cur];
          next[anchorIdx] = { ...anchor, [field]: nextText };
          commitBlocks(next);
          setInlineAi(null);
          if (field === 'content') {
            focusBlockCaret(anchor.id, safeStart + replacement.length);
          }
          return;
        }

        // Multi-block structured replacement for content selection
        const beforeText = raw.slice(0, safeStart).trimEnd();
        const afterText = raw.slice(safeEnd).trimStart();
        const replacementSlice: NoteBlock[] = [];
        if (beforeText) {
          replacementSlice.push({ ...anchor, content: beforeText });
        }
        replacementSlice.push(...toInsert);
        if (afterText) {
          replacementSlice.push(createNoteBlock('paragraph', { content: afterText }));
        }
        const next = [...cur];
        next.splice(anchorIdx, 1, ...replacementSlice);
        commitBlocks(next);
        setInlineAi(null);
        const focusTarget = toInsert[toInsert.length - 1];
        if (focusTarget && focusTarget.type !== 'divider') {
          focusBlockCaret(focusTarget.id, 'end');
        }
        return;
      }

      // Fallback: replace entire block with generated blocks
      const next = [...cur];
      next.splice(anchorIdx, 1, ...toInsert);
      commitBlocks(next);
      setInlineAi(null);
      const lastInserted = toInsert[toInsert.length - 1];
      if (lastInserted && lastInserted.type !== 'divider') {
        focusBlockCaret(lastInserted.id, 'end');
      }
    },
    [commitBlocks, focusBlockCaret, handleAiAcceptInsert, inlineAi],
  );

  /* ------------------------------------------------------------------------ */
  /*  Block mutations                                                         */
  /* ------------------------------------------------------------------------ */

  const updateBlock = useCallback(
    (
      blockId: string,
      patch: Partial<NoteBlock>,
      options?: { coalesce?: boolean },
    ) => {
      const next = blocksRef.current.map((b) =>
        b.id === blockId ? { ...b, ...patch } : b,
      );
      commitBlocks(next, {
        coalesceBlockId: options?.coalesce ? blockId : undefined,
      });
    },
    [commitBlocks],
  );

  const convertBlockType = useCallback(
    (blockId: string, nextType: NoteBlockType, overrideContent?: string) => {
      const cur = blocksRef.current;
      const idx = cur.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const existing = cur[idx];
      const nextContent =
        overrideContent !== undefined ? overrideContent : existing.content;

      const freshDefaults = createNoteBlock(nextType);
      const converted: NoteBlock = {
        ...freshDefaults,
        id: existing.id,
        content: nextType === 'divider' ? '' : nextContent,
        indent:
          nextType === 'todo' || nextType === 'bullet' || nextType === 'numbered'
            ? existing.indent ?? 0
            : undefined,
        checked: nextType === 'todo' ? existing.checked ?? false : undefined,
        collapsed: nextType === 'toggle' ? false : undefined,
        childrenText: nextType === 'toggle' ? existing.childrenText ?? '' : undefined,
        icon: nextType === 'callout' ? existing.icon || '💡' : undefined,
        calloutTone:
          nextType === 'callout' ? existing.calloutTone || 'neutral' : undefined,
        language: nextType === 'code' ? existing.language || 'text' : undefined,
        url: nextType === 'bookmark' ? existing.url || '' : undefined,
        videoId: nextType === 'bookmark' ? existing.videoId : undefined,
        timestampSec: nextType === 'bookmark' ? existing.timestampSec : undefined,
      };

      const next = [...cur];
      next[idx] = converted;

      let focusId = converted.id;
      if (nextType === 'divider') {
        const nextBlock = next[idx + 1];
        if (!nextBlock || nextBlock.type === 'divider') {
          const para = createNoteBlock('paragraph');
          next.splice(idx + 1, 0, para);
          focusId = para.id;
        } else {
          focusId = nextBlock.id;
        }
      }

      commitBlocks(next);
      setSlashMenu(null);
      setBlockMenu(null);

      if (nextType === 'bookmark') {
        setEditingBookmarkId(converted.id);
      } else {
        focusBlockCaret(focusId, 'end');
      }
    },
    [commitBlocks, focusBlockCaret],
  );

  const openSlashMenuForBlock = useCallback(
    (blockId: string, triggerIndex: number | null, query = '') => {
      const row = rowRefs.current.get(blockId);
      const ta = textareaRefs.current.get(blockId);
      const rect = (ta ?? row)?.getBoundingClientRect();
      const menuWidth = 286;
      const menuEstHeight = 336;
      let left = rect ? rect.left : window.innerWidth / 2 - menuWidth / 2;
      let top = rect ? rect.bottom + 6 : 200;

      if (left + menuWidth > window.innerWidth - 16) {
        left = Math.max(16, window.innerWidth - menuWidth - 16);
      }
      if (top + menuEstHeight > window.innerHeight - 16 && rect) {
        top = Math.max(16, rect.top - menuEstHeight - 6);
      }

      setSlashMenu({
        blockId,
        triggerIndex,
        query,
        top,
        left,
        selectedIndex: 0,
      });
    },
    [],
  );

  const applySlashSelection = useCallback(
    (entry: SlashMenuEntry) => {
      if (!slashMenu) return;
      const targetBlock = blocksRef.current.find((b) => b.id === slashMenu.blockId);
      if (!targetBlock) {
        setSlashMenu(null);
        return;
      }

      let cleaned = targetBlock.content;
      if (slashMenu.triggerIndex !== null) {
        const before = cleaned.slice(0, slashMenu.triggerIndex);
        const after = cleaned.slice(
          slashMenu.triggerIndex + 1 + slashMenu.query.length,
        );
        cleaned = `${before}${after}`;
      }

      if (entry.kind === 'ai') {
        if (cleaned !== targetBlock.content) {
          updateBlock(targetBlock.id, { content: cleaned });
        }
        openInlineAi({
          anchorBlockId: targetBlock.id,
          mode: 'empty',
        });
        return;
      }

      convertBlockType(targetBlock.id, entry.meta.type, cleaned);
    },
    [convertBlockType, openInlineAi, slashMenu, updateBlock],
  );

  const insertBlockBelow = useCallback(
    (afterBlockId: string, openSlash = false) => {
      const cur = blocksRef.current;
      const idx = cur.findIndex((b) => b.id === afterBlockId);
      const newBlock = createNoteBlock('paragraph');
      const next = [...cur];
      next.splice(idx === -1 ? cur.length : idx + 1, 0, newBlock);
      commitBlocks(next);
      requestAnimationFrame(() => {
        const el = textareaRefs.current.get(newBlock.id);
        el?.focus();
        if (openSlash) {
          openSlashMenuForBlock(newBlock.id, null, '');
        }
      });
    },
    [commitBlocks, openSlashMenuForBlock],
  );

  const duplicateBlock = useCallback(
    (blockId: string) => {
      const cur = blocksRef.current;
      const idx = cur.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const copy: NoteBlock = { ...cur[idx], id: createBlockId() };
      const next = [...cur];
      next.splice(idx + 1, 0, copy);
      commitBlocks(next);
      setBlockMenu(null);
      focusBlockCaret(copy.id, 'end');
    },
    [commitBlocks, focusBlockCaret],
  );

  const deleteBlock = useCallback(
    (blockId: string) => {
      const cur = blocksRef.current;
      const idx = cur.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      if (cur.length === 1) {
        const fresh = createNoteBlock('paragraph');
        commitBlocks([fresh]);
        setBlockMenu(null);
        setSelectedDividerId(null);
        focusBlockCaret(fresh.id, 0);
        return;
      }
      const next = cur.filter((b) => b.id !== blockId);
      commitBlocks(next);
      setBlockMenu(null);
      setSelectedDividerId(null);
      const fallback = next[Math.max(0, idx - 1)];
      if (fallback) focusBlockCaret(fallback.id, 'end');
    },
    [commitBlocks, focusBlockCaret],
  );

  const moveBlock = useCallback(
    (blockId: string, direction: -1 | 1) => {
      const cur = blocksRef.current;
      const idx = cur.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= cur.length) return;
      const next = [...cur];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      commitBlocks(next);
      setBlockMenu(null);
    },
    [commitBlocks],
  );

  /* ------------------------------------------------------------------------ */
  /*  Content change: Markdown shortcuts + Slash menu live tracking           */
  /* ------------------------------------------------------------------------ */

  const handleTextChange = useCallback(
    (block: NoteBlock, nextVal: string) => {
      const ta = textareaRefs.current.get(block.id);
      const caret = ta ? ta.selectionStart : nextVal.length;

      // 1. Markdown line-start auto-conversion (only when block is paragraph)
      if (block.type === 'paragraph') {
        const headingMatch = nextVal.match(/^(#{1,3})\s(.*)$/s);
        if (headingMatch) {
          const level = headingMatch[1].length;
          const rest = headingMatch[2];
          const headingType: NoteBlockType =
            level === 1 ? 'heading1' : level === 2 ? 'heading2' : 'heading3';
          convertBlockType(block.id, headingType, rest);
          return;
        }
        const bulletMatch = nextVal.match(/^[-*]\s(.*)$/s);
        if (bulletMatch) {
          convertBlockType(block.id, 'bullet', bulletMatch[1]);
          return;
        }
        const numMatch = nextVal.match(/^1\.\s(.*)$/s);
        if (numMatch) {
          convertBlockType(block.id, 'numbered', numMatch[1]);
          return;
        }
        const todoMatch = nextVal.match(/^\[(\s?|x|X)\]\s(.*)$/s);
        if (todoMatch) {
          const checked = todoMatch[1].toLowerCase() === 'x';
          const cur = blocksRef.current.map((b) =>
            b.id === block.id
              ? {
                  ...createNoteBlock('todo'),
                  id: b.id,
                  content: todoMatch[2],
                  checked,
                  indent: 0,
                }
              : b,
          );
          commitBlocks(cur);
          setSlashMenu(null);
          focusBlockCaret(block.id, todoMatch[2].length);
          return;
        }
        const quoteMatch = nextVal.match(/^>\s(.*)$/s);
        if (quoteMatch) {
          convertBlockType(block.id, 'quote', quoteMatch[1]);
          return;
        }
        if (nextVal === '---') {
          convertBlockType(block.id, 'divider', '');
          return;
        }
        const codeFenceMatch = nextVal.match(/^```([a-zA-Z0-9]*)$/);
        if (codeFenceMatch && nextVal.length >= 3 && !nextVal.includes('\n')) {
          const rawLang = codeFenceMatch[1].toLowerCase();
          const matchedLang = CODE_LANGUAGES.find(
            (l) => l.id === rawLang || (rawLang === 'py' && l.id === 'python'),
          )?.id;
          if (nextVal === '```' || matchedLang) {
            const cur = blocksRef.current.map((b) =>
              b.id === block.id
                ? {
                    ...createNoteBlock('code'),
                    id: b.id,
                    content: '',
                    language: matchedLang || 'text',
                  }
                : b,
            );
            commitBlocks(cur);
            setSlashMenu(null);
            focusBlockCaret(block.id, 0);
            return;
          }
        }
      }

      // 2. Persist text change
      updateBlock(block.id, { content: nextVal }, { coalesce: true });

      // 3. Slash command menu tracking (disabled inside code blocks)
      if (block.type === 'code') {
        if (slashMenu?.blockId === block.id) setSlashMenu(null);
        return;
      }

      const beforeCaret = nextVal.slice(0, caret);
      const slashMatch = beforeCaret.match(/(^|\s)\/([^\s/]*)$/);
      if (slashMatch) {
        const query = slashMatch[2] ?? '';
        const triggerIndex = beforeCaret.length - query.length - 1;
        if (slashMenu && slashMenu.blockId === block.id) {
          setSlashMenu((prev) =>
            prev
              ? {
                  ...prev,
                  triggerIndex,
                  query,
                  selectedIndex: 0,
                }
              : null,
          );
        } else {
          openSlashMenuForBlock(block.id, triggerIndex, query);
        }
      } else if (slashMenu && slashMenu.blockId === block.id) {
        // Keep open if triggered via `+` button and still empty
        if (slashMenu.triggerIndex === null && nextVal.trim() === '') {
          return;
        }
        setSlashMenu(null);
      }
    },
    [
      commitBlocks,
      convertBlockType,
      focusBlockCaret,
      openSlashMenuForBlock,
      slashMenu,
      updateBlock,
    ],
  );

  /* ------------------------------------------------------------------------ */
  /*  Selection Bubble Toolbar (AI Rewrite + Format + Ask AI)                 */
  /* ------------------------------------------------------------------------ */

  const updateSelectionBubble = useCallback(
    (blockId: string, field: 'content' | 'childrenText', el: HTMLTextAreaElement) => {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (end <= start) {
        setSelectionBubble((prev) => (prev?.blockId === blockId ? null : prev));
        return;
      }
      const text = el.value.slice(start, end);
      if (!text.trim()) {
        setSelectionBubble(null);
        return;
      }

      const rect = el.getBoundingClientRect();
      const metricsStart = getCaretVisualMetrics(el, start);
      const metricsEnd = getCaretVisualMetrics(el, end);

      const midLeft =
        metricsStart.top === metricsEnd.top
          ? (metricsStart.left + metricsEnd.left) / 2
          : metricsStart.left + 40;

      const toolbarW = 340;
      let left = rect.left + midLeft - toolbarW / 2;
      left = Math.max(14, Math.min(window.innerWidth - toolbarW - 14, left));

      let top = rect.top + metricsStart.top - 44;
      if (top < 48) {
        top = rect.top + metricsEnd.top + metricsEnd.lineHeight + 8;
      }

      setSelectionBubble({
        blockId,
        field,
        start,
        end,
        text,
        top,
        left,
      });
    },
    [],
  );

  const applyInlineWrap = useCallback(
    (wrapper: string) => {
      if (!selectionBubble) return;
      const { blockId, field, start, end } = selectionBubble;
      const target = blocksRef.current.find((b) => b.id === blockId);
      if (!target) return;

      const raw = field === 'childrenText' ? target.childrenText ?? '' : target.content;
      const selected = raw.slice(start, end);
      const wLen = wrapper.length;

      let nextStr: string;
      let nextStart: number;
      let nextEnd: number;

      // Toggle unwrap if already wrapped inside or right outside selection
      if (
        selected.startsWith(wrapper) &&
        selected.endsWith(wrapper) &&
        selected.length > wLen * 2
      ) {
        const inner = selected.slice(wLen, -wLen);
        nextStr = raw.slice(0, start) + inner + raw.slice(end);
        nextStart = start;
        nextEnd = start + inner.length;
      } else if (
        start >= wLen &&
        raw.slice(start - wLen, start) === wrapper &&
        raw.slice(end, end + wLen) === wrapper
      ) {
        nextStr = raw.slice(0, start - wLen) + selected + raw.slice(end + wLen);
        nextStart = start - wLen;
        nextEnd = end - wLen;
      } else {
        nextStr = raw.slice(0, start) + wrapper + selected + wrapper + raw.slice(end);
        nextStart = start + wLen;
        nextEnd = end + wLen;
      }

      updateBlock(blockId, { [field]: nextStr });

      requestAnimationFrame(() => {
        const el =
          field === 'childrenText'
            ? toggleChildRefs.current.get(blockId)
            : textareaRefs.current.get(blockId);
        if (!el) return;
        el.focus();
        el.setSelectionRange(nextStart, nextEnd);
        updateSelectionBubble(blockId, field, el);
      });
    },
    [selectionBubble, updateBlock, updateSelectionBubble],
  );

  /* ------------------------------------------------------------------------ */
  /*  Seamless Cross-Block Keyboard Handler                                   */
  /* ------------------------------------------------------------------------ */

  const handleBlockKeyDown = useCallback(
    (block: NoteBlock, idx: number, e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Never intercept IME composition (Chinese Pinyin / Japanese / Korean)
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;

      const el = e.currentTarget;

      // 1. Slash menu keyboard navigation
      if (slashMenu && slashMenu.blockId === block.id) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (filteredSlashItems.length > 0) {
            setSlashMenu((prev) =>
              prev
                ? {
                    ...prev,
                    selectedIndex: (prev.selectedIndex + 1) % filteredSlashItems.length,
                  }
                : null,
            );
          }
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (filteredSlashItems.length > 0) {
            setSlashMenu((prev) =>
              prev
                ? {
                    ...prev,
                    selectedIndex:
                      (prev.selectedIndex - 1 + filteredSlashItems.length) %
                      filteredSlashItems.length,
                  }
                : null,
            );
          }
          return;
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const chosen = filteredSlashItems[slashMenu.selectedIndex];
          if (chosen) {
            applySlashSelection(chosen);
          } else {
            setSlashMenu(null);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlashMenu(null);
          return;
        }
      }

      // 1.5 Empty paragraph + Space -> summon Native Notion AI inline bar
      if (
        e.key === ' ' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        !slashMenu &&
        block.type === 'paragraph' &&
        block.content === ''
      ) {
        e.preventDefault();
        openInlineAi({
          anchorBlockId: block.id,
          mode: 'empty',
        });
        return;
      }

      // 2. Inline formatting shortcuts (Ctrl/Cmd + B / I / E)
      if ((e.ctrlKey || e.metaKey) && block.type !== 'code') {
        const lower = e.key.toLowerCase();
        if (
          (lower === 'b' || lower === 'i' || lower === 'e') &&
          el.selectionEnd > el.selectionStart
        ) {
          e.preventDefault();
          const wrapper = lower === 'b' ? '**' : lower === 'i' ? '*' : '`';
          const s = el.selectionStart;
          const end = el.selectionEnd;
          const selected = el.value.slice(s, end);
          const next = el.value.slice(0, s) + wrapper + selected + wrapper + el.value.slice(end);
          updateBlock(block.id, { content: next });
          requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(s + wrapper.length, end + wrapper.length);
          });
          return;
        }
      }

      // 3. Tab / Shift+Tab for indentable blocks & code blocks
      if (e.key === 'Tab') {
        if (block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo') {
          e.preventDefault();
          const currentIndent = block.indent ?? 0;
          const nextIndent = e.shiftKey
            ? Math.max(0, currentIndent - 1)
            : Math.min(3, currentIndent + 1);
          if (nextIndent !== currentIndent) {
            updateBlock(block.id, { indent: nextIndent });
          }
          return;
        }
        if (block.type === 'code') {
          e.preventDefault();
          const s = el.selectionStart;
          const end = el.selectionEnd;
          const next = `${el.value.slice(0, s)}  ${el.value.slice(end)}`;
          updateBlock(block.id, { content: next });
          requestAnimationFrame(() => {
            el.setSelectionRange(s + 2, s + 2);
          });
          return;
        }
      }

      // 4. Enter: split block or downgrade empty list/todo/quote to paragraph
      if (e.key === 'Enter' && !e.shiftKey) {
        if (block.type === 'code') {
          return; // allow normal newlines inside code blocks
        }
        e.preventDefault();
        setSelectionBubble(null);

        // Empty list / todo / quote downgrades to paragraph first (Notion behavior)
        if (
          (block.type === 'bullet' ||
            block.type === 'numbered' ||
            block.type === 'todo' ||
            block.type === 'quote') &&
          block.content.trim() === ''
        ) {
          convertBlockType(block.id, 'paragraph', '');
          return;
        }

        const start = el.selectionStart;
        const end = el.selectionEnd;
        const before = block.content.slice(0, start);
        const after = block.content.slice(end);

        const nextType: NoteBlockType =
          block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo'
            ? block.type
            : 'paragraph';

        const newBlock = createNoteBlock(nextType, {
          content: after,
          indent:
            nextType === 'bullet' || nextType === 'numbered' || nextType === 'todo'
              ? block.indent ?? 0
              : undefined,
          checked: nextType === 'todo' ? false : undefined,
        });

        const nextBlocks = [...blocksRef.current];
        nextBlocks[idx] = { ...block, content: before };
        nextBlocks.splice(idx + 1, 0, newBlock);
        commitBlocks(nextBlocks);
        focusBlockCaret(newBlock.id, 0);
        return;
      }

      // 5. Backspace at index 0: downgrade special block, or merge paragraph into previous block
      if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0) {
        // Special block types downgrade to paragraph first
        if (block.type !== 'paragraph') {
          if (block.type === 'code' && block.content.length > 0) {
            return; // don't accidentally destroy non-empty code block on Backspace at 0
          }
          e.preventDefault();
          convertBlockType(block.id, 'paragraph', block.content);
          return;
        }

        // Paragraph at index > 0 merges into previous block
        if (idx > 0) {
          e.preventDefault();
          const cur = blocksRef.current;
          const prev = cur[idx - 1];

          if (prev.type === 'divider') {
            const next = cur.filter((b) => b.id !== prev.id);
            commitBlocks(next);
            focusBlockCaret(block.id, 0);
            return;
          }

          if (prev.type === 'bookmark') {
            if (block.content === '') {
              const next = cur.filter((b) => b.id !== block.id);
              commitBlocks(next);
            }
            return;
          }

          const mergePos = prev.content.length;
          const mergedPrev: NoteBlock = {
            ...prev,
            content: prev.content + block.content,
          };
          const next = [...cur];
          next[idx - 1] = mergedPrev;
          next.splice(idx, 1);
          commitBlocks(next);
          focusBlockCaret(mergedPrev.id, mergePos);
        }
        return;
      }

      // 6. ArrowUp / ArrowDown across adjacent blocks
      if (e.key === 'ArrowUp' && !e.shiftKey && !e.altKey) {
        if (idx > 0 && isCaretOnFirstVisualLine(el)) {
          e.preventDefault();
          for (let i = idx - 1; i >= 0; i -= 1) {
            const candidate = blocksRef.current[i];
            if (textareaRefs.current.has(candidate.id)) {
              focusBlockCaret(candidate.id, 'end');
              break;
            }
          }
        }
        return;
      }

      if (e.key === 'ArrowDown' && !e.shiftKey && !e.altKey) {
        if (idx < blocksRef.current.length - 1 && isCaretOnLastVisualLine(el)) {
          e.preventDefault();
          for (let i = idx + 1; i < blocksRef.current.length; i += 1) {
            const candidate = blocksRef.current[i];
            if (textareaRefs.current.has(candidate.id)) {
              focusBlockCaret(candidate.id, 0);
              break;
            }
          }
        }
      }
    },
    [
      applySlashSelection,
      commitBlocks,
      convertBlockType,
      filteredSlashItems,
      focusBlockCaret,
      openInlineAi,
      slashMenu,
      updateBlock,
    ],
  );

  /* ------------------------------------------------------------------------ */
  /*  HTML5 Drag-and-Drop Reordering                                          */
  /* ------------------------------------------------------------------------ */

  const handleDragStart = useCallback(
    (blockId: string, e: React.DragEvent) => {
      setDraggingBlockId(blockId);
      setBlockMenu(null);
      setSlashMenu(null);
      setSelectionBubble(null);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', blockId);
      const row = rowRefs.current.get(blockId);
      if (row && e.dataTransfer.setDragImage) {
        e.dataTransfer.setDragImage(row, 24, 16);
      }
    },
    [],
  );

  const handleDragOver = useCallback(
    (targetBlockId: string, e: React.DragEvent) => {
      if (!draggingBlockId || draggingBlockId === targetBlockId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      setDragIndicator((prev) =>
        prev?.targetBlockId === targetBlockId && prev.position === position
          ? prev
          : { targetBlockId, position },
      );
    },
    [draggingBlockId],
  );

  const handleDrop = useCallback(
    (targetBlockId: string, e: React.DragEvent) => {
      e.preventDefault();
      const sourceId = draggingBlockId || e.dataTransfer.getData('text/plain');
      if (!sourceId || sourceId === targetBlockId) {
        setDraggingBlockId(null);
        setDragIndicator(null);
        return;
      }

      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

      const cur = blocksRef.current;
      const fromIdx = cur.findIndex((b) => b.id === sourceId);
      if (fromIdx === -1) return;

      const without = [...cur];
      const [moved] = without.splice(fromIdx, 1);
      const targetIdx = without.findIndex((b) => b.id === targetBlockId);
      if (targetIdx === -1) return;

      const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
      without.splice(insertIdx, 0, moved);
      commitBlocks(without);
      setDraggingBlockId(null);
      setDragIndicator(null);
    },
    [commitBlocks, draggingBlockId],
  );

  const handleDragEnd = useCallback(() => {
    setDraggingBlockId(null);
    setDragIndicator(null);
  }, []);

  /* ------------------------------------------------------------------------ */
  /*  Render helpers for specific block visuals                               */
  /* ------------------------------------------------------------------------ */

  const openBlockActionMenu = useCallback((blockId: string, anchorEl: HTMLElement) => {
    const rect = anchorEl.getBoundingClientRect();
    const menuW = 224;
    const menuH = 340;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + menuW > window.innerWidth - 14) {
      left = Math.max(14, window.innerWidth - menuW - 14);
    }
    if (top + menuH > window.innerHeight - 14) {
      top = Math.max(14, rect.top - menuH - 6);
    }
    setBlockMenu({ blockId, top, left });
  }, []);

  const openCalloutPicker = useCallback((blockId: string, anchorEl: HTMLElement) => {
    const rect = anchorEl.getBoundingClientRect();
    const popW = 244;
    const popH = 166;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + popW > window.innerWidth - 14) {
      left = Math.max(14, window.innerWidth - popW - 14);
    }
    if (top + popH > window.innerHeight - 14) {
      top = Math.max(14, rect.top - popH - 6);
    }
    setCalloutPopover({ blockId, top, left });
  }, []);

  const handleCopyCode = useCallback(async (block: NoteBlock) => {
    try {
      await navigator.clipboard.writeText(block.content);
    } catch {
      try {
        await window.study?.setClipboardText(block.content);
      } catch {
        // ignore
      }
    }
    setCopiedCodeId(block.id);
    window.setTimeout(() => {
      setCopiedCodeId((prev) => (prev === block.id ? null : prev));
    }, 1500);
  }, []);

  const renderBulletMarker = (indent: number) => {
    const level = indent % 3;
    if (level === 0) {
      return (
        <span className="h-[5.5px] w-[5.5px] rounded-full bg-[var(--ink-primary)] opacity-85" />
      );
    }
    if (level === 1) {
      return (
        <span className="h-[5.5px] w-[5.5px] rounded-full border-[1.4px] border-[var(--ink-primary)] opacity-75" />
      );
    }
    return <span className="h-[5px] w-[5px] rounded-[1px] bg-[var(--ink-secondary)] opacity-75" />;
  };

  /* ------------------------------------------------------------------------ */
  /*  Render                                                                  */
  /* ------------------------------------------------------------------------ */

  const activeBlockForMenu = blockMenu
    ? blocks.find((b) => b.id === blockMenu.blockId) ?? null
    : null;
  const activeBlockMenuIdx = blockMenu
    ? blocks.findIndex((b) => b.id === blockMenu.blockId)
    : -1;
  const activeCalloutBlock = calloutPopover
    ? blocks.find((b) => b.id === calloutPopover.blockId) ?? null
    : null;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      className="relative flex flex-col gap-[3px] pl-11"
    >
      {blocks.map((block, idx) => {
        const isFocused = focusedBlockId === block.id;
        const isHighlighted = highlightedBlockId === block.id;
        const isDragging = draggingBlockId === block.id;
        const showDropBefore =
          dragIndicator?.targetBlockId === block.id && dragIndicator.position === 'before';
        const showDropAfter =
          dragIndicator?.targetBlockId === block.id && dragIndicator.position === 'after';
        const indentPx =
          block.type === 'todo' || block.type === 'bullet' || block.type === 'numbered'
            ? Math.max(0, Math.min(3, block.indent ?? 0)) * 24
            : 0;

        const gutterOffsetTop =
          block.type === 'heading1'
            ? 'top-[18px]'
            : block.type === 'heading2'
              ? 'top-[13px]'
              : block.type === 'heading3'
                ? 'top-[9px]'
                : block.type === 'callout' || block.type === 'code' || block.type === 'bookmark'
                  ? 'top-[10px]'
                  : 'top-[4px]';

        return (
          <div
            key={block.id}
            ref={(el) => {
              if (el) rowRefs.current.set(block.id, el);
              else rowRefs.current.delete(block.id);
            }}
            onDragOver={(e) => handleDragOver(block.id, e)}
            onDrop={(e) => handleDrop(block.id, e)}
            className={`group/block relative rounded-[8px] transition-colors duration-200 ${
              isDragging ? 'opacity-35' : ''
            } ${
              isHighlighted
                ? 'bg-[var(--surface-subtle)] ring-1 ring-[var(--border-strong)]'
                : ''
            }`}
          >
            {/* Monochrome Drop Indicator Line (Before) */}
            {showDropBefore && (
              <div className="pointer-events-none absolute -top-[3px] right-0 left-0 z-20 flex items-center">
                <span
                  className="h-[6px] w-[6px] rounded-full"
                  style={{ backgroundColor: 'var(--tab-underline)' }}
                />
                <div
                  className="h-[2px] flex-1 rounded-full"
                  style={{
                    backgroundColor: 'var(--tab-underline)',
                    boxShadow: 'var(--tab-underline-shadow)',
                  }}
                />
              </div>
            )}

            {/* Left Hover Gutter (+ Insert & ⋮⋮ Drag / Block Menu) */}
            <div
              className={`absolute -left-11 ${gutterOffsetTop} flex w-10 items-center justify-end gap-0.5 pr-1 transition-opacity duration-150 ${
                blockMenu?.blockId === block.id
                  ? 'opacity-100'
                  : 'opacity-0 group-hover/block:opacity-100 focus-within:opacity-100'
              }`}
            >
              <button
                type="button"
                onClick={() => insertBlockBelow(block.id, true)}
                className="pressable flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('在下方插入块（支持 / 命令）', 'Insert block below (supports / commands)')}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                draggable
                onDragStart={(e) => handleDragStart(block.id, e)}
                onDragEnd={handleDragEnd}
                onClick={(e) => {
                  e.stopPropagation();
                  if (blockMenu?.blockId === block.id) {
                    setBlockMenu(null);
                  } else {
                    openBlockActionMenu(block.id, e.currentTarget);
                  }
                }}
                className="pressable flex h-5 w-4 cursor-grab items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] active:cursor-grabbing"
                title={t('拖拽排序 · 点击打开块操作菜单', 'Drag to reorder · Click to open block menu')}
              >
                <GripVertical className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Block Content Body */}
            <div style={{ paddingLeft: indentPx ? `${indentPx}px` : undefined }}>
              {/* 1. Paragraph */}
              {block.type === 'paragraph' && (
                <div className="py-[3px]">
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={
                      isFocused || blocks.length === 1
                        ? t(
                            "输入文字，按 / 唤起命令，按 空格 唤起 AI",
                            "Type '/' for commands, or press 'Space' for AI...",
                          )
                        : ''
                    }
                    className="text-[14.5px] leading-[1.72] text-[var(--ink-primary)]"
                  />
                </div>
              )}

              {/* 2. Heading 1 */}
              {block.type === 'heading1' && (
                <div className="pt-4 pb-1">
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t('一级标题', 'Heading 1')}
                    className="text-[28px] font-bold leading-[1.28] tracking-[-0.025em] text-[var(--ink-primary)]"
                  />
                </div>
              )}

              {/* 3. Heading 2 */}
              {block.type === 'heading2' && (
                <div className="pt-3 pb-0.5">
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t('二级标题', 'Heading 2')}
                    className="text-[21px] font-semibold leading-[1.35] tracking-[-0.018em] text-[var(--ink-primary)]"
                  />
                </div>
              )}

              {/* 4. Heading 3 */}
              {block.type === 'heading3' && (
                <div className="pt-2 pb-0.5">
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t('三级标题', 'Heading 3')}
                    className="text-[17px] font-semibold leading-[1.42] tracking-[-0.012em] text-[var(--ink-primary)]"
                  />
                </div>
              )}

              {/* 5. To-do Checkbox */}
              {block.type === 'todo' && (
                <div className="flex items-start gap-2.5 py-[3px]">
                  <button
                    type="button"
                    onClick={() => updateBlock(block.id, { checked: !block.checked })}
                    className="pressable mt-[4px] flex h-[17px] w-[17px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border transition-all duration-150"
                    style={{
                      borderColor: block.checked
                        ? 'var(--tab-underline)'
                        : 'var(--border-strong)',
                      backgroundColor: block.checked
                        ? 'var(--tab-underline)'
                        : 'transparent',
                      color: block.checked ? 'var(--surface-solid)' : 'transparent',
                    }}
                    aria-label={
                      block.checked
                        ? t('标记未完成', 'Mark as not done')
                        : t('标记已完成', 'Mark as done')
                    }
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </button>
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t('待办事项…', 'To-do...')}
                    className={`text-[14.5px] leading-[1.72] transition-opacity duration-150 ${
                      block.checked
                        ? 'line-through text-[var(--ink-muted)] opacity-75'
                        : 'text-[var(--ink-primary)]'
                    }`}
                  />
                </div>
              )}

              {/* 6. Bullet List */}
              {block.type === 'bullet' && (
                <div className="flex items-start gap-2.5 py-[3px]">
                  <div className="flex h-[25px] w-4 shrink-0 items-center justify-center">
                    {renderBulletMarker(block.indent ?? 0)}
                  </div>
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t('列表条目…', 'List item...')}
                    className="text-[14.5px] leading-[1.72] text-[var(--ink-primary)]"
                  />
                </div>
              )}

              {/* 7. Numbered List */}
              {block.type === 'numbered' && (
                <div className="flex items-start gap-2 py-[3px]">
                  <span className="mt-[1px] min-w-[20px] shrink-0 text-right font-medium tabular-nums text-[13.5px] leading-[1.72] text-[var(--ink-secondary)]">
                    {numberedMap.get(block.id) ?? 1}.
                  </span>
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t('编号条目…', 'Numbered item...')}
                    className="text-[14.5px] leading-[1.72] text-[var(--ink-primary)]"
                  />
                </div>
              )}

              {/* 8. Toggle (Collapsible Active Recall Block) */}
              {block.type === 'toggle' && (
                <div className="py-[3px]">
                  <div className="flex items-start gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateBlock(block.id, { collapsed: !block.collapsed })
                      }
                      className="pressable mt-[3px] flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      aria-label={
                        block.collapsed
                          ? t('展开折叠块', 'Expand toggle')
                          : t('收起折叠块', 'Collapse toggle')
                      }
                    >
                      <ChevronRight
                        className="h-3.5 w-3.5 transition-transform duration-150"
                        style={{
                          transform: block.collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
                        }}
                      />
                    </button>
                    <AutoTextarea
                      inputRef={(el) => {
                        if (el) textareaRefs.current.set(block.id, el);
                        else textareaRefs.current.delete(block.id);
                      }}
                      value={block.content}
                      onValueChange={(v) => handleTextChange(block, v)}
                      onFocus={() => setFocusedBlockId(block.id)}
                      onBlur={() =>
                        setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                      }
                      onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                      onSelect={(e) =>
                        updateSelectionBubble(block.id, 'content', e.currentTarget)
                      }
                      onMouseUp={(e) =>
                        updateSelectionBubble(block.id, 'content', e.currentTarget)
                      }
                      onKeyUp={(e) =>
                        updateSelectionBubble(block.id, 'content', e.currentTarget)
                      }
                      placeholder={t('折叠问题…', 'Toggle question...')}
                      className="text-[14.5px] font-medium leading-[1.7] text-[var(--ink-primary)]"
                    />
                  </div>

                  <AnimatePresence initial={false}>
                    {!block.collapsed && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="mt-1 ml-[10px] border-l border-[var(--border-strong)] pl-4 pt-0.5 pb-1">
                          <AutoTextarea
                            inputRef={(el) => {
                              if (el) toggleChildRefs.current.set(block.id, el);
                              else toggleChildRefs.current.delete(block.id);
                            }}
                            value={block.childrenText ?? ''}
                            onValueChange={(v) =>
                              updateBlock(block.id, { childrenText: v }, { coalesce: true })
                            }
                            onSelect={(e) =>
                              updateSelectionBubble(
                                block.id,
                                'childrenText',
                                e.currentTarget,
                              )
                            }
                            onMouseUp={(e) =>
                              updateSelectionBubble(
                                block.id,
                                'childrenText',
                                e.currentTarget,
                              )
                            }
                            onKeyUp={(e) =>
                              updateSelectionBubble(
                                block.id,
                                'childrenText',
                                e.currentTarget,
                              )
                            }
                            placeholder={t('隐藏答案…', 'Hidden answer...')}
                            className="text-[13.5px] leading-[1.68] text-[var(--ink-secondary)]"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* 9. Callout */}
              {block.type === 'callout' &&
                (() => {
                  const toneMeta =
                    CALLOUT_TONES.find((tone) => tone.id === (block.calloutTone ?? 'neutral')) ??
                    CALLOUT_TONES[0];
                  return (
                    <div
                      className="group/callout relative my-1.5 flex items-start gap-3 rounded-[11px] px-3.5 py-3 transition-colors duration-150"
                      style={{
                        backgroundColor: toneMeta.bg,
                        border: `1px solid ${toneMeta.border}`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (calloutPopover?.blockId === block.id) {
                            setCalloutPopover(null);
                          } else {
                            openCalloutPicker(block.id, e.currentTarget);
                          }
                        }}
                        className="pressable mt-[1px] flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-[16px] hover:bg-[var(--surface-subtle)]"
                        title={t('切换提示图标与色调', 'Change callout icon and tone')}
                      >
                        {block.icon || '💡'}
                      </button>

                      <AutoTextarea
                        inputRef={(el) => {
                          if (el) textareaRefs.current.set(block.id, el);
                          else textareaRefs.current.delete(block.id);
                        }}
                        value={block.content}
                        onValueChange={(v) => handleTextChange(block, v)}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onBlur={() =>
                          setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                        }
                        onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                        onSelect={(e) =>
                          updateSelectionBubble(block.id, 'content', e.currentTarget)
                        }
                        onMouseUp={(e) =>
                          updateSelectionBubble(block.id, 'content', e.currentTarget)
                        }
                        onKeyUp={(e) =>
                          updateSelectionBubble(block.id, 'content', e.currentTarget)
                        }
                        placeholder={t(
                          '写下核心结论、易错提醒或公式要点…',
                          'Write the key takeaway, a common pitfall, or a formula...',
                        )}
                        className="text-[14px] leading-[1.68] text-[var(--ink-primary)]"
                      />

                      {/* Quick hover tone dots */}
                      <div className="flex shrink-0 items-center gap-1 pt-1.5 opacity-0 transition-opacity duration-150 group-hover/callout:opacity-100">
                        {CALLOUT_TONES.map((tone) => (
                          <button
                            key={tone.id}
                            type="button"
                            onClick={() => updateBlock(block.id, { calloutTone: tone.id })}
                            className="h-3 w-3 cursor-pointer rounded-full transition-transform hover:scale-125"
                            style={{
                              backgroundColor: tone.swatch,
                              opacity: (block.calloutTone ?? 'neutral') === tone.id ? 1 : 0.42,
                              boxShadow:
                                (block.calloutTone ?? 'neutral') === tone.id
                                  ? '0 0 0 2px var(--surface-solid), 0 0 0 3.2px var(--tab-underline)'
                                  : undefined,
                            }}
                            title={t(tone.label, tone.labelEn)}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })()}

              {/* 10. Quote */}
              {block.type === 'quote' && (
                <div
                  className="my-1 border-l-[3px] py-0.5 pl-3.5"
                  style={{ borderColor: 'var(--tab-underline)' }}
                >
                  <AutoTextarea
                    inputRef={(el) => {
                      if (el) textareaRefs.current.set(block.id, el);
                      else textareaRefs.current.delete(block.id);
                    }}
                    value={block.content}
                    onValueChange={(v) => handleTextChange(block, v)}
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={() =>
                      setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                    }
                    onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                    onSelect={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onMouseUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    onKeyUp={(e) =>
                      updateSelectionBubble(block.id, 'content', e.currentTarget)
                    }
                    placeholder={t(
                      '输入引用、定理原文或思考摘录…',
                      'Enter a quote, theorem statement, or reflection...',
                    )}
                    className="text-[14.5px] leading-[1.72] text-[var(--ink-secondary)]"
                  />
                </div>
              )}

              {/* 11. Code Block */}
              {block.type === 'code' && (
                <div className="my-2 overflow-hidden rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
                  <div className="flex h-8 items-center justify-between border-b border-[var(--border-subtle)] px-3">
                    <select
                      value={block.language || 'text'}
                      onChange={(e) => updateBlock(block.id, { language: e.target.value })}
                      className="cursor-pointer bg-transparent font-mono text-[11px] font-medium text-[var(--ink-secondary)] outline-none hover:text-[var(--ink-primary)]"
                    >
                      {CODE_LANGUAGES.map((lang) => (
                        <option
                          key={lang.id}
                          value={lang.id}
                          style={{
                            backgroundColor: 'var(--surface-solid)',
                            color: 'var(--ink-primary)',
                          }}
                        >
                          {lang.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => void handleCopyCode(block)}
                      className="pressable inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
                    >
                      {copiedCodeId === block.id ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--tone-sage)]" />
                          <span>{t('已复制', 'Copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>{t('复制', 'Copy')}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <AutoTextarea
                      inputRef={(el) => {
                        if (el) textareaRefs.current.set(block.id, el);
                        else textareaRefs.current.delete(block.id);
                      }}
                      value={block.content}
                      onValueChange={(v) => handleTextChange(block, v)}
                      onFocus={() => setFocusedBlockId(block.id)}
                      onBlur={() =>
                        setFocusedBlockId((prev) => (prev === block.id ? null : prev))
                      }
                      onKeyDown={(e) => handleBlockKeyDown(block, idx, e)}
                      onSelect={(e) =>
                        updateSelectionBubble(block.id, 'content', e.currentTarget)
                      }
                      onMouseUp={(e) =>
                        updateSelectionBubble(block.id, 'content', e.currentTarget)
                      }
                      onKeyUp={(e) =>
                        updateSelectionBubble(block.id, 'content', e.currentTarget)
                      }
                      placeholder={t(
                        '输入代码、命令或数学公式（Enter 换行，Tab 缩进）…',
                        'Enter code, a command, or a math formula (Enter for newline, Tab to indent)...',
                      )}
                      className="font-mono text-[12.5px] leading-[1.68] text-[var(--ink-primary)]"
                    />
                  </div>
                </div>
              )}

              {/* 12. Divider */}
              {block.type === 'divider' && (
                <div
                  data-notion-divider
                  tabIndex={0}
                  onClick={() => setSelectedDividerId(block.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                      e.preventDefault();
                      deleteBlock(block.id);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      insertBlockBelow(block.id, false);
                    }
                  }}
                  className={`relative my-2 flex h-6 cursor-pointer items-center rounded-[6px] px-1 outline-none transition-colors ${
                    selectedDividerId === block.id
                      ? 'bg-[var(--surface-subtle)] ring-1 ring-[var(--border-strong)]'
                      : 'hover:bg-[var(--surface-subtle)]/60'
                  }`}
                >
                  <div className="h-px w-full bg-[var(--border-strong)]" />
                  {selectedDividerId === block.id && (
                    <div className="notion-popover absolute right-2 flex items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          insertBlockBelow(block.id, false);
                          setSelectedDividerId(null);
                        }}
                        className="cursor-pointer rounded px-1.5 py-0.5 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      >
                        {t('下方插块', 'Insert block below')}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteBlock(block.id);
                        }}
                        className="cursor-pointer rounded px-1.5 py-0.5 text-[var(--tone-terracotta)] hover:bg-[var(--surface-subtle)]"
                      >
                        {t('删除', 'Delete')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 13. Bookmark / Video Timestamp Card */}
              {block.type === 'bookmark' && (
                <div className="my-1.5">
                  {editingBookmarkId === block.id ? (
                    <div className="notion-surface space-y-2 rounded-[11px] p-3">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[var(--ink-muted)]">
                        <span className="inline-flex items-center gap-1.5">
                          <Bookmark className="h-3.5 w-3.5" />
                          <span>{t('编辑书签 / 课程链接', 'Edit bookmark / course link')}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingBookmarkId(null)}
                          className="pressable cursor-pointer rounded-[6px] bg-[var(--cta-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cta-fg)]"
                        >
                          {t('完成', 'Done')}
                        </button>
                      </div>
                      <input
                        autoFocus
                        value={block.content}
                        onChange={(e) =>
                          updateBlock(block.id, { content: e.target.value }, { coalesce: true })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            setEditingBookmarkId(null);
                          }
                        }}
                        placeholder={t(
                          '书签标题或知识点说明…',
                          'Bookmark title or note...',
                        )}
                        className="selectable h-8 w-full rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 text-[13px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                      <input
                        value={block.url ?? ''}
                        onChange={(e) =>
                          updateBlock(block.id, { url: e.target.value }, { coalesce: true })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            setEditingBookmarkId(null);
                          }
                        }}
                        placeholder={t(
                          'https://…（可选网页或课程链接）',
                          'https://... (optional web or course link)',
                        )}
                        className="selectable h-8 w-full rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                    </div>
                  ) : (
                    <div
                      onClick={() => onOpenBookmark?.(block)}
                      className="notion-surface card-hover group/bm flex cursor-pointer items-center justify-between gap-3 rounded-[11px] px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {typeof block.timestampSec === 'number' ? (
                          <span
                            className="inline-flex shrink-0 items-center gap-1 rounded-[7px] px-2 py-1 font-mono text-[11.5px] font-semibold tabular-nums"
                            style={{
                              backgroundColor: 'var(--tab-underline)',
                              color: 'var(--surface-solid)',
                            }}
                          >
                            <Play className="h-2.5 w-2.5 fill-current" />
                            <span>{formatTimecode(block.timestampSec)}</span>
                          </span>
                        ) : (
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--surface-subtle)] text-[var(--ink-secondary)]">
                            <Bookmark className="h-4 w-4" />
                          </span>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13.5px] font-medium text-[var(--ink-primary)]">
                            {block.content ||
                              block.url ||
                              t('未命名书签（点击右侧编辑）', 'Untitled bookmark (edit on the right)')}
                          </div>
                          {(block.url || block.videoId) && (
                            <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink-muted)]">
                              {block.url ||
                                t(`本地视频 · ${block.videoId}`, `Local video · ${block.videoId}`)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingBookmarkId(block.id);
                          }}
                          className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-muted)] opacity-0 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] group-hover/bm:opacity-100"
                          title={t('编辑书签', 'Edit bookmark')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <span className="inline-flex h-7 items-center gap-1 rounded-[7px] bg-[var(--surface-subtle)] px-2 text-[11px] font-medium text-[var(--ink-secondary)] group-hover/bm:text-[var(--ink-primary)]">
                          <span>
                            {typeof block.timestampSec === 'number'
                              ? t('直达放映室', 'Jump to Cinema')
                              : t('打开', 'Open')}
                          </span>
                          <ExternalLink className="h-3 w-3" />
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Monochrome Drop Indicator Line (After) */}
            {showDropAfter && (
              <div className="pointer-events-none absolute right-0 -bottom-[3px] left-0 z-20 flex items-center">
                <span
                  className="h-[6px] w-[6px] rounded-full"
                  style={{ backgroundColor: 'var(--tab-underline)' }}
                />
                <div
                  className="h-[2px] flex-1 rounded-full"
                  style={{
                    backgroundColor: 'var(--tab-underline)',
                    boxShadow: 'var(--tab-underline-shadow)',
                  }}
                />
              </div>
            )}

            {/* Native Notion Inline AI Bar (anchored in document flow) */}
            <AnimatePresence>
              {inlineAi && inlineAi.anchorBlockId === block.id && (
                <NotionInlineAiBar
                  key={inlineAi.key}
                  mode={inlineAi.mode}
                  aiConfig={aiConfig}
                  pageTitle={pageTitle || ''}
                  contextBefore={buildMarkdownSlice(blocks.slice(0, idx + 1))}
                  selectedText={inlineAi.selection?.text}
                  fullPageMarkdown={
                    inlineAi.mode === 'page' ? buildMarkdownSlice(blocks) : undefined
                  }
                  initialAction={inlineAi.initialAction}
                  initialCustomPrompt={inlineAi.initialCustomPrompt}
                  onAcceptInsert={handleAiAcceptInsert}
                  onAcceptReplace={
                    inlineAi.mode === 'selection' ? handleAiAcceptReplace : undefined
                  }
                  onClose={() => setInlineAi(null)}
                  onOpenAiSettings={onOpenAiSettings}
                  onQuickSaveAiConfig={onQuickSaveAiConfig}
                  onSendToSidebar={onAskAi}
                />
              )}
            </AnimatePresence>
          </div>
        );
      })}

      {/* ==================================================================== */}
      {/*  Slash Command Menu Popover                                          */}
      {/* ==================================================================== */}
      <AnimatePresence>
        {slashMenu && (
          <motion.div
            data-notion-slash-menu
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={POPOVER_ENTER}
            className="notion-popover fixed z-50 flex w-[286px] flex-col overflow-hidden rounded-[12px]"
            style={{ top: slashMenu.top, left: slashMenu.left }}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] text-[var(--ink-muted)]">
              <span className="font-medium">{t('插入或转换块', 'Insert or turn into')}</span>
              <span className="font-mono">
                {slashMenu.query
                  ? `/${slashMenu.query}`
                  : t('↑↓ 选 · Enter 确认', '↑↓ to navigate · Enter to select')}
              </span>
            </div>

            <div className="scroll-thin max-h-[292px] p-1.5">
              {filteredSlashItems.length === 0 ? (
                <div className="px-3 py-6 text-center text-[12px] text-[var(--ink-muted)]">
                  {t(
                    `没有匹配 “${slashMenu.query}” 的块类型`,
                    `No block types match “${slashMenu.query}”`,
                  )}
                </div>
              ) : (
                filteredSlashItems.map((entry, idx) => {
                  const active = idx === slashMenu.selectedIndex;
                  if (entry.kind === 'ai') {
                    return (
                      <React.Fragment key={entry.id}>
                        <button
                          ref={(el) => {
                            if (active && el) {
                              el.scrollIntoView({ block: 'nearest' });
                            }
                          }}
                          type="button"
                          onMouseEnter={() =>
                            setSlashMenu((prev) =>
                              prev ? { ...prev, selectedIndex: idx } : null,
                            )
                          }
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applySlashSelection(entry);
                          }}
                          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'bg-[var(--surface-subtle)] text-[var(--ink-primary)]'
                              : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]/70'
                          }`}
                        >
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px]"
                            style={{
                              backgroundColor: 'var(--tab-underline)',
                              color: 'var(--surface-solid)',
                              boxShadow: active ? 'var(--tab-underline-shadow)' : undefined,
                            }}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[12.5px] font-semibold text-[var(--ink-primary)]">
                                {entry.label}
                              </span>
                              <span className="shrink-0 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                                {entry.shortcut}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-[var(--ink-muted)]">
                              {entry.description}
                            </div>
                          </div>
                        </button>
                        {filteredSlashItems.length > 1 && (
                          <div className="my-1.5 h-px bg-[var(--border-subtle)]" />
                        )}
                      </React.Fragment>
                    );
                  }

                  const item = entry.meta;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      ref={(el) => {
                        if (active && el) {
                          el.scrollIntoView({ block: 'nearest' });
                        }
                      }}
                      type="button"
                      onMouseEnter={() =>
                        setSlashMenu((prev) =>
                          prev ? { ...prev, selectedIndex: idx } : null,
                        )
                      }
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySlashSelection(entry);
                      }}
                      className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'bg-[var(--surface-subtle)] text-[var(--ink-primary)]'
                          : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]/70'
                      }`}
                    >
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-primary)]"
                        style={{
                          boxShadow: active ? 'var(--shadow-card)' : undefined,
                        }}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[12.5px] font-medium text-[var(--ink-primary)]">
                            {item.label}
                          </span>
                          {item.shortcut && (
                            <span className="shrink-0 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                              {item.shortcut.trim()}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-[var(--ink-muted)]">
                          {item.description}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ==================================================================== */}
      {/*  Selection Floating Formatting Bubble Toolbar                        */}
      {/* ==================================================================== */}
      <AnimatePresence>
        {selectionBubble && (
          <motion.div
            data-notion-selection-bubble
            initial={{ opacity: 0, y: 5, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.96 }}
            transition={POPOVER_EXIT}
            className="notion-popover fixed z-50 flex items-center gap-0.5 rounded-[10px] p-1"
            style={{ top: selectionBubble.top, left: selectionBubble.left }}
          >
            {/* Native Inline AI Rewrite Trigger */}
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                const snap = selectionBubble;
                openInlineAi({
                  anchorBlockId: snap.blockId,
                  mode: 'selection',
                  selection: {
                    field: snap.field,
                    start: snap.start,
                    end: snap.end,
                    text: snap.text,
                  },
                });
              }}
              className="cta-pill pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 text-[11.5px]"
              title={t(
                '原地 AI 润色、压缩、解释、翻译或改写选中内容',
                'Inline AI: polish, shorten, explain, translate, or rewrite the selection',
              )}
            >
              <Sparkles className="h-3 w-3" />
              <span>{t('AI 改写', 'AI Rewrite')}</span>
            </button>

            <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyInlineWrap('**');
              }}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              title={t('加粗 (**text**)', 'Bold (**text**)')}
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyInlineWrap('*');
              }}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              title={t('斜体 (*text*)', 'Italic (*text*)')}
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyInlineWrap('`');
              }}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              title={t('行内代码 (`text`)', 'Inline code (`text`)')}
            >
              <Code2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyInlineWrap('~~');
              }}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              title={t('删除线 (~~text~~)', 'Strikethrough (~~text~~)')}
            >
              <Strikethrough className="h-3.5 w-3.5" />
            </button>

            {onAskAi && (
              <>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const excerpt = selectionBubble.text.trim();
                    const title = pageTitle?.trim() || t('当前笔记', 'Current note');
                    setSelectionBubble(null);
                    onAskAi(
                      t(
                        `我在笔记《${title}》中选中了下面这段内容，请帮我深入讲解、补充直观理解或举一个典型例题：\n\n> ${excerpt}`,
                        `I selected the following passage in my note "${title}". Please explain it in depth, add an intuitive understanding, or walk through a typical example:\n\n> ${excerpt}`,
                      ),
                    );
                  }}
                  className="pressable inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  title={t(
                    '发送到右侧 AI 侧栏深入讨论',
                    'Send to the AI sidebar for deeper discussion',
                  )}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('问 AI', 'Ask AI')}</span>
                </button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ==================================================================== */}
      {/*  Block Action Menu (⋮⋮ Click Popover)                                */}
      {/* ==================================================================== */}
      <AnimatePresence>
        {blockMenu && activeBlockForMenu && (
          <motion.div
            data-notion-block-menu
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.98 }}
            transition={POPOVER_ENTER}
            className="notion-popover fixed z-50 w-[228px] overflow-hidden rounded-[12px] p-1.5"
            style={{ top: blockMenu.top, left: blockMenu.left }}
          >
            <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
              {t('转换为块类型', 'Turn into')}
            </div>
            <div className="grid grid-cols-3 gap-1 px-1 pb-1.5">
              {blockCatalog.filter((c) => c.type !== 'divider').map((item) => {
                const Icon = item.icon;
                const isCurrent = activeBlockForMenu.type === item.type;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => convertBlockType(activeBlockForMenu.id, item.type)}
                    className={`pressable flex cursor-pointer flex-col items-center gap-1 rounded-[7px] px-1 py-1.5 text-[10.5px] transition-colors ${
                      isCurrent
                        ? 'bg-[var(--tab-underline)] font-semibold text-[var(--surface-solid)]'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="truncate">{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              disabled={activeBlockMenuIdx <= 0}
              onClick={() => moveBlock(activeBlockForMenu.id, -1)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowUp className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>{t('上移一块', 'Move up')}</span>
            </button>
            <button
              type="button"
              disabled={activeBlockMenuIdx >= blocks.length - 1}
              onClick={() => moveBlock(activeBlockForMenu.id, 1)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowDown className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>{t('下移一块', 'Move down')}</span>
            </button>
            <button
              type="button"
              onClick={() => duplicateBlock(activeBlockForMenu.id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <CopyPlus className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>{t('复制块', 'Duplicate block')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const target = activeBlockForMenu;
                const snippet = target.content.trim();
                if (snippet) {
                  openInlineAi({
                    anchorBlockId: target.id,
                    mode: 'selection',
                    selection: {
                      field: 'content',
                      start: 0,
                      end: target.content.length,
                      text: target.content,
                    },
                  });
                } else {
                  openInlineAi({ anchorBlockId: target.id, mode: 'empty' });
                }
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
              <span>
                {activeBlockForMenu.content.trim()
                  ? t('AI 改写此块', 'Rewrite block with AI')
                  : t('AI 原地写作', 'Write in place with AI')}
              </span>
            </button>
            {onAskAi && activeBlockForMenu.content.trim() && (
              <button
                type="button"
                onClick={() => {
                  const snippet = activeBlockForMenu.content.trim();
                  setBlockMenu(null);
                  onAskAi(
                    t(
                      `请围绕我笔记《${pageTitle || '未命名笔记'}》里的这一块内容帮我梳理深化或举例说明：\n\n${snippet}`,
                      `Please help me clarify, deepen, or illustrate this block from my note "${pageTitle || 'Untitled Note'}":\n\n${snippet}`,
                    ),
                  );
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                <span>{t('问 AI 讲解', 'Ask AI to explain')}</span>
              </button>
            )}

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              onClick={() => deleteBlock(activeBlockForMenu.id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--tone-terracotta)] hover:bg-[var(--surface-subtle)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('删除块', 'Delete block')}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ==================================================================== */}
      {/*  Callout Icon & Tone Picker Popover                                  */}
      {/* ==================================================================== */}
      <AnimatePresence>
        {calloutPopover && activeCalloutBlock && (
          <motion.div
            data-notion-callout-popover
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.98 }}
            transition={POPOVER_ENTER}
            className="notion-popover fixed z-50 w-[244px] rounded-[12px] p-2.5"
            style={{ top: calloutPopover.top, left: calloutPopover.left }}
          >
            <div className="mb-1.5 text-[10.5px] font-medium text-[var(--ink-muted)]">
              {t('选择图标', 'Choose icon')}
            </div>
            <div className="grid grid-cols-6 gap-1">
              {CALLOUT_ICONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    updateBlock(activeCalloutBlock.id, { icon: emoji });
                    setCalloutPopover(null);
                  }}
                  className={`pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[15px] hover:bg-[var(--surface-subtle)] ${
                    activeCalloutBlock.icon === emoji ? 'bg-[var(--surface-subtle)] ring-1 ring-[var(--border-strong)]' : ''
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="my-2 h-px bg-[var(--border-subtle)]" />

            <div className="mb-1.5 text-[10.5px] font-medium text-[var(--ink-muted)]">
              {t('柔和背景色调', 'Soft background tone')}
            </div>
            <div className="flex items-center gap-1.5">
              {CALLOUT_TONES.map((tone) => {
                const selected = (activeCalloutBlock.calloutTone ?? 'neutral') === tone.id;
                return (
                  <button
                    key={tone.id}
                    type="button"
                    onClick={() => updateBlock(activeCalloutBlock.id, { calloutTone: tone.id })}
                    className={`pressable flex flex-1 cursor-pointer flex-col items-center gap-1 rounded-[7px] py-1.5 text-[10px] ${
                      selected
                        ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--ink-primary)] ring-1 ring-[var(--border-strong)]'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]/70'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: tone.swatch }}
                    />
                    <span>{lang === 'en' ? tone.shortEn : tone.label.slice(0, 2)}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
