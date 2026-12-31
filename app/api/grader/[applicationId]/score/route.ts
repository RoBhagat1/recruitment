export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { teamsOf } from '@/lib/teams';
import { getGraderForRequest, getRequestSession, unauthorized, notFound } from '@/lib/auth';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  try {
    await initDb();
    const { applicationId } = await params;
    const appId = parseInt(applicationId, 10);

    if (!getRequestSession(req)) return unauthorized();
    const grader = await getGraderForRequest(req);
    if (!grader) return notFound('Your Google account is not on the grader list for this round.');

    const db = getDb();

    const config = await getConfig();
    if (config?.status !== 'active') {
      return NextResponse.json(
        { error: 'Grading is closed for this round. Your earlier scores are saved.' },
        { status: 409 }
      );
    }

    // Verify assignment ownership
    const asgn = await db.execute({
      sql: `SELECT id, team FROM assignments WHERE grader_id = ? AND application_id = ?`,
      args: [grader.id, appId],
    });
    if (asgn.rows.length === 0) return notFound('Assignment not found');
    const assignmentId = asgn.rows[0].id as number;

    // A grader who declared a conflict of interest can't score it, even if no
    // one else was free to take it over yet
    const conflict = await db.execute({
      sql: `SELECT 1 FROM conflicts WHERE application_id = ? AND grader_id = ?`,
      args: [appId, grader.id],
    });
    if (conflict.rows.length > 0) {
      return NextResponse.json(
        { error: 'You declared a conflict of interest with this applicant, so you can\'t score it. An admin will reassign it.' },
        { status: 409 }
      );
    }

    const body = await req.json();
    const scores: Record<string, number> = body.scores ?? {};
    const comment: string = typeof body.comment === 'string' ? body.comment.trim() : '';

    // This grader's team's columns plus the custom questions are scored
    const teams = teamsOf(config);
    const team = teams.find((t) => t.name === ((asgn.rows[0].team as string) ?? '')) ?? teams[0];
    const scoreFields = [...team.scoreFields, ...(config.custom_score_fields ?? [])];

    // Validate all score fields are present and valid
    for (const field of scoreFields) {
      const val = scores[field];
      if (val === undefined || val === null) {
        return NextResponse.json(
          { error: `Missing score for field: ${field}` },
          { status: 400 }
        );
      }
      if (!Number.isInteger(val) || val < 1 || val > 5) {
        return NextResponse.json(
          { error: `Score for "${field}" must be an integer between 1 and 5` },
          { status: 400 }
        );
      }
    }

    // Save all scores and mark complete in one transaction (all or nothing)
    try {
    await db.batch(
      [
        ...scoreFields.map((field) => ({
          sql: `INSERT INTO scores (assignment_id, field_name, score) VALUES (?, ?, ?)
                ON CONFLICT(assignment_id, field_name) DO UPDATE SET score = excluded.score`,
          args: [assignmentId, field, scores[field]],
        })),
        {
          sql: `UPDATE assignments SET status = 'completed', completed_at = strftime('%s','now'), comment = ?
                WHERE id = ?`,
          args: [comment ? comment.slice(0, 5000) : null, assignmentId],
        },
      ],
      'write'
    );
    } catch (e) {
      // The application moved to another grader while they were scoring it
      const still = await db.execute({ sql: `SELECT 1 FROM assignments WHERE id = ?`, args: [assignmentId] });
      if (still.rows.length === 0) {
        return NextResponse.json({ error: 'An admin moved this application to another grader while you were scoring it, so your scores weren\'t saved.' }, { status: 409 });
      }
      throw e;
    }

    // Find next pending assignment for this grader
    const next = await db.execute({
      sql: `SELECT a.id as application_id
            FROM assignments asgn
            JOIN applications a ON a.id = asgn.application_id
            WHERE asgn.grader_id = ? AND asgn.status = 'pending'
              AND NOT EXISTS (SELECT 1 FROM conflicts c WHERE c.application_id = asgn.application_id AND c.grader_id = asgn.grader_id)
            ORDER BY a.row_index ASC
            LIMIT 1`,
      args: [grader.id],
    });

    const nextApplicationId =
      next.rows.length > 0 ? (next.rows[0].application_id as number) : null;

    return NextResponse.json({ success: true, nextApplicationId });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
