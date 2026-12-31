/**
 * ============================================================================
 * [PART P23 · Importer Registry]  src/core/importerRegistry.ts
 * ----------------------------------------------------------------------------
 * 职责：登记任务导入器（B 站课程 / 外部课表等）与文件导入器（视频目录 / PDF /
 *       计划文件 / 错题截图 / 插件包），提供文本自动探测与按扩展名分类能力。
 * ============================================================================
 */

import type {
  FileImportKind,
  FileImporterDescriptor,
  TaskImporterDescriptor,
} from '../types/plugin';

/** 统一扩展名格式为小写且带前导点（兼容 'pdf' 与 '.PDF' 两种写法） */
function normalizeExtension(extension: string): string {
  const trimmed = extension.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
}

export class ImporterRegistry {
  private readonly taskImporters = new Map<string, TaskImporterDescriptor>();
  private readonly fileImporters = new Map<string, FileImporterDescriptor>();

  /** 注册（或同名覆盖）任务导入器 */
  registerTaskImporter(descriptor: TaskImporterDescriptor): void {
    this.taskImporters.set(descriptor.id, descriptor);
  }

  /** 按注册顺序列出全部任务导入器 */
  listTaskImporters(): TaskImporterDescriptor[] {
    return [...this.taskImporters.values()];
  }

  /** 根据用户输入自动匹配第一个能够处理它的任务导入器；无匹配返回 null */
  matchTaskImporter(input: string): TaskImporterDescriptor | null {
    const text = input.trim();
    if (!text) return null;
    for (const descriptor of this.taskImporters.values()) {
      if (!descriptor.canHandle) continue;
      try {
        if (descriptor.canHandle(text)) return descriptor;
      } catch (error) {
        console.warn(`[importerRegistry] 任务导入器 "${descriptor.id}" 探测输入时出错：`, error);
      }
    }
    return null;
  }

  /** 注册（或同名覆盖）文件导入器 */
  registerFileImporter(descriptor: FileImporterDescriptor): void {
    this.fileImporters.set(descriptor.id, descriptor);
  }

  /** 按注册顺序列出全部文件导入器 */
  listFileImporters(): FileImporterDescriptor[] {
    return [...this.fileImporters.values()];
  }

  /** 根据文件路径（扩展名 / 无扩展名目录）判断资源类别；无法识别时返回 'unknown' */
  classifyFileKind(filePath: string): FileImportKind {
    const trimmed = filePath.trim();
    if (!trimmed) return 'unknown';

    const baseName = trimmed.split(/[\\/]/).pop()?.toLowerCase() ?? '';
    const dotIndex = baseName.lastIndexOf('.');
    const extension = dotIndex > 0 ? baseName.slice(dotIndex) : '';

    if (extension) {
      for (const descriptor of this.fileImporters.values()) {
        if (descriptor.extensions.some((item) => normalizeExtension(item) === extension)) {
          return descriptor.kind;
        }
      }
      return 'unknown';
    }

    // 无扩展名（或目录路径）时，交给声明可接收目录的导入器判定
    for (const descriptor of this.fileImporters.values()) {
      if (descriptor.acceptDirectory) return descriptor.kind;
    }
    return 'unknown';
  }
}

/** 全局导入器注册表单例 */
export const importerRegistry = new ImporterRegistry();
