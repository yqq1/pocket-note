import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppVariables } from '../middleware/auth.js';
import type { SseBroker } from '../services/sse.js';
import type { SseTicketStore } from '../services/token.js';

interface SyncRouteDeps {
  sse: SseBroker;
  ticketStore: SseTicketStore;
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>;
}

export function createSyncRoutes(
  deps: SyncRouteDeps,
): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/ticket', deps.authMiddleware, (c) => {
    const issued = deps.ticketStore.issue();
    return c.json(issued);
  });

  router.get('/events', (c) => {
    const ticket = c.req.query('ticket');
    if (!deps.ticketStore.consume(ticket)) {
      return c.json({ error: '同步票据无效或已过期', code: 'UNAUTHORIZED' }, 401);
    }

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: 'connected',
        data: JSON.stringify({
          type: 'connected',
          deviceId: null,
          timestamp: Date.now(),
        }),
      });

      const unsubscribe = deps.sse.subscribe((payload) => {
        void stream.writeSSE({
          event: payload.type,
          data: JSON.stringify(payload),
        });
      });

      const heartbeat = setInterval(() => {
        void stream.writeSSE({
          event: 'ping',
          data: String(Date.now()),
        });
      }, 25_000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(heartbeat);
          unsubscribe();
          resolve();
        });
      });
    });
  });

  return router;
}
