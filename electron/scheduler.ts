/**
 * ============================================================================
 * [PART P07 · Universal Auto-Scheduler & AI Plan Importer]  electron/scheduler.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 根据扫描出的课程单元（CatalogData）与学习参数自动生成每日学习任务；
 *   2. 支持低电量 60m 保底模式、每周缓冲复盘日、打卡进度保留；
 *   3. 提供 parseAndNormalizeAiSchedule()，校验并导入 AI 生成的 JSON 学习计划；
 *   4. 提供 createSampleSchedule()，支持零文件开箱体验示例日程。
 * 改造指南：
 *   - 想改每日任务拆分节奏（例如番茄钟/艾宾浩斯间隔），改 generateSchedule() 即可。
 * ============================================================================
 */

import type {
  CatalogData,
  DayPlan,
  ScheduleData,
  ScheduleSummary,
  StageId,
  StudioConfig,
  TaskBlock,
  TaskBlockType,
  VideoItem,
} from '../src/types/studio';

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const VALID_STAGES = new Set<StageId>(['warmup', 'foundation', 'intensive', 'practice', 'review']);
const VALID_BLOCK_TYPES = new Set<TaskBlockType>(['lecture', 'exercise', 'drill', 'review']);

function parseIsoDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return new Date();
  return new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
}

function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function diffDays(fromIso: string, toIso: string): number {
  return Math.round(
    (parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime()) / 86400000,
  );
}

function getWatchMinutes(video: VideoItem, playbackSpeed: number): number {
  const speed = playbackSpeed > 0 ? playbackSpeed : 1.25;
  const rawSec = video.durationSec > 0 ? video.durationSec : 1800;
  return Math.max(8, Math.round(rawSec / 60 / speed));
}

export function computeScheduleSummary(days: DayPlan[], targetDate: string): ScheduleSummary {
  let completedBlocks = 0;
  let totalBlocks = 0;
  for (const day of days) {
    for (const block of day.blocks) {
      totalBlocks += 1;
      if (block.done) completedBlocks += 1;
    }
  }
  const estimatedFinishDate = days.length > 0 ? days[days.length - 1].date : targetDate;
  return {
    totalDays: days.length,
    estimatedFinishDate,
    daysBeforeTarget: diffDays(estimatedFinishDate, targetDate),
    completedBlocks,
    totalBlocks,
  };
}

export function createEmptySchedule(config: StudioConfig): ScheduleData {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'auto',
    summary: computeScheduleSummary([], config.targetDate),
    days: [],
  };
}

/**
 * 零文件开箱体验：生成一份干净的 7 天通用多学科示例日程
 */
