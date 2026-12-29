// Signed session cookie: base64url(JSON payload) + "." + HMAC-SHA256 signature.
// Pure functions (no Next.js imports) so they can be unit tested with node --test.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days, in seconds

export interface Session {
  email: string;
  name: string;
  exp: number;
}

const sign = (body: string, secret: string) =>
  createHmac('sha256', secret).update(body).digest('base64url');

function checkSecret(secret: string) {
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET must be set and at least 32 characters long');
  }
}

export function signSession(
  user: { email: string; name: string },
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  checkSecret(secret);
  const payload: Session = { email: user.email.trim().toLowerCase(), name: user.name, exp: nowSec + SESSION_MAX_AGE };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function verifySession(
  cookie: string | undefined | null,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Session | null {
  if (!cookie || !secret || secret.length < 32) return null;
  const parts = cookie.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sig] = parts;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Session;
    if (typeof p.email !== 'string' || typeof p.exp !== 'number' || p.exp < nowSec) return null;
    return { email: p.email, name: typeof p.name === 'string' ? p.name : '', exp: p.exp };
  } catch {
    return null;
  }
}

/** Only allow redirects to a path on this site (blocks open redirects). */
export function safeNext(next: string | null | undefined): string | null {
  // Browsers strip tabs/newlines and treat "\\" like "/", so "/\t/evil.com" would
  // become "//evil.com". Reject control characters and backslashes outright, then
  // parse the way a browser would and require that we stay on our own origin.
  if (!next || !next.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(next)) return null;
  try {
    const base = 'http://internal.invalid';
    const u = new URL(next, base);
    if (u.origin !== base) return null;
    const path = u.pathname + u.search + u.hash;
    return path.startsWith('//') ? null : path;
  } catch {
    return null;
  }
}

/**
 * Pull every email address out of ADMIN_EMAILS, however it was typed: commas,
 * semicolons, spaces or newlines between them, surrounding quotes or brackets,
 * "Name <email>" style, or invisible characters pasted along with them.
 */
export function parseAdminEmails(raw: string | undefined): Set<string> {
  const found = (raw ?? '').toLowerCase().match(/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  return new Set(found.map((e) => e.replace(/^'+|'+$/g, '')));
}
