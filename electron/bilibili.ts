/**
 * ============================================================================
 * [PART P06b · Bilibili Course Parser & Auto-Scheduler]  electron/bilibili.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 支持解析 B 站链接（BV 链接、?p= 分 P、UP 主合集 ugc_season、b23.tv 短链）；
 *   2. 按用户的每日目标时长与倍速，自动将所选分集拆解排入每日 TaskBlock，
 *      且每条任务块精准绑定 webUrl（如 B 站 ?p=k），
 *      在「今日」与「计划」页点击任务均可零干扰直达播放。
 * ============================================================================
 */

import type {
  BiliCoursePreview,
  BiliEpisodeItem,
  BiliScheduleImportOptions,
  DayPlan,
  ScheduleData,
  StudioConfig,
  TaskBlock,
} from '../src/types/studio';
import { computeScheduleSummary } from './scheduler';

/**
 * Use Electron's Chromium network stack (net.fetch) when inside Electron so
 * Windows system proxies (Clash / v2rayN / PAC) are respected automatically;
 * fall back to standard Node fetch when running standalone unit tests.
 */
async function httpFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    if (process.versions?.electron) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { net } = require('electron') as typeof import('electron');
      if (net && typeof net.fetch === 'function') {
        return (await net.fetch(url, init as Parameters<typeof net.fetch>[1])) as unknown as Response;
      }
    }
  } catch {
    // fall back to global fetch
  }
  return fetch(url, init);
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const BILI_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://www.bilibili.com/',
  Accept: 'application/json, text/plain, */*',
};

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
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

/**
 * 从任意输入文本/链接中提取 B 站 BV 号（如果是 b23.tv 短链则自动跟随重定向解析）
 */
export async function extractBvid(input: string): Promise<string> {
  const raw = input.trim();
  const direct = raw.match(/\b(BV[0-9A-Za-z]{10})\b/);
  if (direct) return direct[1];

  const shortMatch = raw.match(/https?:\/\/b23\.tv\/[0-9A-Za-z]+/i);
  if (shortMatch) {
    const res = await httpFetch(shortMatch[0], {
      method: 'GET',
      redirect: 'follow',
      headers: BILI_HEADERS,
    });
    const finalUrl = res.url || '';
    const resolved = finalUrl.match(/\b(BV[0-9A-Za-z]{10})\b/);
    if (resolved) return resolved[1];
  }

  const avMatch = raw.match(/\bav(\d+)\b/i);
  if (avMatch) {
    const res = await httpFetch(
      `https://api.bilibili.com/x/web-interface/view?aid=${avMatch[1]}`,
      { headers: BILI_HEADERS },
    );
    const json = (await res.json()) as { code?: number; data?: { bvid?: string } };
    if (json.code === 0 && json.data?.bvid) return json.data.bvid;
  }

  throw new Error('未能识别 B 站 BV 号或短链，请粘贴完整的 B 站课程网址');
}

interface BiliViewApiData {
  bvid: string;
  title: string;
  pic?: string;
  duration?: number;
  owner?: { name?: string };
  pages?: Array<{
    page: number;
    part: string;
    duration: number;
  }>;
  ugc_season?: {
    title?: string;
    sections?: Array<{
      title?: string;
      episodes?: Array<{
        bvid?: string;
        title?: string;
        arc?: { duration?: number; title?: string };
        page?: { page?: number; part?: string; duration?: number };
      }>;
    }>;
  };
}

/**
 * 解析 B 站（单视频 / 多 P / 合集）课程目录与精确时长
 */
