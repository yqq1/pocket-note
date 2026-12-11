import type { DatabaseSync } from 'node:sqlite';
import { Hono, type MiddlewareHandler } from 'hono';
import type { AppVariables } from '../middleware/auth.js';
import { getAppStats } from '../services/stats.js';

interface StatsRouteDeps {
  db: DatabaseSync;
  authMiddleware: MiddlewareHandler<{ Variables: AppVariables }>;
}

export function createStatsRoutes(
  deps: StatsRouteDeps,
): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();
  router.use('*', deps.authMiddleware);

  router.get('/', (c) => {
    const stats = getAppStats(deps.db);
    return c.json(stats, 200, { 'Cache-Control': 'no-store' });
  });

  return router;
}
