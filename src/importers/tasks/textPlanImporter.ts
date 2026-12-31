/**
 * ============================================================================
 * [PART IMP-3 · Text / Markdown / JSON Task Importer]  src/importers/tasks/textPlanImporter.ts
 * ----------------------------------------------------------------------------
 * 职责：让任意文本都能一键变成排期草稿，支持两类输入：
 *   1. 完整学习计划 JSON（ScheduleData / AI 生成的 { days: [...] }），
 *      包括 Markdown 中的 ```study-plan-json / ```json 代码块 → 草稿带 rawSchedule；
 *   2. 普通 Markdown 大纲 / 逐行清单（- 第1讲 极限与连续 45分钟、1. 听力精听 30min）
 *      → 自动解析每行标题与可选时长（默认 35 分钟）为标准 TaskImportDraftItem。
 * ============================================================================
 */

import type {
  TaskImportDraft,
  TaskImportDraftItem,
  TaskImporterDescriptor,
} from '../../types/plugin';
import { extractStudyPlanJson } from '../../lib/aiProviders';

/** 清单行未标注时长时的默认预计分钟数 */
export const DEFAULT_TASK_MINUTES = 35;

/** 合法任务类型（与 TaskImportDraftItem['type'] 保持一致） */
const VALID_ITEM_TYPES = new Set<TaskImportDraftItem['type']>([
  'lecture',
  'exercise',
  'drill',
  'review',
]);

