import { NextRequest } from 'next/server';

export const OAUTH_STATE_COOKIE = 'oauth_state';

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID ?? '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? '';
  const sessionSecret = process.env.SESSION_SECRET ?? '';
  const missing = [
    !clientId && 'GOOGLE_CLIENT_ID',
    !clientSecret && 'GOOGLE_CLIENT_SECRET',
    sessionSecret.length < 32 && 'SESSION_SECRET (32+ characters)',
    !process.env.ADMIN_EMAILS && 'ADMIN_EMAILS',
  ].filter(Boolean) as string[];
  return { clientId, clientSecret, sessionSecret, missing };
}

/** Must exactly match an "Authorized redirect URI" in the Google Cloud OAuth client. */
export function redirectUri(req: NextRequest) {
  const origin = (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, '');
  return `${origin}/api/auth/google/callback`;
}

export const cookieBase = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};
