import path from 'node:path';

export interface ServerConfig {
  port: number;
  appPassword: string;
  tokenSecret: string;
  dataDir: string;
  uploadsDir: string;
  dbPath: string;
  maxUploadBytes: number;
  staticDir: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.PORT ?? 3080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }

  const appPassword = env.APP_PASSWORD?.trim();
  if (!appPassword) {
    throw new Error('APP_PASSWORD environment variable is required');
  }

  const tokenSecret = env.TOKEN_SECRET?.trim();
  if (!tokenSecret || tokenSecret.length < 16) {
    throw new Error(
      'TOKEN_SECRET environment variable is required (at least 16 characters)',
    );
  }

  const dataDir = path.resolve(env.DATA_DIR ?? './data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const dbPath = path.join(dataDir, 'app.db');

  const maxUploadMb = Number(env.MAX_UPLOAD_MB ?? 10);
  const maxUploadBytes =
    (Number.isFinite(maxUploadMb) && maxUploadMb > 0 ? maxUploadMb : 10) *
    1024 *
    1024;

  const staticDir = env.STATIC_DIR ? path.resolve(env.STATIC_DIR) : null;

  return {
    port,
    appPassword,
    tokenSecret,
    dataDir,
    uploadsDir,
    dbPath,
    maxUploadBytes,
    staticDir,
  };
}
