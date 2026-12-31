/**
 * ============================================================================
 * [PART IMP-1 · Bilibili Task Importer]  src/importers/tasks/bilibiliImporter.ts
 * ----------------------------------------------------------------------------
 * 职责：把 B 站单视频 / 多 P 分集 / UP 主合集（或 b23.tv 短链）的解析结果，
 *       转换为统一的 TaskImportDraft，供统一导入弹窗勾选并写入每日排期。
 * 说明：底层抓取由主进程 window.study.resolveBiliCourse 完成（含合集展开），
 *       这里只负责输入识别、调用解析与标准草稿映射。
 * ============================================================================
 */

import type {
  TaskImportDraft,
  TaskImportDraftItem,
  TaskImporterDescriptor,
} from '../../types/plugin';
import type { BiliCoursePreview } from '../../types/studio';

/**
 * 判断一段文本是否像 B 站课程链接 / BV 号 / av 号。
 * 支持 bilibili.com 任意课程页、b23.tv 短链、裸 BV 号，以及 av12345 形式。
 */
export function isBilibiliInput(input: string): boolean {
  const text = (input ?? '').trim();
  if (!text) return false;
  if (/bilibili\.com|b23\.tv/i.test(text)) return true;
  if (/BV[0-9A-Za-z]{10}/.test(text)) return true;
  if (/(?:^|[^0-9A-Za-z])av\d+/i.test(text)) return true;
  return false;
}

/**
 * 将 BiliCoursePreview 的每一集映射为标准 TaskImportDraftItem：
 * - 每条都带该集直达 webUrl、所属 bvid 与分 P 序号（biliPart）；
 * - 单视频直接用课程标题，多 P 用「P{n} · 分集标题」，合集用「第 n 集 · 分集标题」；
 * - 预计时长按每集原片时长换算为分钟（至少 1 分钟）。
 */
export function buildDraftFromBiliPreview(preview: BiliCoursePreview): TaskImportDraft {
  const courseTitle = (preview.title ?? '').trim() || preview.bvid || 'B 站课程';
  const owner = (preview.owner ?? '').trim();
  const episodes = Array.isArray(preview.episodes) ? preview.episodes : [];
  const isSingle = preview.sourceKind === 'single' || episodes.length <= 1;
  const isSeason = preview.sourceKind === 'season';
  const ownerSuffix = owner ? ` · ${owner}` : '';

  const items: TaskImportDraftItem[] = episodes.map((episode, idx) => {
    const index = Number.isFinite(episode.index) ? episode.index : idx + 1;
    const rawTitle = (episode.title ?? '').trim() || `第 ${index} 集`;
    const part = episode.page ?? index;
    const durationSec =
      Number.isFinite(episode.durationSec) && episode.durationSec > 0 ? episode.durationSec : 0;

    const title = isSingle
      ? courseTitle
      : isSeason
        ? `第 ${index} 集 · ${rawTitle}`
        : `P${part} · ${rawTitle}`;

    return {
      title,
      subtitle: isSingle ? `B 站课程${ownerSuffix}` : `B 站课程《${courseTitle}》${ownerSuffix}`,
      estimatedMin: Math.max(1, Math.round(durationSec / 60)),
      type: 'lecture',
      webUrl: episode.url,
      biliBvid: episode.bvid || preview.bvid,
      biliPart: part,
    };
  });

  return {
    sourceId: 'bilibili',
    sourceLabel: 'B 站课程',
    courseTitle,
    ownerOrOrigin: owner || undefined,
    items,
    totalMinutes: items.reduce((sum, item) => sum + item.estimatedMin, 0),
  };
}

/**
 * 调用主进程解析 B 站课程并转换为标准草稿。
 * 解析失败 / 没有分集时抛出带中文说明的错误，由导入弹窗直接展示。
 */
export async function resolveBilibiliDraft(input: string): Promise<TaskImportDraft> {
  const value = (input ?? '').trim();
  if (!value) {
    throw new Error('请先粘贴 B 站课程链接、BV 号或 b23.tv 短链');
  }
  if (typeof window === 'undefined' || !window.study?.resolveBiliCourse) {
    throw new Error('当前环境不支持解析 B 站课程，请在 Study Studio 桌面端中使用');
  }
  const preview = await window.study.resolveBiliCourse(value);
  if (!preview || !Array.isArray(preview.episodes) || preview.episodes.length === 0) {
    throw new Error('没有从该链接解析到可排期的课程分集，请确认视频公开可见后重试');
  }
  return buildDraftFromBiliPreview(preview);
}

export const bilibiliTaskImporter: TaskImporterDescriptor = {
  id: 'bilibili',
  name: 'B 站课程',
  description: '粘贴 B 站单视频、多 P 分集、UP 主合集或 b23.tv 短链，自动抓取全部集数与时长并绑定直达链接',
  badge: '多 P / 合集',
  inputKind: 'url',
  placeholder: '粘贴 B 站课程链接、BV 号或 b23.tv 短链',
  canHandle: isBilibiliInput,
  resolve: resolveBilibiliDraft,
};