export async function resolveBiliCourse(urlOrBvid: string): Promise<BiliCoursePreview> {
  const bvid = await extractBvid(urlOrBvid);
  const apiUrl = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`;
  const res = await httpFetch(apiUrl, { headers: BILI_HEADERS });
  if (!res.ok) {
    throw new Error(`请求 B 站视频信息失败 (HTTP ${res.status})`);
  }

  const payload = (await res.json()) as {
    code: number;
    message?: string;
    data?: BiliViewApiData;
  };

  if (payload.code !== 0 || !payload.data) {
    throw new Error(`B 站接口返回异常：${payload.message || `code=${payload.code}`}`);
  }

  const d = payload.data;
  const owner = d.owner?.name?.trim() || 'B 站 UP 主';
  const episodes: BiliEpisodeItem[] = [];
  let sourceKind: BiliCoursePreview['sourceKind'] = 'single';
  let courseTitle = d.title?.trim() || bvid;

  if (Array.isArray(d.pages) && d.pages.length > 1) {
    sourceKind = 'multipage';
    d.pages.forEach((p, idx) => {
      episodes.push({
        index: idx + 1,
        title: (p.part || `P${p.page}`).trim(),
        durationSec: Math.max(30, Math.round(p.duration || 600)),
        url: `https://www.bilibili.com/video/${d.bvid}?p=${p.page}`,
        bvid: d.bvid,
        page: p.page,
      });
    });
  } else if (d.ugc_season?.sections && d.ugc_season.sections.length > 0) {
    const seasonEps: BiliEpisodeItem[] = [];
    for (const sec of d.ugc_season.sections) {
      for (const ep of sec.episodes ?? []) {
        const epBvid = ep.bvid || d.bvid;
        const epPage = ep.page?.page;
        const epTitle = (ep.title || ep.arc?.title || ep.page?.part || `第 ${seasonEps.length + 1} 集`).trim();
        const epDur = Math.max(30, Math.round(ep.arc?.duration || ep.page?.duration || 600));
        seasonEps.push({
          index: seasonEps.length + 1,
          title: epTitle,
          durationSec: epDur,
          url: epPage && epPage > 1
            ? `https://www.bilibili.com/video/${epBvid}?p=${epPage}`
            : `https://www.bilibili.com/video/${epBvid}`,
          bvid: epBvid,
          page: epPage,
        });
      }
    }
    if (seasonEps.length > 1) {
      sourceKind = 'season';
      if (d.ugc_season.title?.trim()) courseTitle = d.ugc_season.title.trim();
      episodes.push(...seasonEps);
    }
  }

  if (episodes.length === 0) {
    sourceKind = 'single';
    episodes.push({
      index: 1,
      title: courseTitle,
      durationSec: Math.max(30, Math.round(d.duration || 600)),
      url: `https://www.bilibili.com/video/${d.bvid}`,
      bvid: d.bvid,
      page: 1,
    });
  }

  const totalDurationSec = episodes.reduce((s, e) => s + e.durationSec, 0);

  return {
    bvid: d.bvid,
    platform: 'bilibili',
    title: courseTitle,
    owner,
    pic: d.pic ? d.pic.replace(/^http:\/\//i, 'https://') : undefined,
    totalDurationSec,
    sourceKind,
    episodes,
  };
}

/**
 * 将解析/页面提取出的 B 站或网页课程集数按每日时长与倍速自动拆解成直达任务
 */
