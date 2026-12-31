/**
 * ============================================================================
 * [PART IMP-5 · Importers Barrel & Builtin Registration]  src/importers/index.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 统一导出内置任务导入器（B 站 / 本地课程 / 文本清单与 JSON）、文件导入器
 *      及其全部辅助函数；
 *   2. 提供幂等的 registerBuiltinImporters()，把内置导入器登记到全局
 *      importerRegistry（重复调用只会按 id 覆盖，不会产生重复条目）。
 * 用法：应用启动时调用一次 registerBuiltinImporters()；之后即可使用
 *      importerRegistry.matchTaskImporter(input) / classifyFileKind(filePath)。
 * ============================================================================
 */

export * from './tasks/bilibiliImporter';
export * from './tasks/localCourseImporter';
export * from './tasks/textPlanImporter';
export * from './files/defaultFileImporters';

import { importerRegistry } from '../core/importerRegistry';
import { bilibiliTaskImporter } from './tasks/bilibiliImporter';
import { localCourseTaskImporter } from './tasks/localCourseImporter';
import { textPlanTaskImporter } from './tasks/textPlanImporter';
import { defaultFileImporters } from './files/defaultFileImporters';

/**
 * 注册全部内置导入器（幂等）。
 * 注意任务导入器顺序：专用识别器（B 站）在前，兜底的文本清单导入器在后，
 * 这样粘贴 B 站链接时不会被文本导入器抢先匹配。
 */
export function registerBuiltinImporters(): void {
  importerRegistry.registerTaskImporter(bilibiliTaskImporter);
  importerRegistry.registerTaskImporter(localCourseTaskImporter);
  importerRegistry.registerTaskImporter(textPlanTaskImporter);
  for (const descriptor of defaultFileImporters) {
    importerRegistry.registerFileImporter(descriptor);
  }
}
