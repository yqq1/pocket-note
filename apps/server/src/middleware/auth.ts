import type { DatabaseSync } from 'node:sqlite';
import type { MiddlewareHandler } from 'hono';
import { hashToken } from '../services/token.js';

export interface AuthSessionContext {
  sessionId: string;
  expiresAt: number;
}

export interface AppVariables {
  auth: AuthSessionContext;
}

export function createAuthMiddleware(
  db: DatabaseSync,
  sessionScope: string,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const authHeader = c.req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: '未登录或会话已过期', code: 'UNAUTHORIZED' }, 401);
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      return c.json({ error: '未登录或会话已过期', code: 'UNAUTHORIZED' }, 401);
    }

    const tokenHash = hashToken(rawToken, sessionScope);
    const now = Date.now();
    const row = db
      .prepare(
        'SELECT id, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?',
      )
      .get(tokenHash, now) as { id: string; expires_at: number } | undefined;

    if (!row) {
      return c.json({ error: '未登录或会话已过期', code: 'UNAUTHORIZED' }, 401);
    }

    c.set('auth', {
      sessionId: row.id,
      expiresAt: row.expires_at,
    });

    await next();
  };
}