/** 全角数字 → 半角数字（兼容「４５分钟」这类中文输入法文本） */
function toHalfWidthDigits(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/**
 * 时长记号：
 * - 小时：1小时 / 1 个小时 / 1.5h / 2hr / 1 hour ...
 * - 分钟：45分钟 / 45分 / 30min / 30 mins / 30 minute / 30m ...
 * 单字母 h / m 要求紧跟数字（30m、1.5h），避免把英文标题里的普通单词误判为时长。
 */
const HOUR_TOKEN = /(\d+(?:\.\d+)?)\s*(?:个?\s*小时|hours?|hrs?|hr|h)(?![a-z])/gi;
const MINUTE_TOKEN = /(\d+(?:\.\d+)?)\s*(?:分钟|分|minutes?|mins?|min)(?![a-z])|(\d+(?:\.\d+)?)m(?![a-z])/gi;

/**
 * 从一行文本中剥离时长记号，返回清洗后的标题与合计分钟数（没有时长时 minutes 为 null）。
 */
export function extractDurationFromTaskLine(line: string): { title: string; minutes: number | null } {
  let minutes = 0;
  let found = false;
  let cleaned = toHalfWidthDigits(line ?? '');

  cleaned = cleaned.replace(HOUR_TOKEN, (match, num: string) => {
    const value = Number.parseFloat(num);
    if (Number.isFinite(value) && value > 0) {
      minutes += value * 60;
      found = true;
      return ' ';
    }
    return match;
  });

  cleaned = cleaned.replace(MINUTE_TOKEN, (match, firstNum: string | undefined, secondNum: string | undefined) => {
    const value = Number.parseFloat(firstNum ?? secondNum ?? '0');
    if (Number.isFinite(value) && value > 0) {
      minutes += value;
      found = true;
      return ' ';
    }
    return match;
  });

  let title = cleaned
    // 去掉因时长被剥离而变空的括号，如「（45分钟）」「[30min]」
    .replace(/[（(【\[]\s*[)）】\]]/g, ' ')
    .replace(/\s+/g, ' ')
    // 去掉首尾残留的分隔符
    .replace(/^[\s\-–—~～·•|:：,，、]+/, '')
    .replace(/[\s\-–—~～·•|:：,，、]+$/, '')
    .trim()
    // 去掉「约 45 分钟」「用时 1 小时」剥离后残留的提示词
    .replace(/^(?:约|大约|预计|用时|时长|需时)\s*/, '')
    .replace(/\s*(?:约|用时|时长|需时)$/, '')
    .trim();

  if (!title) {
    return { title: '', minutes: found ? minutes : null };
  }
  return { title, minutes: found ? minutes : null };
}

/**
 * 解析普通 Markdown / 逐行清单文本为任务草稿项。
 * - 跳过空行、Markdown 标题（作为后续任务的分组备注）、代码块、分隔线、纯符号行；
 * - 支持无序列表（- * + •）、有序列表（1. / 1、/ 1) / (1)）、任务复选框（- [ ] / - [x]）；
 * - 每行标题后的时长记号会被剥离并换算为分钟，未写时长默认 35 分钟。
 */
export function parseTaskListText(input: string): TaskImportDraftItem[] {
  const items: TaskImportDraftItem[] = [];
  if (!input || !input.trim()) return items;

  const lines = toHalfWidthDigits(input).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let inCodeFence = false;
  let currentSection: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // 围栏代码块整块跳过（JSON 计划由 buildDraftFromTextPlan 先行处理）
    if (/^```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    // Markdown 标题作为分组备注，不单独成为任务
    const headingMatch = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const section = headingMatch[1].replace(/[*_`]/g, '').trim();
      currentSection = section || undefined;
      continue;
    }

    // 分隔线 / HTML 注释整行跳过
    if (/^(?:[-*_]\s*){3,}$/.test(line)) continue;
    if (/^<!--.*-->$/.test(line)) continue;

    let content = line;
    content = content.replace(/^>+\s*/, ''); // 引用块
    content = content.replace(/^(?:[-*+•·▪◦‣–—])\s+/, ''); // 无序列表标记
    content = content.replace(/^\[[ xX✓]\]\s*/, ''); // 任务复选框
    content = content.replace(/^(?:\d+[.、)）]\s*|[(（]\d+[)）]\s*)/, ''); // 有序列表标记
    content = content.replace(/^\[[ xX✓]\]\s*/, ''); // 「1. [ ] 任务」形式的复选框
    content = content.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1'); // 加粗
    content = content.replace(/`([^`]+)`/g, '$1').trim();
    if (!content) continue;

    // 纯符号行、或明显是引出行（以冒号结尾）不作为任务
    if (!/[\p{L}\p{N}]/u.test(content)) continue;
    if (/[:：]$/.test(content)) continue;

    const { title, minutes } = extractDurationFromTaskLine(content);
    if (!title) continue;

    items.push({
      title,
      subtitle: currentSection,
      estimatedMin: minutes !== null ? Math.max(1, Math.round(minutes)) : DEFAULT_TASK_MINUTES,
      type: 'lecture',
    });
  }

  return items;
}

interface ScheduleLike {
  root: Record<string, unknown>;
  days: Record<string, unknown>[];
}

/**
 * 校验解析后的 JSON 是否是合法的学习计划（完整 ScheduleData 或 AI 的 { days } 计划）。
 * 校验口径与主进程 buildScheduleFromTaskDraft / isRawScheduleLike 保持一致：
 * 顶层为非数组对象，days 为非空数组，每天为对象且必须带 blocks 数组；至少存在一个任务块对象。
 */
function readScheduleLike(value: unknown): ScheduleLike | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  if (!Array.isArray(root.days) || root.days.length === 0) return null;

  const days: Record<string, unknown>[] = [];
  let hasUsableBlock = false;
  for (const rawDay of root.days) {
    if (!rawDay || typeof rawDay !== 'object' || Array.isArray(rawDay)) return null;
    const day = rawDay as Record<string, unknown>;
    if (!Array.isArray(day.blocks)) return null;
    if (day.blocks.some((b) => b && typeof b === 'object' && !Array.isArray(b))) {
      hasUsableBlock = true;
    }
    days.push(day);
  }
  if (!hasUsableBlock) return null;
  return { root, days };
}

/** 把 { days: [...] } 学习计划拍平为标准草稿项，并原样保留 rawSchedule 供主进程落盘 */
function buildDraftFromScheduleLike(schedule: ScheduleLike): TaskImportDraft {
  const items: TaskImportDraftItem[] = [];
  let firstDayTitle = '';

  for (const day of schedule.days) {
    const dayTitle = typeof day.title === 'string' ? day.title.trim() : '';
    if (dayTitle && !firstDayTitle) firstDayTitle = dayTitle;
    const blocks = Array.isArray(day.blocks) ? day.blocks : [];
    for (const rawBlock of blocks) {
      if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) continue;
      const block = rawBlock as Record<string, unknown>;
      const title = typeof block.title === 'string' ? block.title.trim() : '';
      if (!title) continue;

      const rawType = typeof block.type === 'string' ? block.type : '';
      const type = VALID_ITEM_TYPES.has(rawType as TaskImportDraftItem['type'])
        ? (rawType as TaskImportDraftItem['type'])
        : 'lecture';
      const estimatedMin =
        typeof block.estimatedMin === 'number' && Number.isFinite(block.estimatedMin) && block.estimatedMin > 0
          ? Math.round(block.estimatedMin)
          : 45;

      const item: TaskImportDraftItem = {
        title,
        subtitle: typeof block.subtitle === 'string' && block.subtitle.trim() ? block.subtitle.trim() : undefined,
        estimatedMin,
        type,
      };
      if (typeof block.webUrl === 'string' && block.webUrl.trim()) item.webUrl = block.webUrl.trim();
      if (typeof block.biliBvid === 'string' && block.biliBvid.trim()) item.biliBvid = block.biliBvid.trim();
      if (typeof block.biliPart === 'number' && Number.isFinite(block.biliPart)) item.biliPart = block.biliPart;
      if (Array.isArray(block.videoIds)) {
        const videoIds = block.videoIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
        if (videoIds.length > 0) item.videoIds = videoIds;
      }
      if (typeof block.unitId === 'string' && block.unitId) item.unitId = block.unitId;
      if (typeof block.bookId === 'string' && block.bookId) item.bookId = block.bookId;
      items.push(item);
    }
  }

  const rootTitle = typeof schedule.root.title === 'string' ? schedule.root.title.trim() : '';
  const courseTitle = rootTitle || firstDayTitle || '自定义学习计划';

  return {
    sourceId: 'text-plan',
    sourceLabel: '文本 / 清单 / JSON',
    courseTitle,
    ownerOrOrigin: '学习计划 JSON',
    items,
    totalMinutes: items.reduce((sum, item) => sum + item.estimatedMin, 0),
    rawSchedule: schedule.root,
  };
}

/**
 * 当用户只勾选完整计划 JSON 中的部分任务时，从 rawSchedule 中剔除未勾选的任务块
 * 以及因此没有剩余任务的天，保证「勾选」对 JSON 计划同样生效。
 * 任务块与草稿 items 的对应顺序与 buildDraftFromScheduleLike 完全一致
 * （按天、按块遍历，仅标题非空的对象块会成为草稿项）；全部选中且无异常块时原样返回。
 */
export function filterRawScheduleBySelectedItems(rawSchedule: unknown, selectedIndices: number[]): unknown {
  if (!rawSchedule || typeof rawSchedule !== 'object' || Array.isArray(rawSchedule)) return rawSchedule;
  const candidate = rawSchedule as Record<string, unknown>;
  if (!Array.isArray(candidate.days)) return rawSchedule;

  const picked = new Set(Array.isArray(selectedIndices) ? selectedIndices : []);
  const nextDays: Record<string, unknown>[] = [];
  let itemIndex = 0;
  let omittedAny = false;

  for (const rawDay of candidate.days) {
    if (!rawDay || typeof rawDay !== 'object' || Array.isArray(rawDay)) {
      omittedAny = true;
      continue;
    }
    const day = rawDay as Record<string, unknown>;
    if (!Array.isArray(day.blocks)) {
      omittedAny = true;
      continue;
    }
    const nextBlocks: unknown[] = [];
    let keptInDay = 0;
    for (const rawBlock of day.blocks) {
      const block =
        rawBlock && typeof rawBlock === 'object' && !Array.isArray(rawBlock)
          ? (rawBlock as Record<string, unknown>)
          : null;
      const title = block && typeof block.title === 'string' ? block.title.trim() : '';
      if (!block || !title) {
        // 这类块不会成为草稿项，重排时一并剔除，避免落盘时被补成默认任务
        omittedAny = true;
        continue;
      }
      const currentIndex = itemIndex;
      itemIndex += 1;
      if (picked.has(currentIndex)) {
        nextBlocks.push(rawBlock);
        keptInDay += 1;
      } else {
        omittedAny = true;
      }
    }
    if (keptInDay > 0) nextDays.push({ ...day, blocks: nextBlocks });
  }

  if (!omittedAny) return rawSchedule;
  return { ...candidate, days: nextDays };
}

/**
 * 解析任意文本为统一任务草稿：
 * - 含合法 ScheduleData JSON / { days } 计划（含 ```study-plan-json 块）→ 带 rawSchedule 的草稿；
 * - 普通 Markdown / 逐行清单 → 逐行解析标题与时长（默认 35 分钟）。
 * 无法解析时抛出带中文提示的错误，由导入弹窗展示。
 */
