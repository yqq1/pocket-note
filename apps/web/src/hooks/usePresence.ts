import { useLayoutEffect, useRef, useState } from 'react';

type Phase = 'entering' | 'open' | 'closing' | null;

export function usePresence(open: boolean) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>(null);

  useLayoutEffect(() => {
    setPhase((prev) => {
      if (open) return prev ? 'open' : 'entering';
      return prev ? 'closing' : null;
    });
  }, [open]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (phase === 'entering') {
      // Commit the starting styles before the first open frame.
      root.getBoundingClientRect();
      const frame = requestAnimationFrame(() => setPhase('open'));
      return () => cancelAnimationFrame(frame);
    }
    if (phase !== 'closing') return;

    // The image or panel may still be moving after the backdrop fades.
    const surface = root.querySelector('.modal-panel, .lightbox-img');
    const transitions = [root, surface].flatMap((node) => node?.getAnimations() ?? [])
      .filter((animation) => animation instanceof CSSTransition);
    if (!transitions.length) {
      setPhase(null);
      return;
    }
    let cancelled = false;
    void Promise.allSettled(transitions.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setPhase(null);
    });
    return () => { cancelled = true; };
  }, [phase]);

  return { rootRef, phase };
}
