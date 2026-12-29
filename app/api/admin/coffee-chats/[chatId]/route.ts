export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb } from '@/lib/db';
import { validateAdminRequest, unauthorized, notFound } from '@/lib/auth';

// Link a coffee chat to an application by hand, move it, or unlink it
// (applicationId: null puts it back in the unmatched list).
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ chatId: string }> }
) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const chatId = Number((await params).chatId);
    const body = await req.json().catch(() => null);
    const applicationId = body?.applicationId;
    if (!Number.isInteger(chatId)) return notFound('Coffee chat not found');
    if (applicationId !== null && !Number.isInteger(applicationId)) {
      return NextResponse.json({ error: 'applicationId must be an application id or null.' }, { status: 400 });
    }

    const db = getDb();
    if (applicationId !== null) {
      const app = await db.execute({ sql: `SELECT id FROM applications WHERE id = ?`, args: [applicationId] });
      if (app.rows.length === 0) return notFound('Application not found');
    }
    const result = await db.execute({
      sql: `UPDATE coffee_chats SET application_id = ? WHERE id = ?`,
      args: [applicationId, chatId],
    });
    if (result.rowsAffected === 0) return notFound('Coffee chat not found');

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
