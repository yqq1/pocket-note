import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { findTouchById, gestureCoordinator } from '../lib/gesture-coordinator';
import { prefersReducedMotion } from './useReducedMotion';

const LONG_PRESS_MS = 300;
const EDGE_GUARD_PX = 20;
const TOUCH_CANCEL_MOVE_PX = 8;
const MOUSE_START_MOVE_PX = 4;
const EDGE_SCROLL_ZONE_PX = 64;
const EDGE_SCROLL_MAX_PX_PER_SEC = 560;
const DROP_SETTLE_MS = 210;
const LIFT_SCALE = 1.028;

function paperTransform(y: number, angle: number, scale: number) {
  return `translate3d(0, ${y}px, 0) rotate(${angle}deg) scale(${scale})`;
}

interface UseSortableListOptions {
  ids: string[];
  disabled?: boolean;
  onReorder: (nextIds: string[]) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

interface ItemMetric {
  id: string;
  el: HTMLElement;
  top: number;
  height: number;
  midY: number;
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let cur = el?.parentElement ?? null;
  while (cur) {
    const style = window.getComputedStyle(cur);
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      cur.scrollHeight > cur.clientHeight
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a, input, textarea, select, [contenteditable="true"], [data-no-drag="true"]',
    ),
  );
}

function moveArrayItem<T>(arr: T[], from: number, to: number): T[] {
  const copy = [...arr];
  const [moved] = copy.splice(from, 1);
  if (moved !== undefined) {
    copy.splice(to, 0, moved);
  }
  return copy;
}

