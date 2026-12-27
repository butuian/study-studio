/**
 * ============================================================================
 * [PART P06b · Bilibili & YouTube Course Parser & Auto-Scheduler]  electron/bilibili.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 支持解析 B 站链接（BV 链接、?p= 分 P、UP 主合集 ugc_season、b23.tv 短链）与
 *      YouTube 链接（播放列表 playlist、长视频章节 Chapters、单视频、youtu.be 短链）；
 *   2. 按用户的每日目标时长与倍速，自动将所选分集/章节拆解排入每日 TaskBlock，
 *      且每条任务块精准绑定 webUrl（如 B 站 ?p=k 或 YouTube &t=Ns / &list=...），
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

const YT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Cookie: 'CONSENT=YES+cb.20240101-01-p0.en+FX+111',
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

function parseClockSeconds(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function extractBalancedJson(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start < 0) return null;

  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function parseDescriptionChapters(
  description: string,
  videoId: string,
  totalSec: number,
): BiliEpisodeItem[] {
  const lines = description.split(/\r?\n/);
  const hits: Array<{ sec: number; title: string }> = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(?:\[)?(\d{1,2}:\d{2}(?::\d{2})?)(?:\])?\s*[-–—|·:]?\s*(.{2,100})$/);
    if (!m) continue;
    const sec = parseClockSeconds(m[1]);
    const title = m[2].trim();
    if (title) hits.push({ sec, title });
  }

  if (hits.length < 2) return [];
  // Ensure strictly increasing timestamps
  const sorted = hits.sort((a, b) => a.sec - b.sec);
  return sorted.map((item, idx) => {
    const nextSec = idx + 1 < sorted.length ? sorted[idx + 1].sec : Math.max(totalSec, item.sec + 300);
    const dur = Math.max(30, nextSec - item.sec);
    return {
      index: idx + 1,
      title: item.title,
      durationSec: dur,
      url: `https://www.youtube.com/watch?v=${videoId}&t=${item.sec}s`,
      bvid: videoId,
      page: idx + 1,
    };
  });
}

export function parseYouTubeUrl(input: string): { videoId?: string; listId?: string } | null {
  const m = input.trim().match(/https?:\/\/[^\s"'<>]+/i);
  const rawUrl = m ? m[0] : input.trim();
  if (!/youtube\.com|youtu\.be/i.test(rawUrl)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    const listId = u.searchParams.get('list') || undefined;
    let videoId = u.searchParams.get('v') || undefined;
    if (!videoId && /youtu\.be/i.test(u.hostname)) {
      videoId = u.pathname.replace(/^\/+/, '').split('/')[0] || undefined;
    }
    if (!videoId && u.pathname.startsWith('/shorts/')) {
      videoId = u.pathname.split('/')[2] || undefined;
    }
    if (!videoId && !listId) return null;
    return { videoId, listId };
  } catch {
    return null;
  }
}

async function resolveYouTubeCourse(input: string): Promise<BiliCoursePreview> {
  const parsed = parseYouTubeUrl(input);
  if (!parsed) {
    throw new Error('未能识别有效的 YouTube 视频或播放列表链接');
  }

  const targetUrl =
    parsed.listId && !parsed.videoId
      ? `https://www.youtube.com/playlist?list=${encodeURIComponent(parsed.listId)}`
      : parsed.listId && parsed.videoId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(parsed.videoId)}&list=${encodeURIComponent(parsed.listId)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(parsed.videoId!)}`;

  let html = '';
  try {
    const res = await httpFetch(targetUrl, { headers: YT_HEADERS, redirect: 'follow' });
    if (res.ok) html = await res.text();
  } catch {
    // fallback to oEmbed below
  }

  const initialData = html ? (extractBalancedJson(html, 'var ytInitialData =') as Record<string, unknown> | null) : null;
  const playerResp = html
    ? (extractBalancedJson(html, 'var ytInitialPlayerResponse =') as Record<string, unknown> | null)
    : null;

  const episodes: BiliEpisodeItem[] = [];
  let title = '';
  let owner = 'YouTube 频道';
  let pic: string | undefined;
  let sourceKind: BiliCoursePreview['sourceKind'] = 'single';

  // 1) Try Playlist extraction from ytInitialData
  if (initialData) {
    const walkPlaylist = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walkPlaylist(item);
        return;
      }
      const obj = node as Record<string, unknown>;

      // Playlist page items (playlistVideoRenderer) or watch-side panel (playlistPanelVideoRenderer)
      const pvr = (obj.playlistVideoRenderer || obj.playlistPanelVideoRenderer) as
        | Record<string, unknown>
        | undefined;
      if (pvr && typeof pvr.videoId === 'string') {
        const vid = pvr.videoId;
        const titleObj = pvr.title as { simpleText?: string; runs?: Array<{ text?: string }> } | undefined;
        const epTitle =
          titleObj?.simpleText ||
          titleObj?.runs?.map((r) => r.text || '').join('') ||
          `视频 ${episodes.length + 1}`;
        const lenSecRaw = Number(pvr.lengthSeconds);
        const lenTextObj = pvr.lengthText as { simpleText?: string } | undefined;
        const durSec =
          Number.isFinite(lenSecRaw) && lenSecRaw > 0
            ? Math.round(lenSecRaw)
            : lenTextObj?.simpleText
              ? parseClockSeconds(lenTextObj.simpleText)
              : 600;
        if (!episodes.some((e) => e.bvid === vid)) {
          episodes.push({
            index: episodes.length + 1,
            title: epTitle.trim(),
            durationSec: Math.max(30, durSec || 600),
            url: parsed.listId
              ? `https://www.youtube.com/watch?v=${vid}&list=${parsed.listId}`
              : `https://www.youtube.com/watch?v=${vid}`,
            bvid: vid,
            page: episodes.length + 1,
          });
        }
        return;
      }

      if (!title && obj.playlistHeaderRenderer) {
        const hdr = obj.playlistHeaderRenderer as Record<string, unknown>;
        const t = hdr.title as { simpleText?: string } | undefined;
        if (t?.simpleText) title = t.simpleText.trim();
        const o = hdr.ownerText as { runs?: Array<{ text?: string }> } | undefined;
        if (o?.runs?.[0]?.text) owner = o.runs[0].text.trim();
      }
      if (!title && obj.playlist && typeof obj.playlist === 'object') {
        const pl = obj.playlist as Record<string, unknown>;
        if (typeof pl.title === 'string' && pl.title.trim()) title = pl.title.trim();
        if (typeof pl.ownerName === 'object' && pl.ownerName) {
          const on = pl.ownerName as { simpleText?: string };
          if (on.simpleText) owner = on.simpleText.trim();
        }
      }

      for (const v of Object.values(obj)) walkPlaylist(v);
    };
    walkPlaylist(initialData);
  }

  if (episodes.length > 1) {
    sourceKind = 'playlist';
  }

  // 2) Single video metadata + Chapters extraction
  const vd = playerResp?.videoDetails as
    | {
        videoId?: string;
        title?: string;
        author?: string;
        lengthSeconds?: string;
        shortDescription?: string;
        thumbnail?: { thumbnails?: Array<{ url?: string }> };
      }
    | undefined;

  const mainVid = vd?.videoId || parsed.videoId || episodes[0]?.bvid || parsed.listId || 'youtube';
  const mainDur = Math.max(60, Number(vd?.lengthSeconds) || 900);
  if (!title && vd?.title) title = vd.title.trim();
  if (vd?.author) owner = vd.author.trim();
  const thumbs = vd?.thumbnail?.thumbnails;
  if (thumbs && thumbs.length > 0) pic = thumbs[thumbs.length - 1]?.url;

  if (episodes.length <= 1 && vd?.shortDescription && mainVid) {
    const chapters = parseDescriptionChapters(vd.shortDescription, mainVid, mainDur);
    if (chapters.length >= 2) {
      episodes.length = 0;
      episodes.push(...chapters);
      sourceKind = 'chapters';
    }
  }

  // 3) oEmbed fallback if YouTube HTML was blocked or empty
  if (!title) {
    try {
      const oe = await httpFetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`,
        { headers: YT_HEADERS },
      );
      if (oe.ok) {
        const j = (await oe.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
        if (j.title) title = j.title.trim();
        if (j.author_name) owner = j.author_name.trim();
        if (j.thumbnail_url) pic = j.thumbnail_url;
      }
    } catch {
      // ignore
    }
  }

  if (!title && episodes.length === 0) {
    throw new Error(
      '直连请求 YouTube 超时或受限：请先在「放映室 -> YouTube」打开该页面，然后直接点顶栏「提取本页排期」按钮即可离线提取当前页面！',
    );
  }

  if (episodes.length === 0) {
    episodes.push({
      index: 1,
      title: title || 'YouTube 学习视频',
      durationSec: mainDur,
      url: targetUrl,
      bvid: mainVid,
      page: 1,
    });
  }

  const totalDurationSec = episodes.reduce((s, e) => s + e.durationSec, 0);

  return {
    bvid: mainVid,
    platform: 'youtube',
    title: title || episodes[0].title,
    owner,
    pic,
    totalDurationSec,
    sourceKind,
    episodes,
  };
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

  throw new Error('未能识别 B 站 BV 号或 YouTube 链接，请粘贴完整的课程网址');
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
 * 统一解析 B 站（单视频/多 P/合集）或 YouTube（播放列表/章节/单视频）课程目录与精确时长
 */
