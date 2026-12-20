// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
import { prefersReducedMotion } from '../hooks/useReducedMotion';

// The flex track has viewport width; overflowing children are each one viewport wide.
export function createPagerMotion(track: HTMLElement, dots: HTMLElement, index: number, pageCount: number) {
  let position: number = index;
  let destination: number | null = null;
  let frame = 0;

  const bar = dots.parentElement;
  const navButtons = Array.from(dots.querySelectorAll<HTMLElement>('.pager-nav-btn'));

  const paint = (next: number, dragging = false) => {
    position = next;
    track.style.transform = `translate3d(${-100 * next}%, 0, 0)`;
    const bounded = Math.min(pageCount - 1, Math.max(0, next));
    if (dragging && bar) {
      bar.dataset.dragging = 'true';
      bar.style.setProperty('--fab-progress', String(Math.max(0, bounded - (pageCount - 2))));
    }
    const start = Math.min(pageCount - 2, Math.floor(bounded));
    const phase = bounded - start;
    // Proportional 1:1 midpoint tracking with gentle mid-swipe liquid stretch (Lucian #039 feel):
    // neither edge reaches the next tab until the page itself completes the transition.
    const stretch = 0.32 * phase * (1 - phase);
    const tail = start + phase - stretch;
    const head = start + phase + stretch;
    dots.style.setProperty('--tail', String(tail));
    dots.style.setProperty('--head', String(head));

    for (let i = 0; i < navButtons.length; i++) {
      const proximity = Math.max(0, 1 - Math.abs(bounded - i));
      navButtons[i]!.style.setProperty('--p', proximity.toFixed(4));
    }
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    destination = null;
    return position;
  };

  const settle = (target: number, velocity = 0) => {
    if (bar) delete bar.dataset.dragging;
    if (destination === target) return;
    stop();
    const distance = target - position;
    if (prefersReducedMotion() || Math.abs(distance) < 0.0005) {
      paint(target);
      return;
    }

    // Critically damped return. Bound the release speed so it never overshoots.
    destination = target;
    const omega = Math.abs(distance) < 0.2 ? 28 : 21;
    const rate = Math.min(omega, Math.max(0, velocity / distance));
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.max(0, now - start) / 1000;
      const remaining = distance * (1 + (omega - rate) * t) * Math.exp(-omega * t);
      if (Math.abs(remaining) < 0.0005 || t >= 0.4) {
        paint(target);
        destination = null;
        return;
      }
      paint(target - remaining);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  paint(index);
  return { paint: (next: number) => paint(next, true), stop, settle };
}
