import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPagerMotion } from '../lib/pager-motion';
import { prefersReducedMotion } from './useReducedMotion';
import { findTouchById, gestureCoordinator } from '../lib/gesture-coordinator';

const MOBILE_MQ = '(max-width: 767px)';
const EDGE_GUARD_PX = 20;
const LOCK_THRESHOLD_PX = 8;
const SNAP_DISTANCE_RATIO = 0.11;
const MAX_SNAP_DISTANCE_PX = 44;
const MIN_FLICK_PX = 22;
const SNAP_VELOCITY_PX_PER_MS = 0.35;
const RUBBER_BAND_FACTOR = 0.22;
const MAX_OVERSCROLL_PX = 48;

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(MOBILE_MQ).matches : false,
  );

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_MQ);
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

interface UseMobilePagerOptions {
  enabled: boolean;
  activeIndex: number;
  pageCount: number;
  disabled: boolean;
  onChangeIndex: (next: number) => void;
}

function isInteractiveInput(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [data-pager-ignore]'),
  );
}

/**
 * Native-feeling 1:1 follow-finger horizontal pager for mobile (< 768px).
 * Mutates track transform and dots progress CSS variable directly via rAF during drag
 * so swiping stays 60/120fps without triggering React list re-renders.
 */
export function useMobilePager({
  enabled,
  activeIndex,
  pageCount,
  disabled,
  onChangeIndex,
}: UseMobilePagerOptions) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLElement>(null);

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const onChangeRef = useRef(onChangeIndex);
  onChangeRef.current = onChangeIndex;

  const motionRef = useRef<ReturnType<typeof createPagerMotion> | null>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const viewport = viewportRef.current;
    const track = trackRef.current;
    const dots = dotsRef.current;
    if (!viewport || !track || !dots) return;
    const motion = createPagerMotion(track, dots, activeIndexRef.current, pageCount);
    motionRef.current = motion;

    let tracking = false;
    let direction: 'none' | 'horizontal' | 'vertical' = 'none';
    let activeTouchId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let width = 1;
    let rafId = 0;
    let pendingDx = 0;

    let origin = 0;
    let reduced = false;
    let lastMove = 0;
    let velocity = 0;

    const cancelActiveDrag = () => {
      const hadHorizontal = direction === 'horizontal';
      tracking = false;
      direction = 'none';
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (activeTouchId !== null) {
        gestureCoordinator.release('pager', activeTouchId);
        gestureCoordinator.release('scroll', activeTouchId);
      }
      activeTouchId = null;
      if (hadHorizontal) {
        motion.settle(activeIndexRef.current);
      }
    };

    const applyDragFrame = (dx: number) => {
      if (reduced) return;
      const next = origin - dx / width;
      const edge = Math.max(0, Math.min(pageCount - 1, next));
      const excess = (next - edge) * width;
      // Progressively resist either edge without a hard stop.
      const pull = excess * RUBBER_BAND_FACTOR;
      const resisted = pull / (1 + Math.abs(pull) / MAX_OVERSCROLL_PX);
      motion.paint(edge + resisted / width);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (tracking) cancelActiveDrag();
        return;
      }
      if (disabledRef.current || gestureCoordinator.isOwnedByOther('pager')) {
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;

      // Yield screen edges to Android system back gesture
      const vw = window.innerWidth;
      if (touch.clientX < EDGE_GUARD_PX || touch.clientX > vw - EDGE_GUARD_PX) {
        return;
      }
      if (isInteractiveInput(e.target)) return;

      tracking = true;
      direction = 'none';
      activeTouchId = touch.identifier;
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = e.timeStamp;
      width = viewport.clientWidth || vw || 1;
      pendingDx = 0;
      velocity = 0;
      lastMove = startTime;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking) return;
      if (
        e.touches.length !== 1 ||
        disabledRef.current ||
        gestureCoordinator.isOwnedByOther('pager')
      ) {
        cancelActiveDrag();
        return;
      }
      const touch = findTouchById(e.touches, activeTouchId);
      if (!touch) {
        cancelActiveDrag();
        return;
      }

      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (direction === 'none') {
        if (
          Math.abs(dx) < LOCK_THRESHOLD_PX &&
          Math.abs(dy) < LOCK_THRESHOLD_PX
        ) {
          return;
        }
        if (Math.abs(dx) > Math.abs(dy) * 1.25) {
          if (!gestureCoordinator.claim('pager', activeTouchId!)) {
            cancelActiveDrag();
            return;
          }
          direction = 'horizontal';
          origin = motion.stop();
          reduced = prefersReducedMotion();
        } else {
          gestureCoordinator.claim('scroll', activeTouchId!);
          direction = 'vertical';
          tracking = false;
          return;
        }
      }

      if (direction === 'horizontal') {
        if (e.cancelable) {
          e.preventDefault();
        }
        const elapsed = Math.max(1, e.timeStamp - lastMove);
        const speed = (pendingDx - dx) * 1000 / (elapsed * width);
        velocity = elapsed > 80 ? speed : velocity * 0.35 + speed * 0.65;
        lastMove = e.timeStamp;
        pendingDx = dx;
        if (rafId === 0) {
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            if (
              !tracking ||
              disabledRef.current ||
              gestureCoordinator.isOwnedByOther('pager')
            ) {
              return;
            }
            applyDragFrame(pendingDx);
          });
        }
      }
    };

    const finishDrag = (e: TouchEvent) => {
      const touchId = activeTouchId;
      if (touchId !== null) {
        gestureCoordinator.release('pager', touchId);
        gestureCoordinator.release('scroll', touchId);
      }
      if (!tracking) {
        direction = 'none';
        activeTouchId = null;
        return;
      }
      tracking = false;
      activeTouchId = null;
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }

      const baseIndex = activeIndexRef.current;
      const end =
        findTouchById(e.changedTouches, touchId) ?? e.changedTouches[0];
      const dx = end ? end.clientX - startX : pendingDx;
      const dy = end ? end.clientY - startY : 0;
      const candidate = baseIndex + Math.sign(-dx);
      const distance = Math.abs(dx);
      const elapsed = Math.max(1, e.timeStamp - startTime);
      const threshold = Math.min(MAX_SNAP_DISTANCE_PX, width * SNAP_DISTANCE_RATIO);
      const flick = distance >= MIN_FLICK_PX && distance / elapsed >= SNAP_VELOCITY_PX_PER_MS;
      const released = e.type === 'touchend' && !disabledRef.current;
      const shouldSwitch =
        released &&
        candidate >= 0 && candidate < pageCount &&
        !gestureCoordinator.isOwnedByOther('pager') &&
        distance > Math.abs(dy) * 1.25 &&
        (distance >= threshold || flick);
      // A quick flick can end before the first touchmove. A tap must not stop a settle.
      if (direction !== 'horizontal' && !shouldSwitch) return;
      const targetIndex = shouldSwitch ? candidate : baseIndex;
      if (released && direction === 'horizontal') applyDragFrame(dx);
      direction = 'none';

      motion.settle(targetIndex, released && e.timeStamp - lastMove < 80 ? velocity : 0);

      if (targetIndex !== baseIndex) {
        onChangeRef.current(targetIndex);
      }
    };

    viewport.addEventListener('touchstart', onTouchStart, { passive: true });
    viewport.addEventListener('touchmove', onTouchMove, { passive: false });
    viewport.addEventListener('touchend', finishDrag, { passive: true });
    viewport.addEventListener('touchcancel', finishDrag, { passive: true });

    return () => {
      cancelActiveDrag();
      motion.stop();
      track.style.removeProperty('transform');
      motionRef.current = null;
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', finishDrag);
      viewport.removeEventListener('touchcancel', finishDrag);
    };
  }, [enabled, pageCount]);

  useLayoutEffect(() => {
    motionRef.current?.settle(activeIndex);
  }, [activeIndex]);

  return { viewportRef, trackRef, dotsRef };
}
