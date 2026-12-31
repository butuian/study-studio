/**
 * ============================================================================
 * [PART P21 · Active Study Context]  src/core/studyContext.ts
 * ----------------------------------------------------------------------------
 * 职责：维护「用户此刻在学什么」的全局上下文（ActiveStudyContextState），
 *       提供局部更新器并在每次变化时广播 context:changed 事件。
 * DSH 联动：仅当 <StudyContextProvider dshAutoSync> 为 true 时，才以 400ms
 *       节流向 window.study.syncActiveContext 推送；未开启时完全静默。
 * ============================================================================
 */

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ActiveStudyContextState } from '../types/plugin';
import { studyEventBus } from './eventBus';

/** DSH 上下文同步的节流窗口（毫秒） */
const DSH_SYNC_THROTTLE_MS = 400;
const DEFAULT_ACTIVE_NAV = 'plan';

export interface StudyContextValue {
  activeContext: ActiveStudyContextState;
  setActiveNav: (activeNav: string) => void;
  setActiveTask: (activeTask: ActiveStudyContextState['activeTask']) => void;
  setActiveLesson: (activeLesson: ActiveStudyContextState['activeLesson']) => void;
  setActivePdf: (activePdf: ActiveStudyContextState['activePdf']) => void;
}

export interface StudyContextProviderProps {
  children: ReactNode;
  /** 仅当为 true 时才节流同步上下文到 DSH；默认 false */
  dshAutoSync?: boolean;
  /** 可选初始上下文（用于恢复或测试注入） */
  initialState?: Partial<ActiveStudyContextState>;
}

function createInitialContext(initialState?: Partial<ActiveStudyContextState>): ActiveStudyContextState {
  return {
    activeNav: initialState?.activeNav ?? DEFAULT_ACTIVE_NAV,
    activeTask: initialState?.activeTask,
    activeLesson: initialState?.activeLesson,
    activePdf: initialState?.activePdf,
    updatedAt: initialState?.updatedAt ?? new Date().toISOString(),
  };
}

const StudyContext = createContext<StudyContextValue | null>(null);

export function StudyContextProvider({
  children,
  dshAutoSync = false,
  initialState,
}: StudyContextProviderProps) {
  const [activeContext, setActiveContext] = useState<ActiveStudyContextState>(() =>
    createInitialContext(initialState),
  );

  /** 同步保存最新快照，避免连续更新读到过期的闭包状态 */
  const latestRef = useRef(activeContext);

  const dshAutoSyncRef = useRef(dshAutoSync);
  const prevAutoSyncRef = useRef(dshAutoSync);
  const pendingSyncRef = useRef<ActiveStudyContextState | null>(null);
  const lastSyncAtRef = useRef(0);
  const syncTimerRef = useRef<number | null>(null);

  const clearSyncTimer = useCallback(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
  }, []);

  /** 立即推送挂起的最新快照（节流窗口到期或首次调用时） */
  const flushDshSync = useCallback(() => {
    syncTimerRef.current = null;
    if (!dshAutoSyncRef.current) {
      pendingSyncRef.current = null;
      return;
    }
    const next = pendingSyncRef.current;
    if (!next) return;
    pendingSyncRef.current = null;
    lastSyncAtRef.current = Date.now();
    try {
      const task = window.study?.syncActiveContext?.(next);
      if (task) {
        void task.catch((error: unknown) => {
          console.warn('[studyContext] 同步学习上下文到 DSH 失败：', error);
        });
      }
    } catch (error) {
      console.warn('[studyContext] 同步学习上下文到 DSH 失败：', error);
    }
  }, []);

  /** 前缘立即发送 + 窗口内合并，窗口结束时补发最新值（trailing） */
  const requestDshSync = useCallback(
    (next: ActiveStudyContextState) => {
      if (!dshAutoSyncRef.current || typeof window === 'undefined') return;
      pendingSyncRef.current = next;
      const elapsed = Date.now() - lastSyncAtRef.current;
      if (elapsed >= DSH_SYNC_THROTTLE_MS) {
        clearSyncTimer();
        flushDshSync();
        return;
      }
      if (syncTimerRef.current === null) {
        syncTimerRef.current = window.setTimeout(flushDshSync, DSH_SYNC_THROTTLE_MS - elapsed);
      }
    },
    [clearSyncTimer, flushDshSync],
  );

  const commit = useCallback(
    (patch: Partial<ActiveStudyContextState>) => {
      const next: ActiveStudyContextState = {
        ...latestRef.current,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      latestRef.current = next;
      setActiveContext(next);
      studyEventBus.emit('context:changed', next);
      requestDshSync(next);
    },
    [requestDshSync],
  );

  const setActiveNav = useCallback((activeNav: string) => commit({ activeNav }), [commit]);
  const setActiveTask = useCallback(
    (activeTask: ActiveStudyContextState['activeTask']) => commit({ activeTask }),
    [commit],
  );
  const setActiveLesson = useCallback(
    (activeLesson: ActiveStudyContextState['activeLesson']) => commit({ activeLesson }),
    [commit],
  );
  const setActivePdf = useCallback(
    (activePdf: ActiveStudyContextState['activePdf']) => commit({ activePdf }),
    [commit],
  );

  /** 开关切换：开启时补推一次当前上下文，关闭时取消待发送队列 */
  useEffect(() => {
    dshAutoSyncRef.current = dshAutoSync;
    const wasEnabled = prevAutoSyncRef.current;
    prevAutoSyncRef.current = dshAutoSync;
    if (dshAutoSync && !wasEnabled) {
      requestDshSync(latestRef.current);
    } else if (!dshAutoSync && wasEnabled) {
      pendingSyncRef.current = null;
      clearSyncTimer();
    }
  }, [dshAutoSync, requestDshSync, clearSyncTimer]);

  /** 卸载时清理未触发的节流定时器 */
  useEffect(() => clearSyncTimer, [clearSyncTimer]);

  const value = useMemo<StudyContextValue>(
    () => ({ activeContext, setActiveNav, setActiveTask, setActiveLesson, setActivePdf }),
    [activeContext, setActiveNav, setActiveTask, setActiveLesson, setActivePdf],
  );

  return createElement(StudyContext.Provider, { value }, children);
}

export function useStudyContext(): StudyContextValue {
  const value = useContext(StudyContext);
  if (!value) {
    throw new Error('useStudyContext 必须在 <StudyContextProvider> 内部使用。');
  }
  return value;
}
