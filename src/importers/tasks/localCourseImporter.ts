/**
 * ============================================================================
 * [PART IMP-2 · Local Course Task Importer]  src/importers/tasks/localCourseImporter.ts
 * ----------------------------------------------------------------------------
 * 职责：把已扫描的本地视频资料库（CatalogData）转换为统一的 TaskImportDraft：
 *       - 每个视频条目映射为一条可排期任务，带 videoIds / unitId / bookId；
 *       - 自动换算预计学习分钟数（无时长元数据时按 30 分钟兜底）；
 *       - 已排除（excluded）的视频不会进入草稿。
 * ============================================================================
 */

import type {
  TaskImportDraft,
  TaskImportDraftItem,
  TaskImporterDescriptor,
} from '../../types/plugin';
import type {
  CatalogData,
  CourseUnit,
  VideoItem,
  VideoKind,
} from '../../types/studio';

type DraftItemType = TaskImportDraftItem['type'];

/** 本地视频类型 → 标准任务类型 */
const VIDEO_KIND_TO_TASK_TYPE: Record<VideoKind, DraftItemType> = {
  lecture: 'lecture',
  exercise: 'exercise',
  drill: 'drill',
  summary: 'review',
  exam: 'exercise',
  extra: 'lecture',
};

/** 本地视频类型 → 可读标签（写入副标题，便于在排期列表里辨认） */
const VIDEO_KIND_LABEL: Record<VideoKind, string> = {
  lecture: '课程精讲',
  exercise: '课后练习',
  drill: '专题刷题',
  summary: '阶段总结',
  exam: '真题模拟',
  extra: '补充内容',
};

/** 无法读取精确时长时的兜底预计时长（与扫描器统计口径一致：30 分钟） */
const FALLBACK_VIDEO_MINUTES = 30;

/** 取路径最后一段作为文件夹名（兼容 Windows 反斜杠与 POSIX 斜杠） */
function folderBaseName(folderPath: string): string {
  return (folderPath ?? '').trim().split(/[\\/]/).filter(Boolean).pop() ?? '';
}

/**
 * 将 CatalogData 转为标准任务导入草稿。
 * @param catalog    已扫描的本地资料库
 * @param courseName 课程名（可选；缺省时取第一个扫描根目录的文件夹名，再缺省为「本地课程」）
 */
export function buildDraftFromCatalog(catalog: CatalogData, courseName?: string): TaskImportDraft {
  const videos: VideoItem[] = Array.isArray(catalog?.videos) ? catalog.videos : [];
  const units: CourseUnit[] = Array.isArray(catalog?.units) ? catalog.units : [];
  const roots: string[] = Array.isArray(catalog?.roots) ? catalog.roots : [];

  const videoById = new Map<string, VideoItem>();
  for (const video of videos) {
    if (video?.id) videoById.set(video.id, video);
  }

  const used = new Set<string>();
  const items: TaskImportDraftItem[] = [];

  const pushVideo = (video: VideoItem, unit: CourseUnit | undefined): void => {
    if (!video?.id || used.has(video.id) || video.excluded) return;
    used.add(video.id);

    const title = (video.title || video.fileName || '未命名视频').trim();
    const kindLabel = VIDEO_KIND_LABEL[video.kind] ?? '视频';
    const subtitleParts: string[] = [];
    if (unit?.title?.trim()) subtitleParts.push(unit.title.trim());
    subtitleParts.push(kindLabel);

    const durationSec = Number.isFinite(video.durationSec) && video.durationSec > 0 ? video.durationSec : 0;
    const estimatedMin =
      durationSec > 0 ? Math.max(1, Math.round(durationSec / 60)) : FALLBACK_VIDEO_MINUTES;

    items.push({
      title,
      subtitle: subtitleParts.join(' · '),
      estimatedMin,
      type: VIDEO_KIND_TO_TASK_TYPE[video.kind] ?? 'lecture',
      videoIds: [video.id],
      unitId: unit?.id,
      bookId: unit?.textbookId,
    });
  };

  // 1) 先按课程单元的展示顺序（精讲 → 练习 → 刷题）输出挂载在单元里的视频
  for (const unit of units) {
    const orderedIds = [
      ...(Array.isArray(unit.lectureVideoIds) ? unit.lectureVideoIds : []),
      ...(Array.isArray(unit.exerciseVideoIds) ? unit.exerciseVideoIds : []),
      ...(Array.isArray(unit.drillVideoIds) ? unit.drillVideoIds : []),
    ];
    for (const id of orderedIds) {
      const video = videoById.get(id);
      if (video) pushVideo(video, unit);
    }
  }

  // 2) 兜底：未出现在任何单元列表中的视频，尝试按「单元号 + 阶段 + 分类」匹配所属单元后收入
  for (const video of videos) {
    if (used.has(video.id)) continue;
    const matchedUnit =
      video.unitNum !== null && video.unitNum !== undefined
        ? units.find(
            (unit) =>
              unit.unitNum === video.unitNum &&
              unit.stage === video.stage &&
              unit.category === video.category,
          )
        : undefined;
    pushVideo(video, matchedUnit);
  }

  const root = roots[0] ?? '';
  const courseTitle = (courseName ?? '').trim() || folderBaseName(root) || '本地课程';

  return {
    sourceId: 'local-course',
    sourceLabel: '本地课程',
    courseTitle,
    ownerOrOrigin: root || undefined,
    items,
    totalMinutes: items.reduce((sum, item) => sum + item.estimatedMin, 0),
  };
}

/**
 * 本地课程导入器描述。与 B 站 / 文本不同，本地课程需要先通过系统文件夹选择框
 * 扫描为 CatalogData，再由 buildDraftFromCatalog 生成草稿，因此不提供纯文本 resolve。
 */
export const localCourseTaskImporter: TaskImporterDescriptor = {
  id: 'local-course',
  name: '本地课程',
  badge: '视频文件夹',
  description: '扫描本地视频课程文件夹，按课程单元自动生成可排期的学习任务，并关联对应 PDF 讲义',
  inputKind: 'folder',
  placeholder: '选择一个本地课程文件夹',
};
