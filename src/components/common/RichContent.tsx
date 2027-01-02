/**
 * ============================================================================
 * [PART P10f · Unified Safe Rich Renderer (Markdown + KaTeX + [[WikiLinks]])]
 * File: src/components/common/RichContent.tsx
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 唯一富文本安全渲染组件（AI 气泡、笔记公式/双链预览、
 *       FSRS 闪卡正反面共用），支持：
 *   - 离线 KaTeX 行内公式 ($...$) 与块级公式 ($$...$$)，解析错误静默降级不白屏；
 *   - Markdown 标题、加粗、斜体、删除线、行内代码、无序/有序列表、引用、表格、
 *     带一键复制的代码块；
 *   - 可点击 [[页面名]] / [[页面名|别名]] 双链胶囊。
 * ============================================================================
 */

import React, { useState } from 'react';
import katex from 'katex';
import { Check, Copy, Link2 } from 'lucide-react';

export interface RichContentProps {
  text: string;
  onWikiLinkClick?: (targetTitle: string) => void;
  className?: string;
  compact?: boolean;
}

function renderKatexSafe(tex: string, displayMode: boolean): string | null {
  const clean = tex.trim();
  if (!clean) return null;
  try {
    return katex.renderToString(clean, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return null;
  }
}

/** 渲染单行行内语法：行内代码、$公式$、[[双链]]、**加粗**、*斜体*、~~删除线~~ */
export const RichInlineText: React.FC<{
  text: string;
  onWikiLinkClick?: (targetTitle: string) => void;
}> = ({ text, onWikiLinkClick }) => {
  if (!text) return null;

  // 顺序优先：行内代码 > 行内公式($...$) > 双链([[...]]) > 加粗 > 删除线 > 斜体
  const tokenRe =
    /(`[^`\n]+`|\$(?!\s)([^$\n]+?)(?<!\s)\$|\[\[([^\]\n|]{1,120})(?:\|([^\]\n]{1,120}))?\]\]|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const full = match[0];
    const key = `inl_${keyIdx++}`;

    if (full.startsWith('`') && full.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="mx-0.5 rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-[1px] font-mono text-[0.88em] text-[var(--ink-primary)]"
        >
          {full.slice(1, -1)}
        </code>,
      );
    } else if (match[2] !== undefined) {
      const html = renderKatexSafe(match[2], false);
      if (html) {
        nodes.push(
          <span
            key={key}
            className="katex-inline mx-0.5 inline-block align-middle"
            dangerouslySetInnerHTML={{ __html: html }}
          />,
        );
      } else {
        nodes.push(<code key={key}>{full}</code>);
      }
    } else if (match[3] !== undefined) {
      const target = match[3].trim();
      const label = (match[4] || target).trim();
      if (onWikiLinkClick) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onWikiLinkClick(target);
            }}
            className="mx-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded-[6px] bg-[var(--accent-soft)] px-1.5 py-[1px] text-[0.92em] font-medium text-[var(--accent-primary)] transition-opacity hover:opacity-80"
            title={`跳转到笔记：${target}`}
          >
            <Link2 className="h-3 w-3 shrink-0" />
            <span>{label}</span>
          </button>,
        );
      } else {
        nodes.push(
          <span
            key={key}
            className="mx-0.5 inline-flex items-center gap-0.5 rounded-[6px] bg-[var(--accent-soft)] px-1.5 py-[1px] text-[0.92em] font-medium text-[var(--accent-primary)]"
          >
            <Link2 className="h-3 w-3 shrink-0" />
            <span>{label}</span>
          </span>,
        );
      }
    } else if (match[5] !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--ink-primary)]">
          {match[5]}
        </strong>,
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <del key={key} className="opacity-65">
          {match[6]}
        </del>,
      );
    } else if (match[7] !== undefined) {
      nodes.push(
        <em key={key} className="italic">
          {match[7]}
        </em>,
      );
    } else {
      nodes.push(full);
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return <>{nodes}</>;
};

const CodeBlockView: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-2 overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1 text-[10.5px] text-[var(--ink-muted)]">
        <span className="font-mono uppercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-[var(--ink-primary)]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

interface ParsedSegment {
  kind: 'code' | 'math' | 'heading' | 'ul' | 'ol' | 'quote' | 'table' | 'hr' | 'paragraph';
  level?: number;
  language?: string;
  content: string;
  items?: string[];
  rows?: string[][];
}

