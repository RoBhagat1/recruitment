import { NextResponse, type NextRequest } from 'next/server';
import { isCrossSiteWrite } from '@/lib/origin';

// Runs before every /api route: refuse state-changing requests from other sites.
export function proxy(req: NextRequest) {
  const extra: string[] = [];
  if (process.env.APP_URL) {
    try { extra.push(new URL(process.env.APP_URL).host); } catch { /* ignore bad APP_URL */ }
  }
  const blocked = isCrossSiteWrite(
    req.method,
    {
      origin: req.headers.get('origin'),
      secFetchSite: req.headers.get('sec-fetch-site'),
      host: req.headers.get('x-forwarded-host') ?? req.headers.get('host'),
    },
    extra
  );
  if (blocked) return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
