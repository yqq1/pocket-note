import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from './helpers.js';

describe('Auth & Rate Limit API', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestContext();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('allows public /api/health and rejects unauthenticated protected routes', async () => {
    const health = await ctx.app.request('/api/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true });

    const memos = await ctx.app.request('/api/memos');
    expect(memos.status).toBe(401);
  });

  it('logs in, validates /me, and revokes session on /logout', async () => {
    const token = await ctx.login();

    const meRes = await ctx.app.request('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({ authenticated: true });

    const logoutRes = await ctx.app.request('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logoutRes.status).toBe(200);

    const afterLogout = await ctx.app.request('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(afterLogout.status).toBe(401);
  });

  it('locks out IP after 5 consecutive wrong passwords', async () => {
    const attackerIp = '203.0.113.9';

    for (let i = 0; i < 4; i++) {
      const res = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': attackerIp,
        },
        body: JSON.stringify({ password: 'wrong-password' }),
      });
      expect(res.status).toBe(401);
    }

    const fifth = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': attackerIp,
      },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    expect(fifth.status).toBe(429);
    const body = (await fifth.json()) as { code: string; retryAfterSec: number };
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.retryAfterSec).toBeGreaterThan(0);

    // Even the correct password is blocked from the locked IP
    const blocked = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': attackerIp,
      },
      body: JSON.stringify({ password: 'super-secret-password' }),
    });
    expect(blocked.status).toBe(429);
  });
});
