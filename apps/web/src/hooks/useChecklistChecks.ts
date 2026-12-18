import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import type { Checklist, ChecklistItem } from '@pocket-note/shared';
import { ApiError, type ApiClient } from '../lib/api-client';
import { writeCachedChecklists } from '../lib/storage';

type Check = Pick<ChecklistItem, 'checked' | 'updatedAt'>;
interface PendingCheck {
  desired: boolean;
  reset: boolean;
  done: Promise<Check>;
}

function withChecks(list: Checklist, changes: Map<string, Check>) {
  if (!changes.size) return list;
  let updatedAt = list.updatedAt;
  const items = list.items.map((item) => {
    const check = changes.get(item.id);
    if (!check) return item;
    updatedAt = Math.max(updatedAt, check.updatedAt);
    return { ...item, checked: check.checked, updatedAt: Math.max(item.updatedAt, check.updatedAt) };
  });
  return { ...list, updatedAt, items, checkedCount: items.filter((item) => item.checked).length };
}

export function useChecklistChecks(
  api: ApiClient,
  lists: Checklist[],
  setLists: Dispatch<SetStateAction<Checklist[]>>,
  setError: (message: string) => void,
  onOnline: () => void,
  onOffline: () => void,
) {
  const pending = useRef(new Map<string, PendingCheck>());
  const latest = useRef(lists);
  latest.current = lists;

  const mergeWithActiveToggles = useCallback((list: Checklist) => {
    const changes = new Map<string, Check>();
    for (const item of list.items) {
      const entry = pending.current.get(`${list.id}:${item.id}`);
      if (entry) changes.set(item.id, { checked: entry.desired, updatedAt: item.updatedAt });
    }
    return withChecks(list, changes);
  }, []);

  const publish = useCallback((id: string, changes: Map<string, Check>) => {
    if (!changes.size) return;
    setLists((prev) => {
      const next = prev.map((list) => list.id === id ? withChecks(list, changes) : list);
      void writeCachedChecklists(next);
      return next;
    });
  }, [setLists]);

  const report = useCallback((err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.isNetworkError) onOffline();
    setError(err instanceof Error ? err.message : fallback);
  }, [onOffline, setError]);

  const resetChecklist = useCallback(async (id: string) => {
    const list = latest.current.find((c) => c.id === id);
    if (!list) return;
    const queue = pending.current;
    // Finish earlier writes before reset. Later taps update the UI immediately
    // but wait for this reset's confirmed values before sending their requests.
    const before = list.items.map((item) => queue.get(`${id}:${item.id}`)?.done ?? item);
    const reset = Promise.all(before).then(async (confirmed) => {
      try {
        const updated = await api.resetChecklist(id);
        onOnline();
        return new Map(updated.items.map((item) => [item.id, item]));
      } catch (err) {
        report(err, '重置失败');
        return new Map(list.items.map((item, index) => [item.id, confirmed[index]!]));
      }
    });

    const optimistic = new Map<string, Check>();
    const entries = list.items.map((item) => {
      const key = `${id}:${item.id}`;
      const entry = {
        desired: false,
        reset: true,
        done: reset.then((checks) => checks.get(item.id) ?? item),
      };
      queue.set(key, entry);
      optimistic.set(item.id, { checked: false, updatedAt: item.updatedAt });
      return { key, entry, item };
    });
    publish(id, optimistic);
    const checks = await reset;
    const settled = new Map<string, Check>();
    for (const { key, entry, item } of entries) {
      if (queue.get(key) !== entry) continue;
      queue.delete(key);
      settled.set(item.id, checks.get(item.id) ?? item);
    }
    publish(id, settled);
  }, [api, onOnline, publish, report]);

  const toggleItem = useCallback(async (id: string, itemId: string, checked: boolean) => {
    const item = latest.current.find((list) => list.id === id)?.items.find((it) => it.id === itemId);
    if (!item) return;
    const key = `${id}:${itemId}`;
    const queue = pending.current;
    const previous = queue.get(key);
    publish(id, new Map([[itemId, { checked, updatedAt: item.updatedAt }]]));
    if (previous && !previous.reset) {
      previous.desired = checked;
      return;
    }

    const entry: PendingCheck = {
      desired: checked,
      reset: false,
      done: previous?.done ?? Promise.resolve(item),
    };
    queue.set(key, entry);
    entry.done = entry.done.then(async (confirmed) => {
      while (entry.desired !== confirmed.checked) {
        const target = entry.desired;
        try {
          const result = await api.updateChecklistItem(id, itemId, { checked: target });
          confirmed = result.item;
          onOnline();
          if (entry.desired === target) break;
        } catch (err) {
          if (entry.desired === target) report(err, '更新状态失败');
          break;
        }
      }
      if (queue.get(key) === entry) {
        queue.delete(key);
        publish(id, new Map([[itemId, confirmed]]));
      }
      return confirmed;
    });
    await entry.done;
  }, [api, onOnline, publish, report]);

  return { mergeWithActiveToggles, resetChecklist, toggleItem };
}
