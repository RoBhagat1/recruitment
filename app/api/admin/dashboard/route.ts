export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig, getAllCoffeeChats } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { teamsOf, appliesTo } from '@/lib/teams';

export async function GET(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const db = getDb();
    const config = await getConfig();

    // Grader progress
    const gradersResult = await db.execute(`
      SELECT g.id, g.name, g.email, g.removed,
             COUNT(a.id) as total,
             SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END) as completed,
             MAX(a.completed_at) as last_graded
      FROM graders g
      LEFT JOIN assignments a ON a.grader_id = g.id
      GROUP BY g.id
      ORDER BY g.name ASC
    `);

    const graders = gradersResult.rows
      // A removed grader only matters for the work they finished
      .filter((r) => !r.removed || Number(r.completed ?? 0) > 0)
      .map((r) => ({
      id: r.id as number,
      name: r.name as string,
      email: r.email as string,
      total: Number(r.total ?? 0),
      completed: Number(r.completed ?? 0), // SUM() is NULL when there are no rows
      removed: !!r.removed,
      // Unix seconds of their latest submit, or null if they haven't started
      lastGraded: r.last_graded == null ? null : Number(r.last_graded),
    }));

    // Overall progress
    const progressResult = await db.execute(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed
      FROM assignments
    `);
    const progressRow = progressResult.rows[0];
    const progress = {
      total: Number(progressRow.total ?? 0),
      completed: Number(progressRow.completed ?? 0),
    };

    // Applications with scores
    const appsResult = await db.execute(`
      SELECT a.id, a.row_index, a.fields, a.admin_note, a.final_score, a.rank,
             asgn.id as assignment_id, asgn.grader_id, asgn.status as asgn_status, asgn.comment as asgn_comment, asgn.team as asgn_team,
             g.name as grader_name
      FROM applications a
      LEFT JOIN assignments asgn ON asgn.application_id = a.id
      LEFT JOIN graders g ON g.id = asgn.grader_id
      ORDER BY a.row_index ASC, asgn.id ASC
    `);

    const scoresResult = await db.execute(`
      SELECT s.assignment_id, s.field_name, s.score
      FROM scores s
    `);

    // Index scores by assignment_id
    const scoresByAssignment: Record<number, Record<string, number>> = {};
    for (const row of scoresResult.rows) {
      const aid = row.assignment_id as number;
      if (!scoresByAssignment[aid]) scoresByAssignment[aid] = {};
      scoresByAssignment[aid][row.field_name as string] = row.score as number;
    }

    // Group by application
    const appMap = new Map<number, {
      id: number; rowIndex: number; fields: Record<string, string>;
      adminNote: string | null; finalScore: number | null; rank: number | null;
      assignments: Array<{
        assignmentId: number; graderId: number; graderName: string; team: string;
        status: string; scores: Record<string, number>; total: number | null; comment: string | null;
      }>;
      average: number | null;
    }>();

    for (const row of appsResult.rows) {
      const appId = row.id as number;
      if (!appMap.has(appId)) {
        appMap.set(appId, {
          id: appId,
          rowIndex: row.row_index as number,
          fields: JSON.parse(row.fields as string),
          adminNote: (row.admin_note as string | null) || null,
          finalScore: row.final_score as number | null,
          rank: row.rank as number | null,
          assignments: [],
          average: null,
        });
      }

      if (row.assignment_id !== null) {
        const assignmentId = row.assignment_id as number;
        const scores = scoresByAssignment[assignmentId] ?? {};
        const scoreValues = Object.values(scores);
        const total = scoreValues.length > 0
          ? scoreValues.reduce((a, b) => a + b, 0)
          : null;

        appMap.get(appId)!.assignments.push({
          assignmentId,
          graderId: row.grader_id as number,
          graderName: row.grader_name as string,
          team: (row.asgn_team as string) ?? '',
          status: row.asgn_status as string,
          scores,
          total,
          comment: (row.asgn_comment as string | null) || null,
        });
      }
    }

    const chats = await getAllCoffeeChats();
    const conflictRows = await db.execute(
      `SELECT c.application_id, g.name FROM conflicts c JOIN graders g ON g.id = c.grader_id ORDER BY c.id`
    );
    const conflictsByApp: Record<number, string[]> = {};
    for (const r of conflictRows.rows) (conflictsByApp[r.application_id as number] ??= []).push(r.name as string);
    const teams = config ? teamsOf(config) : [];
    // Final score and rank per applicant per team, once finalized
    const resultRows = await db.execute(`SELECT application_id, team, final_score, rank FROM results`);
    const resultsByApp: Record<number, Record<string, { finalScore: number | null; rank: number | null }>> = {};
    for (const r of resultRows.rows) {
      (resultsByApp[r.application_id as number] ??= {})[r.team as string] = {
        finalScore: r.final_score as number | null,
        rank: r.rank as number | null,
      };
    }
    const customCount = (config?.custom_score_fields ?? []).length;
    const applications = Array.from(appMap.values()).map((app) => {
      // Per team: average once every grader on it has scored (usually 2; fewer
      // if a conflict of interest left nobody to take over)
      const teamAverages: Record<string, number | null> = {};
      const applied = teams.filter((t) => appliesTo(app.fields, t));
      for (const t of applied) {
        const mine = app.assignments.filter((a) => a.team === t.name);
        const allScores = mine.flatMap((a) => Object.values(a.scores));
        const expected = (t.scoreFields.length + customCount) * mine.length;
        teamAverages[t.name] = allScores.length === expected && expected > 0
          ? allScores.reduce((a, b) => a + b, 0) / expected
          : null;
      }
      // One number for the list: the only team's average (or the round's, without teams)
      const average = applied.length === 1 ? teamAverages[applied[0].name] : null;
      const results = resultsByApp[app.id] ?? {};
      const only = applied.length === 1 ? results[applied[0].name] : undefined;
      return {
        ...app, average, teamAverages, teams: applied.map((t) => t.name).filter(Boolean),
        results, finalScore: only?.finalScore ?? null, rank: only?.rank ?? null,
        coffeeChats: chats.byApplication[app.id] ?? [], conflicts: conflictsByApp[app.id] ?? [],
      };
    });

    return NextResponse.json({
      status: config?.status ?? 'setup',
      progress,
      graders,
      applications,
      scoreFields: config?.score_fields ?? [],
      // [] when the round has no teams
      teams: (config?.teams ?? []).map((t) => ({ name: t.name, column: t.column, scoreFields: t.scoreFields })),
      csvHeaders: config?.csv_headers ?? [],
      // Without teams, factors are a plain list; with teams, a map of team to list
      normalizationFactors: Array.isArray(config?.normalization_factors) ? config.normalization_factors : null,
      normalizationByTeam: config?.normalization_factors
        ? (Array.isArray(config.normalization_factors) ? { '': config.normalization_factors } : config.normalization_factors)
        : {},
      topN: config?.top_n ?? null,
      topNByTeam: config?.team_top_n ?? {},
      hiddenFields: config?.hidden_fields ?? [],
      graderInstructions: config?.grader_instructions ?? null,
      unmatchedCoffeeChats: chats.unmatched,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
