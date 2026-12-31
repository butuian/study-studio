/**
 * ============================================================================
 * [PART P20 · Typed Study Event Bus]  src/core/eventBus.ts
 * ----------------------------------------------------------------------------
 * 职责：基于 StudyEventMap 的强类型发布/订阅总线，是插件、核心视图与 DSH
 *       Bridge 之间唯一的解耦通信通道。
 * 稳定性：单个订阅者抛错会被就地捕获并记录，绝不影响其它订阅者与主程序。
 * ============================================================================
 */

import type { StudyEventMap } from '../types/plugin';

/** 某个事件对应的处理器类型 */
export type StudyEventHandler<K extends keyof StudyEventMap> = (payload: StudyEventMap[K]) => void;

/** 内部存储使用宽松签名，对外 API 由泛型约束保证严格类型 */
type AnyEventHandler = (payload: never) => void;

export class StudyEventBus {
  private readonly listeners = new Map<keyof StudyEventMap, Set<AnyEventHandler>>();

  /** 订阅事件；返回取消订阅函数（便于在 React effect 中直接 return） */
  on<K extends keyof StudyEventMap>(event: K, handler: StudyEventHandler<K>): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set<AnyEventHandler>();
      this.listeners.set(event, bucket);
    }
    bucket.add(handler as AnyEventHandler);
    return () => this.off(event, handler);
  }

  /** 仅触发一次的事件订阅；返回取消订阅函数 */
  once<K extends keyof StudyEventMap>(event: K, handler: StudyEventHandler<K>): () => void {
    const wrapped: StudyEventHandler<K> = (payload) => {
      this.off(event, wrapped);
      handler(payload);
    };
    return this.on(event, wrapped);
  }

  /** 取消订阅 */
  off<K extends keyof StudyEventMap>(event: K, handler: StudyEventHandler<K>): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    bucket.delete(handler as AnyEventHandler);
    if (bucket.size === 0) this.listeners.delete(event);
  }

  /** 广播事件；对监听器快照迭代并逐个隔离异常 */
  emit<K extends keyof StudyEventMap>(event: K, payload: StudyEventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;
    for (const listener of [...bucket]) {
      try {
        (listener as StudyEventHandler<K>)(payload);
      } catch (error) {
        console.error(`[studyEventBus] 事件 "${String(event)}" 的订阅者执行失败：`, error);
      }
    }
  }

  /** 当前某事件的订阅者数量（用于调试与诊断） */
  listenerCount<K extends keyof StudyEventMap>(event: K): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

/** 全局事件总线单例 */
export const studyEventBus = new StudyEventBus();