export function buildDraftFromTextPlan(input: string): TaskImportDraft {
  const text = (input ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new Error('请先粘贴学习清单或学习计划 JSON');
  }

  // 1) 优先识别 ```study-plan-json / ```json 计划代码块
  const extractedJson = extractStudyPlanJson(text);
  if (extractedJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(extractedJson);
    } catch {
      parsed = null;
    }
    const scheduleLike = readScheduleLike(parsed);
    if (scheduleLike) {
      const draft = buildDraftFromScheduleLike(scheduleLike);
      if (draft.items.length > 0) return draft;
    }
    throw new Error('检测到计划 JSON 代码块，但里面缺少有效的 blocks 任务（每天需包含 blocks 数组与标题）');
  }
  if (/```study-plan-json/i.test(text)) {
    throw new Error('study-plan-json 代码块无法解析：请检查 JSON 格式，并确保包含非空的 days 数组');
  }

  // 2) 整段就是一份裸 JSON 计划
  if (text.startsWith('{') || text.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error(`检测到 JSON 输入，但格式无法解析：${err instanceof Error ? err.message : String(err)}`);
    }
    const scheduleLike = readScheduleLike(parsed);
    if (!scheduleLike) {
      throw new Error('JSON 中未找到有效的学习计划：需要顶层包含非空 days 数组，且每天包含 blocks 任务列表');
    }
    const draft = buildDraftFromScheduleLike(scheduleLike);
    if (draft.items.length === 0) {
      throw new Error('计划 JSON 中没有任何可排期的任务块（blocks 为空或缺少标题）');
    }
    return draft;
  }

  // 3) 普通 Markdown / 逐行清单
  const items = parseTaskListText(text);
  if (items.length === 0) {
    throw new Error('没有识别到可导入的任务。请每行写一个任务，例如「- 第1讲 极限与连续 45分钟」，或粘贴学习计划 JSON');
  }
  const headingMatch = text.match(/^#{1,6}\s+(.+?)\s*#*$/m);
  const courseTitle = headingMatch ? headingMatch[1].replace(/[*_`]/g, '').trim() || '自定义学习清单' : '自定义学习清单';

  return {
    sourceId: 'text-plan',
    sourceLabel: '文本 / 清单 / JSON',
    courseTitle,
    ownerOrOrigin: '文本清单',
    items,
    totalMinutes: items.reduce((sum, item) => sum + item.estimatedMin, 0),
  };
}

export const textPlanTaskImporter: TaskImporterDescriptor = {
  id: 'text-plan',
  name: '文本 / 清单 / JSON',
  description: '粘贴 Markdown 大纲、逐行任务清单或 AI 生成的 study-plan-json / 计划 JSON，自动解析标题、时长与每日排期',
  badge: 'Markdown / AI',
  inputKind: 'text',
  placeholder: '每行一个任务（如「- 第1讲 极限与连续 45分钟」），或粘贴学习计划 JSON',
  // 作为兜底导入器：任意非空文本都可以尝试按清单解析（注册顺序需排在 B 站等专用导入器之后）
  canHandle: (input: string) => Boolean(input && input.trim()),
  resolve: async (input: string) => buildDraftFromTextPlan(input),
};
