import { useCallback, useEffect, useRef, useState } from 'react';
import type { Checklist } from '@pocket-note/shared';
import { ApiClient, ApiError } from '../lib/api-client';
import { readCachedChecklists, writeCachedChecklists } from '../lib/storage';

interface UseChecklistsOptions {
  api: ApiClient;
  enabled: boolean;
  onOnline: () => void;
  onOffline: () => void;
}

export function useChecklists({
  api,
  enabled,
  onOnline,
  onOffline,
}: UseChecklistsOptions) {
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const checklistsRef = useRef<Checklist[]>(checklists);
  checklistsRef.current = checklists;

  // Per-item serialized toggle state to guarantee last user intent wins even under out-of-order HTTP responses
  const itemToggleMapRef = useRef<
    Map<string, { desired: boolean; inFlight: boolean; seq: number }>
  >(new Map());

  const mergeWithActiveToggles = useCallback(
    (checklist: Checklist): Checklist => {
      let overridden = false;
      const items = checklist.items.map((it) => {
        const pending = itemToggleMapRef.current.get(
          `${checklist.id}:${it.id}`,
        );
        if (pending && pending.inFlight && it.checked !== pending.desired) {
          overridden = true;
          return { ...it, checked: pending.desired };
        }
        return it;
      });
      if (!overridden) return checklist;
      return {
        ...checklist,
        items,
        checkedCount: items.filter((i) => i.checked).length,
      };
    },
    [],
  );

  const fetchChecklists = useCallback(async () => {
    if (!enabled) return;
    try {
      const items = await api.listChecklists();
      const merged = items.map(mergeWithActiveToggles);
      setChecklists(merged);
      setError(null);
      onOnline();
      void writeCachedChecklists(merged);
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        onOffline();
      } else if (err instanceof Error) {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [api, enabled, mergeWithActiveToggles, onOnline, onOffline]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    void readCachedChecklists().then((cached) => {
      if (active && cached.length > 0) {
        setChecklists(cached);
        setLoading(false);
      }
      if (active) {
        void fetchChecklists();
      }
    });
    return () => {
      active = false;
    };
  }, [enabled, fetchChecklists]);

  const syncLocal = useCallback((next: Checklist[]) => {
    setChecklists(next);
    void writeCachedChecklists(next);
  }, []);

  const createChecklist = useCallback(
    async (title: string) => {
      const created = await api.createChecklist({ title });
      setChecklists((prev) => {
        const next = [...prev, created];
        void writeCachedChecklists(next);
        return next;
      });
      onOnline();
      return created;
    },
    [api, onOnline],
  );

  const renameChecklist = useCallback(
    async (id: string, title: string) => {
      const snapshot = checklists;
      setChecklists((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title } : c)),
      );
      try {
        const updated = await api.updateChecklist(id, { title });
        setChecklists((prev) => {
          const next = prev.map((c) => (c.id === id ? updated : c));
          void writeCachedChecklists(next);
          return next;
        });
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '重命名失败');
        throw err;
      }
    },
    [api, checklists, onOnline, onOffline],
  );

  const deleteChecklist = useCallback(
    async (id: string) => {
      const snapshot = checklists;
      setChecklists((prev) => prev.filter((c) => c.id !== id));
      try {
        await api.deleteChecklist(id);
        setChecklists((prev) => {
          void writeCachedChecklists(prev);
          return prev;
        });
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '删除清单失败');
        throw err;
      }
    },
    [api, checklists, onOnline, onOffline],
  );

  const resetChecklist = useCallback(
    async (id: string) => {
      const snapshot = checklistsRef.current;
      for (const [key, entry] of itemToggleMapRef.current.entries()) {
        if (key.startsWith(`${id}:`)) {
          entry.desired = false;
          entry.seq += 1;
        }
      }
      setChecklists((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                checkedCount: 0,
                items: c.items.map((item) => ({ ...item, checked: false })),
              }
            : c,
        ),
      );
      try {
        const updated = await api.resetChecklist(id);
        setChecklists((prev) => {
          const next = prev.map((c) => (c.id === id ? updated : c));
          void writeCachedChecklists(next);
          return next;
        });
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '重置失败');
      }
    },
    [api, onOnline, onOffline],
  );

  const duplicateChecklist = useCallback(
    async (id: string) => {
      const created = await api.duplicateChecklist(id);
      setChecklists((prev) => {
        const next = [...prev, created];
        void writeCachedChecklists(next);
        return next;
      });
      onOnline();
      return created;
    },
    [api, onOnline],
  );

  const addItem = useCallback(
    async (checklistId: string, title: string, note = '') => {
      const res = await api.createChecklistItem(checklistId, { title, note });
      setChecklists((prev) => {
        const next = prev.map((c) =>
          c.id === checklistId ? res.checklist : c,
        );
        void writeCachedChecklists(next);
        return next;
      });
      onOnline();
      return res.item;
    },
    [api, onOnline],
  );

  const toggleItem = useCallback(
    async (checklistId: string, itemId: string, checked: boolean) => {
      const key = `${checklistId}:${itemId}`;
      const existing = itemToggleMapRef.current.get(key);
      const entry = existing ?? {
        desired: checked,
        inFlight: false,
        seq: 0,
      };
      entry.desired = checked;
      entry.seq += 1;
      itemToggleMapRef.current.set(key, entry);

      // Optimistic update immediately reflects latest user click
      setChecklists((prev) => {
        const next = prev.map((c) => {
          if (c.id !== checklistId) return c;
          const items = c.items.map((it) =>
            it.id === itemId ? { ...it, checked } : it,
          );
          return {
            ...c,
            items,
            checkedCount: items.filter((i) => i.checked).length,
          };
        });
        void writeCachedChecklists(next);
        return next;
      });

      if (entry.inFlight) return;
      entry.inFlight = true;

      let lastSent: boolean | null = null;
      try {
        while (lastSent !== entry.desired) {
          const targetChecked: boolean = entry.desired;
          const sentSeq: number = entry.seq;
          lastSent = targetChecked;

          try {
            const res = await api.updateChecklistItem(checklistId, itemId, {
              checked: targetChecked,
            });
            onOnline();
            if (entry.seq === sentSeq) {
              setChecklists((prev) => {
                const next = prev.map((c) =>
                  c.id === checklistId
                    ? mergeWithActiveToggles(res.checklist)
                    : c,
                );
                void writeCachedChecklists(next);
                return next;
              });
            }
          } catch (err) {
            if (entry.seq === sentSeq) {
              setChecklists((prev) => {
                const next = prev.map((c) => {
                  if (c.id !== checklistId) return c;
                  const items = c.items.map((it) =>
                    it.id === itemId ? { ...it, checked: !targetChecked } : it,
                  );
                  return {
                    ...c,
                    items,
                    checkedCount: items.filter((i) => i.checked).length,
                  };
                });
                void writeCachedChecklists(next);
                return next;
              });
              if (err instanceof ApiError && err.isNetworkError) onOffline();
              setError(err instanceof Error ? err.message : '更新状态失败');
              break;
            }
          }
        }
      } finally {
        entry.inFlight = false;
        if (itemToggleMapRef.current.get(key) === entry) {
          itemToggleMapRef.current.delete(key);
        }
      }
    },
    [api, mergeWithActiveToggles, onOnline, onOffline],
  );

  const updateItem = useCallback(
    async (
      checklistId: string,
      itemId: string,
      patch: { title?: string; note?: string },
    ) => {
      const snapshot = checklists;
      setChecklists((prev) =>
        prev.map((c) => {
          if (c.id !== checklistId) return c;
          return {
            ...c,
            items: c.items.map((it) =>
              it.id === itemId
                ? {
                    ...it,
                    title: patch.title ?? it.title,
                    note: patch.note ?? it.note,
                  }
                : it,
            ),
          };
        }),
      );
      try {
        const res = await api.updateChecklistItem(checklistId, itemId, patch);
        setChecklists((prev) => {
          const next = prev.map((c) =>
            c.id === checklistId ? res.checklist : c,
          );
          void writeCachedChecklists(next);
          return next;
        });
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '保存条目失败');
        throw err;
      }
    },
    [api, checklists, onOnline, onOffline],
  );

  const deleteItem = useCallback(
    async (checklistId: string, itemId: string) => {
      const snapshot = checklists;
      setChecklists((prev) =>
        prev.map((c) => {
          if (c.id !== checklistId) return c;
          const items = c.items.filter((i) => i.id !== itemId);
          return {
            ...c,
            items,
            totalCount: items.length,
            checkedCount: items.filter((i) => i.checked).length,
          };
        }),
      );
      try {
        await api.deleteChecklistItem(checklistId, itemId);
        setChecklists((prev) => {
          void writeCachedChecklists(prev);
          return prev;
        });
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '删除条目失败');
      }
    },
    [api, checklists, onOnline, onOffline],
  );

  const reorderChecklists = useCallback(
    async (orderedIds: string[]) => {
      const snapshot = checklists;
      const byId = new Map(checklists.map((c) => [c.id, c]));
      const nextList: Checklist[] = [];
      for (const id of orderedIds) {
        const found = byId.get(id);
        if (found) {
          nextList.push({ ...found, sortOrder: nextList.length });
          byId.delete(id);
        }
      }
      for (const rest of checklists) {
        if (byId.has(rest.id)) {
          nextList.push({ ...rest, sortOrder: nextList.length });
        }
      }

      setChecklists(nextList);
      void writeCachedChecklists(nextList);

      try {
        await api.reorderChecklists(orderedIds);
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        void writeCachedChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '保存清单排序失败');
      }
    },
    [api, checklists, onOnline, onOffline],
  );

  const reorderItems = useCallback(
    async (checklistId: string, orderedIds: string[]) => {
      const snapshot = checklists;
      setChecklists((prev) => {
        const next = prev.map((c) => {
          if (c.id !== checklistId) return c;
          const byId = new Map(c.items.map((it) => [it.id, it]));
          const reordered = [];
          for (const id of orderedIds) {
            const found = byId.get(id);
            if (found) {
              reordered.push({ ...found, sortOrder: reordered.length });
              byId.delete(id);
            }
          }
          for (const rest of c.items) {
            if (byId.has(rest.id)) {
              reordered.push({ ...rest, sortOrder: reordered.length });
            }
          }
          return { ...c, items: reordered };
        });
        void writeCachedChecklists(next);
        return next;
      });

      try {
        const res = await api.reorderChecklistItems(checklistId, orderedIds);
        setChecklists((prev) => {
          const next = prev.map((c) =>
            c.id === checklistId ? res.checklist : c,
          );
          void writeCachedChecklists(next);
          return next;
        });
        onOnline();
      } catch (err) {
        setChecklists(snapshot);
        void writeCachedChecklists(snapshot);
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        setError(err instanceof Error ? err.message : '保存条目排序失败');
      }
    },
    [api, checklists, onOnline, onOffline],
  );

  return {
    checklists,
    loading,
    error,
    clearError: () => setError(null),
    refresh: fetchChecklists,
    syncLocal,
    createChecklist,
    renameChecklist,
    deleteChecklist,
    resetChecklist,
    duplicateChecklist,
    addItem,
    toggleItem,
    updateItem,
    deleteItem,
    reorderChecklists,
    reorderItems,
  };
}
