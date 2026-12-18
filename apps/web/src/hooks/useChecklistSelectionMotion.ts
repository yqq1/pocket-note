import { useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from './useReducedMotion';

export function useChecklistSelectionMotion(id: string | undefined) {
  const markerRef = useRef<HTMLSpanElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const selection = useRef<{ row: HTMLElement; offset: number } | null>(null);

  useLayoutEffect(() => {
    const marker = markerRef.current;
    const row = id ? marker?.parentElement : null;
    const previous = selection.current;
    if (!marker || !row) {
      selection.current = null;
      return;
    }
    const current = { row, offset: 0 };
    selection.current = current;
    if (!previous?.row.isConnected || previous.row === row || prefersReducedMotion()) {
      return;
    }

    // Read both centers in the same frame so scrolling cancels out.
    const from = previous.row.getBoundingClientRect();
    const to = row.getBoundingClientRect();
    const distance = from.top - to.top + (from.height - to.height) / 2;
    const direction = -Math.sign(distance);
    const delta = distance + previous.offset;
    const nearby = Math.abs(delta) <= to.height * 3.5;
    const travel = nearby ? delta : -direction * 12;
    const indicator = marker.animate([
      { translate: `0 ${travel}px`, scale: '1 1', opacity: nearby ? 1 : 0 },
      { scale: '1 1.26', offset: 0.48 },
      { translate: '0 0', scale: '1 1', opacity: 1 },
    ], { duration: 275, easing: 'cubic-bezier(.28,.65,.25,1)' });

    const detail = detailRef.current?.animate([
      { transform: `translateY(${direction * 12}px)`, opacity: 0.25 },
      { transform: 'none', opacity: 1 },
    ], { duration: 230, easing: 'cubic-bezier(.22,.8,.26,1)' });
    return () => {
      // Carry the unfinished translation into the next selection on rapid reversal.
      const progress = indicator.effect?.getComputedTiming().progress ?? 1;
      current.offset = travel * (1 - progress);
      indicator.cancel();
      detail?.cancel();
    };
  }, [id]);

  return { markerRef, detailRef };
}
