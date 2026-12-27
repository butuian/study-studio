/**
 * ============================================================================
 * [PART P10 · Formatting & Universal Stage Metadata]  src/lib/format.ts
 * ----------------------------------------------------------------------------
 * 职责：提供通用学习阶段标签、日期/时长格式化、以及本地 HTTP 媒体 URL 拼接工具。
 * 改造指南：修改 STAGE_META 即可把 5 个学习阶段改名成你任意课程体系的名称。
 * ============================================================================
 */

import type { StageId } from '../types/studio';

export const STAGE_META: Record<
  StageId,
  { label: string; shortLabel: string; accent: string; description: string }
> = {
  warmup: {
    label: '阶段 0 · 导学与热身',
    shortLabel: '热身',
    accent: '#C48332',
    description: '前置知识衔接、学习方法与环境熟悉',
  },
  foundation: {
    label: '阶段 1 · 系统基础',
    shortLabel: '基础',
    accent: '#3D8B68',
    description: '核心概念精讲 + 配套基础练习',
  },
  intensive: {
    label: '阶段 2 · 强化突破',
    shortLabel: '强化',
    accent: '#3B6FD8',
    description: '重难点专题深化 + 综合题型训练',
  },
  practice: {
    label: '阶段 3 · 实战模拟',
    shortLabel: '实战',
    accent: '#7156C9',
    description: '真题套卷 / 项目实战 / 限时演练',
  },
  review: {
    label: '阶段 4 · 复盘与急救',
    shortLabel: '复盘',
    accent: '#6B7280',
    description: '高频错题回顾、知识图谱与查漏补缺',
  },
};

const CATEGORY_PALETTE = ['#3B6FD8', '#3D8B68', '#C48332', '#7156C9', '#C25343', '#2A8A9C'];

export function getCategoryColor(category: string): string {
  let hash = 0;
  for (let i = 0; i < category.length; i += 1) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationLabel(sec: number): string {
  const mins = Math.max(1, Math.round(sec / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins} min`;
}

export function formatMinLabel(min: number): string {
  const rounded = Math.max(0, Math.round(min));
  if (rounded >= 60) {
    const h = Math.floor(rounded / 60);
    const m = rounded % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${rounded}m`;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00`).getTime();
  const b = new Date(`${toIso}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

export function formatDateShort(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${Number(m)}月${Number(d)}日`;
}

export function mediaFileUrl(mediaOrigin: string, filePath: string): string {
  return `${mediaOrigin}/media?path=${encodeURIComponent(filePath)}`;
}

export function pdfFileUrl(mediaOrigin: string, filePath: string, page?: number): string {
  const base = `${mediaOrigin}/media?path=${encodeURIComponent(filePath)}`;
  return page && page > 1 ? `${base}#page=${page}` : base;
}

export function mistakeImageUrl(mediaOrigin: string, imageFile?: string): string | undefined {
  if (!imageFile) return undefined;
  return `${mediaOrigin}/mistake-image?file=${encodeURIComponent(imageFile)}`;
}
