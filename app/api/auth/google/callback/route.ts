export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { exchangeCodeForUser } from '@/lib/google';
import { signSession, safeNext, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/session';
import { googleConfig, redirectUri, OAUTH_STATE_COOKIE, cookieBase } from '@/lib/authConfig';

function fail(req: NextRequest, error: string) {
  const res = NextResponse.redirect(new URL(`/login?error=${error}`, req.url));
  res.cookies.delete(OAUTH_STATE_COOKIE);
  return res;
}

export async function GET(req: NextRequest) {
  const cfg = googleConfig();
  if (cfg.missing.length > 0) return fail(req, 'config');

  const params = req.nextUrl.searchParams;
  if (params.get('error')) return fail(req, 'cancelled');
  const code = params.get('code');
  const state = params.get('state');

  let saved: { state?: string; next?: string } = {};
  try {
    saved = JSON.parse(req.cookies.get(OAUTH_STATE_COOKIE)?.value ?? '{}');
  } catch {
    saved = {};
  }
  const a = Buffer.from(state ?? '');
  const b = Buffer.from(saved.state ?? '');
  if (!code || !state || a.length === 0 || a.length !== b.length || !timingSafeEqual(a, b)) {
    return fail(req, 'state');
  }

  try {
    const user = await exchangeCodeForUser(code, cfg.clientId, cfg.clientSecret, redirectUri(req));
    if (!user) return fail(req, 'google');

    const next = safeNext(saved.next) ?? '/';
    const res = NextResponse.redirect(new URL(next, req.url));
    res.cookies.set(SESSION_COOKIE, signSession(user, cfg.sessionSecret), { ...cookieBase, maxAge: SESSION_MAX_AGE });
    res.cookies.delete(OAUTH_STATE_COOKIE);
    // Remove the old password cookie from before Google sign-in
    res.cookies.delete('admin_token');
    return res;
  } catch (e) {
    console.error('Google sign-in error:', e);
    return fail(req, 'google');
  }
}
