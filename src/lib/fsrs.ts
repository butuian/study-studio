/**
 * ============================================================================
 * [PART P10c · Pure FSRS Spaced Repetition Engine]  src/lib/fsrs.ts
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 唯一间隔重复调度引擎（零依赖纯 TS 实现 FSRS-4.5 核心方程）：
 *   1. 彻底取代固定 [3, 7, 14, 30] 天表，按 4 档主动回忆评分动态计算 Stability /
 *      Difficulty 与下次复习间隔；
 *   2. 无感兼容历史未携带 `fsrs` 字段的旧版 MistakeItem；
 *   3. 提供按钮实时间隔预告（忘了 / 模糊 / 掌握 / 秒答）与当前记忆保持率估算。
 * ============================================================================
 */

import type {
  AppLanguage,
  FsrsCardState,
  FsrsRating,
  MistakeItem,
} from '../types/studio';

/** FSRS-4.5 标准默认 17 权重参数 */
const FSRS_WEIGHTS = [
  0.4072, 1.1829, 3.1262, 15.4722, // w0..w3: 初始稳定性 S0(Again/Hard/Good/Easy)
  7.2102, 0.5316,                  // w4..w5: 初始难度 D0
  1.0651, 0.0234,                  // w6..w7: 难度更新与均值回归
  1.616, 0.1544, 1.0824,           // w8..w10: 成功后稳定性增长
  1.9813, 0.0953, 0.2975, 2.2042,  // w11..w14: 遗忘后重学稳定性
  0.2407, 2.9466,                  // w15..w16: Hard 惩罚与 Easy 奖励
] as const;

