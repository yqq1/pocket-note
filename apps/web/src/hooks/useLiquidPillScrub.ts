import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  computeLiquidPillState,
  pointerXToPosition,
  resolveReleaseIndex,
  stepCriticallyDamped,
  type SlotRect,
} from '../lib/pill-motion';
import { prefersReducedMotion } from './useReducedMotion';

export interface PillSelectOrigin {
  x: number;
  y: number;
}

interface UseLiquidPillScrubOptions {
  count: number;
  activeIndex: number;
  disabled?: boolean;
  onSelect: (index: number, origin?: PillSelectOrigin) => void;
}

const DRAG_THRESHOLD_PX = 6;

/**
 * Binds liquid 1:1 follow-finger scrubbing and critically damped click transitions
 * to any role="radiogroup" segmented/pill control.
 */
export function useLiquidPillScrub({
  count,
  activeIndex,
  disabled = false,
  onSelect,
}: UseLiquidPillScrubOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const slotsRef = useRef<SlotRect[]>([]);
  const positionRef = useRef(activeIndex);
  const destinationRef = useRef<number | null>(null);
  const rafRef = useRef(0);
  const initializedRef = useRef(false);
  const suppressClickUntilRef = useRef(0);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startIndex: number;
    dragging: boolean;
    lastPos: number;
    lastTime: number;
    velocity: number;
  } | null>(null);

  const measureSlots = useCallback((): SlotRect[] => {
    const slots: SlotRect[] = [];
    for (let i = 0; i < count; i += 1) {
      const el = itemRefs.current[i];
      if (!el) return slotsRef.current;
      // Use offsetLeft/offsetWidth so parent transform: scale() during modal open doesn't distort measurements
      slots.push({ left: el.offsetLeft, width: el.offsetWidth });
    }
    slotsRef.current = slots;
    return slots;
  }, [count]);

  const paint = useCallback((nextPos: number) => {
    positionRef.current = nextPos;
    const slots = slotsRef.current.length === count ? slotsRef.current : measureSlots();
    const thumb = thumbRef.current;
    if (!thumb || slots.length !== count) return;

    const state = computeLiquidPillState(nextPos, slots);
    thumb.style.setProperty('--pill-x', `${state.left.toFixed(2)}px`);
    thumb.style.setProperty('--pill-w', `${state.width.toFixed(2)}px`);

    for (let i = 0; i < count; i += 1) {
      const btn = itemRefs.current[i];
      if (!btn) continue;
      const p = state.proximities[i] ?? 0;
      btn.style.setProperty('--p', p.toFixed(4));
    }
  }, [count, measureSlots]);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== 0) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    destinationRef.current = null;
  }, []);

  const settle = useCallback(
    (target: number, velocity = 0) => {
      if (destinationRef.current === target && rafRef.current !== 0) return;
      stopAnimation();

      const distance = target - positionRef.current;
      if (prefersReducedMotion() || Math.abs(distance) < 0.0005) {
        paint(target);
        return;
      }

      destinationRef.current = target;
      const startTime = performance.now();
      const tick = (now: number) => {
        const elapsedSec = Math.max(0, now - startTime) / 1000;
        const step = stepCriticallyDamped(target, distance, velocity, elapsedSec, 24);
        paint(step.value);
        if (step.done) {
          rafRef.current = 0;
          destinationRef.current = null;
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [paint, stopAnimation],
  );

  // Sync on mount and activeIndex changes
  useLayoutEffect(() => {
    measureSlots();
    if (!initializedRef.current) {
      initializedRef.current = true;
      paint(activeIndex);
      return;
    }
    if (dragRef.current?.dragging) return;
    settle(activeIndex);
  }, [activeIndex, measureSlots, paint, settle]);

  // Keep slot metrics synced on resize/orientation changes
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measureSlots();
      if (!dragRef.current?.dragging) {
        stopAnimation();
        paint(activeIndexRef.current);
      }
    });
    ro.observe(container);
    return () => {
      ro.disconnect();
    };
  }, [measureSlots, paint, stopAnimation]);

  // Cleanup animation frame on unmount (React StrictMode safe)
  useEffect(() => {
    return () => {
      stopAnimation();
    };
  }, [stopAnimation]);

  const toLocalX = (clientX: number): number => {
    const container = containerRef.current;
    if (!container) return 0;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    // Compensate for any parent transform: scale() so pointer mapping matches offsetLeft/offsetWidth
    const scaleX = container.offsetWidth > 0 ? rect.width / container.offsetWidth : 1;
    return (clientX - rect.left) / (scaleX || 1);
  };

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (disabledRef.current || !e.isPrimary) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      measureSlots();
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startIndex: activeIndexRef.current,
        dragging: false,
        lastPos: positionRef.current,
        lastTime: e.timeStamp,
        velocity: 0,
      };
    },
    [measureSlots],
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const dx = e.clientX - drag.startX;
      if (!drag.dragging) {
        if (Math.abs(dx) < DRAG_THRESHOLD_PX) return;
        drag.dragging = true;
        stopAnimation();
        containerRef.current?.setAttribute('data-scrubbing', 'true');
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore environments that do not support pointer capture
        }
        drag.lastPos = pointerXToPosition(toLocalX(e.clientX), slotsRef.current);
        drag.lastTime = e.timeStamp;
        drag.velocity = 0;
      }

      e.stopPropagation();
      const nextPos = pointerXToPosition(toLocalX(e.clientX), slotsRef.current);
      const dtSec = Math.max(0.001, (e.timeStamp - drag.lastTime) / 1000);
      const instantVel = (nextPos - drag.lastPos) / dtSec;
      drag.velocity = dtSec > 0.08 ? instantVel : drag.velocity * 0.35 + instantVel * 0.65;
      drag.lastPos = nextPos;
      drag.lastTime = e.timeStamp;

      if (prefersReducedMotion()) {
        paint(Math.round(nextPos));
      } else {
        paint(nextPos);
      }
    },
    [paint, stopAnimation],
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragRef.current = null;

      if (!drag.dragging) return;
      e.stopPropagation();
      containerRef.current?.removeAttribute('data-scrubbing');
      suppressClickUntilRef.current = performance.now() + 260;

      if (cancelled || disabledRef.current) {
        settle(activeIndexRef.current);
        return;
      }

      const finalPos = pointerXToPosition(toLocalX(e.clientX), slotsRef.current);
      const releaseVel = e.timeStamp - drag.lastTime < 80 ? drag.velocity : 0;
      const targetIndex = resolveReleaseIndex(
        finalPos,
        drag.startIndex,
        releaseVel,
        count,
      );

      settle(targetIndex, releaseVel);
      if (targetIndex !== activeIndexRef.current) {
        onSelectRef.current(targetIndex, { x: e.clientX, y: e.clientY });
      }
    },
    [count, settle],
  );

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => finishDrag(e, false),
    [finishDrag],
  );

  const handlePointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => finishDrag(e, true),
    [finishDrag],
  );

  const handleClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const getItemRef = useCallback(
    (index: number) => (el: HTMLButtonElement | null) => {
      itemRefs.current[index] = el;
    },
    [],
  );

  const focusItem = useCallback((index: number) => {
    itemRefs.current[index]?.focus();
  }, []);

  const getItemCenter = useCallback((index: number): PillSelectOrigin | undefined => {
    const el = itemRefs.current[index];
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, []);

  return {
    containerRef,
    thumbRef,
    getItemRef,
    focusItem,
    getItemCenter,
    containerHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onClickCapture: handleClickCapture,
    },
  };
}