export function createSampleSchedule(config: StudioConfig): ScheduleData {
  const start = parseIsoDate(config.startDate);
  const templates: Array<{
    phase: StageId;
    title: string;
    isBuffer?: boolean;
    blocks: Array<{ type: TaskBlockType; title: string; subtitle: string; estimatedMin: number }>;
  }> = [
    {
      phase: 'warmup',
      title: '导学与目标拆解',
      blocks: [
        { type: 'lecture', title: '梳理全阶段知识框架与目录', subtitle: '导入本地课程文件夹或让右侧 AI 生成你的专属排期', estimatedMin: 45 },
        { type: 'exercise', title: '诊断基础薄弱点并建立标签', subtitle: '把最容易卡壳的 3 个专题记入清单', estimatedMin: 40 },
        { type: 'drill', title: '小规模热身练习', subtitle: '先完成 1 组轻量练习进入状态', estimatedMin: 35 },
      ],
    },
    {
      phase: 'foundation',
      title: '模块一 · 核心概念精读',
      blocks: [
        { type: 'lecture', title: '视频主课学习 · 第 1 单元', subtitle: '打开「放映室」开启氛围光并记录关键时间戳', estimatedMin: 65 },
        { type: 'exercise', title: '精读讲义例题与课后练习', subtitle: '打开「讲义与习题」双栏对照，遇难题一键截题问 AI', estimatedMin: 55 },
        { type: 'drill', title: '专项巩固与错题归档', subtitle: '把错题收入「错题本」自动排入艾宾浩斯复盘', estimatedMin: 45 },
      ],
    },
    {
      phase: 'foundation',
      title: '模块二 · 方法论与实战演练',
      blocks: [
        { type: 'lecture', title: '视频主课学习 · 第 2 单元', subtitle: '以 1.25x 倍速推进并随手记下核心结论', estimatedMin: 60 },
        { type: 'exercise', title: '独立推导与变式练习', subtitle: '先不看解析独立完成，再对照核查思路', estimatedMin: 50 },
        { type: 'drill', title: '综合小测与薄弱点复查', subtitle: '限时 40 分钟完成自测', estimatedMin: 40 },
      ],
    },
    {
      phase: 'intensive',
      title: '专题深化 · 重难点攻坚',
      blocks: [
        { type: 'lecture', title: '重难点专题突破课', subtitle: '聚焦高频易错题型与模型总结', estimatedMin: 70 },
        { type: 'exercise', title: '核心题型精练与笔记整理', subtitle: '提炼解题模板写入个人总结', estimatedMin: 55 },
        { type: 'drill', title: '跨章节综合训练', subtitle: '强化多知识点串联能力', estimatedMin: 45 },
      ],
    },
    {
      phase: 'intensive',
      title: '高频题型 · 速度与准确度训练',
      blocks: [
        { type: 'lecture', title: '思路拆解与技巧复盘', subtitle: '复看标记的难点片段', estimatedMin: 50 },
        { type: 'exercise', title: '限时分组练习', subtitle: '记录每组耗时与失分原因', estimatedMin: 60 },
        { type: 'drill', title: '错题二次重做', subtitle: '清空本周新增错题', estimatedMin: 45 },
      ],
    },
    {
      phase: 'practice',
      title: '阶段实战演练',
      blocks: [
        { type: 'exercise', title: '完整套题 / 项目实战演练', subtitle: '严格计时模拟真实场景', estimatedMin: 90 },
        { type: 'review', title: '逐题批改与复盘归档', subtitle: '把卡壳点发给右侧 AI 助手一起拆解', estimatedMin: 50 },
      ],
    },
    {
      phase: 'review',
      title: '每周缓冲与自由复盘日',
      isBuffer: true,
      blocks: [
        { type: 'review', title: '清空本周错题本 & 复盘学习节奏', subtitle: '回顾本周完成度，必要时让 AI 微调下周排期', estimatedMin: 60 },
      ],
    },
  ];

  const days: DayPlan[] = templates.map((tpl, idx) => {
    const dt = addDays(start, idx);
    const date = formatIsoDate(dt);
    const blocks: TaskBlock[] = tpl.blocks.map((b, bIdx) => ({
      id: `sample_${date}_${bIdx + 1}`,
      type: b.type,
      title: b.title,
      subtitle: b.subtitle,
      estimatedMin: b.estimatedMin,
      done: false,
    }));
    return {
      date,
      weekday: WEEKDAY_NAMES[dt.getUTCDay()],
      phase: tpl.phase,
      title: tpl.title,
      isBufferDay: Boolean(tpl.isBuffer),
      isLowEnergy: false,
      totalEstMin: blocks.reduce((acc, b) => acc + b.estimatedMin, 0),
      blocks,
      editedBy: 'auto',
    };
  });

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'auto',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

/**
 * 根据扫描后的本地课程库自动排期
 */
export function generateSchedule(
  catalog: CatalogData,
  config: StudioConfig,
  existing?: ScheduleData | null,
  updatedBy: 'auto' | 'user' | 'ai' = 'auto',
): ScheduleData {
  if (!catalog.units.length && !catalog.videos.length) {
    // 若还没有本地资料，保留现有用户/AI 手工计划；否则返回空日程等待引导
    if (existing && existing.days.length > 0) {
      return {
        ...existing,
        summary: computeScheduleSummary(existing.days, config.targetDate),
      };
    }
    return createEmptySchedule(config);
  }

  const videoMap = new Map<string, VideoItem>();
  for (const v of catalog.videos) videoMap.set(v.id, v);

  const preservedDone = new Map<string, { done: boolean; actualMin?: number; note?: string }>();
  if (existing?.days) {
    for (const d of existing.days) {
      for (const b of d.blocks) {
        if (b.done || b.actualMin !== undefined || b.note) {
          preservedDone.set(b.id, { done: b.done, actualMin: b.actualMin, note: b.note });
        }
      }
    }
  }

  const daily = Math.max(45, Math.round(config.dailyMinutes || 180));
  const rSum = Math.max(1, config.ratios.lecture + config.ratios.exercise + config.ratios.drill);
  const lectureBudget = Math.max(25, Math.round((daily * config.ratios.lecture) / rSum));
  const exerciseBudget = Math.max(15, Math.round((daily * config.ratios.exercise) / rSum));
  const drillBudget = Math.max(15, daily - lectureBudget - exerciseBudget);

  // Flatten all active lecture videos across units
  const queue: Array<{
    unit: CatalogData['units'][number];
    video: VideoItem;
    watchMin: number;
  }> = [];

  for (const unit of catalog.units) {
    const ids =
      unit.lectureVideoIds.length > 0
        ? unit.lectureVideoIds
        : [...unit.exerciseVideoIds, ...unit.drillVideoIds];
    for (const vidId of ids) {
      const vid = videoMap.get(vidId);
      if (!vid || vid.excluded) continue;
      queue.push({
        unit,
        video: vid,
        watchMin: getWatchMinutes(vid, config.playbackSpeed),
      });
    }
  }

  const days: DayPlan[] = [];
  let cursorDate = parseIsoDate(config.startDate);
  let qIdx = 0;

  while (qIdx < queue.length && days.length < 730) {
    const weekdayIdx = cursorDate.getUTCDay();
    const dateIso = formatIsoDate(cursorDate);
    const weekday = WEEKDAY_NAMES[weekdayIdx];

    if (weekdayIdx === config.bufferWeekday && days.length > 0) {
      const reviewBlockId = `blk_${dateIso}_review`;
      const prev = preservedDone.get(reviewBlockId);
      const reviewBlock: TaskBlock = {
        id: reviewBlockId,
        type: 'review',
        title: '每周缓冲复盘与错题清空',
        subtitle: '回看本周标记难点、清空待复盘错题并微调下周节奏',
        estimatedMin: Math.min(90, Math.max(45, Math.round(daily * 0.45))),
        bookId: catalog.books[0]?.id,
        done: prev?.done ?? false,
        actualMin: prev?.actualMin,
        note: prev?.note,
      };
      days.push({
        date: dateIso,
        weekday,
        phase: days[days.length - 1]?.phase ?? 'foundation',
        title: '缓冲复盘日',
        isBufferDay: true,
        isLowEnergy: false,
        totalEstMin: reviewBlock.estimatedMin,
        blocks: [reviewBlock],
        editedBy: updatedBy,
      });
      cursorDate = addDays(cursorDate, 1);
      continue;
    }

    // Pack videos up to lectureBudget
    const picked: typeof queue = [];
    let accMin = 0;
    while (qIdx < queue.length) {
      const item = queue[qIdx];
      if (picked.length > 0 && accMin + item.watchMin > lectureBudget * 1.2) {
        break;
      }
      picked.push(item);
      accMin += item.watchMin;
      qIdx += 1;
      if (accMin >= lectureBudget * 0.85) break;
    }

    const primaryUnit = picked[0].unit;
    const blocks: TaskBlock[] = [];

    const lecId = `blk_${dateIso}_lecture`;
    const prevLec = preservedDone.get(lecId);
    blocks.push({
      id: lecId,
      type: 'lecture',
      title: `课程学习 · ${primaryUnit.title}`,
      subtitle: `${primaryUnit.category} · ${picked.length} 节视频`,
      estimatedMin: Math.max(15, accMin),
      unitId: primaryUnit.id,
      videoIds: picked.map((p) => p.video.id),
      bookId: primaryUnit.textbookId,
      done: prevLec?.done ?? false,
      actualMin: prevLec?.actualMin,
      note: prevLec?.note,
    });

    if (config.ratios.exercise > 0) {
      const exId = `blk_${dateIso}_exercise`;
      const prevEx = preservedDone.get(exId);
      blocks.push({
        id: exId,
        type: 'exercise',
        title: `配套练习 · ${primaryUnit.title}`,
        subtitle: primaryUnit.workbookId ? '结合配套习题册完成本单元练习' : '整理本节笔记并完成课后自测',
        estimatedMin: exerciseBudget,
        unitId: primaryUnit.id,
        videoIds: primaryUnit.exerciseVideoIds.length > 0 ? primaryUnit.exerciseVideoIds : undefined,
        bookId: primaryUnit.workbookId ?? primaryUnit.textbookId,
        secondaryBookId: primaryUnit.answerBookId,
        done: prevEx?.done ?? false,
        actualMin: prevEx?.actualMin,
        note: prevEx?.note,
      });
    }

    if (config.ratios.drill > 0) {
      const drId = `blk_${dateIso}_drill`;
      const prevDr = preservedDone.get(drId);
      blocks.push({
        id: drId,
        type: 'drill',
        title: `强化巩固 · ${primaryUnit.category}`,
        subtitle: '专题刷题 / 错题回顾与核心知识点输出',
        estimatedMin: drillBudget,
        unitId: primaryUnit.id,
        videoIds: primaryUnit.drillVideoIds.length > 0 ? primaryUnit.drillVideoIds : undefined,
        bookId: primaryUnit.drillBookId ?? primaryUnit.referenceBookId ?? primaryUnit.textbookId,
        secondaryBookId: primaryUnit.answerBookId,
        done: prevDr?.done ?? false,
        actualMin: prevDr?.actualMin,
        note: prevDr?.note,
      });
    }

    days.push({
      date: dateIso,
      weekday,
      phase: primaryUnit.stage,
      title: `${primaryUnit.category} · ${primaryUnit.title}`,
      isBufferDay: false,
      isLowEnergy: false,
      totalEstMin: blocks.reduce((s, b) => s + b.estimatedMin, 0),
      blocks,
      editedBy: updatedBy,
    });

    cursorDate = addDays(cursorDate, 1);
  }

  return {
    version: (existing?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    updatedBy,
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

/**
 * 校验并标准化由任意 AI 生成的 study-plan-json 计划
 */
export function parseAndNormalizeAiSchedule(
  rawJson: string,
  config: StudioConfig,
  existing?: ScheduleData | null,
): ScheduleData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`JSON 格式无法解析：${err instanceof Error ? err.message : String(err)}`);
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { days?: unknown }).days)) {
    throw new Error('缺少有效的 days 数组（参见 docs/SCHEDULE_SCHEMA.md）');
  }

  const rawDays = (parsed as { days: unknown[] }).days;
  if (rawDays.length === 0) {
    throw new Error('days 数组为空，至少需要 1 天计划');
  }

  const startBase = parseIsoDate(config.startDate);
  const days: DayPlan[] = rawDays.map((item, idx) => {
    const d = (item && typeof item === 'object' ? item : {}) as Partial<DayPlan>;
    const fallbackDate = formatIsoDate(addDays(startBase, idx));
    const date =
      typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : fallbackDate;
    const dt = parseIsoDate(date);
    const phase: StageId =
      d.phase && VALID_STAGES.has(d.phase) ? d.phase : 'foundation';

    const rawBlocks = Array.isArray(d.blocks) ? d.blocks : [];
    const blocks: TaskBlock[] = rawBlocks.map((bItem, bIdx) => {
      const b = (bItem && typeof bItem === 'object' ? bItem : {}) as Partial<TaskBlock>;
      const type: TaskBlockType =
        b.type && VALID_BLOCK_TYPES.has(b.type) ? b.type : 'lecture';
      const estimatedMin =
        typeof b.estimatedMin === 'number' && Number.isFinite(b.estimatedMin) && b.estimatedMin > 0
          ? Math.round(b.estimatedMin)
          : 45;
      return {
        id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `ai_${date}_${bIdx + 1}`,
        type,
        title: typeof b.title === 'string' && b.title.trim() ? b.title.trim() : `学习任务 ${bIdx + 1}`,
        subtitle: typeof b.subtitle === 'string' ? b.subtitle.trim() : '',
        estimatedMin,
        unitId: typeof b.unitId === 'string' ? b.unitId : undefined,
        videoIds: Array.isArray(b.videoIds) ? b.videoIds.filter((x): x is string => typeof x === 'string') : undefined,
        bookId: typeof b.bookId === 'string' ? b.bookId : undefined,
        secondaryBookId: typeof b.secondaryBookId === 'string' ? b.secondaryBookId : undefined,
        done: Boolean(b.done),
        actualMin: typeof b.actualMin === 'number' ? b.actualMin : undefined,
        note: typeof b.note === 'string' ? b.note : undefined,
      };
    });

    if (blocks.length === 0) {
      blocks.push({
        id: `ai_${date}_1`,
        type: 'review',
        title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : '自主复盘任务',
        subtitle: 'AI 生成日程',
        estimatedMin: 45,
        done: false,
      });
    }

    return {
      date,
      weekday:
        typeof d.weekday === 'string' && d.weekday.trim()
          ? d.weekday.trim()
          : WEEKDAY_NAMES[dt.getUTCDay()],
      phase,
      title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : `第 ${idx + 1} 天学习`,
      isBufferDay: Boolean(d.isBufferDay),
      isLowEnergy: Boolean(d.isLowEnergy),
      totalEstMin: blocks.reduce((acc, b) => acc + b.estimatedMin, 0),
      blocks,
      editedBy: 'ai',
    };
  });

  days.sort((a, b) => a.date.localeCompare(b.date));

  return {
    version: (existing?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'ai',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

export function toggleBlockDone(
  schedule: ScheduleData,
  targetDate: string,
  date: string,
  blockId: string,
  done: boolean,
  actualMin?: number,
): ScheduleData {
  const days = schedule.days.map((day) => {
    if (day.date !== date) return day;
    return {
      ...day,
      editedBy: 'user' as const,
      blocks: day.blocks.map((block) =>
        block.id === blockId
          ? { ...block, done, actualMin: actualMin ?? block.actualMin }
          : block,
      ),
    };
  });

  return {
    ...schedule,
    updatedAt: new Date().toISOString(),
    updatedBy: 'user',
    summary: computeScheduleSummary(days, targetDate),
    days,
  };
}

export function toggleLowEnergyDay(
  schedule: ScheduleData,
  config: StudioConfig,
  date: string,
  enable: boolean,
): ScheduleData {
  const days = schedule.days.map((day) => {
    if (day.date !== date) return day;
    if (!enable) {
      return {
        ...day,
        isLowEnergy: false,
        editedBy: 'user' as const,
      };
    }

    const cap = Math.max(30, config.lowEnergyMinutes || 60);
    const trimmedBlocks = day.blocks.map((b, idx) =>
      idx === 0 ? { ...b, estimatedMin: Math.min(b.estimatedMin, cap) } : b,
    );
    return {
      ...day,
      isLowEnergy: true,
      editedBy: 'user' as const,
      blocks: trimmedBlocks,
      totalEstMin: trimmedBlocks.reduce((acc, b) => acc + b.estimatedMin, 0),
    };
  });

  return {
    ...schedule,
    updatedAt: new Date().toISOString(),
    updatedBy: 'user',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}