function parseMarkdownSegments(raw: string): ParsedSegment[] {
  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const out: ParsedSegment[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = /^```([^\s`]*)\s*$/.exec(trimmed);
    if (fence) {
      const lang = fence[1] || 'text';
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push({ kind: 'code', language: lang, content: buf.join('\n') });
      continue;
    }

    // Display math block $$ ... $$ (single-line or multi-line)
    if (trimmed.startsWith('$$')) {
      const singleLine = /^\$\$(.+?)\$\$$/.exec(trimmed);
      if (singleLine && singleLine[1].trim()) {
        out.push({ kind: 'math', content: singleLine[1].trim() });
        i += 1;
        continue;
      }
      const buf: string[] = [];
      const afterOpen = trimmed.slice(2).trim();
      if (afterOpen) buf.push(afterOpen);
      i += 1;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur.endsWith('$$')) {
          const beforeClose = cur.slice(0, -2).trim();
          if (beforeClose) buf.push(beforeClose);
          i += 1;
          break;
        }
        buf.push(lines[i]);
        i += 1;
      }
      out.push({ kind: 'math', content: buf.join('\n') });
      continue;
    }

    // Display math block \[ ... \]
    if (trimmed.startsWith('\\[')) {
      const single = /^\\\[(.+?)\\\]$/.exec(trimmed);
      if (single) {
        out.push({ kind: 'math', content: single[1].trim() });
        i += 1;
        continue;
      }
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith('\\]')) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push({ kind: 'math', content: buf.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
      out.push({ kind: 'hr', content: '' });
      i += 1;
      continue;
    }

    // Heading
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      out.push({ kind: 'heading', level: hMatch[1].length, content: hMatch[2].trim() });
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())
    ) {
      const parseRow = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const rows: string[][] = [parseRow(trimmed)];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      out.push({ kind: 'table', content: '', rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      out.push({ kind: 'quote', content: qLines.join('\n') });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      out.push({ kind: 'ul', content: '', items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      out.push({ kind: 'ol', content: '', items });
      continue;
    }

    // Paragraph (absorb consecutive plain lines)
    const pLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        cur.startsWith('$$') ||
        cur.startsWith('\\[') ||
        /^(#{1,3})\s+/.test(cur) ||
        cur.startsWith('>') ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(?:---|\*\*\*|___)\s*$/.test(cur)
      ) {
        break;
      }
      pLines.push(lines[i]);
      i += 1;
    }
    out.push({ kind: 'paragraph', content: pLines.join('\n') });
  }

  return out;
}

/** 顺手把 LLM 常见的 \( ... \) 行内公式统一归一为 $...$ 供行内解析 */
function normalizeInlineMathDelimiters(text: string): string {
  return text.replace(/\\\((.+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);
}

export const RichContent: React.FC<RichContentProps> = React.memo(
  ({ text, onWikiLinkClick, className = '', compact = false }) => {
    const normalized = normalizeInlineMathDelimiters(text || '');
    const segments = parseMarkdownSegments(normalized);

    return (
      <div className={`space-y-1.5 break-words ${className}`}>
        {segments.map((seg, idx) => {
          const key = `seg_${idx}`;
          switch (seg.kind) {
            case 'code':
              return <CodeBlockView key={key} language={seg.language || 'text'} code={seg.content} />;

            case 'math': {
              const html = renderKatexSafe(seg.content, true);
              return html ? (
                <div
                  key={key}
                  className="my-2 overflow-x-auto rounded-[10px] bg-[var(--surface-subtle)]/55 px-3 py-2 text-center"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              ) : (
                <pre
                  key={key}
                  className="my-1.5 overflow-x-auto rounded-[8px] bg-[var(--surface-subtle)] p-2 font-mono text-[11.5px]"
                >
                  {seg.content}
                </pre>
              );
            }

            case 'heading': {
              const cls =
                seg.level === 1
                  ? compact
                    ? 'text-[14px] font-semibold'
                    : 'text-[16px] font-semibold'
                  : seg.level === 2
                    ? compact
                      ? 'text-[13.5px] font-semibold'
                      : 'text-[14.5px] font-semibold'
                    : 'text-[13px] font-semibold';
              return (
                <div key={key} className={`${cls} pt-1 text-[var(--ink-primary)]`}>
                  <RichInlineText text={seg.content} onWikiLinkClick={onWikiLinkClick} />
                </div>
              );
            }

            case 'hr':
              return (
                <hr key={key} className="my-2 border-0 border-t border-[var(--border-subtle)]" />
              );

            case 'quote':
              return (
                <blockquote
                  key={key}
                  className="border-l-2 border-[var(--border-strong)] pl-3 text-[var(--ink-secondary)]"
                >
                  <RichInlineText text={seg.content} onWikiLinkClick={onWikiLinkClick} />
                </blockquote>
              );

            case 'ul':
              return (
                <ul key={key} className="list-disc space-y-1 pl-4.5">
                  {(seg.items ?? []).map((item, ii) => (
                    <li key={ii} className="leading-relaxed">
                      <RichInlineText text={item} onWikiLinkClick={onWikiLinkClick} />
                    </li>
                  ))}
                </ul>
              );

            case 'ol':
              return (
                <ol key={key} className="list-decimal space-y-1 pl-5">
                  {(seg.items ?? []).map((item, ii) => (
                    <li key={ii} className="leading-relaxed">
                      <RichInlineText text={item} onWikiLinkClick={onWikiLinkClick} />
                    </li>
                  ))}
                </ol>
              );

            case 'table': {
              const rows = seg.rows ?? [];
              const [head, ...body] = rows;
              return (
                <div key={key} className="my-2 overflow-x-auto rounded-[8px] border border-[var(--border-subtle)]">
                  <table className="w-full border-collapse text-left text-[11.5px]">
                    {head && (
                      <thead className="bg-[var(--surface-subtle)]">
                        <tr>
                          {head.map((cell, ci) => (
                            <th
                              key={ci}
                              className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-semibold text-[var(--ink-primary)]"
                            >
                              <RichInlineText text={cell} onWikiLinkClick={onWikiLinkClick} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                    )}
                    <tbody>
                      {body.map((row, ri) => (
                        <tr key={ri} className="border-b border-[var(--border-subtle)] last:border-b-0">
                          {row.map((cell, ci) => (
                            <td key={ci} className="px-2.5 py-1.5 text-[var(--ink-secondary)]">
                              <RichInlineText text={cell} onWikiLinkClick={onWikiLinkClick} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }

            case 'paragraph':
            default:
              return (
                <p key={key} className="leading-relaxed whitespace-pre-wrap">
                  <RichInlineText text={seg.content} onWikiLinkClick={onWikiLinkClick} />
                </p>
              );
          }
        })}
      </div>
    );
  },
);

RichContent.displayName = 'RichContent';
