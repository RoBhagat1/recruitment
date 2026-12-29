export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { normalizeScores } from '@/lib/normalize';
import { validateAdminRequest, unauthorized } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const config = await getConfig();
    if (!config) return NextResponse.json({ error: 'Not initialized' }, { status: 400 });

    const { topN, force } = await req.json();
    if (!topN || typeof topN !== 'number' || topN < 1) {
      return NextResponse.json({ error: 'topN must be a positive number' }, { status: 400 });
    }

    const db = getDb();

    // Check all assignments are complete
    const incomplete = await db.execute(
      `SELECT COUNT(*) as count FROM assignments WHERE status = 'pending'`
    );
    const incompleteCount = Number(incomplete.rows[0].count);
    // Applications with fewer than 2 finished graders (a conflict of interest
    // can leave one with a single grader, or one nobody is allowed to score)
    const short = await db.execute(
      `SELECT COUNT(*) as count FROM applications a
       WHERE (SELECT COUNT(*) FROM assignments s WHERE s.application_id = a.id AND s.status = 'completed') < 2`
    );
    const shortCount = Number(short.rows[0].count);
    if ((incompleteCount > 0 || shortCount > 0) && !force) {
      const parts = [];
      if (incompleteCount > 0) parts.push(`${incompleteCount} assignments are still pending`);
      if (shortCount > 0) parts.push(`${shortCount} applications have fewer than 2 finished graders`);
      return NextResponse.json(
        { error: `${parts.join(' and ')}. Pass force:true to finalize anyway.`, incompleteCount, shortCount },
        { status: 400 }
      );
    }

    // --- Normalization: z-score each grader's scores (see lib/normalize.ts) ---
    const allScoresResult = await db.execute(`
      SELECT s.score, asgn.grader_id, asgn.application_id
      FROM scores s
      JOIN assignments asgn ON asgn.id = s.assignment_id
    `);
    const rows = allScoresResult.rows.map((r) => ({
      applicationId: r.application_id as number,
      graderId: r.grader_id as number,
      score: r.score as number,
    }));

    const gradersResult = await db.execute(`SELECT id, name FROM graders`);
    const graderNames: Record<number, string> = {};
    for (const row of gradersResult.rows) {
      graderNames[row.id as number] = row.name as string;
    }

    const appsResult = await db.execute(`SELECT id FROM applications ORDER BY id ASC`);
    const appIds = appsResult.rows.map((r) => r.id as number);

    const { factors: normalizationFactors, finalScores } = normalizeScores(rows, appIds, graderNames);

    // Applications nobody scored are left unranked
    const scored: Array<{ id: number; average: number }> = [];
    for (const [id, average] of finalScores) {
      if (average !== null) scored.push({ id, average });
    }

    // Sort descending
    scored.sort((a, b) => b.average - a.average);

    // Assign ranks (tied scores get same rank) and mark the round finalized,
    // all in one transaction: ~100 separate writes were slow and could stop
    // partway, leaving some ranks saved and others not
    const writes: { sql: string; args: (number | string | null)[] }[] = [
      { sql: `UPDATE applications SET final_score = NULL, rank = NULL`, args: [] },
    ];
    let currentRank = 1;
    for (let i = 0; i < scored.length; i++) {
      if (i > 0 && scored[i].average !== scored[i - 1].average) {
        currentRank = i + 1;
      }
      writes.push({
        sql: `UPDATE applications SET final_score = ?, rank = ? WHERE id = ?`,
        args: [scored[i].average, currentRank, scored[i].id],
      });
    }
    writes.push({
      sql: `UPDATE config SET status = 'finalized', normalization_factors = ?, top_n = ? WHERE id = 1`,
      args: [JSON.stringify(normalizationFactors), Math.floor(topN)],
    });
    await db.batch(writes, 'write');

    // Build result with tie flags
    const topScored = scored.slice(0, topN);
    const boundaryScore = topScored.length > 0 ? topScored[topScored.length - 1].average : null;
    const tiedAtBoundary = boundaryScore !== null
      ? scored.filter((s) => s.average === boundaryScore).length > 1
      : false;

    const result = topScored.map((s, i) => ({
      ...s,
      rank: i === 0 ? 1 : scored.findIndex((x) => x.id === s.id) + 1,
      tied: tiedAtBoundary && s.average === boundaryScore,
    }));

    return NextResponse.json({ success: true, topN, result, tiedAtBoundary, normalizationFactors });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
