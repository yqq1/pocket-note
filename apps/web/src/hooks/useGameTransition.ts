// Lucian UX/UI Prompt #328 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#328
import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { GameId } from '../lib/break-games';
import { prefersReducedMotion } from './useReducedMotion';

export function useGameTransition(requested: GameId | null, active: boolean) {
  const [retained, setRetained] = useState<GameId | null>(null);
  const game = requested ?? retained;
  const options = useRef<Partial<Record<GameId, HTMLButtonElement | null>>>({});
  const layer = useRef<HTMLDivElement>(null);
  const lobby = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const running = useRef<Animation[]>([]);
  const restore = useRef<GameId | null>(null);

  useLayoutEffect(() => {
    const panel = layer.current;
    const heading = title.current;
    const list = lobby.current;
    if (!game || !panel || !heading || !list) {
      if (active && restore.current) options.current[restore.current]?.focus({ preventScroll: true });
      restore.current = null;
      return;
    }
    if (requested) {
      setRetained(requested);
      if (active) heading.focus({ preventScroll: true });
    }
    const card = options.current[game];
    const source = card?.getBoundingClientRect();
    const label = card?.querySelector('strong')?.getBoundingClientRect();
    const target = panel.getBoundingClientRect();
    const end = heading.getBoundingClientRect();
    const fade = prefersReducedMotion() || !source?.width || !label || !target.width;
    const timing: KeyframeAnimationOptions = {
      duration: fade ? 120 : 560, fill: 'both',
      easing: fade ? 'linear' : 'cubic-bezier(.3,1.05,.35,1)',
    };
    const animations = running.current;
    if (!animations.length) {
      animations.push(list.animate([{ opacity: 1 }, { opacity: 0, offset: fade ? 1 : .62 }], timing));
      if (fade) {
        animations.push(panel.animate([{ opacity: 0 }, { opacity: 1 }], timing));
      } else {
        const inset = [source.top - target.top, target.right - source.right,
          target.bottom - source.bottom, source.left - target.left].map(n => n + 'px').join(' ');
        animations.push(panel.animate([
          { clipPath: 'inset(' + inset + ' round 16px)', backgroundColor: 'var(--bg-surface)' },
          { clipPath: 'inset(0px round 0px)', backgroundColor: 'var(--bg-canvas)' },
        ], timing));
        const scale = 16 / parseFloat(getComputedStyle(heading).fontSize);
        animations.push(heading.animate([
          { transform: 'translate(' + (label.left - end.left) + 'px,' + (label.top - end.top) + 'px) scale(' + scale + ')' },
          { transform: 'none' },
        ], timing));
        for (const content of panel.querySelectorAll('.break-topbar, .break-body')) {
          const dy = content.classList.contains('break-body') ? label.top - end.top : 0;
          animations.push(content.animate([
            { opacity: 0, transform: 'translateY(' + dy + 'px)' },
            { opacity: 0, offset: .38 },
            { opacity: 1, transform: 'none' },
          ], timing));
        }
      }
      if (!requested) for (const animation of animations) animation.currentTime = Number(timing.duration);
    }
    for (const animation of animations) {
      animation.playbackRate = requested ? 1 : -1;
      animation.play();
    }
    animations[0]!.onfinish = () => {
      for (const animation of animations.splice(0)) animation.cancel();
      if (!requested) {
        restore.current = game;
        flushSync(() => setRetained(null));
      }
    };
  }, [requested, game]);

  useLayoutEffect(() => () => {
    for (const animation of running.current.splice(0)) animation.cancel();
  }, []);
  return { game, layer, lobby, title, options };
}
