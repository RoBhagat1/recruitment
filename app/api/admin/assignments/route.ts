export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const db = getDb();
    const config = await getConfig();

    // All graders with assignment counts
    const gradersResult = await db.execute(`
      SELECT g.id, g.name, g.email, g.manual_only, g.removed,
             COUNT(a.id) as total,
             SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END) as completed
      FROM graders g
      LEFT JOIN assignments a ON a.grader_id = g.id
      GROUP BY g.id
      ORDER BY g.name ASC
    `);

    // All assignments with application info
    const assignmentsResult = await db.execute(`
      SELECT a.id as assignment_id, a.grader_id, a.status, a.team,
             app.id as application_id, app.row_index, app.fields
      FROM assignments a
      JOIN applications app ON app.id = a.application_id
      ORDER BY app.row_index ASC
    `);

    const graders = gradersResult.rows.map((r) => ({
      id: r.id as number,
      name: r.name as string,
      email: r.email as string,
      // Added after setup: only gets applications an admin hands them
      manualOnly: !!r.manual_only,
      // Removed mid-round: kept only for the work they finished
      removed: !!r.removed,
      total: r.total as number,
      completed: r.completed as number,
      assignments: assignmentsResult.rows
        .filter((a) => a.grader_id === r.id)
        .map((a) => ({
          assignmentId: a.assignment_id as number,
          applicationId: a.application_id as number,
          rowIndex: a.row_index as number,
          fields: JSON.parse(a.fields as string) as Record<string, string>,
          status: a.status as string,
          team: (a.team as string) ?? '',
        })),
    }));

    // For each pending assignment, the graders it could go to: not already on
    // that application and without a declared conflict with it
    const taken = await db.execute(
      `SELECT application_id, grader_id FROM assignments UNION SELECT application_id, grader_id FROM conflicts`
    );
    const takenByApp = new Map<number, Set<number>>();
    for (const t of taken.rows) {
      const app = t.application_id as number;
      if (!takenByApp.has(app)) takenByApp.set(app, new Set());
      takenByApp.get(app)!.add(t.grader_id as number);
    }
    // ...and on the assignment's team (rounds with teams)
    const teamRows = await db.execute(`SELECT grader_id, team FROM grader_teams`);
    const onTeam = (graderId: number, team: string) =>
      team === '' || teamRows.rows.some((t) => t.grader_id === graderId && t.team === team);
    const eligible: Record<number, number[]> = {};
    for (const a of assignmentsResult.rows) {
      if (a.status !== 'pending') continue;
      const busy = takenByApp.get(a.application_id as number) ?? new Set();
      const team = (a.team as string) ?? '';
      eligible[a.assignment_id as number] = gradersResult.rows
        .filter((g) => !g.removed)
        .map((g) => g.id as number)
        .filter((id) => !busy.has(id) && onTeam(id, team));
    }

    return NextResponse.json({
      eligible,
      graders,
      csvHeaders: config?.csv_headers ?? [],
      scoreFields: config?.score_fields ?? [],
      // For the Add grader form: which teams a new grader can join
      teams: (config?.teams ?? []).map((t) => t.name).filter(Boolean),
      status: config?.status ?? 'active',
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
