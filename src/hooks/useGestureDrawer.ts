import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { projectMomentum, rubberBand } from '../lib/motion';

export interface UseGestureDrawerOptions {
  minWidth: number;
  maxWidth: number;
  defaultWidth: number;
  initialOpen?: boolean;
}

export interface DrawerDragHandlers {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
}

export interface UseGestureDrawerReturn {
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  width: number;
  isDragging: boolean;
  dragHandlers: DrawerDragHandlers;
  toggle: () => void;
}

interface PointerSample {
  x: number;
  t: number;
}

/**
 * [PART P11b · Pointer-Capture Gesture Drawer Hook]  useGestureDrawer.ts
 * 职责：右侧 AI 抽屉的 1:1 拖拽调宽与惯性甩动收起手势，持久化宽度至 localStorage。
 */
const STORAGE_KEY = 'study-studio:ai-drawer-width';
const VELOCITY_WINDOW_MS = 110;
const STALE_PAUSE_MS = 90;
const MIN_MAIN_STAGE_PX = 340;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readStoredWidth(minWidth: number, maxWidth: number, defaultWidth: number): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return clamp(defaultWidth, minWidth, maxWidth);
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return clamp(Math.round(parsed), minWidth, maxWidth);
    }
  } catch {
    // ignore storage access issues
  }
  return clamp(defaultWidth, minWidth, maxWidth);
}

/**
 * Fluid 1:1 pointer-capture gesture drawer hook:
 * - Preserves pointer grabOffset so dragging never snaps to handle center
 * - Tracks recent velocity history and projects landing point with projectMomentum
 * - Applies progressive rubberBand resistance past min/max bounds
 * - Interruptible mid-rebound at any frame
 */