export function buildScheduleFromBiliCourse(
  options: BiliScheduleImportOptions,
  config: StudioConfig,
  existing: ScheduleData | null,
): ScheduleData {
  const { preview, startDate, dailyMinutes, mode } = options;
  const speed = Math.max(0.75, Math.min(2.5, config.playbackSpeed || 1.25));
  const dailyBudget = Math.max(20, Math.round(dailyMinutes || config.dailyMinutes || 120));

  const platform =
    preview.platform ??
    (preview.episodes[0]?.url && /bilibili\.com|b23\.tv/i.test(preview.episodes[0].url)
      ? 'bilibili'
      : 'web');
  const platformTag = platform === 'bilibili' ? 'B 站' : '在线课程';

  const pickedSet =
    Array.isArray(options.selectedIndices) && options.selectedIndices.length > 0
      ? new Set(options.selectedIndices)
      : null;

  const episodes = pickedSet
    ? preview.episodes.filter((e) => pickedSet.has(e.index))
    : preview.episodes;

  if (episodes.length === 0) {
    throw new Error('请至少勾选 1 集进行排期');
  }

  const blocksToSchedule: Array<{
    title: string;
    subtitle: string;
    estimatedMin: number;
    webUrl: string;
    biliBvid: string;
    biliPart?: number;
  }> = [];

  let i = 0;
  while (i < episodes.length) {
    const first = episodes[i];
    const firstMin = Math.max(5, Math.round(first.durationSec / 60 / speed));

    if (firstMin >= 10 || episodes.length <= 8) {
      blocksToSchedule.push({
        title: `P${first.index} · ${first.title}`,
        subtitle: `${platformTag}课程《${preview.title}》 · ${preview.owner}`,
        estimatedMin: firstMin,
        webUrl: first.url,
        biliBvid: first.bvid,
        biliPart: first.page ?? first.index,
      });
      i += 1;
    } else {
      const bundle: BiliEpisodeItem[] = [first];
      let sumMin = firstMin;
      i += 1;
      while (i < episodes.length) {
        const nextMin = Math.max(4, Math.round(episodes[i].durationSec / 60 / speed));
        if (sumMin + nextMin > Math.min(40, dailyBudget)) break;
        bundle.push(episodes[i]);
        sumMin += nextMin;
        i += 1;
      }
      const last = bundle[bundle.length - 1];
      blocksToSchedule.push({
        title:
          bundle.length === 1
            ? `P${first.index} · ${first.title}`
            : `P${first.index}–P${last.index} · ${first.title} 等 ${bundle.length} 集`,
        subtitle: `${platformTag}课程《${preview.title}》 · 共 ${bundle.length} 集连续观看`,
        estimatedMin: sumMin,
        webUrl: first.url,
        biliBvid: first.bvid,
        biliPart: first.page ?? first.index,
      });
    }
  }

  const dayMap = new Map<string, DayPlan>();
  if (mode === 'append' && existing?.days) {
    for (const d of existing.days) {
      dayMap.set(d.date, {
        ...d,
        blocks: d.blocks.map((b) => ({ ...b })),
      });
    }
  }

  let cursorDate = parseIsoDate(startDate || config.startDate);
  let blockIdx = 0;
  let daySeq = 0;

  while (blockIdx < blocksToSchedule.length) {
    const dateIso = formatIsoDate(cursorDate);
    const weekday = WEEKDAY_NAMES[cursorDate.getUTCDay()];
    let day = dayMap.get(dateIso);

    const existingMin = day
      ? day.blocks.filter((b) => !b.done).reduce((s, b) => s + b.estimatedMin, 0)
      : 0;
    let remainingBudget = Math.max(0, dailyBudget - existingMin);

    if (mode === 'append' && day && existingMin >= dailyBudget) {
      cursorDate = addDays(cursorDate, 1);
      continue;
    }

    const addedToday: TaskBlock[] = [];
    while (blockIdx < blocksToSchedule.length) {
      const item = blocksToSchedule[blockIdx];
      if (addedToday.length > 0 && item.estimatedMin > remainingBudget) {
        break;
      }
      addedToday.push({
        id: `${platform}_${preview.bvid}_${dateIso}_${blockIdx + 1}_${Date.now().toString(36).slice(-3)}`,
        type: 'lecture',
        title: item.title,
        subtitle: item.subtitle,
        estimatedMin: item.estimatedMin,
        webUrl: item.webUrl,
        biliBvid: item.biliBvid,
        biliPart: item.biliPart,
        done: false,
      });
      remainingBudget = Math.max(0, remainingBudget - item.estimatedMin);
      blockIdx += 1;
    }

    if (!day) {
      day = {
        date: dateIso,
        weekday,
        phase: daySeq === 0 ? 'warmup' : 'foundation',
        title: `${platformTag} · ${preview.title.slice(0, 22)}`,
        isBufferDay: false,
        isLowEnergy: false,
        totalEstMin: 0,
        blocks: [],
        editedBy: 'user',
      };
      dayMap.set(dateIso, day);
    }

    day.blocks.push(...addedToday);
    day.totalEstMin = day.blocks.reduce((s, b) => s + b.estimatedMin, 0);
    day.editedBy = 'user';

    daySeq += 1;
    cursorDate = addDays(cursorDate, 1);
  }

  const days = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'user',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}
