import crypto from 'node:crypto';
import {
  APP_UPDATE_URL_TTL_MS,
  IMAGE_URL_TTL_MS,
  SSE_TICKET_TTL_MS,
} from '@pocket-note/shared';

export function hashToken(rawToken: string, sessionScope: string): string {
  return `${sessionScope}:${crypto.createHash('sha256').update(rawToken).digest('hex')}`;
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function timingSafePasswordEquals(
  input: string,
  expected: string,
): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function computeImageHmac(
  filename: string,
  exp: number,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${filename}:${exp}`)
    .digest('base64url');
}

export function signImageUrl(
  filename: string,
  secret: string,
  now = Date.now(),
): string {
  const exp = now + IMAGE_URL_TTL_MS;
  const sig = computeImageHmac(filename, exp, secret);
  return `/api/uploads/${encodeURIComponent(filename)}?exp=${exp}&sig=${sig}`;
}

export function verifyImageSignature(
  filename: string,
  expRaw: string | undefined,
  sigRaw: string | undefined,
  secret: string,
  now = Date.now(),
): boolean {
  if (!expRaw || !sigRaw) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < now) return false;

  const expected = computeImageHmac(filename, exp, secret);
  const a = Buffer.from(sigRaw);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function computeAppBundleHmac(
  version: string,
  exp: number,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`ota-bundle:${version}:${exp}`)
    .digest('base64url');
}

export function signAppBundleUrl(
  version: string,
  secret: string,
  now = Date.now(),
): string {
  const exp = now + APP_UPDATE_URL_TTL_MS;
  const sig = computeAppBundleHmac(version, exp, secret);
  return `/api/app-update/bundle.zip?v=${encodeURIComponent(version)}&exp=${exp}&sig=${sig}`;
}

export function verifyAppBundleSignature(
  version: string | undefined,
  expRaw: string | undefined,
  sigRaw: string | undefined,
  secret: string,
  now = Date.now(),
): boolean {
  if (!version || !expRaw || !sigRaw) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < now) return false;

  const expected = computeAppBundleHmac(version, exp, secret);
  const a = Buffer.from(sigRaw);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export class SseTicketStore {
  private readonly tickets = new Map<string, number>();

  issue(now = Date.now()): { ticket: string; expiresAt: number } {
    this.prune(now);
    const ticket = crypto.randomBytes(24).toString('base64url');
    const expiresAt = now + SSE_TICKET_TTL_MS;
    this.tickets.set(ticket, expiresAt);
    return { ticket, expiresAt };
  }

  consume(ticket: string | undefined, now = Date.now()): boolean {
    this.prune(now);
    if (!ticket) return false;
    const expiresAt = this.tickets.get(ticket);
    if (expiresAt === undefined) return false;
    this.tickets.delete(ticket);
    return expiresAt >= now;
  }

  private prune(now: number): void {
    for (const [key, exp] of this.tickets.entries()) {
      if (exp < now) {
        this.tickets.delete(key);
      }
    }
  }
}
