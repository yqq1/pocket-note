import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SOFT_DELETE_GRACE_MS, type Memo } from '@pocket-note/shared';
import { runCleanup } from '../src/services/cleanup.js';
import { createTestContext, type TestContext } from './helpers.js';

async function makeTinyPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r: 60, g: 130, b: 220 },
    },
  })
    .png()
    .toBuffer();
}

describe('Memos, Uploads & Conversion API', () => {
  let ctx: TestContext;
  let token: string;

  beforeEach(async () => {
    ctx = await createTestContext();
    token = await ctx.login();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('orders memos as pinned -> normal -> abandoned and supports safe keyword search', async () => {
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const createMemo = async (content: string, status?: string) => {
      const res = await ctx.app.request('/api/memos', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ content, status }),
      });
      expect(res.status).toBe(201);
      return ((await res.json()) as { item: Memo }).item;
    };

    const mAbandoned = await createMemo('100% 放弃的旧点子', 'abandoned');
    const mNormal = await createMemo('普通新想法 https://example.com');
    const mPinned = await createMemo('必须置顶的重要灵感', 'pinned');

    const listRes = await ctx.app.request('/api/memos', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(listRes.status).toBe(200);
    const { items } = (await listRes.json()) as { items: Memo[] };
    expect(items.map((m) => m.id)).toEqual([
      mPinned.id,
      mNormal.id,
      mAbandoned.id,
    ]);

    // Search with literal '%' should not match everything
    const searchRes = await ctx.app.request(
      `/api/memos?q=${encodeURIComponent('100%')}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const searched = (await searchRes.json()) as { items: Memo[] };
    expect(searched.items.map((m) => m.id)).toEqual([mAbandoned.id]);
  });

  it('uploads WebP image, serves via HMAC signed URL, supports soft-delete undo, and cleans up after grace period', async () => {
    const png = await makeTinyPng();
    const form = new FormData();
    form.append('file', new File([new Uint8Array(png)], 'shot.png', { type: 'image/png' }));

    const uploadRes = await ctx.app.request('/api/uploads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as {
      id: string;
      filename: string;
      url: string;
      width: number;
      height: number;
    };
    expect(uploaded.filename.endsWith('.webp')).toBe(true);
    expect(uploaded.width).toBe(64);
    expect(uploaded.height).toBe(48);

    // Valid signed URL loads without Bearer token
    const imgOk = await ctx.app.request(uploaded.url);
    expect(imgOk.status).toBe(200);
    expect(imgOk.headers.get('content-type')).toBe('image/webp');

    // Unsigned or tampered URL rejected
    const imgNoSig = await ctx.app.request(`/api/uploads/${uploaded.filename}`);
    expect(imgNoSig.status).toBe(403);
    const imgBadSig = await ctx.app.request(`${uploaded.url}tampered`);
    expect(imgBadSig.status).toBe(403);

    // Attach to memo
    const createRes = await ctx.app.request('/api/memos', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ content: '带截图的灵感', imageIds: [uploaded.id] }),
    });
    expect(createRes.status).toBe(201);
    const { item: created } = (await createRes.json()) as { item: Memo };
    expect(created.images).toHaveLength(1);

    // Soft delete hides it immediately
    const delRes = await ctx.app.request(`/api/memos/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(delRes.status).toBe(200);

    const afterDel = await ctx.app.request('/api/memos', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(((await afterDel.json()) as { items: Memo[] }).items).toHaveLength(0);

    // Undo restores memo + image
    const restoreRes = await ctx.app.request(
      `/api/memos/${created.id}/restore`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(restoreRes.status).toBe(200);
    const { item: restored } = (await restoreRes.json()) as { item: Memo };
    expect(restored.images).toHaveLength(1);

    // Delete again and advance cleanup clock past grace window -> disk file purged
    await ctx.app.request(`/api/memos/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const summary = await runCleanup(
      ctx.db,
      ctx.uploadsDir,
      Date.now() + SOFT_DELETE_GRACE_MS + 60_000,
    );
    expect(summary.purgedMemos).toBe(1);

    await expect(
      fs.access(path.join(ctx.uploadsDir, uploaded.filename)),
    ).rejects.toThrow();
  });

  it('converts a memo into a new checklist and optionally deletes the memo', async () => {
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const createRes = await ctx.app.request('/api/memos', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ content: '带身份证和充电器\n别忘了电脑电源线' }),
    });
    const { item: memo } = (await createRes.json()) as { item: Memo };

    const convRes = await ctx.app.request(`/api/memos/${memo.id}/to-checklist`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        newChecklistTitle: '寒假回家',
        deleteMemoAfter: true,
      }),
    });
    expect(convRes.status).toBe(201);

    // Memo was soft-deleted
    const memosRes = await ctx.app.request('/api/memos', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(((await memosRes.json()) as { items: Memo[] }).items).toHaveLength(0);

    // Checklist was created with title + note extracted from lines
    const clRes = await ctx.app.request('/api/checklists', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { items: checklists } = (await clRes.json()) as {
      items: Array<{
        title: string;
        items: Array<{ title: string; note: string; checked: boolean }>;
      }>;
    };
    expect(checklists).toHaveLength(1);
    expect(checklists[0]?.title).toBe('寒假回家');
    expect(checklists[0]?.items[0]).toMatchObject({
      title: '带身份证和充电器',
      note: '别忘了电脑电源线',
      checked: false,
    });
  });
});
