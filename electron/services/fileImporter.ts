/**
 * ============================================================================
 * [PART P21 · Unified File Import Router]  electron/services/fileImporter.ts
 * ----------------------------------------------------------------------------
 * 职责：把拖拽/选择进来的任意文件路径按类型分发：
 *   - 目录 / 视频文件（.mp4/.mkv/.webm/.mov/.avi/.m4v）→ 追加资料根目录并重扫课程库；
 *   - .pdf → 追加所在目录（若未被已有根目录覆盖）并刷新书目 catalog；
 *   - .json / .md / .txt → 提取 study-plan-json 代码块或纯 JSON，保存为学习计划（含 undo 快照）；
 *   - .png / .jpg / .jpeg / .webp → 转 dataUrl 返回前端，供一键收进复盘本或问 AI。
 * 只负责分类与结果汇总，真正的落盘/扫描动作通过 deps 注入，便于单测。
 * ============================================================================
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CatalogData,
  FileImportKind,
  FileImportSummary,
  ScheduleData,
  StudioConfig,
} from '../../src/types/studio';

export const VIDEO_IMPORT_EXTS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v']);
export const PLAN_IMPORT_EXTS = new Set(['.json', '.md', '.txt']);
export const IMAGE_IMPORT_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const MAX_PLAN_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export interface FileImporterDeps {
  /** 当前配置快照（只读 roots 等） */
  getConfig(): StudioConfig;
  /** 将新的 roots 完整列表写回配置、重新扫描并刷新 catalog；返回最新 catalog */
  applyRoots(nextRoots: string[]): Promise<CatalogData>;
  /** 解析学习计划文本并落盘（包含 schedule-undo 快照）；解析失败请抛出可读错误 */
  applyPlanText(rawText: string, sourceLabel: string): ScheduleData;
}

function normalizePathKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** targetDir 是否与某个已有 root 相同或位于其内部 */
function isPathCoveredByRoots(targetDir: string, roots: string[]): boolean {
  const key = normalizePathKey(targetDir);
  for (const root of roots) {
    if (typeof root !== 'string' || !root.trim()) continue;
    const rootKey = normalizePathKey(root);
    const prefix = rootKey.endsWith(path.sep) ? rootKey : `${rootKey}${path.sep}`;
    if (key === rootKey || key.startsWith(prefix)) return true;
  }
  return false;
}

