import type { Transition } from 'motion/react';

/**
 * Motion tokens aligned with apple-design, emil-design-eng, animate, and choreograph:
 * - Strong custom ease-out for entrances/exits (never built-in ease-in)
 * - Critically damped springs for default UI motion (no overshoot)
 * - Slight under-damped spring reserved for flick/momentum gestures
 * - Non-uniform choreography offsets capped well under 300ms
 */

export const EASE_OUT_STRONG: [number, number, number, number] = [0.23, 1, 0.32, 1];
export const EASE_IN_OUT_SMOOTH: [number, number, number, number] = [0.4, 0, 0.2, 1];

export const SPRING_CRISP: Transition = {
  type: 'spring',
  visualDuration: 0.28,
  bounce: 0,
};

export const SPRING_DRAWER: Transition = {
  type: 'spring',
  visualDuration: 0.34,
  bounce: 0,
};

export const SPRING_FLICK: Transition = {
  type: 'spring',
  visualDuration: 0.36,
  bounce: 0.14,
};

export const SPRING_PILL: Transition = {
  type: 'spring',
  visualDuration: 0.24,
  bounce: 0,
};

export const POPOVER_ENTER: Transition = {
  duration: 0.19,
  ease: EASE_OUT_STRONG,
};

export const POPOVER_EXIT: Transition = {
  duration: 0.14,
  ease: EASE_OUT_STRONG,
};

export const VIEW_SWAP_TRANSITION: Transition = {
  duration: 0.22,
  ease: EASE_OUT_STRONG,
};

/**
 * Non-uniform delays (shrinking gaps, never uniform metronome)
 * Total group arrival stays well inside 300ms budget.
 */
export const NON_UNIFORM_STAGGER = [0, 0.035, 0.065, 0.09, 0.11] as const;

export function getStaggerDelay(index: number): number {
  if (index < NON_UNIFORM_STAGGER.length) return NON_UNIFORM_STAGGER[index];
  return 0.11 + Math.min(index - NON_UNIFORM_STAGGER.length + 1, 4) * 0.015;
}

/**
 * Apple WWDC 2018 momentum projection formula:
 * projects landing position given release velocity (px/s) and deceleration rate.
 */
export function projectMomentum(
  current: number,
  velocityPxPerSec: number,
  decelerationRate = 0.998
): number {
  return current + ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Progressive rubber-band resistance beyond min/max bounds.
 */
export function rubberBand(offset: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  const sign = Math.sign(offset);
  const abs = Math.abs(offset);
  return sign * ((abs * dimension * constant) / (dimension + constant * abs));
}
