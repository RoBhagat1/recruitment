export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { toSafeCsv } from '@/lib/exportCsv';
import { teamsOf, appliesTo } from '@/lib/teams';

/** Set a column without overwriting one already in the row (an applicant
 *  answer or score column with the same name): add " (2)", " (3)"… instead. */
function putUnique(row: Record<string, string | number | null>, key: string, value: string) {
  let k = key;
  for (let n = 2; Object.hasOwn(row, k); n++) k = `${key} (${n})`;
  row[k] = value;
}

// One row per applicant per team they applied to (one row per applicant when
// the round has no teams), best-ranked first.
export async function GET(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const db = getDb();
    const config = await getConfig();
    if (!config) return NextResponse.json({ error: 'Not initialized' }, { status: 400 });
    const teams = teamsOf(config);
    const hasTeams = !(teams.length === 1 && teams[0].name === '');
    const customFields = config.custom_score_fields ?? [];

    const appsResult = await db.execute(`SELECT id, row_index, fields, admin_note FROM applications ORDER BY row_index ASC`);
    const asgnResult = await db.execute(`
      SELECT asgn.id, asgn.application_id, asgn.team, asgn.comment, g.name as grader_name
      FROM assignments asgn JOIN graders g ON g.id = asgn.grader_id
      ORDER BY asgn.id ASC
    `);
    const scoresResult = await db.execute(`SELECT assignment_id, field_name, score FROM scores`);
    const resultsResult = await db.execute(`SELECT application_id, team, final_score, rank FROM results`);

    const scoresByAssignment: Record<number, Record<string, number>> = {};
    for (const row of scoresResult.rows) {
      (scoresByAssignment[row.assignment_id as number] ??= {})[row.field_name as string] = row.score as number;
    }
    const resultOf = (appId: number, team: string) =>
      resultsResult.rows.find((r) => r.application_id === appId && r.team === team);

    const rows: Array<{ sortRank: number; rowIndex: number; teamIndex: number; row: Record<string, string | number | null> }> = [];
    for (const a of appsResult.rows) {
      const appId = a.id as number;
      const fields = JSON.parse(a.fields as string) as Record<string, string>;
      teams.forEach((t, teamIndex) => {
        if (!appliesTo(fields, t)) return;
        const res = resultOf(appId, t.name);
        const rank = (res?.rank as number | null) ?? null;
        const finalScore = (res?.final_score as number | null) ?? null;
        const topN = config.team_top_n?.[t.name] ?? (t.name === '' ? config.top_n : null) ?? null;
        const row: Record<string, string | number | null> = {
          ...(hasTeams ? { team: t.name } : {}),
          rank,
          // In the top N chosen at finalize (ties at the cutoff are all included)
          selected: rank !== null && topN !== null && rank <= topN ? 'Yes' : '',
          final_score: finalScore !== null ? Math.round(finalScore * 100) / 100 : null,
          ...fields,
        };
        // The admin's own note on the applicant (dashboard), before the grader columns
        putUnique(row, 'admin_note', (a.admin_note as string | null) ?? '');
        asgnResult.rows
          .filter((x) => x.application_id === appId && ((x.team as string) ?? '') === t.name)
          .forEach((g, i) => {
            const scores = scoresByAssignment[g.id as number] ?? {};
            row[`grader_${i + 1}_name`] = g.grader_name as string;
            row[`grader_${i + 1}_total`] = Object.values(scores).reduce((x, y) => x + y, 0);
            for (const field of [...t.scoreFields, ...customFields]) {
              row[`grader_${i + 1}_${field}`] = scores[field] ?? null;
            }
            // Their Flags / Comments note
            putUnique(row, `grader_${i + 1}_notes`, (g.comment as string | null) ?? '');
          });
        rows.push({ sortRank: rank ?? Number.MAX_SAFE_INTEGER, rowIndex: a.row_index as number, teamIndex, row });
      });
    }
    // Ranked first (by team, then rank), unranked after, in sheet order
    rows.sort((x, y) => x.teamIndex - y.teamIndex || x.sortRank - y.sortRank || x.rowIndex - y.rowIndex);

    // Applicant text like "=HYPERLINK(...)" must not run as a formula in Sheets/Excel
    const csv = toSafeCsv(rows.map((r) => r.row));
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="recruitment-results.csv"',
      },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
