import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';

const LONG_PRESS_MS = 300;
const TOUCH_CANCEL_MOVE_PX = 8;
const MOUSE_START_MOVE_PX = 4;
const EDGE_SCROLL_ZONE_PX = 64;
const EDGE_SCROLL_MAX_SPEED = 11;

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
  if (!(target instanceof HTMLElement)) return false;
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

/**
 * Lightweight zero-dependency drag-to-reorder hook:
 * - Touch: long-press (~300ms) on card lifts item and enables 1:1 drag sorting (cancels if moved > 8px before 300ms so scrolling & swipe-paging stay untouched).
 * - Mouse: drag from handle immediately starts reordering without blocking text selection.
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

  const activeSessionRef = useRef<{
    cleanup: () => void;
  } | null>(null);

  const cleanupActiveSession = useCallback(() => {
    activeSessionRef.current?.cleanup();
    activeSessionRef.current = null;
  }, []);

  useEffect(() => cleanupActiveSession, [cleanupActiveSession]);

  const startDragSession = useCallback(
    (id: string, initialClientY: number, mode: 'touch' | 'mouse') => {
      const container = containerRef.current;
      if (!container) return;

      const currentIds = idsRef.current;
      const startIndex = currentIds.indexOf(id);
      if (startIndex === -1 || currentIds.length < 2) return;

      const elements = Array.from(
        container.querySelectorAll<HTMLElement>(':scope > [data-sort-id]'),
      );
      const metrics: ItemMetric[] = [];
      for (const itemId of currentIds) {
        const el = elements.find((node) => node.dataset.sortId === itemId);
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

      // Measure actual gap between consecutive cards
      let gap = 8;
      if (metrics.length >= 2) {
        const first = metrics[0]!;
        const second = metrics[1]!;
        gap = Math.max(0, Math.round(second.top - (first.top + first.height)));
      }
      const stride = draggedMetric.height + gap;

      const scrollParent = findScrollParent(container);
      const startScrollTop = scrollParent?.scrollTop ?? 0;

      let latestClientY = initialClientY;
      let targetIndex = startIndex;
      let autoScrollRaf = 0;
      let ended = false;

      setDraggingId(id);
      onDragStateRef.current?.(true);
      document.body.classList.add('is-sorting-drag');

      if (mode === 'touch' && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(12);
        } catch {
          // ignore unsupported vibrate errors
        }
      }

      // Prepare sibling transition smoothly
      for (let i = 0; i < metrics.length; i++) {
        const m = metrics[i]!;
        if (i === startIndex) {
          m.el.classList.add('is-dragging-card');
          m.el.style.zIndex = '25';
          m.el.style.transition = 'box-shadow 160ms ease, border-color 160ms ease';
          m.el.style.transform = 'translate3d(0, 0, 0) scale(1.02)';
        } else {
          m.el.classList.add('is-sorting-sibling');
        }
      }

      const updatePositions = () => {
        const scrollDelta = (scrollParent?.scrollTop ?? 0) - startScrollTop;
        const deltaY = latestClientY - initialClientY + scrollDelta;
        draggedMetric.el.style.transform = `translate3d(0, ${deltaY}px, 0) scale(1.02)`;

        const draggedCenterY = draggedMetric.midY + deltaY;
        let nextIndex = startIndex;

        if (deltaY > 0) {
          for (let i = startIndex + 1; i < metrics.length; i++) {
            const m = metrics[i]!;
            if (draggedCenterY > m.midY) {
              nextIndex = i;
            }
          }
        } else if (deltaY < 0) {
          for (let i = startIndex - 1; i >= 0; i--) {
            const m = metrics[i]!;
            if (draggedCenterY < m.midY) {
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
            m.el.style.transform = shift
              ? `translate3d(0, ${shift}px, 0)`
              : '';
          }
        }
      };

      const stepAutoScroll = () => {
        if (ended) return;
        if (scrollParent) {
          const rect = scrollParent.getBoundingClientRect();
          let scrollStep = 0;
          if (latestClientY < rect.top + EDGE_SCROLL_ZONE_PX) {
            const ratio = Math.min(
              1,
              (rect.top + EDGE_SCROLL_ZONE_PX - latestClientY) /
                EDGE_SCROLL_ZONE_PX,
            );
            scrollStep = -Math.ceil(ratio * EDGE_SCROLL_MAX_SPEED);
          } else if (latestClientY > rect.bottom - EDGE_SCROLL_ZONE_PX) {
            const ratio = Math.min(
              1,
              (latestClientY - (rect.bottom - EDGE_SCROLL_ZONE_PX)) /
                EDGE_SCROLL_ZONE_PX,
            );
            scrollStep = Math.ceil(ratio * EDGE_SCROLL_MAX_SPEED);
          }
          if (scrollStep !== 0) {
            const prev = scrollParent.scrollTop;
            scrollParent.scrollTop += scrollStep;
            if (scrollParent.scrollTop !== prev) {
              updatePositions();
            }
          }
        }
        autoScrollRaf = window.requestAnimationFrame(stepAutoScroll);
      };

      autoScrollRaf = window.requestAnimationFrame(stepAutoScroll);

      const finish = (commit: boolean) => {
        if (ended) return;
        ended = true;
        window.cancelAnimationFrame(autoScrollRaf);

        for (const m of metrics) {
          m.el.classList.remove('is-dragging-card', 'is-sorting-sibling');
          m.el.style.transform = '';
          m.el.style.zIndex = '';
          m.el.style.transition = '';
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
        activeSessionRef.current = null;

        if (commit && targetIndex !== startIndex) {
          const reordered = moveArrayItem(currentIds, startIndex, targetIndex);
          onReorderRef.current(reordered);
        }
      };

      const onWindowTouchMove = (e: TouchEvent) => {
        const touch = e.touches[0];
        if (!touch) return;
        if (e.cancelable) e.preventDefault();
        latestClientY = touch.clientY;
        updatePositions();
      };

      const onWindowMouseMove = (e: MouseEvent) => {
        e.preventDefault();
        latestClientY = e.clientY;
        updatePositions();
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
      } else {
        window.addEventListener('mousemove', onWindowMouseMove);
        window.addEventListener('mouseup', onWindowEnd);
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
        if (isInteractiveTarget(e.target)) return;

        const touch = e.touches[0];
        if (!touch) return;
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
        };

        const onPreMove = (ev: TouchEvent) => {
          const t = ev.touches[0];
          if (!t) return;
          if (
            Math.abs(t.clientX - startX) > TOUCH_CANCEL_MOVE_PX ||
            Math.abs(t.clientY - startY) > TOUCH_CANCEL_MOVE_PX
          ) {
            cancelPreDrag();
          }
        };

        const timer = window.setTimeout(() => {
          if (cancelled) return;
          cancelled = true;
          window.removeEventListener('touchmove', onPreMove);
          window.removeEventListener('touchend', cancelPreDrag);
          window.removeEventListener('touchcancel', cancelPreDrag);
          startDragSession(id, startY, 'touch');
        }, LONG_PRESS_MS);

        window.addEventListener('touchmove', onPreMove, { passive: true });
        window.addEventListener('touchend', cancelPreDrag, { passive: true });
        window.addEventListener('touchcancel', cancelPreDrag, { passive: true });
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
