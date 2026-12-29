export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { reassignAssignment } from '@/lib/reassign';

export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const { assignmentId, toGraderId } = await req.json();
    if (!assignmentId || typeof assignmentId !== 'number') {
      return NextResponse.json({ error: 'assignmentId is required' }, { status: 400 });
    }
    // Optional: who should get it. Left out, it goes to whoever has the fewest.
    if (toGraderId !== undefined && toGraderId !== null && !Number.isInteger(toGraderId)) {
      return NextResponse.json({ error: 'toGraderId must be a grader id.' }, { status: 400 });
    }

    const db = getDb();

    const config = await getConfig();
    if (config?.status !== 'active') {
      return NextResponse.json({ error: 'Results are finalized; assignments can no longer change.' }, { status: 409 });
    }

    const result = await reassignAssignment(db, assignmentId, toGraderId ?? undefined);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    const { newGraderId, newGraderName } = result;

    return NextResponse.json({ success: true, newGraderId, newGraderName });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
