import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import {
  convertMemoToChecklistSchema,
  createMemoSchema,
  HEADER_DEVICE_ID,
  MAX_ITEM_TITLE_LENGTH,
  reorderMemosSchema,
  updateMemoSchema,
  type Memo,
  type MemoImage,
  type MemoStatus,
} from '@pocket-note/shared';
import type { AppVariables } from '../middleware/auth.js';
import type { SseBroker } from '../services/sse.js';
import {
  recordMemoCompleted,
  recordMemoCreated,
  revertMemoCompleted,
} from '../services/stats.js';
import { signImageUrl } from '../services/token.js';

interface MemoRow {
  id: string;
  content: string;
  status: MemoStatus;
  pinned_at: number | null;
  sort_order: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

interface MemoImageRow {
  id: string;
  memo_id: string;
  filename: string;
  width: number;
  height: number;
  size_bytes: number;
  sort_order: number;
}

interface MemoRouteDeps {
  db: DatabaseSync;
  tokenSecret: string;
  sse: SseBroker;
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>;
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function hydrateMemos(
  db: DatabaseSync,
  rows: MemoRow[],
  tokenSecret: string,
): Memo[] {
  if (rows.length === 0) return [];
  const now = Date.now();
  const placeholders = rows.map(() => '?').join(',');
  const imageRows = db
    .prepare(
      `SELECT id, memo_id, filename, width, height, size_bytes, sort_order
       FROM memo_images
       WHERE memo_id IN (${placeholders})
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(...rows.map((r) => r.id)) as unknown as MemoImageRow[];

  const grouped = new Map<string, MemoImage[]>();
  for (const img of imageRows) {
    const list = grouped.get(img.memo_id) ?? [];
    list.push({
      id: img.id,
      filename: img.filename,
      url: signImageUrl(img.filename, tokenSecret, now),
      width: img.width,
      height: img.height,
      sizeBytes: img.size_bytes,
      sortOrder: img.sort_order,
    });
    grouped.set(img.memo_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    status: row.status,
    pinnedAt: row.pinned_at,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    images: grouped.get(row.id) ?? [],
  }));
}

function getMemoById(
  db: DatabaseSync,
  id: string,
  tokenSecret: string,
): Memo | null {
  const row = db
    .prepare(
      `SELECT id, content, status, pinned_at, sort_order, deleted_at, created_at, updated_at
       FROM memos WHERE id = ? AND deleted_at IS NULL`,
    )
    .get(id) as MemoRow | undefined;
  if (!row) return null;
  return hydrateMemos(db, [row], tokenSecret)[0] ?? null;
}

function getNextTopSortOrder(db: DatabaseSync, status: MemoStatus): number {
  const row = db
    .prepare(
      'SELECT MIN(sort_order) AS min_order FROM memos WHERE deleted_at IS NULL AND status = ?',
    )
    .get(status) as { min_order: number | null };
  return row.min_order === null ? 0 : row.min_order - 1;
}

export function createMemoRoutes(
  deps: MemoRouteDeps,
): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();
  router.use('*', deps.authMiddleware);

  router.get('/', (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    let rows: MemoRow[];

    const orderClause = `
      ORDER BY
        CASE status
          WHEN 'pinned' THEN 0
          WHEN 'normal' THEN 1
          ELSE 2
        END ASC,
        sort_order ASC,
        created_at DESC
    `;

    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      rows = deps.db
        .prepare(
          `SELECT id, content, status, pinned_at, sort_order, deleted_at, created_at, updated_at
           FROM memos
           WHERE deleted_at IS NULL AND content LIKE ? ESCAPE '\\'
           ${orderClause}`,
        )
        .all(pattern) as unknown as MemoRow[];
    } else {
      rows = deps.db
        .prepare(
          `SELECT id, content, status, pinned_at, sort_order, deleted_at, created_at, updated_at
           FROM memos
           WHERE deleted_at IS NULL
           ${orderClause}`,
        )
        .all() as unknown as MemoRow[];
    }

    return c.json({ items: hydrateMemos(deps.db, rows, deps.tokenSecret) });
  });

  router.post('/', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createMemoSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    const status: MemoStatus = parsed.data.status ?? 'normal';
    const pinnedAt = status === 'pinned' ? now : null;
    const uniqueImageIds = [...new Set(parsed.data.imageIds)];

    // Verify all requested imageIds exist and are unattached
    if (uniqueImageIds.length > 0) {
      const placeholders = uniqueImageIds.map(() => '?').join(',');
      const found = deps.db
        .prepare(
          `SELECT id FROM memo_images WHERE id IN (${placeholders}) AND memo_id IS NULL`,
        )
        .all(...uniqueImageIds) as Array<{ id: string }>;
      if (found.length !== uniqueImageIds.length) {
        return c.json(
          { error: '部分图片不存在或已被其他记录关联', code: 'INVALID_IMAGES' },
          400,
        );
      }
    }

    deps.db.exec('BEGIN');
    try {
      const sortOrder = getNextTopSortOrder(deps.db, status);
      deps.db
        .prepare(
          `INSERT INTO memos (id, content, status, pinned_at, sort_order, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
        )
        .run(id, parsed.data.content, status, pinnedAt, sortOrder, now, now);

      const attachStmt = deps.db.prepare(
        'UPDATE memo_images SET memo_id = ?, sort_order = ? WHERE id = ?',
      );
      uniqueImageIds.forEach((imgId, idx) => {
        attachStmt.run(id, idx, imgId);
      });

      recordMemoCreated(deps.db);
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const memo = getMemoById(deps.db, id, deps.tokenSecret)!;
    deps.sse.broadcast('memos:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: memo }, 201);
  });

  router.post('/reorder', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = reorderMemosSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const { status } = parsed.data;
    const orderedIds = [...new Set(parsed.data.ids)];

    deps.db.exec('BEGIN');
    try {
      const currentRows = deps.db
        .prepare(
          `SELECT id FROM memos
           WHERE deleted_at IS NULL AND status = ?
           ORDER BY sort_order ASC, created_at DESC`,
        )
        .all(status) as Array<{ id: string }>;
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
        'UPDATE memos SET sort_order = ? WHERE id = ? AND status = ? AND deleted_at IS NULL',
      );
      finalIds.forEach((memoId, idx) => {
        stmt.run(idx, memoId, status);
      });

      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    deps.sse.broadcast('memos:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true });
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = deps.db
      .prepare(
        `SELECT id, content, status, pinned_at, sort_order, deleted_at, created_at, updated_at
         FROM memos WHERE id = ? AND deleted_at IS NULL`,
      )
      .get(id) as MemoRow | undefined;

    if (!existing) {
      return c.json({ error: '随手记不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateMemoSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const now = Date.now();
    const nextContent = parsed.data.content ?? existing.content;
    const nextStatus = parsed.data.status ?? existing.status;
    let nextPinnedAt = existing.pinned_at;
    if (parsed.data.status !== undefined) {
      nextPinnedAt =
        nextStatus === 'pinned'
          ? (existing.status === 'pinned' ? existing.pinned_at ?? now : now)
          : null;
    }

    const currentImages = deps.db
      .prepare('SELECT id FROM memo_images WHERE memo_id = ?')
      .all(id) as Array<{ id: string }>;
    const currentImageSet = new Set(currentImages.map((r) => r.id));

    const nextImageIds =
      parsed.data.imageIds !== undefined
        ? [...new Set(parsed.data.imageIds)]
        : currentImages.map((r) => r.id);

    if (nextContent.trim().length === 0 && nextImageIds.length === 0) {
      return c.json(
        { error: '文字内容和图片不能同时为空', code: 'BAD_REQUEST' },
        400,
      );
    }

    if (parsed.data.imageIds !== undefined && nextImageIds.length > 0) {
      const newlyAdded = nextImageIds.filter((imgId) => !currentImageSet.has(imgId));
      if (newlyAdded.length > 0) {
        const placeholders = newlyAdded.map(() => '?').join(',');
        const found = deps.db
          .prepare(
            `SELECT id FROM memo_images WHERE id IN (${placeholders}) AND memo_id IS NULL`,
          )
          .all(...newlyAdded) as Array<{ id: string }>;
        if (found.length !== newlyAdded.length) {
          return c.json(
            { error: '部分新增图片不存在或已被其他记录关联', code: 'INVALID_IMAGES' },
            400,
          );
        }
      }
    }

    deps.db.exec('BEGIN');
    try {
      const nextSortOrder =
        nextStatus !== existing.status
          ? getNextTopSortOrder(deps.db, nextStatus)
          : existing.sort_order;
      deps.db
        .prepare(
          `UPDATE memos
           SET content = ?, status = ?, pinned_at = ?, sort_order = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(nextContent, nextStatus, nextPinnedAt, nextSortOrder, now, id);

      if (parsed.data.imageIds !== undefined) {
        const nextSet = new Set(nextImageIds);
        const detachStmt = deps.db.prepare(
          'UPDATE memo_images SET memo_id = NULL WHERE id = ? AND memo_id = ?',
        );
        for (const oldId of currentImageSet) {
          if (!nextSet.has(oldId)) {
            detachStmt.run(oldId, id);
          }
        }
        const attachStmt = deps.db.prepare(
          'UPDATE memo_images SET memo_id = ?, sort_order = ? WHERE id = ?',
        );
        nextImageIds.forEach((imgId, idx) => {
          attachStmt.run(id, idx, imgId);
        });
      }

      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const updated = getMemoById(deps.db, id, deps.tokenSecret)!;
    deps.sse.broadcast('memos:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: updated });
  });

  router.delete('/:id', (c) => {
    const id = c.req.param('id');
    const now = Date.now();

    deps.db.exec('BEGIN');
    try {
      const existing = deps.db
        .prepare(
          'SELECT status FROM memos WHERE id = ? AND deleted_at IS NULL',
        )
        .get(id) as { status: MemoStatus } | undefined;

      if (!existing) {
        deps.db.exec('ROLLBACK');
        return c.json({ error: '随手记不存在', code: 'NOT_FOUND' }, 404);
      }

      const shouldCountCompleted = existing.status !== 'abandoned';
      deps.db
        .prepare(
          'UPDATE memos SET deleted_at = ?, updated_at = ?, counted_completed = ? WHERE id = ? AND deleted_at IS NULL',
        )
        .run(now, now, shouldCountCompleted ? 1 : 0, id);

      if (shouldCountCompleted) {
        recordMemoCompleted(deps.db);
      }
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    deps.sse.broadcast('memos:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ ok: true, id });
  });

  router.post('/:id/restore', (c) => {
    const id = c.req.param('id');
    const now = Date.now();

    deps.db.exec('BEGIN');
    try {
      const existing = deps.db
        .prepare(
          'SELECT counted_completed FROM memos WHERE id = ? AND deleted_at IS NOT NULL',
        )
        .get(id) as { counted_completed: number } | undefined;

      if (!existing) {
        deps.db.exec('ROLLBACK');
        return c.json(
          { error: '该记录无法撤销或已被清理', code: 'NOT_FOUND' },
          404,
        );
      }

      deps.db
        .prepare(
          'UPDATE memos SET deleted_at = NULL, updated_at = ?, counted_completed = 0 WHERE id = ? AND deleted_at IS NOT NULL',
        )
        .run(now, id);

      if (existing.counted_completed === 1) {
        revertMemoCompleted(deps.db);
      }
      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const restored = getMemoById(deps.db, id, deps.tokenSecret)!;
    deps.sse.broadcast('memos:changed', c.req.header(HEADER_DEVICE_ID) ?? null);
    return c.json({ item: restored });
  });

  router.post('/:id/to-checklist', async (c) => {
    const id = c.req.param('id');
    const memoRow = deps.db
      .prepare(
        `SELECT id, content, status, pinned_at, deleted_at, created_at, updated_at
         FROM memos WHERE id = ? AND deleted_at IS NULL`,
      )
      .get(id) as MemoRow | undefined;

    if (!memoRow) {
      return c.json({ error: '随手记不存在', code: 'NOT_FOUND' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = convertMemoToChecklistSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    const now = Date.now();
    const lines = memoRow.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const fallbackTitle = (lines[0] ?? '来自随手记').slice(0, MAX_ITEM_TITLE_LENGTH);
    const fallbackNote = lines.slice(1).join(' / ').slice(0, 500);

    const itemTitle = parsed.data.itemTitle ?? fallbackTitle;
    const itemNote = parsed.data.itemNote ?? fallbackNote;

    let targetChecklistId = parsed.data.checklistId;
    const itemId = crypto.randomUUID();

    deps.db.exec('BEGIN');
    try {
      if (targetChecklistId) {
        const exists = deps.db
          .prepare('SELECT id FROM checklists WHERE id = ?')
          .get(targetChecklistId);
        if (!exists) {
          deps.db.exec('ROLLBACK');
          return c.json({ error: '目标清单不存在', code: 'NOT_FOUND' }, 404);
        }
      } else {
        targetChecklistId = crypto.randomUUID();
        const maxOrder = deps.db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM checklists')
          .get() as { max_order: number };
        deps.db
          .prepare(
            `INSERT INTO checklists (id, title, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(
            targetChecklistId,
            parsed.data.newChecklistTitle!,
            maxOrder.max_order + 1,
            now,
            now,
          );
      }

      const maxItemOrder = deps.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM checklist_items WHERE checklist_id = ?',
        )
        .get(targetChecklistId) as { max_order: number };

      deps.db
        .prepare(
          `INSERT INTO checklist_items (id, checklist_id, title, note, checked, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(
          itemId,
          targetChecklistId,
          itemTitle,
          itemNote,
          maxItemOrder.max_order + 1,
          now,
          now,
        );

      deps.db
        .prepare('UPDATE checklists SET updated_at = ? WHERE id = ?')
        .run(now, targetChecklistId);

      if (parsed.data.deleteMemoAfter) {
        deps.db
          .prepare(
            'UPDATE memos SET deleted_at = ?, updated_at = ?, counted_completed = 0 WHERE id = ?',
          )
          .run(now, now, id);
      }

      deps.db.exec('COMMIT');
    } catch (err) {
      deps.db.exec('ROLLBACK');
      throw err;
    }

    const deviceId = c.req.header(HEADER_DEVICE_ID) ?? null;
    deps.sse.broadcast('checklists:changed', deviceId);
    if (parsed.data.deleteMemoAfter) {
      deps.sse.broadcast('memos:changed', deviceId);
    }

    return c.json(
      {
        checklistId: targetChecklistId,
        itemId,
        deletedMemo: parsed.data.deleteMemoAfter,
      },
      201,
    );
  });

  return router;
}