export function useGestureDrawer({
  minWidth,
  maxWidth,
  defaultWidth,
  initialOpen = false,
}: UseGestureDrawerOptions): UseGestureDrawerReturn {
  const [open, setOpen] = useState<boolean>(initialOpen);
  const [width, setWidth] = useState<number>(() =>
    readStoredWidth(minWidth, maxWidth, defaultWidth)
  );
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const widthRef = useRef(width);
  const lastValidWidthRef = useRef(width);
  const activePointerIdRef = useRef<number | null>(null);
  const grabOffsetRef = useRef<number>(0);
  const rawWidthRef = useRef<number>(width);
  const samplesRef = useRef<PointerSample[]>([]);
  const settleRafRef = useRef<number | null>(null);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  const getEffectiveMax = useCallback(() => {
    const viewportCap = Math.max(minWidth, window.innerWidth - MIN_MAIN_STAGE_PX);
    return Math.min(maxWidth, viewportCap);
  }, [maxWidth, minWidth]);

  const cancelSettle = useCallback(() => {
    if (settleRafRef.current !== null) {
      window.cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = null;
    }
  }, []);

  /**
   * Smooth critically-damped spring settle when rebounding from rubber-band bounds.
   * Can be interrupted on any frame by grabbing the handle again.
   */
  const animateWidthTo = useCallback(
    (targetWidth: number, initialVelocityPxPerSec = 0) => {
      cancelSettle();
      const target = Math.round(targetWidth);
      const start = widthRef.current;
      if (Math.abs(target - start) < 0.5) {
        widthRef.current = target;
        setWidth(target);
        return;
      }

      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        widthRef.current = target;
        setWidth(target);
        return;
      }

      // Critically damped spring: stiffness = omega^2, damping = 2 * omega
      const omega = 18;
      const stiffness = omega * omega;
      const damping = 2 * omega;

      let x = start;
      let v = initialVelocityPxPerSec;
      let lastTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min((now - lastTime) / 1000, 0.032);
        lastTime = now;

        const force = -stiffness * (x - target) - damping * v;
        v += force * dt;
        x += v * dt;

        if (Math.abs(target - x) < 0.45 && Math.abs(v) < 8) {
          widthRef.current = target;
          setWidth(target);
          settleRafRef.current = null;
          return;
        }

        widthRef.current = x;
        setWidth(x);
        settleRafRef.current = window.requestAnimationFrame(step);
      };

      settleRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelSettle]
  );

  // Keep drawer width safely inside bounds when window resizes
  useEffect(() => {
    const onResize = () => {
      if (activePointerIdRef.current !== null) return;
      const effMax = getEffectiveMax();
      if (widthRef.current > effMax) {
        const clamped = clamp(Math.round(widthRef.current), minWidth, effMax);
        widthRef.current = clamped;
        lastValidWidthRef.current = clamped;
        setWidth(clamped);
      }
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelSettle();
    };
  }, [cancelSettle, getEffectiveMax, minWidth]);

  const computeHorizontalVelocity = useCallback((now: number): number => {
    const samples = samplesRef.current;
    if (samples.length < 2) return 0;
    const latest = samples[samples.length - 1];
    // If the pointer stopped moving briefly before release, treat velocity as 0
    if (now - latest.t > STALE_PAUSE_MS) return 0;

    // Pick the earliest sample still within our velocity window
    let anchor = samples[0];
    for (let i = samples.length - 2; i >= 0; i -= 1) {
      anchor = samples[i];
      if (latest.t - anchor.t >= 35) break;
    }

    const dtMs = latest.t - anchor.t;
    if (dtMs <= 4) return 0;
    // px/s; positive means moving rightward (shrinking/closing the right drawer)
    return ((latest.x - anchor.x) / dtMs) * 1000;
  }, []);

  const persistWidth = useCallback((finalWidth: number) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(Math.round(finalWidth)));
    } catch {
      // ignore storage errors
    }
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      cancelSettle();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture is unavailable
      }

      activePointerIdRef.current = e.pointerId;
      const currentLiveWidth = widthRef.current;
      const drawerLeftEdge = window.innerWidth - currentLiveWidth;
      // Preserve exact pointer grab offset relative to the drawer's left edge
      grabOffsetRef.current = e.clientX - drawerLeftEdge;
      rawWidthRef.current = currentLiveWidth;
      samplesRef.current = [{ x: e.clientX, t: performance.now() }];
      setIsDragging(true);
    },
    [cancelSettle]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      const now = performance.now();

      const samples = samplesRef.current;
      samples.push({ x: e.clientX, t: now });
      while (samples.length > 2 && now - samples[0].t > VELOCITY_WINDOW_MS) {
        samples.shift();
      }
      if (samples.length > 10) {
        samples.splice(0, samples.length - 10);
      }

      const desiredLeftEdge = e.clientX - grabOffsetRef.current;
      const rawWidth = window.innerWidth - desiredLeftEdge;
      rawWidthRef.current = rawWidth;

      const effectiveMax = getEffectiveMax();
      let displayWidth = rawWidth;

      if (rawWidth > effectiveMax) {
        displayWidth = effectiveMax + rubberBand(rawWidth - effectiveMax, 160, 0.52);
      } else if (rawWidth < minWidth) {
        displayWidth = minWidth + rubberBand(rawWidth - minWidth, 210, 0.62);
      } else {
        lastValidWidthRef.current = Math.round(rawWidth);
      }

      widthRef.current = displayWidth;
      setWidth(displayWidth);
    },
    [getEffectiveMax, minWidth]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      activePointerIdRef.current = null;

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }

      setIsDragging(false);

      const effectiveMax = getEffectiveMax();
      const rawWidth = rawWidthRef.current;

      if (cancelled) {
        const fallback = clamp(lastValidWidthRef.current, minWidth, effectiveMax);
        animateWidthTo(fallback, 0);
        return;
      }

      const now = performance.now();
      const vx = computeHorizontalVelocity(now); // +px/s rightward (toward closing)
      const widthVelocity = -vx; // +px/s widening, -px/s narrowing
      const projectedWidth = projectMomentum(rawWidth, widthVelocity, 0.996);

      // Rightward flick or dragged well past minWidth -> snap close cleanly
      const shouldSnapClose =
        projectedWidth < minWidth - 95 ||
        rawWidth < minWidth - 80 ||
        (vx > 540 && projectedWidth < minWidth + 16);

      if (shouldSnapClose) {
        const restoreWidth = clamp(lastValidWidthRef.current, minWidth, effectiveMax);
        setOpen(false);
        widthRef.current = restoreWidth;
        setWidth(restoreWidth);
        persistWidth(restoreWidth);
        return;
      }

      const clampedTarget = clamp(Math.round(rawWidth), minWidth, effectiveMax);
      lastValidWidthRef.current = clampedTarget;
      persistWidth(clampedTarget);

      if (Math.abs(widthRef.current - clampedTarget) > 0.5) {
        animateWidthTo(clampedTarget, clamp(widthVelocity * 0.45, -1400, 1400));
      } else {
        widthRef.current = clampedTarget;
        setWidth(clampedTarget);
      }
    },
    [animateWidthTo, computeHorizontalVelocity, getEffectiveMax, minWidth, persistWidth]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      finishDrag(e, false);
    },
    [finishDrag]
  );

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      finishDrag(e, true);
    },
    [finishDrag]
  );

  const toggle = useCallback(() => {
    cancelSettle();
    setOpen((prev) => !prev);
  }, [cancelSettle]);

  const dragHandlers = useMemo<DrawerDragHandlers>(
    () => ({
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    }),
    [onPointerDown, onPointerMove, onPointerUp, onPointerCancel]
  );

  return useMemo(
    () => ({
      open,
      setOpen,
      width,
      isDragging,
      dragHandlers,
      toggle,
    }),
    [open, width, isDragging, dragHandlers, toggle]
  );
}
