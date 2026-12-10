import fs from 'node:fs';
import { serve } from '@hono/node-server';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { createApp } from './app.js';
import { runCleanup, startCleanupTimer } from './services/cleanup.js';

const config = loadConfig();
fs.mkdirSync(config.uploadsDir, { recursive: true });

const db = createDatabase(config.dbPath);
const { app } = createApp({
  db,
  appPassword: config.appPassword,
  tokenSecret: config.tokenSecret,
  uploadsDir: config.uploadsDir,
  maxUploadBytes: config.maxUploadBytes,
  staticDir: config.staticDir,
});

void runCleanup(db, config.uploadsDir);
const cleanupTimer = startCleanupTimer(db, config.uploadsDir);

const server = serve(
  {
    fetch: app.fetch,
    port: config.port,
    hostname: '0.0.0.0',
  },
  (info) => {
    console.log(`[pocket-note] server listening on http://0.0.0.0:${info.port}`);
  },
);

function shutdown() {
  clearInterval(cleanupTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
