import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  UNDO_TOAST_MS,
  type ConvertMemoToChecklistInput,
  type Memo,
  type MemoStatus,
  type UploadedImageResponse,
} from '@pocket-note/shared';
import { ApiClient, ApiError } from '../lib/api-client';
import { compressImageBeforeUpload } from '../lib/image-compress';
import { readCachedMemos, writeCachedMemos } from '../lib/storage';

const STATUS_WEIGHT: Record<MemoStatus, number> = {
  pinned: 0,
  normal: 1,
  abandoned: 2,
};

function sortMemos(list: Memo[]): Memo[] {
  return [...list].sort((a, b) => {
    const wa = STATUS_WEIGHT[a.status];
    const wb = STATUS_WEIGHT[b.status];
    if (wa !== wb) return wa - wb;
    const sa = typeof a.sortOrder === 'number' ? a.sortOrder : 0;
    const sb = typeof b.sortOrder === 'number' ? b.sortOrder : 0;
    if (sa !== sb) return sa - sb;
    return b.createdAt - a.createdAt;
  });
}

function getMinSortOrder(list: Memo[], status: MemoStatus): number {
  let min = 0;
  let found = false;
  for (const m of list) {
    if (m.status !== status) continue;
    const s = typeof m.sortOrder === 'number' ? m.sortOrder : 0;
    if (!found || s < min) {
      min = s;
      found = true;
    }
  }
  return found ? min - 1 : 0;
}

export interface PendingUndoMemo {
  memo: Memo;
  expiresAt: number;
}

interface UseMemosOptions {
  api: ApiClient;
  enabled: boolean;
  onOnline: () => void;
  onOffline: () => void;
  onChecklistsChanged?: () => void;
}

