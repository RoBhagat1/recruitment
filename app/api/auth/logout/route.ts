export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/session';

// POST only (from the Sign out button) so another site can't sign people out with a link.
// Cross-site POSTs are refused in proxy.ts.
export async function POST(req: NextRequest) {
  const res = NextResponse.redirect(new URL('/login?signedOut=1', req.url), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
