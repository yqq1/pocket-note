import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatLocalMonth,
  UNDO_TOAST_MS,
  type CreateExpenseInput,
  type Expense,
  type UpdateExpenseInput,
} from '@pocket-note/shared';
import { ApiClient, ApiError } from '../lib/api-client';
import { readCachedExpenses, writeCachedExpenses } from '../lib/storage';
import { createDeleteUndoCoordinator } from '../lib/undo-delete';

export function isTempExpenseId(id: string): boolean {
  return id.startsWith('temp-exp-');
}

function sortExpenses(list: Expense[]): Expense[] {
  return [...list].sort((a, b) => {
    if (a.spentDate !== b.spentDate) {
      return b.spentDate.localeCompare(a.spentDate);
    }
    return b.createdAt - a.createdAt;
  });
}

export interface PendingUndoExpense {
  expense: Expense;
  expiresAt: number;
  triggeredAt: number;
}

export interface ExpenseDayGroup {
  spentDate: string;
  subtotalCents: number;
  items: Expense[];
}

export function groupExpensesByDay(
  expenses: Expense[],
  month: string,
): { totalCents: number; count: number; days: ExpenseDayGroup[] } {
  const dayMap = new Map<string, Expense[]>();
  let totalCents = 0;
  let count = 0;

  for (const item of expenses) {
    if (!item.spentDate.startsWith(`${month}-`)) continue;
    totalCents += item.amountCents;
    count += 1;
    const list = dayMap.get(item.spentDate) ?? [];
    list.push(item);
    dayMap.set(item.spentDate, list);
  }

  const days: ExpenseDayGroup[] = [...dayMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([spentDate, items]) => ({
      spentDate,
      subtotalCents: items.reduce((sum, x) => sum + x.amountCents, 0),
      items: items.sort((a, b) => b.createdAt - a.createdAt),
    }));

  return { totalCents, count, days };
}

interface UseExpensesOptions {
  api: ApiClient;
  enabled: boolean;
  onOnline: () => void;
  onOffline: () => void;
}

