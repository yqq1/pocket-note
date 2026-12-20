import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import {
  buildExpenseExportPayload,
  createExpenseSchema,
  expenseExportRangeSchema,
  formatLocalDate,
  getMonthDateBounds,
  HEADER_DEVICE_ID,
  monthSchema,
  resolveExportDateBounds,
  SOFT_DELETE_GRACE_MS,
  spentDateSchema,
  updateExpenseSchema,
  type Expense,
  type ExpenseCategory,
} from '@pocket-note/shared';
import type { AppVariables } from '../middleware/auth.js';
import type { SseBroker } from '../services/sse.js';

interface ExpenseRow {
  id: string;
  amount_cents: number;
  category: string;
  note: string;
  spent_date: string;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

interface ExpenseRouteDeps {
  db: DatabaseSync;
  sse: SseBroker;
  authMiddleware: ReturnType<
    typeof import('../middleware/auth.js').createAuthMiddleware
  >;
}

function mapExpenseRow(row: ExpenseRow): Expense {
  return {
    id: row.id,
    amountCents: row.amount_cents,
    category: row.category as ExpenseCategory,
    note: row.note,
    spentDate: row.spent_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listActiveExpenses(
  db: DatabaseSync,
  dateFrom?: string | null,
  dateTo?: string | null,
): Expense[] {
  const conditions = ['deleted_at IS NULL'];
  const params: Array<string | number> = [];

  if (dateFrom) {
    conditions.push('spent_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    conditions.push('spent_date <= ?');
    params.push(dateTo);
  }

  const rows = db
    .prepare(
      `SELECT id, amount_cents, category, note, spent_date, deleted_at, created_at, updated_at
       FROM expenses
       WHERE ${conditions.join(' AND ')}
       ORDER BY spent_date DESC, created_at DESC`,
    )
    .all(...params) as unknown as ExpenseRow[];

  return rows.map(mapExpenseRow);
}

export function createExpenseRoutes(
  deps: ExpenseRouteDeps,
): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();
  router.use('*', deps.authMiddleware);

  router.get('/', (c) => {
    const monthParam = c.req.query('month');
    const fromParam = c.req.query('from');
    const toParam = c.req.query('to');

    if (monthParam) {
      const parsedMonth = monthSchema.safeParse(monthParam);
      if (!parsedMonth.success) {
        return c.json(
          { error: parsedMonth.error.issues[0]?.message ?? '月份参数无效', code: 'BAD_REQUEST' },
          400,
        );
      }
      const { dateFrom, dateTo } = getMonthDateBounds(parsedMonth.data);
      return c.json({ items: listActiveExpenses(deps.db, dateFrom, dateTo) });
    }

    let dateFrom: string | null = null;
    let dateTo: string | null = null;

    if (fromParam) {
      const parsedFrom = spentDateSchema.safeParse(fromParam);
      if (!parsedFrom.success) {
        return c.json(
          { error: parsedFrom.error.issues[0]?.message ?? '开始日期无效', code: 'BAD_REQUEST' },
          400,
        );
      }
      dateFrom = parsedFrom.data;
    }

    if (toParam) {
      const parsedTo = spentDateSchema.safeParse(toParam);
      if (!parsedTo.success) {
        return c.json(
          { error: parsedTo.error.issues[0]?.message ?? '结束日期无效', code: 'BAD_REQUEST' },
          400,
        );
      }
      dateTo = parsedTo.data;
    }

    if (dateFrom && dateTo && dateFrom > dateTo) {
      return c.json(
        { error: '开始日期不能晚于结束日期', code: 'BAD_REQUEST' },
        400,
      );
    }

    return c.json({ items: listActiveExpenses(deps.db, dateFrom, dateTo) });
  });

  // Must stay registered before /:id routes
  router.get('/export', (c) => {
    const rangeRaw = c.req.query('range') ?? 'this_month';
    const parsedRange = expenseExportRangeSchema.safeParse(rangeRaw);
    if (!parsedRange.success) {
      return c.json(
        { error: '导出范围参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const todayRaw = c.req.query('today') ?? formatLocalDate();
    const parsedToday = spentDateSchema.safeParse(todayRaw);
    if (!parsedToday.success) {
      return c.json(
        { error: parsedToday.error.issues[0]?.message ?? '日期参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const format = c.req.query('format') ?? 'json';
    if (format !== 'json' && format !== 'markdown') {
      return c.json(
        { error: '导出格式仅支持 json 或 markdown', code: 'BAD_REQUEST' },
        400,
      );
    }

    const { dateFrom, dateTo } = resolveExportDateBounds(
      parsedRange.data,
      parsedToday.data,
    );
    const items = listActiveExpenses(deps.db, dateFrom, dateTo);
    const payload = buildExpenseExportPayload(
      items,
      parsedRange.data,
      parsedToday.data,
    );

    if (format === 'markdown') {
      return new Response(payload.promptText, {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    return c.json(payload, 200, { 'Cache-Control': 'no-store' });
  });

  router.post('/', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    deps.db
      .prepare(
        `INSERT INTO expenses (id, amount_cents, category, note, spent_date, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        id,
        parsed.data.amountCents,
        parsed.data.category,
        parsed.data.note,
        parsed.data.spentDate,
        now,
        now,
      );

    const row = deps.db
      .prepare(
        `SELECT id, amount_cents, category, note, spent_date, deleted_at, created_at, updated_at
         FROM expenses WHERE id = ?`,
      )
      .get(id) as unknown as ExpenseRow;

    deps.sse.broadcast('expenses:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: mapExpenseRow(row) }, 201);
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = deps.db
      .prepare(
        `SELECT id, amount_cents, category, note, spent_date, deleted_at, created_at, updated_at
         FROM expenses WHERE id = ? AND deleted_at IS NULL`,
      )
      .get(id) as ExpenseRow | undefined;

    if (!existing) {
      return c.json({ error: '支出记录不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const now = Date.now();
    const nextAmount = parsed.data.amountCents ?? existing.amount_cents;
    const nextCategory = parsed.data.category ?? existing.category;
    const nextNote = parsed.data.note ?? existing.note;
    const nextDate = parsed.data.spentDate ?? existing.spent_date;

    deps.db
      .prepare(
        `UPDATE expenses
         SET amount_cents = ?, category = ?, note = ?, spent_date = ?, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .run(nextAmount, nextCategory, nextNote, nextDate, now, id);

    const updated = deps.db
      .prepare(
        `SELECT id, amount_cents, category, note, spent_date, deleted_at, created_at, updated_at
         FROM expenses WHERE id = ?`,
      )
      .get(id) as unknown as ExpenseRow;

    deps.sse.broadcast('expenses:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: mapExpenseRow(updated) });
  });

  router.delete('/:id', (c) => {
    const id = c.req.param('id');
    const now = Date.now();
    const res = deps.db
      .prepare(
        'UPDATE expenses SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
      )
      .run(now, now, id);

    if (Number(res.changes) === 0) {
      return c.json({ error: '支出记录不存在', code: 'NOT_FOUND' }, 404);
    }

    deps.sse.broadcast('expenses:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true, id, deletedAt: now });
  });

  router.post('/:id/restore', (c) => {
    const id = c.req.param('id');
    const now = Date.now();
    const cutoff = now - SOFT_DELETE_GRACE_MS;

    const res = deps.db
      .prepare(
        `UPDATE expenses
         SET deleted_at = NULL, updated_at = ?
         WHERE id = ? AND deleted_at IS NOT NULL AND deleted_at >= ?`,
      )
      .run(now, id, cutoff);

    if (Number(res.changes) === 0) {
      return c.json(
        { error: '该记录无法撤销或已超过恢复期限', code: 'NOT_FOUND' },
        404,
      );
    }

    const restored = deps.db
      .prepare(
        `SELECT id, amount_cents, category, note, spent_date, deleted_at, created_at, updated_at
         FROM expenses WHERE id = ?`,
      )
      .get(id) as unknown as ExpenseRow;

    deps.sse.broadcast('expenses:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: mapExpenseRow(restored) });
  });

  return router;
}
