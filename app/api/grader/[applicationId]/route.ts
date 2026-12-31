export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withoutHidden, forGraders } from '@/lib/hiddenFields';
import { teamsOf, otherTeamsQuestions } from '@/lib/teams';
import { initDb, getDb, getConfig, getCoffeeChats } from '@/lib/db';
import { getGraderForRequest, getRequestSession, unauthorized, notFound } from '@/lib/auth';

export async function GET(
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

    // Verify this grader is assigned to this application
    const asgn = await db.execute({
      sql: `SELECT id, comment, team, status FROM assignments WHERE grader_id = ? AND application_id = ?`,
      args: [grader.id, appId],
    });
    if (asgn.rows.length === 0) return notFound('Assignment not found');
    const conflict = await db.execute({
      sql: `SELECT 1 FROM conflicts WHERE application_id = ? AND grader_id = ?`,
      args: [appId, grader.id],
    });
    if (conflict.rows.length > 0) {
      return NextResponse.json(
        { error: 'You declared a conflict of interest with this applicant, so it\'s off your list. An admin will sort it out.' },
        { status: 409 }
      );
    }

    const assignmentId = asgn.rows[0].id as number;
    const existingComment = (asgn.rows[0].comment as string | null) ?? '';

    // Fetch application
    const appResult = await db.execute({
      sql: `SELECT fields, row_index FROM applications WHERE id = ?`,
      args: [appId],
    });
    if (appResult.rows.length === 0) return notFound('Application not found');

    const fields = JSON.parse(appResult.rows[0].fields as string) as Record<string, string>;
    const rowIndex = appResult.rows[0].row_index as number;

    // Fetch existing scores for this assignment
    const scoresResult = await db.execute({
      sql: `SELECT field_name, score FROM scores WHERE assignment_id = ?`,
      args: [assignmentId],
    });
    const existingScores: Record<string, number> = {};
    for (const row of scoresResult.rows) {
      existingScores[row.field_name as string] = row.score as number;
    }

    // Grader's overall progress
    const progressResult = await db.execute({
      sql: `SELECT COUNT(*) as total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed
            FROM assignments asgn WHERE grader_id = ?
              AND NOT EXISTS (SELECT 1 FROM conflicts c WHERE c.application_id = asgn.application_id AND c.grader_id = asgn.grader_id)`,
      args: [grader.id],
    });
    const progressRow = progressResult.rows[0];
    const graderProgress = {
      total: Number(progressRow.total ?? 0),
      completed: Number(progressRow.completed ?? 0),
    };

    const config = await getConfig();

    // This grader's team decides what they score; other teams' questions
    // (their whole block, scored or not) are not shown, even as context
    const teams = config ? teamsOf(config) : [];
    const teamName = (asgn.rows[0].team as string) ?? '';
    const team = teams.find((t) => t.name === teamName) ?? teams[0] ?? { name: '', column: null, scoreFields: [] };
    const otherTeams = otherTeamsQuestions(config?.csv_headers ?? [], teams, team.name);
    const visibleHeaders = (config?.csv_headers ?? []).filter(
      (h) => !(config?.hidden_fields ?? []).includes(h) && !otherTeams.includes(h)
    );

    return NextResponse.json({
      applicationId: appId,
      assignmentId,
      rowIndex,
      // Columns the admin hid, and other teams' questions, never leave the server
      fields: withoutHidden(fields, visibleHeaders, []),
      existingScores,
      existingComment,
      // A finished application opens read-only; it can be edited while the round is open
      completed: asgn.rows[0].status === 'completed',
      roundOpen: config?.status === 'active',
      graderProgress,
      csvHeaders: visibleHeaders,
      team: team.name,
      scoreFields: team.scoreFields,
      customScoreFields: config?.custom_score_fields ?? [],
      graderInstructions: config?.grader_instructions ?? null,
      // Drafts in the browser are kept per grader
      graderEmail: grader.email,
      // No contact details from the chat / info session sheets (see forGraders)
      coffeeChats: forGraders(await getCoffeeChats(appId), config?.hidden_fields ?? []),
      // Which sheets were uploaded this round, so "none found" means something
      uploaded: Object.fromEntries(
        (await db.execute(`SELECT kind FROM coffee_chats GROUP BY kind`)).rows.map((r) => [r.kind as string, true])
      ),
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