function runDropSettlement(
  el: HTMLElement,
  previousCenter: number,
  fromAngle: number,
  fromScale: number,
  activeAnims: Map<string, Animation>,
  id: string,
) {
  if (prefersReducedMotion()) return;
  // Rotation changes the bounding box edges but preserves its center.
  const rect = el.getBoundingClientRect();
  const dy = previousCenter - (rect.top + rect.height / 2);
  if (Math.abs(dy) < 1 && fromScale === 1 && fromAngle === 0) return;

  activeAnims.get(id)?.cancel();
  const anim = el.animate(
    [
      { transform: paperTransform(dy, fromAngle, fromScale) },
      { transform: paperTransform(0, 0, 1) },
    ],
    {
      duration: DROP_SETTLE_MS,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  );
  activeAnims.set(id, anim);
  const clear = () => {
    if (activeAnims.get(id) === anim) activeAnims.delete(id);
  };
  anim.onfinish = clear;
  anim.oncancel = clear;
}

/**
 * Zero-dependency drag-to-reorder hook with:
 * - Touch: 300ms long-press coordinated via gestureCoordinator + SVG-safe interactive filter + single touch identifier.
 * - Mouse: 4px handle drag without blocking text selection.
 * - O(n) DOM mapping, single-rAF batched updates, delta-time edge auto-scroll, and WAAPI drop settlement.
 */
export function useSortableList({
  ids,
  disabled = false,
  onReorder,
  onDragStateChange,
}: UseSortableListOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const idsRef = useRef(ids);
  idsRef.current = ids;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const onDragStateRef = useRef(onDragStateChange);
  onDragStateRef.current = onDragStateChange;

  const suppressClickUntilRef = useRef(0);
  const dropAnimsRef = useRef<Map<string, Animation>>(new Map());
  const pendingDropRef = useRef<{
    id: string;
    previousCenter: number;
    fromAngle: number;
    fromScale: number;
  } | null>(null);

  const activeSessionRef = useRef<{
    cleanup: () => void;
  } | null>(null);

  const cleanupActiveSession = useCallback(() => {
    activeSessionRef.current?.cleanup();
    activeSessionRef.current = null;
  }, []);

  useEffect(() => cleanupActiveSession, [cleanupActiveSession]);

  // Settle newly reordered card cleanly from its last visual position
  useLayoutEffect(() => {
    const pending = pendingDropRef.current;
    if (!pending || !containerRef.current) return;
    pendingDropRef.current = null;
    const node = containerRef.current.querySelector<HTMLElement>(
      `[data-sort-id="${CSS.escape(pending.id)}"]`,
    );
    if (node) {
      runDropSettlement(
        node,
        pending.previousCenter,
        pending.fromAngle,
        pending.fromScale,
        dropAnimsRef.current,
        pending.id,
      );
    }
  }, [ids]);

  const startDragSession = useCallback(
    (
      id: string,
      initialClientY: number,
      mode: 'touch' | 'mouse',
      touchId: number | null = null,
    ) => {
      const container = containerRef.current;
      if (!container) return;

      const currentIds = idsRef.current;
      const startIndex = currentIds.indexOf(id);
      if (startIndex === -1 || currentIds.length < 2) return;

      // Cancel any prior drop animations before measuring
      for (const anim of dropAnimsRef.current.values()) {
        anim.cancel();
      }
      dropAnimsRef.current.clear();

      // O(n) Map lookup instead of nested find()
      const elById = new Map<string, HTMLElement>();
      container
        .querySelectorAll<HTMLElement>(':scope > [data-sort-id]')
        .forEach((node) => {
          const sortId = node.dataset.sortId;
          if (sortId) elById.set(sortId, node);
        });

      const metrics: ItemMetric[] = [];
      for (const itemId of currentIds) {
        const el = elById.get(itemId);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        metrics.push({
          id: itemId,
          el,
          top: rect.top,
          height: rect.height,
          midY: rect.top + rect.height / 2,
        });
      }

      const draggedMetric = metrics[startIndex];
      if (!draggedMetric || metrics.length < 2) return;

      let gap = 8;
      const first = metrics[0]!;
      const second = metrics[1]!;
      gap = Math.max(0, Math.round(second.top - (first.top + first.height)));
      const stride = draggedMetric.height + gap;

      const reduced = prefersReducedMotion();
      const tallCard = draggedMetric.height > window.innerHeight * 0.55;
      const lift = !reduced && !tallCard;
      let liftScale = 1;
      let angle = 0;
      let previousY = initialClientY;

      const scrollParent = findScrollParent(container);
      const startScrollTop = scrollParent?.scrollTop ?? 0;

      let latestClientY = initialClientY;
      let targetIndex = startIndex;
      let frameRaf = 0;
      let lastFrameTime = performance.now();
      const liftStart = lastFrameTime;
      let dirtyPosition = false;
      let ended = false;

      setDraggingId(id);
      onDragStateRef.current?.(true);
      document.body.classList.add('is-sorting-drag');

      if (
        mode === 'touch' &&
        typeof navigator !== 'undefined' &&
        'vibrate' in navigator
      ) {
        try {
          navigator.vibrate(12);
        } catch {
          // ignore unsupported vibrate errors
        }
      }

      for (let i = 0; i < metrics.length; i++) {
        const m = metrics[i]!;
        if (i === startIndex) {
          m.el.classList.add('is-dragging-card');
          m.el.style.zIndex = '25';
          m.el.style.transition = reduced
            ? 'none'
            : 'box-shadow 120ms cubic-bezier(0.2, 0, 0, 1), border-color 120ms cubic-bezier(0.2, 0, 0, 1)';
          m.el.style.transform = paperTransform(0, 0, 1);
        } else {
          m.el.classList.add('is-sorting-sibling');
        }
      }

      const updatePositions = () => {
        const scrollDelta = (scrollParent?.scrollTop ?? 0) - startScrollTop;
        const deltaY = latestClientY - initialClientY + scrollDelta;
        draggedMetric.el.style.transform = paperTransform(deltaY, angle, liftScale);

        const draggedCenterY = draggedMetric.midY + deltaY;
        let nextIndex = startIndex;

        if (deltaY > 0) {
          for (let i = startIndex + 1; i < metrics.length; i++) {
            if (draggedCenterY > metrics[i]!.midY) {
              nextIndex = i;
            }
          }
        } else if (deltaY < 0) {
          for (let i = startIndex - 1; i >= 0; i--) {
            if (draggedCenterY < metrics[i]!.midY) {
              nextIndex = i;
            }
          }
        }

        if (nextIndex !== targetIndex) {
          targetIndex = nextIndex;
          for (let i = 0; i < metrics.length; i++) {
            if (i === startIndex) continue;
            const m = metrics[i]!;
            let shift = 0;
            if (targetIndex > startIndex && i > startIndex && i <= targetIndex) {
              shift = -stride;
            } else if (
              targetIndex < startIndex &&
              i >= targetIndex &&
              i < startIndex
            ) {
              shift = stride;
            }
            m.el.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
          }
        }
      };

      const stepFrame = (now: number) => {
        if (ended) return;
        const dtSec = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;

        let scrolled = false;
        if (scrollParent) {
          const rect = scrollParent.getBoundingClientRect();
          let scrollDir = 0;
          if (latestClientY < rect.top + EDGE_SCROLL_ZONE_PX) {
            const ratio = Math.min(
              1,
              (rect.top + EDGE_SCROLL_ZONE_PX - latestClientY) /
                EDGE_SCROLL_ZONE_PX,
            );
            scrollDir = -ratio;
          } else if (latestClientY > rect.bottom - EDGE_SCROLL_ZONE_PX) {
            const ratio = Math.min(
              1,
              (latestClientY - (rect.bottom - EDGE_SCROLL_ZONE_PX)) /
                EDGE_SCROLL_ZONE_PX,
            );
            scrollDir = ratio;
          }
          if (scrollDir !== 0) {
            const step = Math.round(scrollDir * EDGE_SCROLL_MAX_PX_PER_SEC * dtSec);
            if (step !== 0) {
              const prev = scrollParent.scrollTop;
              scrollParent.scrollTop += step;
              scrolled = scrollParent.scrollTop !== prev;
            }
          }
        }

        if (lift) {
          const progress = Math.min(1, Math.max(0, (now - liftStart) / 140));
          const scale = 1 + (LIFT_SCALE - 1) * (1 - (1 - progress) ** 3);
          const velocity = (latestClientY - previousY) / (dtSec * 1000);
          previousY = latestClientY;
          const target = Math.max(-2.5, Math.min(2.5, velocity * 2));
          const tilt = angle + (target - angle) * (1 - Math.exp(-dtSec / 0.055));
          const nextAngle = Math.abs(tilt) < 0.01 ? 0 : tilt;
          if (scale !== liftScale || nextAngle !== angle) {
            liftScale = scale;
            angle = nextAngle;
            draggedMetric.el.style.setProperty('--lift-shadow-x', `${-angle * 2}px`);
            dirtyPosition = true;
          }
        }
        if (dirtyPosition || scrolled) {
          dirtyPosition = false;
          updatePositions();
        }

        frameRaf = window.requestAnimationFrame(stepFrame);
      };

      frameRaf = window.requestAnimationFrame(stepFrame);

      const finish = (commit: boolean) => {
        if (ended) return;
        ended = true;
        window.cancelAnimationFrame(frameRaf);

        const bounds = draggedMetric.el.getBoundingClientRect();
        const previousCenter = bounds.top + bounds.height / 2;
        draggedMetric.el.style.removeProperty('--lift-shadow-x');

        for (const m of metrics) {
          m.el.classList.remove('is-dragging-card', 'is-sorting-sibling');
          m.el.style.transform = '';
          m.el.style.zIndex = '';
          m.el.style.transition = '';
        }

        if (mode === 'touch' && touchId !== null) {
          gestureCoordinator.release('sort', touchId);
        }

        document.body.classList.remove('is-sorting-drag');
        setDraggingId(null);
        onDragStateRef.current?.(false);
        suppressClickUntilRef.current = performance.now() + 350;

        window.removeEventListener('touchmove', onWindowTouchMove);
        window.removeEventListener('touchend', onWindowEnd);
        window.removeEventListener('touchcancel', onWindowCancel);
        window.removeEventListener('mousemove', onWindowMouseMove);
        window.removeEventListener('mouseup', onWindowEnd);
        window.removeEventListener('contextmenu', preventContextMenu);
        window.removeEventListener('blur', onWindowCancel);
        activeSessionRef.current = null;

        if (commit && targetIndex !== startIndex) {
          pendingDropRef.current = {
            id,
            previousCenter,
            fromAngle: angle,
            fromScale: liftScale,
          };
          const reordered = moveArrayItem(currentIds, startIndex, targetIndex);
          onReorderRef.current(reordered);
        } else {
          runDropSettlement(
            draggedMetric.el,
            previousCenter,
            angle,
            liftScale,
            dropAnimsRef.current,
            id,
          );
        }
      };

      const onWindowTouchMove = (e: TouchEvent) => {
        if (e.touches.length !== 1) {
          finish(false);
          return;
        }
        const touch = findTouchById(e.touches, touchId) ?? e.touches[0];
        if (!touch) return;
        if (e.cancelable) e.preventDefault();
        latestClientY = touch.clientY;
        dirtyPosition = true;
      };

      const onWindowMouseMove = (e: MouseEvent) => {
        e.preventDefault();
        latestClientY = e.clientY;
        dirtyPosition = true;
      };

      const onWindowEnd = () => finish(true);
      const onWindowCancel = () => finish(false);
      const preventContextMenu = (e: Event) => e.preventDefault();

      if (mode === 'touch') {
        window.addEventListener('touchmove', onWindowTouchMove, {
          passive: false,
        });
        window.addEventListener('touchend', onWindowEnd, { passive: true });
        window.addEventListener('touchcancel', onWindowCancel, { passive: true });
        window.addEventListener('contextmenu', preventContextMenu);
        window.addEventListener('blur', onWindowCancel);
      } else {
        window.addEventListener('mousemove', onWindowMouseMove);
        window.addEventListener('mouseup', onWindowEnd);
        window.addEventListener('blur', onWindowCancel);
      }

      activeSessionRef.current = {
        cleanup: () => finish(false),
      };
    },
    [],
  );

  // Mobile long-press starter on card surface
  const getCardTouchProps = useCallback(
    (id: string) => ({
      onTouchStart: (e: ReactTouchEvent) => {
        if (disabledRef.current || idsRef.current.length < 2) return;
        if (e.touches.length !== 1) return;
        if (gestureCoordinator.isOwnedByOther('sort')) return;
        if (isInteractiveTarget(e.target)) return;

        const touch = e.touches[0];
        if (!touch) return;
        const vw = window.innerWidth;
        if (touch.clientX < EDGE_GUARD_PX || touch.clientX > vw - EDGE_GUARD_PX) {
          return;
        }

        const touchId = touch.identifier;
        const startX = touch.clientX;
        const startY = touch.clientY;

        let cancelled = false;
        const cancelPreDrag = () => {
          if (cancelled) return;
          cancelled = true;
          window.clearTimeout(timer);
          window.removeEventListener('touchmove', onPreMove);
          window.removeEventListener('touchend', cancelPreDrag);
          window.removeEventListener('touchcancel', cancelPreDrag);
          window.removeEventListener('touchstart', onExtraTouchStart);
          window.removeEventListener('blur', cancelPreDrag);
        };

        const onExtraTouchStart = (ev: TouchEvent) => {
          if (ev.touches.length !== 1) cancelPreDrag();
        };

        const onPreMove = (ev: TouchEvent) => {
          if (
            ev.touches.length !== 1 ||
            gestureCoordinator.isOwnedByOther('sort')
          ) {
            cancelPreDrag();
            return;
          }
          const t = findTouchById(ev.touches, touchId);
          if (!t) {
            cancelPreDrag();
            return;
          }
          if (
            Math.abs(t.clientX - startX) > TOUCH_CANCEL_MOVE_PX ||
            Math.abs(t.clientY - startY) > TOUCH_CANCEL_MOVE_PX
          ) {
            cancelPreDrag();
          }
        };

        const timer = window.setTimeout(() => {
          if (cancelled) return;
          if (
            disabledRef.current ||
            !gestureCoordinator.claim('sort', touchId)
          ) {
            cancelPreDrag();
            return;
          }
          cancelled = true;
          window.removeEventListener('touchmove', onPreMove);
          window.removeEventListener('touchend', cancelPreDrag);
          window.removeEventListener('touchcancel', cancelPreDrag);
          window.removeEventListener('touchstart', onExtraTouchStart);
          window.removeEventListener('blur', cancelPreDrag);
          startDragSession(id, startY, 'touch', touchId);
        }, LONG_PRESS_MS);

        window.addEventListener('touchmove', onPreMove, { passive: true });
        window.addEventListener('touchend', cancelPreDrag, { passive: true });
        window.addEventListener('touchcancel', cancelPreDrag, { passive: true });
        window.addEventListener('touchstart', onExtraTouchStart, {
          passive: true,
        });
        window.addEventListener('blur', cancelPreDrag);
      },
      onClickCapture: (e: ReactMouseEvent) => {
        if (performance.now() < suppressClickUntilRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    }),
    [startDragSession],
  );

  // Desktop immediate mouse drag starter on handle button
  const getHandleMouseProps = useCallback(
    (id: string) => ({
      onMouseDown: (e: ReactMouseEvent) => {
        if (disabledRef.current || idsRef.current.length < 2) return;
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        const startX = e.clientX;
        const startY = e.clientY;

        const onPreMove = (ev: MouseEvent) => {
          if (
            Math.abs(ev.clientY - startY) >= MOUSE_START_MOVE_PX ||
            Math.abs(ev.clientX - startX) >= MOUSE_START_MOVE_PX
          ) {
            cleanup();
            startDragSession(id, startY, 'mouse');
          }
        };

        const cleanup = () => {
          window.removeEventListener('mousemove', onPreMove);
          window.removeEventListener('mouseup', cleanup);
        };

        window.addEventListener('mousemove', onPreMove);
        window.addEventListener('mouseup', cleanup);
      },
    }),
    [startDragSession],
  );

  return {
    containerRef,
    draggingId,
    getCardTouchProps,
    getHandleMouseProps,
  };
}
