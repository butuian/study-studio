/**
 * ============================================================================
 * [PART P22 · Plugin Registry]  src/core/pluginRegistry.ts
 * ----------------------------------------------------------------------------
 * 职责：统一管理内置插件定义与磁盘用户插件记录的注册表。提供清单查询、
 *       插槽过滤、变更订阅与 React Hook，是侧边栏/放映室/工作台挂载插件的唯一数据源。
 * ============================================================================
 */

import { useMemo, useSyncExternalStore } from 'react';
import type {
  PluginSlotId,
  StudyPluginDefinition,
  StudyPluginManifest,
  UserPluginRecord,
} from '../types/plugin';

/** 插件开关映射：显式开关 > manifest.defaultEnabled > 内置插件默认开启 */
export type PluginEnabledMap = Record<string, boolean>;

/** 注册表对外返回的统一插件条目 */
export interface RegisteredPlugin {
  manifest: StudyPluginManifest;
  /** 'builtin' 来自代码注册；'user' 来自磁盘扫描 */
  origin: 'builtin' | 'user';
  enabled: boolean;
  /** 仅内置插件存在：包含各插槽渲染函数 */
  definition?: StudyPluginDefinition;
  /** 仅用户插件存在：磁盘路径、entryUrl、有效性等 */
  record?: UserPluginRecord;
}

function resolveEnabled(manifest: StudyPluginManifest, enabledMap: PluginEnabledMap): boolean {
  const explicit = enabledMap[manifest.id];
  if (typeof explicit === 'boolean') return explicit;
  if (typeof manifest.defaultEnabled === 'boolean') return manifest.defaultEnabled;
  return manifest.builtin === true;
}

export class PluginRegistry {
  private readonly builtins = new Map<string, StudyPluginDefinition>();
  private readonly userRecords = new Map<string, UserPluginRecord>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;

  /** 注册（或同名覆盖）一个内置插件定义 */
  registerBuiltin(definition: StudyPluginDefinition): void {
    this.builtins.set(definition.manifest.id, definition);
    this.notify();
  }

  /** 用主进程扫描到的最新用户插件列表整体替换磁盘插件快照 */
  syncUserPlugins(records: UserPluginRecord[]): void {
    this.userRecords.clear();
    for (const record of records) {
      this.userRecords.set(record.manifest.id, record);
    }
    this.notify();
  }

  /** 查询全部插件（内置在前、用户在后；含被禁用的与无效的用户插件，便于工作台展示） */
  listAll(enabledMap: PluginEnabledMap = {}): RegisteredPlugin[] {
    const entries: RegisteredPlugin[] = [];
    const seenIds = new Set<string>();

    for (const definition of this.builtins.values()) {
      const { manifest } = definition;
      seenIds.add(manifest.id);
      entries.push({
        manifest,
        origin: 'builtin',
        enabled: resolveEnabled(manifest, enabledMap),
        definition,
      });
    }

    for (const record of this.userRecords.values()) {
      const { manifest } = record;
      if (seenIds.has(manifest.id)) continue; // 内置插件 id 优先，防止用户插件遮蔽核心能力
      entries.push({
        manifest,
        origin: 'user',
        enabled: resolveEnabled(manifest, enabledMap),
        record,
      });
    }

    return entries;
  }

  /** 按插槽过滤：仅返回已启用且可安全挂载的插件 */
  getBySlot(slot: PluginSlotId, enabledMap: PluginEnabledMap = {}): RegisteredPlugin[] {
    return this.listAll(enabledMap).filter((entry) => {
      if (!entry.enabled || !entry.manifest.slots.includes(slot)) return false;
      return entry.origin === 'builtin' || entry.record?.valid === true;
    });
  }

  /** 按 id 取内置插件定义（用于挂载 sidebar / toolbar 等渲染插槽） */
  getDefinition(pluginId: string): StudyPluginDefinition | undefined {
    return this.builtins.get(pluginId);
  }

  /** 订阅注册表变更（注册内置插件、同步用户插件时触发）；返回取消订阅函数 */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 单调递增的版本号，供 useSyncExternalStore 作为稳定快照 */
  getVersion(): number {
    return this.revision;
  }

  private notify(): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('[pluginRegistry] 变更订阅者执行失败：', error);
      }
    }
  }
}

/** 全局插件注册表单例 */
export const pluginRegistry = new PluginRegistry();

const EMPTY_ENABLED_MAP: PluginEnabledMap = {};

const subscribeRegistry = (listener: () => void): (() => void) => pluginRegistry.subscribe(listener);
const getRegistryVersion = (): number => pluginRegistry.getVersion();

/** React Hook：随注册表变更自动重渲染，返回合并并标注启用状态的全部插件 */
export function useRegisteredPlugins(enabledMap: PluginEnabledMap = EMPTY_ENABLED_MAP): RegisteredPlugin[] {
  const version = useSyncExternalStore(subscribeRegistry, getRegistryVersion, getRegistryVersion);
  return useMemo(() => pluginRegistry.listAll(enabledMap), [enabledMap, version]);
}
