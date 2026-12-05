import * as fs from 'node:fs';
import * as path from 'node:path';

export interface EnvConfig {
  nodeEnv: string;
  apiPort: number;
  webOrigin: string;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  webhookSecret: string;
  bookingHoldMinutesOverride?: number;
}

/**
 * Loads environment variables from local `.env` or workspace root `.env` when
 * `DATABASE_URL` is not already defined in `process.env` (e.g. CLI scripts/tests).
 */
export function loadRootEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) {
    return;
  }

  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ];

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) {
      continue;
    }
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) {
        continue;
      }
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) {
        continue;
      }
      const key = line.slice(0, eqIdx).trim();
      let value = line.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
    break;
  }
}

export function getEnvConfig(): EnvConfig {
  const overrideRaw = process.env.BOOKING_HOLD_MINUTES_OVERRIDE?.trim();
  const parsedOverride =
    overrideRaw && overrideRaw.length > 0 ? Number.parseInt(overrideRaw, 10) : undefined;

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    apiPort: Number.parseInt(process.env.API_PORT || '4000', 10),
    webOrigin: process.env.WEB_ORIGIN || 'http://localhost:3000',
    databaseUrl: process.env.DATABASE_URL || '',
    redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
    jwtAccessSecret: process.env.JWT_ACCESS_SECRET || '',
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || '',
    webhookSecret: process.env.WEBHOOK_SECRET || '',
    bookingHoldMinutesOverride:
      parsedOverride !== undefined && Number.isFinite(parsedOverride)
        ? parsedOverride
        : undefined,
  };
}

export function getAllowedOrigins(): string[] {
  const raw = process.env.WEB_ORIGIN || 'http://localhost:3000';
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
