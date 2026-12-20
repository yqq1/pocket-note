import { createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HEADER_DEVICE_ID } from '@pocket-note/shared';
import { createAuthMiddleware, type AppVariables } from './middleware/auth.js';
import { LoginRateLimiter } from './middleware/rate-limit.js';
import { createAppUpdateRoutes } from './routes/app-update.js';
import { createAuthRoutes } from './routes/auth.js';
import { createChecklistRoutes } from './routes/checklists.js';
import { createExpenseRoutes } from './routes/expenses.js';
import { createMemoRoutes } from './routes/memos.js';
import { createStatsRoutes } from './routes/stats.js';
import { createSyncRoutes } from './routes/sync.js';
import { createUploadRoutes } from './routes/uploads.js';
import { SseBroker } from './services/sse.js';
import { SseTicketStore } from './services/token.js';

export interface CreateAppOptions {
  db: DatabaseSync;
  appPassword: string;
  tokenSecret: string;
  uploadsDir: string;
  maxUploadBytes: number;
  staticDir?: string | null;
  sse?: SseBroker;
  rateLimiter?: LoginRateLimiter;
  ticketStore?: SseTicketStore;
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export function createApp(options: CreateAppOptions) {
  const app = new Hono<{ Variables: AppVariables }>();
  const sse = options.sse ?? new SseBroker();
  const rateLimiter = options.rateLimiter ?? new LoginRateLimiter();
  const ticketStore = options.ticketStore ?? new SseTicketStore();
  const sessionScope = createHmac('sha256', options.tokenSecret)
    .update('session:')
    .update(options.appPassword)
    .digest('hex');
  // Expire old sessions even if a previous password is later restored.
  options.db.prepare('UPDATE sessions SET expires_at = 0 WHERE expires_at > 0 AND token_hash NOT GLOB ?')
    .run(`${sessionScope}:*`);
  const authMiddleware = createAuthMiddleware(options.db, sessionScope);

  // CORS: allow Capacitor local WebView origins, localhost dev servers, and same-origin
  app.use(
    '/api/*',
    cors({
      origin: (origin) => origin || '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type', HEADER_DEVICE_ID],
      maxAge: 86400,
    }),
  );

  app.onError((err, c) => {
    console.error('[server] unhandled error:', err);
    return c.json({ error: '服务器内部错误', code: 'INTERNAL_ERROR' }, 500);
  });

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      timestamp: Date.now(),
    }),
  );

  app.route(
    '/api/auth',
    createAuthRoutes({
      db: options.db,
      appPassword: options.appPassword,
      sessionScope,
      rateLimiter,
      authMiddleware,
    }),
  );

  app.route(
    '/api/uploads',
    createUploadRoutes({
      db: options.db,
      uploadsDir: options.uploadsDir,
      maxUploadBytes: options.maxUploadBytes,
      tokenSecret: options.tokenSecret,
      authMiddleware,
    }),
  );

  app.route(
    '/api/memos',
    createMemoRoutes({
      db: options.db,
      tokenSecret: options.tokenSecret,
      sse,
      authMiddleware,
    }),
  );

  app.route(
    '/api/checklists',
    createChecklistRoutes({
      db: options.db,
      sse,
      authMiddleware,
    }),
  );

  app.route(
    '/api/expenses',
    createExpenseRoutes({
      db: options.db,
      sse,
      authMiddleware,
    }),
  );

  app.route(
    '/api/sync',
    createSyncRoutes({
      sse,
      ticketStore,
      authMiddleware,
    }),
  );

  app.route(
    '/api/app-update',
    createAppUpdateRoutes({
      staticDir: options.staticDir ?? null,
      tokenSecret: options.tokenSecret,
      authMiddleware,
    }),
  );

  app.route(
    '/api/stats',
    createStatsRoutes({
      db: options.db,
      authMiddleware,
    }),
  );

  app.all('/api/*', (c) =>
    c.json({ error: '接口不存在', code: 'NOT_FOUND' }, 404),
  );

  // Optional static SPA hosting (used in Docker single-container deployment for Windows Edge App)
  if (options.staticDir) {
    const resolvedRoot = path.resolve(options.staticDir);
    app.get('*', async (c) => {
      if (c.req.path === '/ota' || c.req.path.startsWith('/ota/')) {
        return c.text('Not Found', 404);
      }
      const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
      const candidate = path.resolve(resolvedRoot, `.${reqPath}`);
      if (!candidate.startsWith(resolvedRoot)) {
        return c.text('Forbidden', 403);
      }

      const tryFile = async (filePath: string) => {
        try {
          const stat = await fs.stat(filePath);
          if (!stat.isFile()) return null;
          const bytes = await fs.readFile(filePath);
          const ext = path.extname(filePath).toLowerCase();
          const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
          return new Response(new Uint8Array(bytes), {
            status: 200,
            headers: {
              'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
              'Cache-Control': isHashedAsset
                ? 'public, max-age=31536000, immutable'
                : 'no-cache',
            },
          });
        } catch {
          return null;
        }
      };

      const direct = await tryFile(candidate);
      if (direct) return direct;

      // SPA fallback to index.html
      const fallback = await tryFile(path.join(resolvedRoot, 'index.html'));
      if (fallback) return fallback;

      return c.text('Not Found', 404);
    });
  }

  return { app, sse, rateLimiter, ticketStore };
}
