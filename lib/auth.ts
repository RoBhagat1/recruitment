import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getDb } from '@/lib/db';
import { SESSION_COOKIE, verifySession, parseAdminEmails, type Session } from '@/lib/session';

// Sign-in is Google-only. Admins are the emails in ADMIN_EMAILS (comma-separated).
// Graders are whoever setup listed, matched by their Google email.

const secret = () => process.env.SESSION_SECRET ?? '';

export function isAdminEmail(email: string): boolean {
  return parseAdminEmails(process.env.ADMIN_EMAILS).has(email.trim().toLowerCase());
}

/** Session from a route handler request. */
export function getRequestSession(req: NextRequest): Session | null {
  return verifySession(req.cookies.get(SESSION_COOKIE)?.value, secret());
}

/** Session inside a server component or layout. */
export async function getServerSession(): Promise<Session | null> {
  const store = await cookies();
  return verifySession(store.get(SESSION_COOKIE)?.value, secret());
}

/** Returns the admin's email if the request is from a signed-in admin, else null. */
export async function validateAdminRequest(req: NextRequest): Promise<string | null> {
  const s = getRequestSession(req);
  return s && isAdminEmail(s.email) ? s.email : null;
}

export async function findGraderByEmail(email: string) {
  const db = getDb();
  const result = await db.execute({
    // A removed grader is no longer on the list
    sql: `SELECT id, name, email FROM graders WHERE lower(email) = ? AND removed = 0`,
    args: [email.trim().toLowerCase()],
  });
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return { id: row.id as number, name: row.name as string, email: row.email as string };
}

/** The grader for a signed-in request, or null if not signed in / not a grader this round. */
export async function getGraderForRequest(req: NextRequest) {
  const s = getRequestSession(req);
  return s ? findGraderByEmail(s.email) : null;
}

export function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

export function notFound(msg = 'Not found') {
  return NextResponse.json({ error: msg }, { status: 404 });
}
