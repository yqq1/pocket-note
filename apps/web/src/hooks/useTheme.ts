import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { prefersReducedMotion } from './useReducedMotion';
import { getStoredTheme, setStoredTheme, type ThemeMode } from '../lib/storage';

function resolveTheme(mode: ThemeMode) {
  if (mode !== 'system') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(mode: ThemeMode) {
  document.documentElement.dataset.theme = resolveTheme(mode);
}

export type ThemeRevealOrigin =
  | MouseEvent<HTMLButtonElement>
  | { x: number; y: number }
  | undefined;

function resolveRevealPoint(origin: ThemeRevealOrigin): { x: number; y: number } {
  if (!origin) {
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }
  if ('currentTarget' in origin) {
    const rect = origin.currentTarget.getBoundingClientRect();
    return {
      x: origin.detail ? origin.clientX : rect.left + rect.width / 2,
      y: origin.detail ? origin.clientY : rect.top + rect.height / 2,
    };
  }
  return { x: origin.x, y: origin.y };
}

function clearReveal(root: HTMLElement) {
  delete root.dataset.themeReveal;
  root.style.removeProperty('--reveal-origin');
  root.style.removeProperty('--reveal-radius');
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>('system');
  const requested = useRef<ThemeMode>('system');
  const active = useRef<ViewTransition | null>(null);

  useEffect(() => {
    void getStoredTheme().then((saved) => {
      requested.current = saved;
      setMode(saved);
      applyTheme(saved);
    });
  }, []);

  useEffect(() => {
    applyTheme(mode);
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode]);

  const setTheme = useCallback((next: ThemeMode, origin?: ThemeRevealOrigin) => {
    requested.current = next;
    void setStoredTheme(next);
    const root = document.documentElement;
    active.current?.skipTransition();
    active.current = null;
    clearReveal(root);
    const apply = () => {
      setMode(next);
      applyTheme(next);
    };
    if (!document.startViewTransition || prefersReducedMotion() ||
        root.dataset.theme === resolveTheme(next)) {
      apply();
      return;
    }

    const { x, y } = resolveRevealPoint(origin);
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--reveal-origin', `${x}px ${y}px`);
    root.style.setProperty('--reveal-radius', `${Math.ceil(radius)}px`);
    root.dataset.themeReveal = '';
    const transition = document.startViewTransition(() => {
      if (active.current === transition) flushSync(apply);
    });
    active.current = transition;
    // Superseding a reveal rejects ready even though the DOM update still runs.
    void transition.ready.catch(() => {});
    void transition.finished.finally(() => {
      if (active.current !== transition) return;
      active.current = null;
      clearReveal(root);
    });
  }, []);

  const cycleTheme = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const current = requested.current;
    setTheme(current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system', event);
  }, [setTheme]);

  return { mode, setTheme, cycleTheme };
}
