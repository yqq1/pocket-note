import { useCallback, useEffect, useState } from 'react';
import { getStoredTheme, setStoredTheme, type ThemeMode } from '../lib/storage';

function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = prefersDark ? 'dark' : 'light';
  } else {
    root.dataset.theme = mode;
  }
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>('system');

  useEffect(() => {
    void getStoredTheme().then((saved) => {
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

  const setTheme = useCallback((next: ThemeMode) => {
    setMode(next);
    applyTheme(next);
    void setStoredTheme(next);
  }, []);

  const cycleTheme = useCallback(() => {
    const next: ThemeMode =
      mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system';
    setTheme(next);
  }, [mode, setTheme]);

  return { mode, setTheme, cycleTheme };
}
