import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClient, ApiError } from '../lib/api-client';
import { getDefaultDeviceLabel, isNativeApp } from '../lib/platform';
import {
  clearOfflineCache,
  getOrCreateDeviceId,
  getStoredServerUrl,
  getStoredToken,
  normalizeServerUrl,
  readCacheUpdatedAt,
  setStoredServerUrl,
  setStoredToken,
} from '../lib/storage';

export type AuthStage = 'booting' | 'server-setup' | 'locked' | 'ready';

export function useAuthSession() {
  const [stage, setStage] = useState<AuthStage>('booting');
  const [serverUrl, setServerUrlState] = useState<string>('');
  const [token, setTokenState] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string>('');
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [cacheUpdatedAt, setCacheUpdatedAt] = useState<number | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [retryAfterSec, setRetryAfterSec] = useState<number | null>(null);

  const serverUrlRef = useRef(serverUrl);
  const tokenRef = useRef(token);
  const deviceIdRef = useRef(deviceId);
  serverUrlRef.current = serverUrl;
  tokenRef.current = token;
  deviceIdRef.current = deviceId;

  const handleUnauthorized = useCallback(() => {
    tokenRef.current = null;
    setTokenState(null);
    void setStoredToken(null);
    setStage('locked');
  }, []);

  const api = useMemo(
    () =>
      new ApiClient({
        getBaseUrl: () => serverUrlRef.current,
        getToken: () => tokenRef.current,
        getDeviceId: () => deviceIdRef.current,
        onUnauthorized: handleUnauthorized,
      }),
    [handleUnauthorized],
  );

  // Track browser online/offline transitions
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Boot sequence: restore deviceId, serverUrl, token, and verify connectivity
  useEffect(() => {
    let active = true;
    (async () => {
      const [devId, savedUrl, savedToken, cachedTs] = await Promise.all([
        getOrCreateDeviceId(),
        getStoredServerUrl(),
        getStoredToken(),
        readCacheUpdatedAt(),
      ]);
      if (!active) return;

      deviceIdRef.current = devId;
      setDeviceId(devId);
      setCacheUpdatedAt(cachedTs);

      // Native APK requires a configured server URL before anything else
      if (isNativeApp() && !savedUrl) {
        setStage('server-setup');
        return;
      }

      serverUrlRef.current = savedUrl;
      setServerUrlState(savedUrl);

      if (!savedToken) {
        setStage('locked');
        return;
      }

      tokenRef.current = savedToken;
      setTokenState(savedToken);

      try {
        await api.me();
        if (!active) return;
        setIsOffline(false);
        setStage('ready');
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.isNetworkError) {
          // Offline read-only mode: let the user enter and view cached snapshots!
          setIsOffline(true);
          setStage('ready');
        } else {
          tokenRef.current = null;
          setTokenState(null);
          await setStoredToken(null);
          setStage('locked');
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [api]);

  const testAndSaveServerUrl = useCallback(
    async (rawUrl: string) => {
      const normalized = normalizeServerUrl(rawUrl);
      if (!normalized && isNativeApp()) {
        throw new Error('请输入服务器地址，例如 http://1.2.3.4:3080');
      }
      await api.checkHealth(normalized || undefined);
      await setStoredServerUrl(normalized);
      serverUrlRef.current = normalized;
      setServerUrlState(normalized);
      setIsOffline(false);
      // Clear previous token when switching server
      tokenRef.current = null;
      setTokenState(null);
      await setStoredToken(null);
      setStage('locked');
    },
    [api],
  );

  const openServerSetup = useCallback(() => {
    setAuthError(null);
    setStage('server-setup');
  }, []);

  const canCancelServerSetup = Boolean(token || !isNativeApp() || serverUrl);

  const cancelServerSetup = useCallback(() => {
    setAuthError(null);
    setStage(tokenRef.current ? 'ready' : 'locked');
  }, []);

  const login = useCallback(
    async (password: string) => {
      setAuthError(null);
      setRetryAfterSec(null);
      try {
        const res = await api.login(password, getDefaultDeviceLabel());
        tokenRef.current = res.token;
        setTokenState(res.token);
        await setStoredToken(res.token);
        setIsOffline(false);
        setStage('ready');
      } catch (err) {
        if (err instanceof ApiError) {
          setAuthError(err.message);
          if (err.retryAfterSec) setRetryAfterSec(err.retryAfterSec);
        } else {
          setAuthError('登录失败，请稍后重试');
        }
        throw err;
      }
    },
    [api],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network errors on logout
    }
    tokenRef.current = null;
    setTokenState(null);
    await setStoredToken(null);
    await clearOfflineCache();
    setStage('locked');
  }, [api]);

  const markOnline = useCallback(() => {
    setIsOffline(false);
    setCacheUpdatedAt(Date.now());
  }, []);

  const markOffline = useCallback(() => {
    setIsOffline(true);
  }, []);

  return {
    api,
    stage,
    serverUrl,
    token,
    deviceId,
    isOffline,
    cacheUpdatedAt,
    authError,
    retryAfterSec,
    testAndSaveServerUrl,
    openServerSetup,
    canCancelServerSetup,
    cancelServerSetup,
    login,
    logout,
    markOnline,
    markOffline,
  };
}
