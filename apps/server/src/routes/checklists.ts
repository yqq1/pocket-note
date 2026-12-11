import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import {
  createChecklistItemSchema,
  createChecklistSchema,
  HEADER_DEVICE_ID,
  reorderIdsSchema,
  updateChecklistItemSchema,
  updateChecklistSchema,
  type Checklist,
  type ChecklistItem,
} from '@pocket-note/shared';
import type { AppVariables } from '../middleware/auth.js';
import type { SseBroker } from '../services/sse.js';
import {
  adjustChecklistItemsChecked,
  syncChecklistCompletion,
} from '../services/stats.js';

interface ChecklistRow {
  id: string;
  title: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface ChecklistItemRow {
  id: string;
  checklist_id: string;
  title: string;
  note: string;
  checked: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface ChecklistRouteDeps {
  db: DatabaseSync;
  sse: SseBroker;
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>;
}

function hydrateChecklists(
  db: DatabaseSync,
  rows: ChecklistRow[],
): Checklist[] {
  if (rows.length === 0) return [];
  const placeholders = rows.map(() => '?').join(',');
  const itemRows = db
    .prepare(
      `SELECT id, checklist_id, title, note, checked, sort_order, created_at, updated_at
       FROM checklist_items
       WHERE checklist_id IN (${placeholders})
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(...rows.map((r) => r.id)) as unknown as ChecklistItemRow[];

  const grouped = new Map<string, ChecklistItem[]>();
  for (const row of itemRows) {
    const list = grouped.get(row.checklist_id) ?? [];
    list.push({
      id: row.id,
      checklistId: row.checklist_id,
      title: row.title,
      note: row.note,
      checked: row.checked === 1,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
    grouped.set(row.checklist_id, list);
  }

  return rows.map((row) => {
    const items = grouped.get(row.id) ?? [];
    const checkedCount = items.filter((i) => i.checked).length;
    return {
      id: row.id,
      title: row.title,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      totalCount: items.length,
      checkedCount,
      items,
    };
  });
}

function getChecklistById(db: DatabaseSync, id: string): Checklist | null {
  const row = db
    .prepare(
      'SELECT id, title, sort_order, created_at, updated_at FROM checklists WHERE id = ?',
    )
    .get(id) as ChecklistRow | undefined;
  if (!row) return null;
  return hydrateChecklists(db, [row])[0] ?? null;
}

export function createChecklistRoutes(
  deps: ChecklistRouteDeps,
): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();
  router.use('*', deps.authMiddleware);

  router.get('/', (c) => {
    const rows = deps.db
      .prepare(
        'SELECT id, title, sort_order, created_at, updated_at FROM checklists ORDER BY sort_order ASC, created_at DESC',
      )
      .all() as unknown as ChecklistRow[];
    return c.json({ items: hydrateChecklists(deps.db, rows) });
  });

  router.post('/', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createChecklistSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    const maxOrder = deps.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM checklists')
      .get() as { max_order: number };

    deps.db
      .prepare(
        `INSERT INTO checklists (id, title, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, parsed.data.title, maxOrder.max_order + 1, now, now);

    const created = getChecklistById(deps.db, id)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: created }, 201);
  });

  router.post('/reorder', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = reorderIdsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const orderedIds = [...new Set(parsed.data.ids)];
    deps.db.exec('BEGIN');
    try {
      const currentRows = deps.db
        .prepare(
          'SELECT id FROM checklists ORDER BY sort_order ASC, created_at DESC',
        )
        .all() as Array<{ id: string }>;
      const validSet = new Set(currentRows.map((r) => r.id));

      const finalIds: string[] = [];
      for (const id of orderedIds) {
        if (validSet.has(id)) {
          finalIds.push(id);
          validSet.delete(id);
        }
      }
      for (const row of currentRows) {
        if (validSet.has(row.id)) {
          finalIds.push(row.id);
        }
      }

      const stmt = deps.db.prepare(
        'UPDATE checklists SET sort_order = ? WHERE id = ?',
      );
      finalIds.forEach((checklistId, idx) => {
        stmt.run(idx, checklistId);
      });
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true });
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = deps.db
      .prepare(
        'SELECT id, title, sort_order, created_at, updated_at FROM checklists WHERE id = ?',
      )
      .get(id) as ChecklistRow | undefined;
    if (!existing) {
      return c.json({ error: '清单不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateChecklistSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const now = Date.now();
    deps.db
      .prepare(
        'UPDATE checklists SET title = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        parsed.data.title ?? existing.title,
        parsed.data.sortOrder ?? existing.sort_order,
        now,
        id,
      );

    const updated = getChecklistById(deps.db, id)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: updated });
  });

  router.delete('/:id', (c) => {
    const id = c.req.param('id');
    const res = deps.db.prepare('DELETE FROM checklists WHERE id = ?').run(id);
    if (res.changes === 0) {
      return c.json({ error: '清单不存在', code: 'NOT_FOUND' }, 404);
    }
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true, id });
  });

  router.post('/:id/reset', (c) => {
    const id = c.req.param('id');
    const exists = deps.db
      .prepare('SELECT id FROM checklists WHERE id = ?')
      .get(id);
    if (!exists) {
      return c.json({ error: '清单不存在', code: 'NOT_FOUND' }, 404);
    }

    const now = Date.now();
    deps.db.exec('BEGIN');
    try {
      deps.db
        .prepare(
          'UPDATE checklist_items SET checked = 0, updated_at = ? WHERE checklist_id = ?',
        )
        .run(now, id);
      deps.db
        .prepare(
          'UPDATE checklists SET completed_counted = 0, updated_at = ? WHERE id = ?',
        )
        .run(now, id);
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const updated = getChecklistById(deps.db, id)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: updated });
  });

  router.post('/:id/duplicate', (c) => {
    const id = c.req.param('id');
    const source = getChecklistById(deps.db, id);
    if (!source) {
      return c.json({ error: '清单不存在', code: 'NOT_FOUND' }, 404);
    }

    const newId = crypto.randomUUID();
    const now = Date.now();
    const maxOrder = deps.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM checklists')
      .get() as { max_order: number };
    const newTitle = `${source.title} (副本)`.slice(0, 120);

    deps.db.exec('BEGIN');
    try {
      deps.db
        .prepare(
          `INSERT INTO checklists (id, title, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(newId, newTitle, maxOrder.max_order + 1, now, now);

      const insertItem = deps.db.prepare(
        `INSERT INTO checklist_items (id, checklist_id, title, note, checked, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
      );
      source.items.forEach((item, idx) => {
        insertItem.run(
          crypto.randomUUID(),
          newId,
          item.title,
          item.note,
          idx,
          now,
          now,
        );
      });

      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const created = getChecklistById(deps.db, newId)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: created }, 201);
  });

  router.post('/:id/items', async (c) => {
    const checklistId = c.req.param('id');
    const exists = deps.db
      .prepare('SELECT id FROM checklists WHERE id = ?')
      .get(checklistId);
    if (!exists) {
      return c.json({ error: '清单不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = createChecklistItemSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const itemId = crypto.randomUUID();
    const now = Date.now();
    const maxOrder = deps.db
      .prepare(
        'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM checklist_items WHERE checklist_id = ?',
      )
      .get(checklistId) as { max_order: number };

    deps.db.exec('BEGIN');
    try {
      deps.db
        .prepare(
          `INSERT INTO checklist_items (id, checklist_id, title, note, checked, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(
          itemId,
          checklistId,
          parsed.data.title,
          parsed.data.note,
          maxOrder.max_order + 1,
          now,
          now,
        );
      deps.db
        .prepare('UPDATE checklists SET updated_at = ? WHERE id = ?')
        .run(now, checklistId);
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const updated = getChecklistById(deps.db, checklistId)!;
    const item = updated.items.find((i) => i.id === itemId)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item, checklist: updated }, 201);
  });

  router.post('/:id/items/reorder', async (c) => {
    const checklistId = c.req.param('id');
    const exists = deps.db
      .prepare('SELECT id FROM checklists WHERE id = ?')
      .get(checklistId);
    if (!exists) {
      return c.json({ error: '清单不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = reorderIdsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const orderedIds = [...new Set(parsed.data.ids)];
    const now = Date.now();
    deps.db.exec('BEGIN');
    try {
      const currentRows = deps.db
        .prepare(
          'SELECT id FROM checklist_items WHERE checklist_id = ? ORDER BY sort_order ASC, created_at ASC',
        )
        .all(checklistId) as Array<{ id: string }>;
      const validSet = new Set(currentRows.map((r) => r.id));

      const finalIds: string[] = [];
      for (const id of orderedIds) {
        if (validSet.has(id)) {
          finalIds.push(id);
          validSet.delete(id);
        }
      }
      for (const row of currentRows) {
        if (validSet.has(row.id)) {
          finalIds.push(row.id);
        }
      }

      const stmt = deps.db.prepare(
        'UPDATE checklist_items SET sort_order = ? WHERE id = ? AND checklist_id = ?',
      );
      finalIds.forEach((itemId, idx) => {
        stmt.run(idx, itemId, checklistId);
      });
      deps.db
        .prepare('UPDATE checklists SET updated_at = ? WHERE id = ?')
        .run(now, checklistId);
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const updated = getChecklistById(deps.db, checklistId)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true, checklist: updated });
  });

  router.patch('/:id/items/:itemId', async (c) => {
    const checklistId = c.req.param('id');
    const itemId = c.req.param('itemId');

    const existing = deps.db
      .prepare(
        `SELECT id, checklist_id, title, note, checked, sort_order, created_at, updated_at
         FROM checklist_items WHERE id = ? AND checklist_id = ?`,
      )
      .get(itemId, checklistId) as ChecklistItemRow | undefined;

    if (!existing) {
      return c.json({ error: '清单条目不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateChecklistItemSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const now = Date.now();
    const nextChecked =
      parsed.data.checked !== undefined
        ? parsed.data.checked
          ? 1
          : 0
        : existing.checked;

    deps.db.exec('BEGIN');
    try {
      deps.db
        .prepare(
          `UPDATE checklist_items
           SET title = ?, note = ?, checked = ?, sort_order = ?, updated_at = ?
           WHERE id = ? AND checklist_id = ?`,
        )
        .run(
          parsed.data.title ?? existing.title,
          parsed.data.note ?? existing.note,
          nextChecked,
          parsed.data.sortOrder ?? existing.sort_order,
          now,
          itemId,
          checklistId,
        );
      deps.db
        .prepare('UPDATE checklists SET updated_at = ? WHERE id = ?')
        .run(now, checklistId);

      if (existing.checked !== nextChecked) {
        adjustChecklistItemsChecked(deps.db, nextChecked === 1 ? 1 : -1);
        syncChecklistCompletion(deps.db, checklistId, { allowRevert: true });
      }
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const updated = getChecklistById(deps.db, checklistId)!;
    const item = updated.items.find((i) => i.id === itemId)!;
    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item, checklist: updated });
  });

  router.delete('/:id/items/:itemId', (c) => {
    const checklistId = c.req.param('id');
    const itemId = c.req.param('itemId');

    deps.db.exec('BEGIN');
    try {
      const res = deps.db
        .prepare('DELETE FROM checklist_items WHERE id = ? AND checklist_id = ?')
        .run(itemId, checklistId);
      if (res.changes === 0) {
        deps.db.exec('ROLLBACK');
        return c.json({ error: '清单条目不存在', code: 'NOT_FOUND' }, 404);
      }

      deps.db
        .prepare('UPDATE checklists SET updated_at = ? WHERE id = ?')
        .run(Date.now(), checklistId);
      syncChecklistCompletion(deps.db, checklistId, { allowRevert: false });
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    deps.sse.broadcast('checklists:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true, id: itemId });
  });

  return router;
}
