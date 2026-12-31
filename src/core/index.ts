/**
 * ============================================================================
 * [PART P20–P24 · Core Kernel Exports]  src/core/index.ts
 * ----------------------------------------------------------------------------
 * 职责：统一导出 Study Studio v2.0 模块化基座内核（事件总线、学习上下文、
 *       插件注册表、导入器注册表、插件错误边界），供视图与插件从单一路径引用。
 * ============================================================================
 */

export * from './eventBus';
export * from './studyContext';
export * from './pluginRegistry';
export * from './importerRegistry';
export * from './PluginErrorBoundary';