export async function resolveBiliCourse(urlOrBvid: string): Promise<BiliCoursePreview> {
  if (/youtube\.com|youtu\.be/i.test(urlOrBvid)) {
    return resolveYouTubeCourse(urlOrBvid);
  }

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
 * 将解析/页面提取出的 B 站 / YouTube / 网页课程集数按每日时长与倍速自动拆解成直达任务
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
    (preview.episodes[0]?.url && /youtube\.com|youtu\.be/i.test(preview.episodes[0].url)
      ? 'youtube'
      : preview.episodes[0]?.url && /bilibili\.com|b23\.tv/i.test(preview.episodes[0].url)
        ? 'bilibili'
        : 'web');
  const platformTag =
    platform === 'youtube' ? 'YouTube' : platform === 'bilibili' ? 'B 站' : '在线课程';
  const epPrefix = preview.sourceKind === 'chapters' ? 'Ch' : 'P';

  const pickedSet =
    Array.isArray(options.selectedIndices) && options.selectedIndices.length > 0
      ? new Set(options.selectedIndices)
      : null;

  const episodes = pickedSet
    ? preview.episodes.filter((e) => pickedSet.has(e.index))
    : preview.episodes;

  if (episodes.length === 0) {
    throw new Error('请至少勾选 1 集/章节进行排期');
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
        title: `${epPrefix}${first.index} · ${first.title}`,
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
            ? `${epPrefix}${first.index} · ${first.title}`
            : `${epPrefix}${first.index}–${epPrefix}${last.index} · ${first.title} 等 ${bundle.length} 集`,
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
