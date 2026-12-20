import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  HEADER_DEVICE_ID,
  MAX_EXPENSE_AMOUNT_CENTS,
  MAX_EXPENSE_NOTE_LENGTH,
  SOFT_DELETE_GRACE_MS,
  type Expense,
  type ExpenseExportPayload,
  type SyncEventPayload,
} from '@pocket-note/shared';
import { runCleanup } from '../src/services/cleanup.js';
import { createTestContext, type TestContext } from './helpers.js';

describe('Expenses API', () => {
  let ctx: TestContext;
  let token: string;

  beforeEach(async () => {
    ctx = await createTestContext();
    token = await ctx.login();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  const authHeaders = () => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    [HEADER_DEVICE_ID]: 'dev-expense-test',
  });

  async function createExpense(payload: Record<string, unknown>) {
    const res = await ctx.app.request('/api/expenses', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    return res;
  }

  it('requires authentication on all expense endpoints', async () => {
    const endpoints = [
      { method: 'GET', url: '/api/expenses' },
      { method: 'GET', url: '/api/expenses/export' },
      { method: 'POST', url: '/api/expenses' },
      { method: 'PATCH', url: '/api/expenses/non-existent' },
      { method: 'DELETE', url: '/api/expenses/non-existent' },
      { method: 'POST', url: '/api/expenses/non-existent/restore' },
    ];
    for (const ep of endpoints) {
      const res = await ctx.app.request(ep.url, { method: ep.method });
      expect(res.status, `${ep.method} ${ep.url}`).toBe(401);
    }
  });

  it('supports CRUD, newline normalization, filtering, and validation', async () => {
    const invalidCases = [
      { amountCents: 0, category: 'food', note: 'zero', spentDate: '2026-12-20' },
      { amountCents: -100, category: 'food', note: 'neg', spentDate: '2026-12-20' },
      { amountCents: MAX_EXPENSE_AMOUNT_CENTS + 1, category: 'food', note: 'huge', spentDate: '2026-12-20' },
      { amountCents: 12.5, category: 'food', note: 'float', spentDate: '2026-12-20' },
      { amountCents: 500, category: 'invalid_cat', note: 'bad cat', spentDate: '2026-12-20' },
      { amountCents: 500, category: 'food', note: 'bad date', spentDate: '2026-02-30' },
      {
        amountCents: 500,
        category: 'food',
        note: 'x'.repeat(MAX_EXPENSE_NOTE_LENGTH + 1),
        spentDate: '2026-12-20',
      },
    ];
    for (const body of invalidCases) {
      const res = await createExpense(body);
      expect(res.status).toBe(400);
    }

    const r1 = await createExpense({
      amountCents: 2850,
      category: 'food',
      note: ' 午饭\n牛肉面 ',
      spentDate: '2026-12-20',
    });
    expect(r1.status).toBe(201);
    const created = ((await r1.json()) as { item: Expense }).item;
    expect(created.note).toBe('午饭 牛肉面');
    expect(created.amountCents).toBe(2850);

    const r2 = await createExpense({
      amountCents: 1500,
      category: 'other',
      note: '地铁车费',
      spentDate: '2026-11-15',
    });
    expect(r2.status).toBe(201);

    // Filter by month
    const decRes = await ctx.app.request('/api/expenses?month=2026-12', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(decRes.status).toBe(200);
    const decItems = ((await decRes.json()) as { items: Expense[] }).items;
    expect(decItems.map((x) => x.id)).toEqual([created.id]);

    // Filter invalid params
    const badMonthRes = await ctx.app.request('/api/expenses?month=2026-13', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(badMonthRes.status).toBe(400);

    const invertedRangeRes = await ctx.app.request(
      '/api/expenses?from=2026-12-20&to=2026-12-01',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(invertedRangeRes.status).toBe(400);

    // Patch update
    const patchRes = await ctx.app.request(`/api/expenses/${created.id}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ amountCents: 3000, category: 'entertainment' }),
    });
    expect(patchRes.status).toBe(200);
    const updated = ((await patchRes.json()) as { item: Expense }).item;
    expect(updated.amountCents).toBe(3000);
    expect(updated.category).toBe('entertainment');
    expect(updated.note).toBe('午饭 牛肉面');

    // Verify app_stats remains unchanged (does not expose expense counters)
    const statsRes = await ctx.app.request('/api/stats', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as Record<string, unknown>;
    expect(Object.keys(stats).sort()).toEqual([
      'checklistItemsChecked',
      'checklistsCompleted',
      'memosCompleted',
      'memosCreated',
      'startedAt',
    ]);
  });

  it('broadcasts expenses:changed SSE events on mutations', async () => {
    const events: SyncEventPayload[] = [];
    const unsubscribe = ctx.sse.subscribe((payload) => events.push(payload));
    try {
      const createRes = await createExpense({
        amountCents: 1200,
        category: 'food',
        note: '咖啡',
        spentDate: '2026-12-20',
      });
      const created = ((await createRes.json()) as { item: Expense }).item;

      await ctx.app.request(`/api/expenses/${created.id}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ note: '冰美式' }),
      });

      await ctx.app.request(`/api/expenses/${created.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });

      await ctx.app.request(`/api/expenses/${created.id}/restore`, {
        method: 'POST',
        headers: authHeaders(),
      });

      expect(events.map((e) => e.type)).toEqual([
        'expenses:changed',
        'expenses:changed',
        'expenses:changed',
        'expenses:changed',
      ]);
      expect(events.every((e) => e.deviceId === 'dev-expense-test')).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('handles soft delete, grace-window restore, expiry rejection, and cleanup purge', async () => {
    const createRes = await createExpense({
      amountCents: 9900,
      category: 'beauty',
      note: '洗面奶',
      spentDate: '2026-12-20',
    });
    const created = ((await createRes.json()) as { item: Expense }).item;

    // Soft delete
    const delRes = await ctx.app.request(`/api/expenses/${created.id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    expect(delRes.status).toBe(200);

    // Hidden from list
    const listAfterDel = await ctx.app.request('/api/expenses', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(((await listAfterDel.json()) as { items: Expense[] }).items).toHaveLength(0);

    // Restore within 10-minute grace window
    const restoreRes = await ctx.app.request(`/api/expenses/${created.id}/restore`, {
      method: 'POST',
      headers: authHeaders(),
    });
    expect(restoreRes.status).toBe(200);
    const restored = ((await restoreRes.json()) as { item: Expense }).item;
    expect(restored.id).toBe(created.id);

    // Soft delete again and backdate beyond SOFT_DELETE_GRACE_MS
    await ctx.app.request(`/api/expenses/${created.id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const expiredTs = Date.now() - SOFT_DELETE_GRACE_MS - 5000;
    ctx.db
      .prepare('UPDATE expenses SET deleted_at = ? WHERE id = ?')
      .run(expiredTs, created.id);

    // Restore rejected even before cleanup runs
    const expiredRestoreRes = await ctx.app.request(
      `/api/expenses/${created.id}/restore`,
      { method: 'POST', headers: authHeaders() },
    );
    expect(expiredRestoreRes.status).toBe(404);

    // Cleanup physically purges expired row
    const summary = await runCleanup(ctx.db, ctx.uploadsDir);
    expect(summary.purgedExpenses).toBe(1);

    const raw = ctx.db
      .prepare('SELECT id FROM expenses WHERE id = ?')
      .get(created.id);
    expect(raw).toBeUndefined();
  });

  it('exports expenses across calendar ranges, empty state, and escapes markdown pipes', async () => {
    // Empty export check
    const emptyRes = await ctx.app.request(
      '/api/expenses/export?range=this_month&today=2026-12-20&format=json',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(emptyRes.status).toBe(200);
    const emptyPayload = (await emptyRes.json()) as ExpenseExportPayload;
    expect(emptyPayload.count).toBe(0);
    expect(emptyPayload.totalCents).toBe(0);
    expect(emptyPayload.byCategory).toEqual([]);
    expect(emptyPayload.promptText).toContain('暂无支出记录');

    // Seed data across 4 months: Sep, Oct, Nov, Dec 2026
    await createExpense({
      amountCents: 10000,
      category: 'other',
      note: '9月旧记录',
      spentDate: '2026-09-30',
    });
    await createExpense({
      amountCents: 20000,
      category: 'entertainment',
      note: '10月电影 | IMAX',
      spentDate: '2026-10-01',
    });
    await createExpense({
      amountCents: 30000,
      category: 'beauty',
      note: '11月精华',
      spentDate: '2026-11-12',
    });
    await createExpense({
      amountCents: 5000,
      category: 'food',
      note: '12月午饭 | 加蛋',
      spentDate: '2026-12-20',
    });

    // this_month
    const thisMonth = (await (
      await ctx.app.request(
        '/api/expenses/export?range=this_month&today=2026-12-20',
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json()) as ExpenseExportPayload;
    expect(thisMonth.dateFrom).toBe('2026-12-01');
    expect(thisMonth.dateTo).toBe('2026-12-31');
    expect(thisMonth.count).toBe(1);
    expect(thisMonth.totalCents).toBe(5000);
    expect(thisMonth.byCategory[0]?.ratio).toBe(1);
    expect(thisMonth.promptText).toContain('12月午饭 \\| 加蛋');

    // last_month
    const lastMonth = (await (
      await ctx.app.request(
        '/api/expenses/export?range=last_month&today=2026-12-20',
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json()) as ExpenseExportPayload;
    expect(lastMonth.dateFrom).toBe('2026-11-01');
    expect(lastMonth.dateTo).toBe('2026-11-30');
    expect(lastMonth.count).toBe(1);
    expect(lastMonth.totalCents).toBe(30000);

    // last_3_months (calendar months: Oct, Nov, Dec 2026 — excludes Sep 30!)
    const last3 = (await (
      await ctx.app.request(
        '/api/expenses/export?range=last_3_months&today=2026-12-20',
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json()) as ExpenseExportPayload;
    expect(last3.dateFrom).toBe('2026-10-01');
    expect(last3.dateTo).toBe('2026-12-31');
    expect(last3.count).toBe(3);
    expect(last3.totalCents).toBe(55000);
    expect(last3.byMonth.map((m) => m.month)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
    ]);
    expect(last3.promptText).toContain('月度汇总');

    // all
    const all = (await (
      await ctx.app.request(
        '/api/expenses/export?range=all&today=2026-12-20',
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json()) as ExpenseExportPayload;
    expect(all.dateFrom).toBeNull();
    expect(all.dateTo).toBeNull();
    expect(all.count).toBe(4);
    expect(all.totalCents).toBe(65000);

    // format=markdown
    const mdRes = await ctx.app.request(
      '/api/expenses/export?range=last_3_months&today=2026-12-20&format=markdown',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toContain('text/markdown');
    const mdText = await mdRes.text();
    expect(mdText).toBe(last3.promptText);
    expect(mdText).toContain('10月电影 \\| IMAX');
  });
});
