/**
 * ============================================================================
 * [PART IMP-4 · Builtin File Importers]  src/importers/files/defaultFileImporters.ts
 * ----------------------------------------------------------------------------
 * 职责：定义 4 个内置文件导入器（本地视频课程 / PDF 讲义 / 计划文件 / 错题截图），
 *       供 importerRegistry 按扩展名与目录能力对拖入或选择的文件分类。
 * ============================================================================
 */

import type { FileImportKind, FileImporterDescriptor } from '../../types/plugin';

/** 本地视频课程：接受整个文件夹（自动扫描其中的视频）与单个视频文件 */
export const videoCourseFileImporter: FileImporterDescriptor = {
  id: 'video-course',
  name: '本地视频课程',
  kind: 'video-course',
  extensions: ['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v'],
  acceptDirectory: true,
  description: '导入本地课程文件夹，自动扫描视频并按目录拆成课程单元',
};

/** PDF 教材 / 讲义 / 练习册 */
export const pdfBookFileImporter: FileImporterDescriptor = {
  id: 'pdf-book',
  name: 'PDF 讲义',
  kind: 'pdf-book',
  extensions: ['.pdf'],
  description: '加入教材 / 讲义资料库，可在双栏阅读器中精读并关联对应课程单元',
};

/** 计划文件：JSON 学习计划、Markdown / 纯文本大纲清单 */
export const planFileFileImporter: FileImporterDescriptor = {
  id: 'plan-file',
  name: '计划文件',
  kind: 'plan-file',
  extensions: ['.json', '.md', '.txt'],
  description: '读取 AI 或外部生成的 .json 学习计划、.md / .txt 大纲清单并写入排期',
};

/** 错题截图：保存为错题本条目，支持后续复习与 AI 讲解 */
export const mistakeImageFileImporter: FileImporterDescriptor = {
  id: 'mistake-image',
  name: '错题截图',
  kind: 'mistake-image',
  extensions: ['.png', '.jpg', '.jpeg', '.webp'],
  description: '保存为错题本条目，支持艾宾浩斯复习与 AI 逐题讲解',
};

/**
 * 默认文件导入器列表（顺序即注册顺序）：
 * video-course 必须排在第一位并声明 acceptDirectory，才能让无扩展名的目录路径被识别为本地课程。
 */
export const defaultFileImporters: FileImporterDescriptor[] = [
  videoCourseFileImporter,
  pdfBookFileImporter,
  planFileFileImporter,
  mistakeImageFileImporter,
];

/** 按 FileImportKind 查找对应的内置文件导入器 */
export function findFileImporterByKind(kind: FileImportKind): FileImporterDescriptor | undefined {
  return defaultFileImporters.find((descriptor) => descriptor.kind === kind);
}