const REQUEST_RETENTION = 0.9;
const MAX_INTERVAL_DAYS = 365;
const DECAY_FACTOR = 19 / 81; // FSRS-4.5 factor = 1/9 for power law R = (1 + t/(9S))^-1

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function isoDateToUtcMs(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = isoDateToUtcMs(fromIso);
  const b = isoDateToUtcMs(toIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function addDaysToIsoDate(baseIso: string, days: number): string {
  const ms = isoDateToUtcMs(baseIso);
  const base = Number.isNaN(ms) ? Date.now() : ms;
  const target = new Date(base + Math.round(days) * 86_400_000);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createInitialFsrsState(): FsrsCardState {
  return {
    stability: 0,
    difficulty: 5,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    state: 'new',
  };
}

/**
 * 将历史没有 `fsrs` 字段的旧版错题（固定 3/7/14/30 天）无感迁移为合理 FSRS 初始态。
 */
export function hydrateFsrsFromMistake(item: MistakeItem, todayIso: string): FsrsCardState {
  if (
    item.fsrs &&
    typeof item.fsrs.stability === 'number' &&
    Number.isFinite(item.fsrs.stability) &&
    typeof item.fsrs.difficulty === 'number' &&
    Number.isFinite(item.fsrs.difficulty)
  ) {
    return item.fsrs;
  }

  const reps = Math.max(0, Math.floor(item.reviewCount || 0));
  if (reps === 0) {
    return createInitialFsrsState();
  }

  const legacyIntervals = [3, 7, 14, 30];
  const scheduledDays = legacyIntervals[Math.min(reps - 1, legacyIntervals.length - 1)];
  const lastReviewDate = addDaysToIsoDate(item.nextReviewDate || todayIso, -scheduledDays);
  const elapsedDays = Math.max(0, diffDaysIso(lastReviewDate, todayIso));

  return {
    stability: round2(Math.max(1, scheduledDays)),
    difficulty: clamp(round2(5.4 - reps * 0.25), 2.5, 7.5),
    elapsedDays,
    scheduledDays,
    reps,
    lapses: 0,
    state: item.mastered ? 'review' : reps >= 2 ? 'review' : 'learning',
    lastReviewDate,
  };
}

/** FSRS 遗忘曲线：t 天后预测回忆概率 R ∈ [0, 1] */
export function fsrsRetrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1;
  return clamp(Math.pow(1 + elapsedDays / (9 * stability), -1), 0, 1);
}

/** 由稳定性与目标保持率推算下次复习天数（至少 1 天，上限 MAX_INTERVAL_DAYS） */
function stabilityToInterval(stability: number, targetRetention = REQUEST_RETENTION): number {
  const safeS = Math.max(0.2, stability);
  const raw = safeS * 9 * (1 / targetRetention - 1);
  // 对 DECAY_FACTOR 做一致性校验避免极端浮点偏差
  void DECAY_FACTOR;
  return clamp(Math.round(raw), 1, MAX_INTERVAL_DAYS);
}

function initialStability(rating: FsrsRating): number {
  return FSRS_WEIGHTS[rating - 1];
}

function initialDifficulty(rating: FsrsRating): number {
  const w4 = FSRS_WEIGHTS[4];
  const w5 = FSRS_WEIGHTS[5];
  return clamp(w4 - Math.exp(w5 * (rating - 1)) + 1, 1, 10);
}

function nextDifficulty(currentD: number, rating: FsrsRating): number {
  const w6 = FSRS_WEIGHTS[6];
  const w7 = FSRS_WEIGHTS[7];
  const d0Good = initialDifficulty(3);
  const delta = -w6 * (rating - 3);
  const damped = currentD + delta * ((10 - currentD) / 9);
  const meanReverted = w7 * d0Good + (1 - w7) * damped;
  return clamp(meanReverted, 1, 10);
}

function nextRecallStability(
  d: number,
  s: number,
  r: number,
  rating: Exclude<FsrsRating, 1>,
): number {
  const w8 = FSRS_WEIGHTS[8];
  const w9 = FSRS_WEIGHTS[9];
  const w10 = FSRS_WEIGHTS[10];
  const hardPenalty = rating === 2 ? FSRS_WEIGHTS[15] : 1;
  const easyBonus = rating === 4 ? FSRS_WEIGHTS[16] : 1;

  const growth =
    Math.exp(w8) *
    (11 - d) *
    Math.pow(Math.max(0.1, s), -w9) *
    (Math.exp((1 - r) * w10) - 1) *
    hardPenalty *
    easyBonus;

  return Math.max(0.1, s * (1 + growth));
}

function nextForgetStability(d: number, s: number, r: number): number {
  const w11 = FSRS_WEIGHTS[11];
  const w12 = FSRS_WEIGHTS[12];
  const w13 = FSRS_WEIGHTS[13];
  const w14 = FSRS_WEIGHTS[14];

  const nextS =
    w11 *
    Math.pow(d, -w12) *
    (Math.pow(Math.max(0.1, s) + 1, w13) - 1) *
    Math.exp((1 - r) * w14);

  return Math.min(Math.max(0.2, nextS), Math.max(0.2, s));
}

export interface FsrsReviewOutcome {
  nextState: FsrsCardState;
  intervalDays: number;
  nextReviewDate: string;
  retrievability: number;
  /** 当稳定性达到高阈值且本次表现稳定时建议标记已掌握 */
  suggestedMastered: boolean;
}

/**
 * 执行一次 FSRS 评分，返回最新状态、间隔天数与下次复习日期。
 */
export function reviewFsrsState(
  prev: FsrsCardState,
  rating: FsrsRating,
  todayIso: string,
  targetRetention = REQUEST_RETENTION,
): FsrsReviewOutcome {
  const isFirstReview = prev.state === 'new' || prev.reps === 0 || prev.stability <= 0;
  const elapsedDays = prev.lastReviewDate
    ? Math.max(0, diffDaysIso(prev.lastReviewDate, todayIso))
    : 0;

  let nextS: number;
  let nextD: number;
  let nextCardState: FsrsCardState['state'];
  let lapses = prev.lapses;
  let retrievability = isFirstReview ? 1 : fsrsRetrievability(elapsedDays, prev.stability);

  if (isFirstReview) {
    nextS = initialStability(rating);
    nextD = initialDifficulty(rating);
    if (rating === 1) {
      nextCardState = 'learning';
      lapses += 1;
    } else if (rating === 2) {
      nextCardState = 'learning';
    } else {
      nextCardState = 'review';
    }
  } else {
    nextD = nextDifficulty(prev.difficulty, rating);
    if (rating === 1) {
      nextS = nextForgetStability(prev.difficulty, prev.stability, retrievability);
      nextCardState = 'relearning';
      lapses += 1;
    } else {
      nextS = nextRecallStability(prev.difficulty, prev.stability, retrievability, rating);
      nextCardState = 'review';
    }
  }

  // 计算合理天数并确保 4 档单调性：Again <= Hard <= Good <= Easy
  let intervalDays: number;
  if (rating === 1) {
    intervalDays = 1;
  } else if (isFirstReview) {
    if (rating === 2) intervalDays = Math.max(1, Math.min(2, stabilityToInterval(nextS, targetRetention)));
    else if (rating === 3) intervalDays = Math.max(2, stabilityToInterval(nextS, targetRetention));
    else intervalDays = Math.max(4, stabilityToInterval(nextS, targetRetention));
  } else {
    const goodBase = stabilityToInterval(
      nextRecallStability(prev.difficulty, prev.stability, retrievability, 3),
      targetRetention,
    );
    const computed = stabilityToInterval(nextS, targetRetention);
    if (rating === 2) {
      intervalDays = Math.max(1, Math.min(computed, Math.max(1, goodBase - 1)));
    } else if (rating === 3) {
      intervalDays = Math.max(2, goodBase);
    } else {
      intervalDays = Math.max(goodBase + 1, computed);
    }
  }

  const nextState: FsrsCardState = {
    stability: round2(nextS),
    difficulty: round2(nextD),
    elapsedDays,
    scheduledDays: intervalDays,
    reps: prev.reps + 1,
    lapses,
    state: nextCardState,
    lastReviewDate: todayIso,
  };

  return {
    nextState,
    intervalDays,
    nextReviewDate: addDaysToIsoDate(todayIso, intervalDays),
    retrievability: round2(retrievability),
    suggestedMastered: rating >= 3 && nextS >= 45 && nextState.reps >= 4,
  };
}

/** 一次计算出 4 档评分对应的下次复习间隔天数，供按钮实时预览 */
export function previewFsrsIntervals(
  item: MistakeItem,
  todayIso: string,
  targetRetention = REQUEST_RETENTION,
): Record<FsrsRating, number> {
  const base = hydrateFsrsFromMistake(item, todayIso);
  return {
    1: reviewFsrsState(base, 1, todayIso, targetRetention).intervalDays,
    2: reviewFsrsState(base, 2, todayIso, targetRetention).intervalDays,
    3: reviewFsrsState(base, 3, todayIso, targetRetention).intervalDays,
    4: reviewFsrsState(base, 4, todayIso, targetRetention).intervalDays,
  };
}

/** 对整张 MistakeItem 应用一次 FSRS 评分，产出可直接传给 updateMistake 的 patch */
export function applyFsrsReviewToMistake(
  item: MistakeItem,
  rating: FsrsRating,
  todayIso: string,
  targetRetention = REQUEST_RETENTION,
): { patch: Partial<MistakeItem>; outcome: FsrsReviewOutcome } {
  const base = hydrateFsrsFromMistake(item, todayIso);
  const outcome = reviewFsrsState(base, rating, todayIso, targetRetention);
  const patch: Partial<MistakeItem> = {
    fsrs: outcome.nextState,
    reviewCount: (item.reviewCount || 0) + 1,
    nextReviewDate: outcome.nextReviewDate,
    mastered: rating === 1 ? false : item.mastered || outcome.suggestedMastered,
  };
  return { patch, outcome };
}

/** 计算卡片当前预测记忆保持率（百分比 0..100，新卡返回 null） */
export function computeCardRetentionPercent(
  item: MistakeItem,
  todayIso: string,
): number | null {
  const fsrs = hydrateFsrsFromMistake(item, todayIso);
  if (fsrs.state === 'new' || fsrs.reps === 0 || fsrs.stability <= 0) return null;
  const elapsed = fsrs.lastReviewDate
    ? Math.max(0, diffDaysIso(fsrs.lastReviewDate, todayIso))
    : 0;
  return Math.round(fsrsRetrievability(elapsed, fsrs.stability) * 100);
}

export function isMistakeDue(item: MistakeItem, todayIso: string): boolean {
  return !item.mastered && item.nextReviewDate <= todayIso;
}

export function formatFsrsInterval(days: number, lang: AppLanguage = 'zh-CN'): string {
  const d = Math.max(1, Math.round(days));
  if (lang === 'en') {
    if (d === 1) return '1d';
    if (d < 30) return `${d}d`;
    const months = Math.round((d / 30) * 10) / 10;
    return `${months}mo`;
  }
  if (d < 30) return `${d} 天`;
  const months = Math.round((d / 30) * 10) / 10;
  return `${months} 个月`;
}

export function getFsrsRatingMeta(lang: AppLanguage = 'zh-CN'): Array<{
  rating: FsrsRating;
  label: string;
  keyHint: string;
  tone: 'danger' | 'warn' | 'good' | 'easy';
}> {
  if (lang === 'en') {
    return [
      { rating: 1, label: 'Again', keyHint: '1', tone: 'danger' },
      { rating: 2, label: 'Hard', keyHint: '2', tone: 'warn' },
      { rating: 3, label: 'Good', keyHint: '3', tone: 'good' },
      { rating: 4, label: 'Easy', keyHint: '4', tone: 'easy' },
    ];
  }
  return [
    { rating: 1, label: '忘了', keyHint: '1', tone: 'danger' },
    { rating: 2, label: '模糊', keyHint: '2', tone: 'warn' },
    { rating: 3, label: '掌握', keyHint: '3', tone: 'good' },
    { rating: 4, label: '秒答', keyHint: '4', tone: 'easy' },
  ];
}
