import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { loginSchema } from '@pocket-note/shared';
import type { AppVariables } from '../middleware/auth.js';
import type { LoginRateLimiter } from '../middleware/rate-limit.js';
import {
  generateOpaqueToken,
  hashToken,
  timingSafePasswordEquals,
} from '../services/token.js';

interface AuthRouteDeps {
  db: DatabaseSync;
  appPassword: string;
  sessionScope: string;
  rateLimiter: LoginRateLimiter;
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>;
}

function getClientKey(c: { req: { header: (name: string) => string | undefined } }): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return c.req.header('x-real-ip')?.trim() || 'direct';
}

export function createAuthRoutes(deps: AuthRouteDeps): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/login', async (c) => {
    const clientKey = getClientKey(c);
    const check = deps.rateLimiter.check(clientKey);
    if (!check.allowed) {
      return c.json(
        {
          error: '密码错误次数过多，请稍后再试',
          code: 'RATE_LIMITED',
          retryAfterSec: check.retryAfterSec,
        },
        429,
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效', code: 'BAD_REQUEST' },
        400,
      );
    }

    if (!timingSafePasswordEquals(parsed.data.password, deps.appPassword)) {
      const failResult = deps.rateLimiter.recordFailure(clientKey);
      if (!failResult.allowed) {
        return c.json(
          {
            error: '密码错误次数过多，请稍后再试',
            code: 'RATE_LIMITED',
            retryAfterSec: failResult.retryAfterSec,
          },
          429,
        );
      }
      return c.json({ error: '密码不正确', code: 'INVALID_PASSWORD' }, 401);
    }

    deps.rateLimiter.reset(clientKey);

    const rawToken = generateOpaqueToken();
    const tokenHash = hashToken(rawToken, deps.sessionScope);
    const now = Date.now();
    const expiresAt = 8_640_000_000_000_000; // Maximum valid JS timestamp keeps the numeric API contract.

    deps.db
      .prepare(
        'INSERT INTO sessions (id, token_hash, device_label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        crypto.randomUUID(),
        tokenHash,
        parsed.data.deviceLabel ?? '',
        now,
        expiresAt,
      );

    return c.json({ token: rawToken, expiresAt });
  });

  router.get('/me', deps.authMiddleware, (c) => {
    const auth = c.get('auth');
    return c.json({
      authenticated: true,
      expiresAt: auth.expiresAt,
    });
  });

  router.post('/logout', deps.authMiddleware, (c) => {
    const auth = c.get('auth');
    deps.db.prepare('DELETE FROM sessions WHERE id = ?').run(auth.sessionId);
    return c.json({ ok: true });
  });

  return router;
}
