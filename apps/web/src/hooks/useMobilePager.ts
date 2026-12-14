import { useEffect, useRef, useState } from 'react';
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
  activeIndex: 0 | 1;
  disabled: boolean;
  onChangeIndex: (next: 0 | 1) => void;
}

function isInteractiveInput(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"]'),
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
  disabled,
  onChangeIndex,
}: UseMobilePagerOptions) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const onChangeRef = useRef(onChangeIndex);
  onChangeRef.current = onChangeIndex;

  // Sync resting visual position when activeIndex or enabled changes
  useEffect(() => {
    if (!enabled) return;
    const track = trackRef.current;
    const dots = dotsRef.current;
    if (track && !track.classList.contains('is-dragging')) {
      track.style.transform = `translate3d(${activeIndex === 0 ? '0%' : '-50%'}, 0, 0)`;
    }
    if (dots && !dots.classList.contains('is-dragging')) {
      dots.style.setProperty('--pager-progress', String(activeIndex));
    }
  }, [enabled, activeIndex]);

  useEffect(() => {
    if (!enabled) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    let tracking = false;
    let direction: 'none' | 'horizontal' | 'vertical' = 'none';
    let activeTouchId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let width = 1;
    let rafId = 0;
    let pendingDx = 0;

    const resetVisualState = (targetIndex: 0 | 1) => {
      const track = trackRef.current;
      const dots = dotsRef.current;
      track?.classList.remove('is-dragging');
      dots?.classList.remove('is-dragging');
      if (track) {
        track.style.transform = `translate3d(${targetIndex === 0 ? '0%' : '-50%'}, 0, 0)`;
      }
      if (dots) {
        dots.style.setProperty('--pager-progress', String(targetIndex));
      }
    };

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
        resetVisualState(activeIndexRef.current);
      }
    };

    const applyDragFrame = (dx: number) => {
      const track = trackRef.current;
      const dots = dotsRef.current;
      if (!track) return;

      const baseIndex = activeIndexRef.current;
      let effectiveDx = dx;

      // Rubber-band resistance when pulling past first or last page
      const pullingPastEdge =
        (baseIndex === 0 && dx > 0) || (baseIndex === 1 && dx < 0);
      if (pullingPastEdge) {
        effectiveDx = Math.max(
          -MAX_OVERSCROLL_PX,
          Math.min(MAX_OVERSCROLL_PX, dx * RUBBER_BAND_FACTOR),
        );
      } else {
        effectiveDx = Math.max(-width, Math.min(width, dx));
      }

      const baseOffsetPx = -baseIndex * width;
      track.style.transform = `translate3d(${baseOffsetPx + effectiveDx}px, 0, 0)`;

      if (dots) {
        const rawProgress = baseIndex - effectiveDx / width;
        const clamped = Math.max(0, Math.min(1, rawProgress));
        dots.style.setProperty('--pager-progress', clamped.toFixed(4));
      }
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
          trackRef.current?.classList.add('is-dragging');
          dotsRef.current?.classList.add('is-dragging');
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
      const distance = baseIndex === 0 ? -dx : dx;
      const elapsed = Math.max(1, e.timeStamp - startTime);
      const threshold = Math.min(MAX_SNAP_DISTANCE_PX, width * SNAP_DISTANCE_RATIO);
      const flick = distance >= MIN_FLICK_PX && distance / elapsed >= SNAP_VELOCITY_PX_PER_MS;
      const shouldSwitch =
        e.type === 'touchend' &&
        !disabledRef.current &&
        distance > Math.abs(dy) * 1.25 &&
        (distance >= threshold || flick);
      const targetIndex = shouldSwitch ? (baseIndex === 0 ? 1 : 0) : baseIndex;
      direction = 'none';

      resetVisualState(targetIndex);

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
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', finishDrag);
      viewport.removeEventListener('touchcancel', finishDrag);
    };
  }, [enabled]);

  return { viewportRef, trackRef, dotsRef };
}
