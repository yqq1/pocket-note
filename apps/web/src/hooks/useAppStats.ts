import { useEffect, useState } from 'react';
import type { AppStats } from '@pocket-note/shared';
import type { ApiClient } from '../lib/api-client';
import { readCachedStats, writeCachedStats } from '../lib/storage';

interface UseAppStatsOptions {
  api: ApiClient;
  enabled: boolean;
  open: boolean;
}

export function useAppStats({ api, enabled, open }: UseAppStatsOptions) {
  const [stats, setStats] = useState<AppStats | null>(null);
  const [loading, setLoading] = useState(false);

  // Hydrate offline cache on mount
  useEffect(() => {
    let cancelled = false;
    void readCachedStats().then((cached) => {
      if (!cancelled && cached) {
        setStats((current) => current ?? cached);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch latest stats only when SettingsModal opens
  useEffect(() => {
    if (!enabled || !open) return;
    let cancelled = false;
    setLoading(true);

    void api
      .getStats()
      .then((fresh) => {
        if (cancelled) return;
        setStats(fresh);
        void writeCachedStats(fresh);
      })
      .catch(() => {
        // Offline or network error: keep cached stats silently
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, enabled, open]);

  return { stats, loading };
}