export function useExpenses({
  api,
  enabled,
  onOnline,
  onOffline,
}: UseExpensesOptions) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingUndo, setPendingUndo] = useState<PendingUndoExpense | null>(
    null,
  );
  const undoTimerRef = useRef<number | null>(null);
  const expensesRef = useRef<Expense[]>(expenses);
  expensesRef.current = expenses;
  const deleteCoordinatorRef = useRef(createDeleteUndoCoordinator());

  const fetchExpenses = useCallback(async () => {
    if (!enabled) return;
    try {
      const items = await api.listExpenses();
      const sorted = sortExpenses(items);
      setExpenses(sorted);
      setError(null);
      onOnline();
      void writeCachedExpenses(sorted);
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        onOffline();
      } else {
        setError(err instanceof Error ? err.message : '加载账单失败');
      }
    } finally {
      setLoading(false);
    }
  }, [api, enabled, onOnline, onOffline]);

  useEffect(() => {
    if (!enabled) {
      setExpenses([]);
      setLoading(true);
      setError(null);
      return;
    }

    let cancelled = false;
    (async () => {
      const cached = await readCachedExpenses();
      if (!cancelled && cached.length > 0) {
        setExpenses(sortExpenses(cached));
        setLoading(false);
      }
      if (!cancelled) {
        await fetchExpenses();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, fetchExpenses]);

  const createExpense = useCallback(
    async (input: CreateExpenseInput): Promise<Expense> => {
      const tempId = `temp-exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = Date.now();
      const optimistic: Expense = {
        id: tempId,
        amountCents: input.amountCents,
        category: input.category,
        note: input.note.replace(/[\r\n]+/g, ' ').trim(),
        spentDate: input.spentDate,
        createdAt: now,
        updatedAt: now,
      };
      setExpenses((prev) => sortExpenses([optimistic, ...prev]));
      setError(null);

      try {
        const created = await api.createExpense(input);
        setExpenses((prev) => {
          const next = sortExpenses(
            prev.map((e) => (e.id === tempId ? created : e)),
          );
          void writeCachedExpenses(next);
          return next;
        });
        onOnline();
        return created;
      } catch (err) {
        setExpenses((prev) => prev.filter((e) => e.id !== tempId));
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        const msg = err instanceof Error ? err.message : '记账失败';
        setError(msg);
        throw err;
      }
    },
    [api, onOnline, onOffline],
  );

  const updateExpense = useCallback(
    async (id: string, input: UpdateExpenseInput): Promise<Expense> => {
      if (isTempExpenseId(id)) {
        const msg = '正在保存中，请稍后再编辑';
        setError(msg);
        throw new Error(msg);
      }
      const snapshot = expensesRef.current.find((e) => e.id === id);
      if (snapshot) {
        const optimistic: Expense = {
          ...snapshot,
          ...input,
          note:
            input.note !== undefined
              ? input.note.replace(/[\r\n]+/g, ' ').trim()
              : snapshot.note,
          updatedAt: Date.now(),
        };
        setExpenses((prev) =>
          sortExpenses(prev.map((e) => (e.id === id ? optimistic : e))),
        );
      }
      setError(null);

      try {
        const updated = await api.updateExpense(id, input);
        setExpenses((prev) => {
          const next = sortExpenses(
            prev.map((e) => (e.id === id ? updated : e)),
          );
          void writeCachedExpenses(next);
          return next;
        });
        onOnline();
        return updated;
      } catch (err) {
        if (snapshot) {
          setExpenses((prev) =>
            sortExpenses(prev.map((e) => (e.id === id ? snapshot : e))),
          );
        }
        if (err instanceof ApiError && err.isNetworkError) onOffline();
        const msg = err instanceof Error ? err.message : '更新支出失败';
        setError(msg);
        throw err;
      }
    },
    [api, onOnline, onOffline],
  );

  const deleteExpense = useCallback(
    async (expense: Expense) => {
      if (isTempExpenseId(expense.id)) {
        setError('正在保存中，请稍后再删除');
        return;
      }
      setExpenses((prev) => prev.filter((e) => e.id !== expense.id));

      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      const now = Date.now();
      setPendingUndo({
        expense,
        expiresAt: now + UNDO_TOAST_MS,
        triggeredAt: now,
      });
      undoTimerRef.current = window.setTimeout(() => {
        setPendingUndo(null);
        undoTimerRef.current = null;
      }, UNDO_TOAST_MS);

      await deleteCoordinatorRef.current.runDelete(
        expense.id,
        async () => {
          try {
            await api.deleteExpense(expense.id);
            setExpenses((prev) => {
              void writeCachedExpenses(prev);
              return prev;
            });
            onOnline();
          } catch (err) {
            setPendingUndo((cur) =>
              cur?.expense.id === expense.id ? null : cur,
            );
            if (err instanceof ApiError && err.isNetworkError) onOffline();
            setError(err instanceof Error ? err.message : '删除支出失败');
            throw err;
          }
        },
        () => {
          setExpenses((prev) => {
            if (prev.some((e) => e.id === expense.id)) return prev;
            return sortExpenses([expense, ...prev]);
          });
        },
      );
    },
    [api, onOnline, onOffline],
  );

  const undoDelete = useCallback(async () => {
    if (!pendingUndo) return;
    const target = pendingUndo.expense;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setPendingUndo(null);

    try {
      const result = await deleteCoordinatorRef.current.runUndo(
        target.id,
        () => api.restoreExpense(target.id),
        () => {
          setExpenses((prev) => {
            if (prev.some((e) => e.id === target.id)) return prev;
            const next = sortExpenses([target, ...prev]);
            void writeCachedExpenses(next);
            return next;
          });
          setError(null);
        },
      );
      if (result.mode === 'remote') {
        const restored = result.item;
        setExpenses((prev) => {
          const without = prev.filter((e) => e.id !== restored.id);
          const next = sortExpenses([restored, ...without]);
          void writeCachedExpenses(next);
          return next;
        });
        onOnline();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤销失败');
    }
  }, [api, pendingUndo, onOnline]);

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

  const clearError = useCallback(() => setError(null), []);

  const currentMonth = formatLocalMonth();
  const currentMonthCount = useMemo(
    () =>
      expenses.filter((e) => e.spentDate.startsWith(`${currentMonth}-`)).length,
    [expenses, currentMonth],
  );

  return {
    expenses,
    currentMonthCount,
    loading,
    error,
    clearError,
    pendingUndo,
    createExpense,
    updateExpense,
    deleteExpense,
    undoDelete,
    dismissUndo,
    refresh: fetchExpenses,
  };
}
