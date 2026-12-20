export interface SlotRect {
  left: number;
  width: number;
}

export interface LiquidPillState {
  left: number;
  width: number;
  proximities: number[];
}

const STRETCH_COEFFICIENT = 0.32;
const FLICK_VELOCITY_THRESHOLD = 2.2; // items / sec
const FLICK_MIN_DISTANCE = 0.15; // items

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function interpolateEdge(
  position: number,
  slots: readonly SlotRect[],
  edge: 'left' | 'right',
): number {
  const count = slots.length;
  if (count === 0) return 0;
  const bounded = clamp(position, 0, count - 1);
  if (count === 1) {
    const s = slots[0]!;
    return edge === 'left' ? s.left : s.left + s.width;
  }

  const start = Math.min(count - 2, Math.floor(bounded));
  const phase = bounded - start;
  const a = slots[start]!;
  const b = slots[start + 1]!;
  const aVal = edge === 'left' ? a.left : a.left + a.width;
  const bVal = edge === 'left' ? b.left : b.left + b.width;
  return aVal + (bVal - aVal) * phase;
}

/**
 * Pure geometry & liquid-stretch calculation for segmented pill controls.
 * Supports both equal-width and unequal-width options (e.g. "跟随系统" vs "浅色").
 */
export function computeLiquidPillState(
  position: number,
  slots: readonly SlotRect[],
): LiquidPillState {
  const count = slots.length;
  if (count === 0) {
    return { left: 0, width: 0, proximities: [] };
  }
  const bounded = clamp(position, 0, count - 1);
  if (count === 1) {
    return { left: slots[0]!.left, width: slots[0]!.width, proximities: [1] };
  }

  const start = Math.min(count - 2, Math.floor(bounded));
  const phase = bounded - start;
  const stretch = STRETCH_COEFFICIENT * phase * (1 - phase);
  const tailPos = Math.max(0, start + phase - stretch);
  const headPos = Math.min(count - 1, start + phase + stretch);

  const left = interpolateEdge(tailPos, slots, 'left');
  const right = interpolateEdge(headPos, slots, 'right');

  const proximities = slots.map((_, i) =>
    Math.max(0, 1 - Math.abs(bounded - i)),
  );

  return {
    left,
    width: Math.max(0, right - left),
    proximities,
  };
}

/**
 * Converts a pointer coordinate (relative to the container's left edge) into
 * a continuous option index across option centers.
 */
export function pointerXToPosition(
  localX: number,
  slots: readonly SlotRect[],
): number {
  const count = slots.length;
  if (count <= 1) return 0;

  const centers = slots.map((s) => s.left + s.width / 2);
  if (localX <= centers[0]!) return 0;
  if (localX >= centers[count - 1]!) return count - 1;

  for (let i = 0; i < count - 1; i += 1) {
    const c0 = centers[i]!;
    const c1 = centers[i + 1]!;
    if (localX >= c0 && localX <= c1) {
      const span = c1 - c0;
      return span > 0 ? i + (localX - c0) / span : i;
    }
  }
  return count - 1;
}

/**
 * Resolves the target option index when a user releases a drag gesture.
 * A fast flick steps one option in the flick direction; otherwise snaps to nearest.
 */
export function resolveReleaseIndex(
  position: number,
  startIndex: number,
  velocityItemsPerSec: number,
  count: number,
): number {
  if (count <= 1) return 0;
  const boundedStart = clamp(startIndex, 0, count - 1);
  const boundedPos = clamp(position, 0, count - 1);
  const delta = boundedPos - boundedStart;

  if (
    Math.abs(velocityItemsPerSec) >= FLICK_VELOCITY_THRESHOLD &&
    Math.abs(delta) >= FLICK_MIN_DISTANCE
  ) {
    const step = velocityItemsPerSec > 0 ? 1 : -1;
    return clamp(boundedStart + step, 0, count - 1);
  }

  return clamp(Math.round(boundedPos), 0, count - 1);
}

/**
 * Critically damped spring step matching pager-motion.ts (zero overshoot).
 */
export function stepCriticallyDamped(
  target: number,
  distance: number,
  velocity: number,
  elapsedSec: number,
  omega = 24,
): { value: number; done: boolean } {
  if (elapsedSec >= 0.38 || Math.abs(distance) < 0.0005) {
    return { value: target, done: true };
  }
  const rate = distance !== 0 ? Math.min(omega, Math.max(0, velocity / distance)) : 0;
  const remaining = distance * (1 + (omega - rate) * elapsedSec) * Math.exp(-omega * elapsedSec);
  if (Math.abs(remaining) < 0.0005) {
    return { value: target, done: true };
  }
  return { value: target - remaining, done: false };
}