/** 去掉被其它更上层 root 覆盖的冗余子目录、去重并保持原顺序 */
function compactRoots(roots: string[]): string[] {
  const resolved: string[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    if (typeof root !== 'string' || !root.trim()) continue;
    const abs = path.resolve(root);
    const key = normalizePathKey(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push(abs);
  }
  return resolved.filter(
    (candidate, idx) =>
      !resolved.some((other, otherIdx) => otherIdx !== idx && isPathCoveredByRoots(candidate, [other])),
  );
}

/** 兼容 ```study-plan-json / ```json 代码块与纯 JSON 文本 */
export function extractPlanJsonText(raw: string): string {
  const text = typeof raw === 'string' ? raw : '';
  const fenced =
    /```study-plan-json\s*([\s\S]*?)```/i.exec(text)?.[1] ??
    /```json\s*([\s\S]*?)```/i.exec(text)?.[1];
  if (fenced && fenced.trim()) return fenced.trim();
  return text.trim();
}

function cleanImageTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt.replace(/[_-]+/g, ' ').trim();
  return (cleaned || '错题截图').slice(0, 60);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pickSummaryKind(kinds: Set<FileImportKind>): FileImportKind {
  const priority: FileImportKind[] = ['plan-file', 'video-course', 'pdf-book', 'mistake-image', 'plugin-package'];
  for (const kind of priority) {
    if (kinds.has(kind)) return kind;
  }
  return 'unknown';
}

/**
 * 统一文件导入入口。不会因为某个文件失败而中断其它文件；失败信息写入 summary.message。
 */
export async function importFilesIntoStudio(
  filePaths: string[],
  deps: FileImporterDeps,
): Promise<FileImportSummary> {
  const inputs = Array.isArray(filePaths)
    ? filePaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];

  const config = deps.getConfig();
  const roots = Array.isArray(config.roots) ? [...config.roots] : [];
  let addedFolders: string[] = [];
  let rootsDirty = false;
  let needRescan = false;
  const pdfPaths: string[] = [];
  const kinds = new Set<FileImportKind>();
  const errors: string[] = [];
  let importedCount = 0;
  let imageCount = 0;
  let mistakeImageDataUrl: string | undefined;
  let mistakeTitle: string | undefined;
  let scheduleUpdated = false;

  if (inputs.length === 0) {
    return { importedCount: 0, kind: 'unknown', message: '没有选择任何文件' };
  }

  for (const rawInput of inputs) {
    const filePath = path.resolve(rawInput.trim());
    const baseName = path.basename(filePath) || filePath;
    let stat: Awaited<ReturnType<typeof fs.stat>>;
    try {
      stat = await fs.stat(filePath);
    } catch {
      errors.push(`${baseName}：文件不存在或无法访问`);
      continue;
    }

    // 1) 目录 → 视频课程资料根目录
    if (stat.isDirectory()) {
      needRescan = true;
      if (!isPathCoveredByRoots(filePath, roots)) {
        roots.push(filePath);
        addedFolders.push(filePath);
        rootsDirty = true;
      }
      kinds.add('video-course');
      importedCount += 1;
      continue;
    }

    if (!stat.isFile()) {
      errors.push(`${baseName}：不是可导入的普通文件或目录`);
      continue;
    }

    const ext = path.extname(filePath).toLowerCase();

    // 2) 视频文件 → 所在目录加入资料根目录
    if (VIDEO_IMPORT_EXTS.has(ext)) {
      needRescan = true;
      const dir = path.dirname(filePath);
      if (!isPathCoveredByRoots(dir, roots)) {
        roots.push(dir);
        addedFolders.push(dir);
        rootsDirty = true;
      }
      kinds.add('video-course');
      importedCount += 1;
      continue;
    }

    // 3) PDF → 所在目录加入资料根目录 / 刷新书目 catalog
    if (ext === '.pdf') {
      needRescan = true;
      const dir = path.dirname(filePath);
      if (!isPathCoveredByRoots(dir, roots)) {
        roots.push(dir);
        addedFolders.push(dir);
        rootsDirty = true;
      }
      pdfPaths.push(filePath);
      kinds.add('pdf-book');
      importedCount += 1;
      continue;
    }

    // 4) 学习计划文件（JSON / Markdown / TXT）
    if (PLAN_IMPORT_EXTS.has(ext)) {
      try {
        if (stat.size > MAX_PLAN_BYTES) {
          throw new Error('计划文件超过 5MB 上限');
        }
        const raw = await fs.readFile(filePath, 'utf8');
        const jsonText = extractPlanJsonText(raw);
        if (!jsonText) throw new Error('文件内容为空，未找到学习计划 JSON');
        deps.applyPlanText(jsonText, baseName);
        scheduleUpdated = true;
        kinds.add('plan-file');
        importedCount += 1;
      } catch (error) {
        errors.push(`${baseName}：无法解析为学习计划（${errorMessage(error)}）`);
      }
      continue;
    }

    // 5) 图片 → dataUrl 返回前端（供收进复盘本 / 问 AI）
    if (IMAGE_IMPORT_EXTS.has(ext)) {
      try {
        if (stat.size > MAX_IMAGE_BYTES) {
          throw new Error('图片超过 25MB 上限');
        }
        const buf = await fs.readFile(filePath);
        const mime = IMAGE_MIME[ext] || 'image/png';
        const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
        imageCount += 1;
        if (!mistakeImageDataUrl) {
          mistakeImageDataUrl = dataUrl;
          mistakeTitle = cleanImageTitle(baseName);
        }
        kinds.add('mistake-image');
        importedCount += 1;
      } catch (error) {
        errors.push(`${baseName}：读取图片失败（${errorMessage(error)}）`);
      }
      continue;
    }

    errors.push(`${baseName}：不支持的文件类型${ext ? ` ${ext}` : ''}`);
  }

  let catalogUpdated = false;
  const addedBooks: Array<{ id: string; title: string }> = [];

  if (needRescan) {
    try {
      let nextRoots = roots;
      if (rootsDirty) {
        nextRoots = compactRoots(roots);
        addedFolders = addedFolders.filter((dir) =>
          nextRoots.some((root) => normalizePathKey(root) === normalizePathKey(dir)),
        );
      }
      const catalog = await deps.applyRoots(nextRoots);
      catalogUpdated = true;
      for (const pdfPath of pdfPaths) {
        const key = normalizePathKey(pdfPath);
        const book = catalog.books.find((b) => normalizePathKey(b.path) === key);
        if (book) addedBooks.push({ id: book.id, title: book.title });
      }
    } catch (error) {
      errors.push(`扫描资料目录失败（${errorMessage(error)}）`);
    }
  }

  const kind = pickSummaryKind(kinds);
  const messageParts: string[] = [];
  if (importedCount > 0) {
    const kindLabels: Record<FileImportKind, string> = {
      'video-course': '视频课程资料',
      'pdf-book': 'PDF 文档',
      'plan-file': '学习计划',
      'mistake-image': '错题图片',
      'plugin-package': '插件包',
      unknown: '文件',
    };
    messageParts.push(`已导入 ${importedCount} 项${kindLabels[kind] ?? '文件'}`);
    if (addedFolders.length > 0) messageParts.push(`新增资料目录 ${addedFolders.length} 个`);
    if (addedBooks.length > 0) messageParts.push(`识别 PDF 书目 ${addedBooks.length} 本`);
    if (scheduleUpdated) messageParts.push('学习计划已更新（可撤销）');
    if (imageCount > 0 && mistakeImageDataUrl) {
      messageParts.push('图片已就绪，可一键收进复盘本或发给 AI');
    }
  } else {
    messageParts.push('未能导入任何文件');
  }
  if (errors.length > 0) {
    messageParts.push(`有 ${errors.length} 项未导入：${errors.join('；')}`);
  }
  const message = messageParts.join('；').slice(0, 800);

  return {
    importedCount,
    kind,
    message,
    ...(addedFolders.length > 0 ? { addedFolders } : {}),
    ...(addedBooks.length > 0 ? { addedBooks } : {}),
    ...(scheduleUpdated ? { scheduleUpdated: true } : {}),
    ...(catalogUpdated ? { catalogUpdated: true } : {}),
    ...(mistakeImageDataUrl ? { mistakeImageDataUrl, mistakeTitle } : {}),
  };
}
