import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Checklist } from '@pocket-note/shared';
import { createTestContext, type TestContext } from './helpers.js';

describe('Checklists API', () => {
  let ctx: TestContext;
  let token: string;

  beforeEach(async () => {
    ctx = await createTestContext();
    token = await ctx.login();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('creates checklist, checks items, resets all, and duplicates cleanly', async () => {
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const createRes = await ctx.app.request('/api/checklists', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: '寒假回家' }),
    });
    expect(createRes.status).toBe(201);
    const { item: checklist } = (await createRes.json()) as { item: Checklist };

    const addItem = async (title: string, note = '') => {
      const res = await ctx.app.request(`/api/checklists/${checklist.id}/items`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ title, note }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as { item: { id: string }; checklist: Checklist };
    };

    const a = await addItem('充电器', '手机和电脑两个');
    const b = await addItem('身份证');
    expect(b.checklist.totalCount).toBe(2);
    expect(b.checklist.checkedCount).toBe(0);

    // Check first item
    const checkRes = await ctx.app.request(
      `/api/checklists/${checklist.id}/items/${a.item.id}`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ checked: true }),
      },
    );
    expect(checkRes.status).toBe(200);
    const afterCheck = (await checkRes.json()) as { checklist: Checklist };
    expect(afterCheck.checklist.checkedCount).toBe(1);

    // Duplicate creates an independent unchecked copy with notes preserved
    const dupRes = await ctx.app.request(
      `/api/checklists/${checklist.id}/duplicate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(dupRes.status).toBe(201);
    const { item: dup } = (await dupRes.json()) as { item: Checklist };
    expect(dup.title).toBe('寒假回家 (副本)');
    expect(dup.totalCount).toBe(2);
    expect(dup.checkedCount).toBe(0);
    expect(dup.items[0]?.note).toBe('手机和电脑两个');

    // Reset unchecks everything on original
    const resetRes = await ctx.app.request(
      `/api/checklists/${checklist.id}/reset`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(resetRes.status).toBe(200);
    const { item: afterReset } = (await resetRes.json()) as { item: Checklist };
    expect(afterReset.checkedCount).toBe(0);
    expect(afterReset.totalCount).toBe(2);
  });
});
