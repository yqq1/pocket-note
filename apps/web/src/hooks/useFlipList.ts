import { useLayoutEffect, useRef } from 'react';

/**
 * Lightweight GPU-only FLIP position transition hook for list reordering
 * (e.g. Memo Pin / Unpin / Abandon / Restore / Delete sibling shift).
 * Respects prefers-reduced-motion and only animates elements that actually moved.
 */
export function useFlipList(
  containerRef: React.RefObject<HTMLElement | null>,
  depsKey: string,
) {
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const nodes = Array.from(
      container.querySelectorAll<HTMLElement>('[data-flip-id]'),
    );
    const nextRects = new Map<string, DOMRect>();
    for (const el of nodes) {
      const id = el.dataset.flipId;
      if (id) nextRects.set(id, el.getBoundingClientRect());
    }

    if (!reducedMotion && prevRectsRef.current.size > 0) {
      for (const el of nodes) {
        const id = el.dataset.flipId;
        if (!id) continue;
        const prev = prevRectsRef.current.get(id);
        const next = nextRects.get(id);
        if (!prev || !next) continue;

        const dy = prev.top - next.top;
        const dx = prev.left - next.left;
        if (Math.abs(dy) < 2 && Math.abs(dx) < 2) continue;

        el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          {
            duration: 280,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          },
        );
      }
    }

    prevRectsRef.current = nextRects;
  }, [containerRef, depsKey]);
}
