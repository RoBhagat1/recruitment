export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { normalizeScores, type NormalizationFactor } from '@/lib/normalize';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { teamsOf, appliesTo } from '@/lib/teams';

// Rank each team's applicants (one implicit team when the round has no teams)
// and mark the round finalized. topN is one number for every team, or a map
// of team name to number.
export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const config = await getConfig();
    if (!config) return NextResponse.json({ error: 'Not initialized' }, { status: 400 });
    const teams = teamsOf(config);

    const { topN, force } = await req.json();
    const topNByTeam: Record<string, number> = {};
    for (const t of teams) {
      const n = typeof topN === 'number' ? topN : topN && typeof topN === 'object' ? topN[t.name] : undefined;
      if (typeof n !== 'number' || !Number.isFinite(n) || n < 1) {
        return NextResponse.json(
          { error: t.name ? `Enter how many to select for ${t.name} (1 or more).` : 'topN must be a positive number' },
          { status: 400 }
        );
      }
      topNByTeam[t.name] = Math.floor(n);
    }

    const db = getDb();
    const appsResult = await db.execute(`SELECT id, fields FROM applications ORDER BY id ASC`);
    const apps = appsResult.rows.map((r) => ({ id: r.id as number, fields: JSON.parse(r.fields as string) as Record<string, string> }));
    const asgnResult = await db.execute(`SELECT application_id, team, status FROM assignments`);

    // Check all assignments are complete, and every applicant has 2 finished
    // graders on each team they applied to (a conflict of interest can leave
    // one with a single grader, or one nobody is allowed to score)
    const incompleteCount = asgnResult.rows.filter((a) => a.status === 'pending').length;
    let shortCount = 0;
    for (const t of teams) {
      for (const app of apps.filter((a) => appliesTo(a.fields, t))) {
        const done = asgnResult.rows.filter((a) => a.application_id === app.id && a.team === t.name && a.status === 'completed').length;
        if (done < 2) shortCount++;
      }
    }
    if ((incompleteCount > 0 || shortCount > 0) && !force) {
      const parts = [];
      if (incompleteCount > 0) parts.push(`${incompleteCount} assignments are still pending`);
      if (shortCount > 0) parts.push(`${shortCount} applications have fewer than 2 finished graders${teams.length > 1 ? ' on a team' : ''}`);
      return NextResponse.json(
        { error: `${parts.join(' and ')}. Pass force:true to finalize anyway.`, incompleteCount, shortCount },
        { status: 400 }
      );
    }

    const gradersResult = await db.execute(`SELECT id, name FROM graders`);
    const graderNames: Record<number, string> = {};
    for (const row of gradersResult.rows) graderNames[row.id as number] = row.name as string;

    const scoresResult = await db.execute(`
      SELECT s.score, asgn.grader_id, asgn.application_id, asgn.team
      FROM scores s
      JOIN assignments asgn ON asgn.id = s.assignment_id
    `);

    // Per team: calibrate graders (z-scores, see lib/normalize.ts), then rank
    // (tied scores share a rank), all written in one transaction
    const writes: { sql: string; args: (number | string | null)[] }[] = [{ sql: `DELETE FROM results`, args: [] }];
    const factorsByTeam: Record<string, NormalizationFactor[]> = {};
    const byTeam: Record<string, { top: Array<{ id: number; average: number; rank: number; tied: boolean }>; tiedAtBoundary: boolean }> = {};
    for (const t of teams) {
      const rows = scoresResult.rows
        .filter((r) => ((r.team as string) ?? '') === t.name)
        .map((r) => ({ applicationId: r.application_id as number, graderId: r.grader_id as number, score: r.score as number }));
      const appIds = apps.filter((a) => appliesTo(a.fields, t)).map((a) => a.id);
      const { factors, finalScores } = normalizeScores(rows, appIds, graderNames);
      factorsByTeam[t.name] = factors;

      const scored: Array<{ id: number; average: number }> = [];
      for (const [id, average] of finalScores) if (average !== null) scored.push({ id, average });
      scored.sort((a, b) => b.average - a.average);

      const ranks: number[] = [];
      for (let i = 0; i < scored.length; i++) {
        ranks.push(i > 0 && scored[i].average === scored[i - 1].average ? ranks[i - 1] : i + 1);
        writes.push({
          sql: `INSERT INTO results (application_id, team, final_score, rank) VALUES (?, ?, ?, ?)`,
          args: [scored[i].id, t.name, scored[i].average, ranks[i]],
        });
      }
      const n = topNByTeam[t.name];
      const boundary = scored.length >= n ? scored[n - 1].average : null;
      const tiedAtBoundary = boundary !== null && scored.filter((s) => s.average === boundary).length > 1;
      byTeam[t.name] = {
        top: scored.map((s, i) => ({ ...s, rank: ranks[i], tied: tiedAtBoundary && s.average === boundary })).filter((s) => s.rank <= n),
        tiedAtBoundary,
      };
    }

    const implicit = teams.length === 1 && teams[0].name === '';
    writes.push({
      sql: `UPDATE config SET status = 'finalized', normalization_factors = ?, top_n = ?, team_top_n = ? WHERE id = 1`,
      args: [
        // Without teams, the stored shape stays a plain list (older rounds read it)
        JSON.stringify(implicit ? factorsByTeam[''] : factorsByTeam),
        implicit ? topNByTeam[''] : null,
        JSON.stringify(topNByTeam),
      ],
    });
    await db.batch(writes, 'write');

    if (implicit) {
      const { top, tiedAtBoundary } = byTeam[''];
      return NextResponse.json({ success: true, topN: topNByTeam[''], result: top, tiedAtBoundary, normalizationFactors: factorsByTeam[''] });
    }
    return NextResponse.json({ success: true, topNByTeam, byTeam, normalizationByTeam: factorsByTeam });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
