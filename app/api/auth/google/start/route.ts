export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { buildGoogleAuthUrl } from '@/lib/google';
import { safeNext } from '@/lib/session';
import { googleConfig, redirectUri, OAUTH_STATE_COOKIE, cookieBase } from '@/lib/authConfig';

export async function GET(req: NextRequest) {
  const cfg = googleConfig();
  if (cfg.missing.length > 0) {
    console.error('Google sign-in is not configured. Missing:', cfg.missing.join(', '));
    return NextResponse.redirect(new URL('/login?error=config', req.url));
  }
  const state = randomBytes(24).toString('base64url');
  const next = safeNext(req.nextUrl.searchParams.get('next')) ?? '/';
  const res = NextResponse.redirect(buildGoogleAuthUrl(cfg.clientId, redirectUri(req), state));
  // Remember the state (anti-forgery) and where to go after sign-in, for 10 minutes
  res.cookies.set(OAUTH_STATE_COOKIE, JSON.stringify({ state, next }), { ...cookieBase, maxAge: 600 });
  return res;
}
