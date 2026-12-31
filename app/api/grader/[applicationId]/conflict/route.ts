export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { getGraderForRequest, getRequestSession, unauthorized, notFound } from '@/lib/auth';
import { reassignAssignment } from '@/lib/reassign';

// A grader declares a conflict of interest (friend, same club, Greek life...).
// The conflict is recorded so the application never comes back to them, and
// their assignment goes to another grader straight away.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  try {
    await initDb();
    const appId = parseInt((await params).applicationId, 10);

    if (!getRequestSession(req)) return unauthorized();
    const grader = await getGraderForRequest(req);
    if (!grader) return notFound('Your Google account is not on the grader list for this round.');

    const config = await getConfig();
    if (config?.status !== 'active') {
      return NextResponse.json({ error: 'Grading is closed for this round.' }, { status: 409 });
    }

    const db = getDb();
    const asgn = await db.execute({
      sql: `SELECT id, status FROM assignments WHERE grader_id = ? AND application_id = ?`,
      args: [grader.id, appId],
    });
    if (asgn.rows.length === 0) return notFound('Assignment not found');
    if (asgn.rows[0].status === 'completed') {
      return NextResponse.json(
        { error: 'You already submitted scores for this one. Ask an admin to handle the conflict.' },
        { status: 409 }
      );
    }

    await db.execute({
      sql: `INSERT OR IGNORE INTO conflicts (application_id, grader_id) VALUES (?, ?)`,
      args: [appId, grader.id],
    });
    const result = await reassignAssignment(db, asgn.rows[0].id as number);
    if (!result.ok && result.noReplacement) {
      // Nobody else is free: take it off this grader's list if the application
      // still has another grader on the same team. Never leave an application
      // with no graders on a team it applied to.
      const del = await db.execute({
        sql: `DELETE FROM assignments WHERE id = ? AND status = 'pending'
                AND EXISTS (SELECT 1 FROM assignments o WHERE o.application_id = ? AND o.id != ?
                            AND o.team = (SELECT team FROM assignments WHERE id = ?))`,
        args: [asgn.rows[0].id as number, appId, asgn.rows[0].id as number, asgn.rows[0].id as number],
      });
      if (del.rowsAffected > 0) return NextResponse.json({ success: true, reassigned: false });
    }
    if (!result.ok) {
      return NextResponse.json(
        // The reassign errors are written for admins; a grader gets their own wording
        { error: `${result.noReplacement ? 'No other grader is free for this one right now.' : result.error} Your conflict is recorded; an admin will sort it out.` },
        { status: result.status }
      );
    }
    return NextResponse.json({ success: true, reassigned: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