export function useMemos({
  api,
  enabled,
  onOnline,
  onOffline,
  onChecklistsChanged,
}: UseMemosOptions) {
  const [memos, setMemos] = useState<Memo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingUndo, setPendingUndo] = useState<PendingUndoMemo | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const memosRef = useRef<Memo[]>(memos);
  memosRef.current = memos;
  // Keep a stable React/FLIP key when an optimistic tempId is replaced by the server UUID
  const stableKeyMapRef = useRef<Map<string, string>>(new Map());
  // Track only locally created/restored keys that should play enter micro-animation
  const enteringKeysRef = useRef<Set<string>>(new Set());
  // Coordinate delete vs rapid undo on the server
  const inFlightDeletesRef = useRef<Map<string, Promise<void>>>(new Map());
  const cancelledDeleteIdsRef = useRef<Set<string>>(new Set());

  const getStableKey = useCallback((id: string) => {
    return stableKeyMapRef.current.get(id) ?? id;
  }, []);

  const isEnteringKey = useCallback((stableKey: string) => {
    return enteringKeysRef.current.has(stableKey);
  }, []);

  const clearEnteringKey = useCallback((stableKey: string) => {
    enteringKeysRef.current.delete(stableKey);
  }, []);

  const fetchMemos = useCallback(async () => {
    if (!enabled) return;
    try {
      const items = await api.listMemos();
      const sorted = sortMemos(items);
      setMemos(sorted);
      setError(null);
      onOnline();
      void writeCachedMemos(sorted);
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        onOffline();
      } else if (err instanceof Error) {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [api, enabled, onOnline, onOffline]);

  // Load offline snapshot immediately, then refresh from server
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    void readCachedMemos().then((cached) => {
      if (active && cached.length > 0) {
        setMemos(sortMemos(cached));
        setLoading(false);
      }
      if (active) {
        void fetchMemos();
      }
    });
    return () => {
      active = false;
    };
  }, [enabled, fetchMemos]);

  const filteredMemos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return memos;
    return memos.filter((m) => m.content.toLowerCase().includes(q));
  }, [memos, searchQuery]);

  const grouped = useMemo(() => {
    const pinned: Memo[] = [];
    const normal: Memo[] = [];
    const abandoned: Memo[] = [];
    for (const m of filteredMemos) {
      if (m.status === 'pinned') pinned.push(m);
      else if (m.status === 'normal') normal.push(m);
      else abandoned.push(m);
    }
    return { pinned, normal, abandoned };
  }, [filteredMemos]);

  const uploadImage = useCallback(
    async (file: File): Promise<UploadedImageResponse> => {
      const optimized = await compressImageBeforeUpload(file);
      return api.uploadImage(optimized);
    },
    [api],
  );

  const createMemo = useCallback(
    async (content: string, uploadedImages: UploadedImageResponse[]) => {
      const tempId = `temp-${Date.now()}`;
      const now = Date.now();
      const optimistic: Memo = {
        id: tempId,
        content,
        status: 'normal',
        pinnedAt: null,
        sortOrder: getMinSortOrder(memosRef.current, 'normal'),
        createdAt: now,
        updatedAt: now,
        images: uploadedImages.map((img, idx) => ({
          ...img,
          sortOrder: idx,
        })),
      };

      enteringKeysRef.current.add(tempId);
      setMemos((prev) => sortMemos([optimistic, ...prev]));
      setError(null);

      try {
        const created = await api.createMemo({
          content,
          imageIds: uploadedImages.map((img) => img.id),
        });
        stableKeyMapRef.current.set(created.id, tempId);
        setMemos((prev) => {
          const next = sortMemos(
            prev.map((m) => (m.id === tempId ? created : m)),
          );
          void writeCachedMemos(next);
          return next;
        });
        onOnline();
        return created;
      } catch (err) {
        enteringKeysRef.current.delete(tempId);
        setMemos((prev) => prev.filter((m) => m.id !== tempId));
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '发送失败');
        throw err;
      }
    },
    [api, onOnline, onOffline],
  );

  const updateMemo = useCallback(
    async (id: string, patch: { content?: string; status?: MemoStatus }) => {
      const prevSnapshot = memos;
      const now = Date.now();
      setMemos((prev) =>
        sortMemos(
          prev.map((m) => {
            if (m.id !== id) return m;
            const nextStatus = patch.status ?? m.status;
            const statusChanged = nextStatus !== m.status;
            return {
              ...m,
              content: patch.content ?? m.content,
              status: nextStatus,
              pinnedAt:
                nextStatus === 'pinned'
                  ? m.status === 'pinned'
                    ? (m.pinnedAt ?? now)
                    : now
                  : null,
              sortOrder: statusChanged
                ? getMinSortOrder(prev, nextStatus)
                : m.sortOrder,
              updatedAt: now,
            };
          }),
        ),
      );

      try {
        const updated = await api.updateMemo(id, patch);
        setMemos((prev) => {
          const next = sortMemos(prev.map((m) => (m.id === id ? updated : m)));
          void writeCachedMemos(next);
          return next;
        });
        onOnline();
      } catch (err) {
        setMemos(prevSnapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '更新失败');
        throw err;
      }
    },
    [api, memos, onOnline, onOffline],
  );

  const deleteMemo = useCallback(
    async (memo: Memo) => {
      cancelledDeleteIdsRef.current.delete(memo.id);
      setMemos((prev) => prev.filter((m) => m.id !== memo.id));

      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      setPendingUndo({ memo, expiresAt: Date.now() + UNDO_TOAST_MS });
      undoTimerRef.current = window.setTimeout(() => {
        setPendingUndo(null);
        undoTimerRef.current = null;
      }, UNDO_TOAST_MS);

      const deletePromise = (async () => {
        try {
          await api.deleteMemo(memo.id);
          setMemos((prev) => {
            void writeCachedMemos(prev);
            return prev;
          });
          onOnline();
        } catch (err) {
          if (!cancelledDeleteIdsRef.current.has(memo.id)) {
            setMemos((prev) => {
              if (prev.some((m) => m.id === memo.id)) return prev;
              return sortMemos([memo, ...prev]);
            });
          }
          // Only dismiss toast if it still belongs to the failed item
          setPendingUndo((cur) => (cur?.memo.id === memo.id ? null : cur));
          if (err instanceof ApiError && err.isNetworkError) onOffline();
          setError(err instanceof Error ? err.message : '删除失败');
        } finally {
          inFlightDeletesRef.current.delete(memo.id);
        }
      })();

      inFlightDeletesRef.current.set(memo.id, deletePromise);
      await deletePromise;
    },
    [api, onOnline, onOffline],
  );

  const undoDelete = useCallback(async () => {
    if (!pendingUndo) return;
    const target = pendingUndo.memo;
    cancelledDeleteIdsRef.current.add(target.id);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setPendingUndo(null);

    try {
      const pendingDelete = inFlightDeletesRef.current.get(target.id);
      if (pendingDelete) {
        await pendingDelete;
      }
      const restored = await api.restoreMemo(target.id);
      enteringKeysRef.current.add(getStableKey(restored.id));
      setMemos((prev) => {
        const without = prev.filter((m) => m.id !== restored.id);
        const next = sortMemos([restored, ...without]);
        void writeCachedMemos(next);
        return next;
      });
      onOnline();
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤销失败');
    }
  }, [api, getStableKey, pendingUndo, onOnline]);

  // Expire undo toast promptly if app returns from background past expiresAt
  useEffect(() => {
    if (!pendingUndo) return;
    const checkExpiry = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() >= pendingUndo.expiresAt
      ) {
        if (undoTimerRef.current !== null) {
          window.clearTimeout(undoTimerRef.current);
          undoTimerRef.current = null;
        }
        setPendingUndo(null);
      }
    };
    document.addEventListener('visibilitychange', checkExpiry);
    return () => document.removeEventListener('visibilitychange', checkExpiry);
  }, [pendingUndo]);

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setPendingUndo(null);
  }, []);

  const convertToChecklist = useCallback(
    async (memoId: string, input: ConvertMemoToChecklistInput) => {
      const res = await api.convertMemoToChecklist(memoId, input);
      if (res.deletedMemo) {
        setMemos((prev) => {
          const next = prev.filter((m) => m.id !== memoId);
          void writeCachedMemos(next);
          return next;
        });
      }
      onChecklistsChanged?.();
      onOnline();
      return res;
    },
    [api, onChecklistsChanged, onOnline],
  );

  const reorderMemos = useCallback(
    async (status: MemoStatus, orderedIds: string[]) => {
      const prevSnapshot = memos;
      const orderMap = new Map<string, number>();
      orderedIds.forEach((id, idx) => orderMap.set(id, idx));

      setMemos((prev) => {
        const next = sortMemos(
          prev.map((m) => {
            if (m.status !== status) return m;
            const nextOrder = orderMap.get(m.id);
            return nextOrder !== undefined ? { ...m, sortOrder: nextOrder } : m;
          }),
        );
        void writeCachedMemos(next);
        return next;
      });

      try {
        await api.reorderMemos(status, orderedIds);
        onOnline();
      } catch (err) {
        setMemos(prevSnapshot);
        void writeCachedMemos(prevSnapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '保存排序失败');
      }
    },
    [api, memos, onOnline, onOffline],
  );

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  return {
    memos: filteredMemos,
    allCount: memos.length,
    activeCount: memos.filter((m) => m.status !== 'abandoned').length,
    grouped,
    loading,
    error,
    clearError: () => setError(null),
    searchQuery,
    setSearchQuery,
    pendingUndo,
    getStableKey,
    isEnteringKey,
    clearEnteringKey,
    refresh: fetchMemos,
    uploadImage,
    createMemo,
    updateMemo,
    deleteMemo,
    undoDelete,
    dismissUndo,
    convertToChecklist,
    reorderMemos,
  };
}
