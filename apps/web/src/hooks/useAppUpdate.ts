import { useCallback, useEffect, useRef, useState } from 'react';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import type { AppUpdateBundleInfo } from '@pocket-note/shared';
import type { ApiClient } from '../lib/api-client';
import { isNativeApp } from '../lib/platform';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'applying'
  | 'unavailable'
  | 'error';

export interface AppUpdateState {
  supported: boolean;
  currentVersion: string;
  isCustomBundle: boolean;
  status: AppUpdateStatus;
  latestBundle: AppUpdateBundleInfo | null;
  hasUpdate: boolean;
  error: string | null;
  checkForUpdate: (options?: { silent?: boolean }) => Promise<void>;
  applyUpdate: () => Promise<void>;
  resetToBuiltin: () => Promise<void>;
}

interface UseAppUpdateOptions {
  api: ApiClient;
  enabled: boolean;
  isOffline: boolean;
}

function getCurrentBundleMeta() {
  const version = (import.meta.env.VITE_BUNDLE_VERSION || '0.1.0-dev').trim();
  const builtAtRaw = Number(import.meta.env.VITE_BUNDLE_BUILT_AT || 0);
  const builtAt = Number.isFinite(builtAtRaw) && builtAtRaw > 0 ? builtAtRaw : 0;
  const commit = import.meta.env.VITE_BUNDLE_COMMIT?.trim() || null;
  return { version, builtAt, commit };
}

function isCleanCommit(commit: string | null): commit is string {
  return Boolean(commit && !commit.endsWith('-dirty'));
}

function isRemoteBundleNewer(
  remote: AppUpdateBundleInfo,
  local: { version: string; builtAt: number; commit: string | null },
): boolean {
  if (remote.version === local.version) {
    return false;
  }
  if (
    isCleanCommit(remote.commit) &&
    isCleanCommit(local.commit) &&
    remote.commit === local.commit
  ) {
    return false;
  }
  if (local.builtAt > 0) {
    return remote.builtAt > local.builtAt;
  }
  return true;
}

export function useAppUpdate({
  api,
  enabled,
  isOffline,
}: UseAppUpdateOptions): AppUpdateState {
  const supported = isNativeApp();
  const localMeta = useRef(getCurrentBundleMeta()).current;

  const [isCustomBundle, setIsCustomBundle] = useState(false);
  const [status, setStatus] = useState<AppUpdateStatus>('idle');
  const [latestBundle, setLatestBundle] = useState<AppUpdateBundleInfo | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  // Detect whether the currently running bundle is a downloaded OTA bundle
  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    void CapacitorUpdater.current()
      .then((res) => {
        if (!cancelled) {
          setIsCustomBundle(Boolean(res.bundle && res.bundle.id !== 'builtin'));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [supported]);

  const checkForUpdate = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!supported || busyRef.current) return;
      if (isOffline) {
        if (!silent) {
          setStatus('error');
          setError('当前处于离线状态，联网后再检查更新');
        }
        return;
      }

      busyRef.current = true;
      if (!silent) {
        setStatus('checking');
        setError(null);
      }

      try {
        const res = await api.getLatestAppUpdate();
        if (!res.available || !res.bundle) {
          setLatestBundle(null);
          if (!silent) {
            setStatus('unavailable');
          }
          return;
        }

        if (isRemoteBundleNewer(res.bundle, localMeta)) {
          setLatestBundle(res.bundle);
          setStatus('available');
          setError(null);
        } else {
          setLatestBundle(null);
          if (!silent) {
            setStatus('up-to-date');
            setError(null);
          }
        }
      } catch (err) {
        if (!silent) {
          setStatus('error');
          setError(err instanceof Error ? err.message : '检查更新失败');
        }
      } finally {
        busyRef.current = false;
      }
    },
    [api, isOffline, localMeta, supported],
  );

  // Silent check shortly after app becomes ready online
  useEffect(() => {
    if (!supported || !enabled || isOffline) return;
    const timer = window.setTimeout(() => {
      void checkForUpdate({ silent: true });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [supported, enabled, isOffline, checkForUpdate]);

  const applyUpdate = useCallback(async () => {
    if (!supported || busyRef.current) return;
    if (isOffline) {
      setStatus('error');
      setError('当前处于离线状态，无法下载更新');
      return;
    }

    busyRef.current = true;
    setError(null);

    try {
      // Always refresh metadata right before downloading so signed URL is fresh
      setStatus('checking');
      const res = await api.getLatestAppUpdate();
      if (!res.available || !res.bundle) {
        setLatestBundle(null);
        setStatus('unavailable');
        return;
      }

      const target = res.bundle;
      if (!isRemoteBundleNewer(target, localMeta)) {
        setLatestBundle(null);
        setStatus('up-to-date');
        return;
      }

      setLatestBundle(target);
      setStatus('downloading');

      const downloaded = await CapacitorUpdater.download({
        url: target.downloadUrl,
        version: target.version,
        checksum: target.sha256,
      });

      setStatus('applying');
      await CapacitorUpdater.set({ id: downloaded.id });
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : '热更新下载或应用失败');
    } finally {
      busyRef.current = false;
    }
  }, [api, isOffline, localMeta, supported]);

  const resetToBuiltin = useCallback(async () => {
    if (!supported || busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setStatus('applying');
    try {
      await CapacitorUpdater.reset();
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : '恢复内置版本失败');
    } finally {
      busyRef.current = false;
    }
  }, [supported]);

  return {
    supported,
    currentVersion: localMeta.version,
    isCustomBundle,
    status,
    latestBundle,
    hasUpdate: status === 'available' && latestBundle !== null,
    error,
    checkForUpdate,
    applyUpdate,
    resetToBuiltin,
  };
}
