/**
 * ============================================================================
 * [PART P06 · Universal Local Course Library Scanner]  electron/scanner.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 递归扫描用户选择的任意本地文件夹中的视频 (.mp4/.mkv/.mov/.webm) 与 PDF；
 *   2. 使用纯 Node 的 mp4Duration.ts 快速解析 MP4/MOV 时长（无需安装 ffmpeg）；
 *   3. 按文件夹层级自动分组为「阶段 (Stage) -> 分类 (Category) -> 课程单元 (CourseUnit)」；
 *   4. 按通用中英文关键词自动匹配讲义 / 习题 / 解析 / 速查手册，不绑定任何特定学科。
 * 改造指南：
 *   - 若你的课程目录命名有固定规律，可直接扩展 inferStage() / inferVideoKind() / inferBookCategory()。
 * ============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BookCategory,
  CatalogData,
  CourseUnit,
  PdfBook,
  StageId,
  VideoItem,
  VideoKind,
} from '../src/types/studio';
import { getMp4DurationSec } from './mp4Duration';

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.mov', '.webm']);
const PDF_EXT = '.pdf';

const STAGE_ORDER: Record<StageId, number> = {
  warmup: 1,
  foundation: 2,
  intensive: 3,
  practice: 4,
  review: 5,
};

interface RawFileEntry {
  fullPath: string;
  rootPath: string;
  rootName: string;
  relPath: string;
  fileName: string;
  ext: string;
  sizeBytes: number;
}

function stableId(prefix: string, rawKey: string): string {
  const hash = crypto
    .createHash('sha1')
    .update(rawKey.toLowerCase())
    .digest('hex')
    .slice(0, 12);
  return `${prefix}_${hash}`;
}

function naturalSortKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/\d+/g, (digits) => digits.padStart(6, '0'));
}

function cleanTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  return withoutExt.replace(/^\d+[.\s、_-]+/, '').trim() || withoutExt;
}

function inferStage(fullRel: string): StageId {
  const s = fullRel.toLowerCase();
  if (/热身|导学|先导|预备|intro|warmup|getting.?started|00/.test(s)) return 'warmup';
  if (/强化|进阶|提升|专题|intensive|advanced|deep/.test(s)) return 'intensive';
  if (/真题|模拟|冲刺|实战|套卷|exam|mock|project|capstone/.test(s)) return 'practice';
  if (/复盘|总结|串讲|急救|review|summary|recap/.test(s)) return 'review';
  return 'foundation';
}

function inferVideoKind(fileName: string, relDir: string): VideoKind {
  const text = `${relDir}/${fileName}`.toLowerCase();
  if (/课后|作业|习题|练习|exercise|homework|lab|assignment/.test(text)) return 'exercise';
  if (/刷题|题库|千题|专项|drill|problem.?set/.test(text)) return 'drill';
  if (/真题|模拟|套卷|exam|mock/.test(text)) return 'exam';
  if (/总结|串讲|复盘|summary|review/.test(text)) return 'summary';
  return 'lecture';
}

function inferBookCategory(fileName: string, relDir: string): BookCategory {
  const text = `${relDir}/${fileName}`.toLowerCase();
  if (/答案|解析|解答|solution|answer|key/.test(text)) return 'answer';
  if (/题库|刷题|题集|drill|problems|1000/.test(text)) return 'drill_book';
  if (/习题|练习|作业|workbook|exercise|practice/.test(text)) return 'workbook';
  if (/公式|速查|手册|大纲|cheatsheet|formula|reference|syllabus/.test(text)) return 'reference';
  if (/笔记|总结|note|summary/.test(text)) return 'notes';
  return 'textbook';
}

function extractUnitNumber(text: string): number | null {
  const m =
    /第\s*(\d{1,3})\s*[讲章课节单元]/.exec(text) ||
    /(?:chapter|ch|unit|lesson|lecture|week|module|part)[._\-\s]*(\d{1,3})/i.exec(text) ||
    /^(\d{1,3})[.\s、_-]/.exec(text);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

async function walkDirectory(
  rootPath: string,
  rootName: string,
  currentDir: string,
  files: RawFileEntry[],
  counter: { total: number },
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await walkDirectory(rootPath, rootName, fullPath, files, counter);
    } else if (entry.isFile()) {
      counter.total += 1;
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_EXTS.has(ext) || ext === PDF_EXT) {
        let sizeBytes = 0;
        try {
          const st = await fs.stat(fullPath);
          sizeBytes = st.size;
        } catch {
          sizeBytes = 0;
        }
        const relPath = path.relative(rootPath, fullPath).replace(/\\/g, '/');
        files.push({
          fullPath,
          rootPath,
          rootName,
          relPath,
          fileName: entry.name,
          ext,
          sizeBytes,
        });
      }
    }
  }
}

export async function scanStudyCatalog(roots: string[]): Promise<CatalogData> {
  const validRoots = roots.map((r) => r.trim()).filter(Boolean);
  const rawFiles: RawFileEntry[] = [];
  const counter = { total: 0 };

  for (const root of validRoots) {
    const rootName = path.basename(root.replace(/[\\/]+$/, '')) || root;
    await walkDirectory(root, rootName, root, rawFiles, counter);
  }

  const videos: VideoItem[] = [];
  const books: PdfBook[] = [];
  const unitBuckets = new Map<
    string,
    {
      id: string;
      stage: StageId;
      category: string;
      unitNum: number;
      title: string;
      orderKey: string;
      lectureVideoIds: string[];
      exerciseVideoIds: string[];
      drillVideoIds: string[];
      totalVideoSec: number;
    }
  >();

  let autoUnitCounter = 1;

  for (const entry of rawFiles) {
    const parts = entry.relPath.split('/');
    const dirParts = parts.slice(0, -1);
    const relDir = dirParts.join('/');
    const stage = inferStage(`${entry.rootName}/${entry.relPath}`);
    const category = dirParts.length >= 2 ? dirParts[0] : entry.rootName;

    if (entry.ext === PDF_EXT) {
      books.push({
        id: stableId('book', entry.fullPath),
        title: cleanTitle(entry.fileName),
        fileName: entry.fileName,
        path: entry.fullPath,
        category: inferBookCategory(entry.fileName, relDir),
        stage,
        categoryName: category,
        sizeBytes: entry.sizeBytes,
      });
      continue;
    }

    // Video item
    const durationSec =
      entry.ext === '.mp4' || entry.ext === '.mov'
        ? await getMp4DurationSec(entry.fullPath)
        : 0;
    const kind = inferVideoKind(entry.fileName, relDir);
    const unitFolderName =
      dirParts.length > 0 ? dirParts[dirParts.length - 1] : entry.rootName;
    const unitNum = extractUnitNumber(unitFolderName) ?? extractUnitNumber(entry.fileName);
    const unitKey = `${entry.rootPath}::${relDir || '__root__'}`;

    const videoId = stableId('vid', entry.fullPath);
    const orderKey = `${STAGE_ORDER[stage]}_${naturalSortKey(entry.rootName)}_${naturalSortKey(entry.relPath)}`;

    videos.push({
      id: videoId,
      title: cleanTitle(entry.fileName),
      fileName: entry.fileName,
      path: entry.fullPath,
      durationSec,
      stage,
      category,
      unitNum,
      kind,
      excluded: false,
      orderKey,
    });

    let bucket = unitBuckets.get(unitKey);
    if (!bucket) {
      const assignedNum = unitNum ?? autoUnitCounter++;
      bucket = {
        id: stableId('unit', unitKey),
        stage,
        category,
        unitNum: assignedNum,
        title: cleanTitle(unitFolderName),
        orderKey: `${STAGE_ORDER[stage]}_${naturalSortKey(entry.rootName)}_${naturalSortKey(relDir || unitFolderName)}`,
        lectureVideoIds: [],
        exerciseVideoIds: [],
        drillVideoIds: [],
        totalVideoSec: 0,
      };
      unitBuckets.set(unitKey, bucket);
    }

    if (kind === 'exercise') {
      bucket.exerciseVideoIds.push(videoId);
    } else if (kind === 'drill') {
      bucket.drillVideoIds.push(videoId);
    } else {
      bucket.lectureVideoIds.push(videoId);
    }
    bucket.totalVideoSec += durationSec > 0 ? durationSec : 1800;
  }

  videos.sort((a, b) => a.orderKey.localeCompare(b.orderKey));
  books.sort((a, b) => naturalSortKey(a.title).localeCompare(naturalSortKey(b.title)));

  // Attach best-matching PDF books to each course unit
  const findBook = (cat: BookCategory, unitCategory: string): string | undefined =>
    books.find((b) => b.category === cat && b.categoryName === unitCategory)?.id ??
    books.find((b) => b.category === cat)?.id;

  const units: CourseUnit[] = Array.from(unitBuckets.values())
    .sort((a, b) => a.orderKey.localeCompare(b.orderKey))
    .map((u) => ({
      ...u,
      textbookId: findBook('textbook', u.category) ?? books[0]?.id,
      workbookId: findBook('workbook', u.category),
      drillBookId: findBook('drill_book', u.category),
      answerBookId: findBook('answer', u.category),
      referenceBookId: findBook('reference', u.category) ?? findBook('notes', u.category),
    }));

  const totalSec = videos.reduce((acc, v) => acc + (v.durationSec > 0 ? v.durationSec : 1800), 0);

  return {
    scannedAt: new Date().toISOString(),
    roots: validRoots,
    stats: {
      totalFilesScanned: counter.total,
      videoCount: videos.length,
      excludedVideoCount: videos.filter((v) => v.excluded).length,
      totalVideoHours: Math.round((totalSec / 3600) * 10) / 10,
      bookCount: books.length,
      unitCount: units.length,
    },
    units,
    videos,
    books,
  };
}
