import { prefersReducedMotion } from '../hooks/useReducedMotion';

// One page is half the track. Both the track and the ink use page units.
export function createPagerMotion(track: HTMLElement, dots: HTMLElement, index: 0 | 1) {
  let position: number = index;
  let destination: number | null = null;
  let frame = 0;

  const paint = (next: number) => {
    position = next;
    track.style.transform = `translate3d(${-50 * next}%, 0, 0)`;
    dots.style.setProperty('--pager-progress', String(Math.min(1, Math.max(0, next))));
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    destination = null;
    return position;
  };

  const settle = (target: 0 | 1, velocity = 0) => {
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
  return { paint, stop, settle };
}
