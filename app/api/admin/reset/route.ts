export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const db = getDb();

    // Delete all data in reverse dependency order, in one transaction, so a
    // failure partway never leaves a half-deleted round
    await db.batch(
      ['results', 'grader_teams', 'coffee_chats', 'conflicts', 'scores', 'assignments', 'graders', 'applications', 'config']
        .map((table) => `DELETE FROM ${table}`),
      'write',
    );

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
