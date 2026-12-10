import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HEADER_DEVICE_ID, type SyncEventPayload } from '@pocket-note/shared';
import { createTestContext, type TestContext } from './helpers.js';

describe('Sync Ticket & SSE Broadcast', () => {
  let ctx: TestContext;
  let token: string;

  beforeEach(async () => {
    ctx = await createTestContext();
    token = await ctx.login();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('issues single-use SSE ticket and broadcasts mutation events with deviceId', async () => {
    const ticketRes = await ctx.app.request('/api/sync/ticket', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };
    expect(ticket.length).toBeGreaterThan(10);

    // First use opens SSE stream
    const streamRes = await ctx.app.request(`/api/sync/events?ticket=${ticket}`);
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');

    // Reusing the same single-use ticket fails with 401
    const reuseRes = await ctx.app.request(`/api/sync/events?ticket=${ticket}`);
    expect(reuseRes.status).toBe(401);

    // Verify broker receives deviceId on memo mutation
    const received: SyncEventPayload[] = [];
    const unsub = ctx.sse.subscribe((ev) => received.push(ev));

    await ctx.app.request('/api/memos', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        [HEADER_DEVICE_ID]: 'device-pc-1',
      },
      body: JSON.stringify({ content: '测试同步广播' }),
    });

    unsub();
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: 'memos:changed',
      deviceId: 'device-pc-1',
    });

    // Cancel stream body so test exits cleanly
    await streamRes.body?.cancel();
  });
});
