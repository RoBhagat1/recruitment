export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { planRedistribution } from '@/lib/removeGrader';
import { reassignAssignment } from '@/lib/reassign';
import { applicantLabel } from '@/lib/applicantLabel';

// Remove a grader mid-round. Their unfinished applications go to the rest of
// their team (fewest assignments first); what they already graded stays and
// still counts. All or nothing: if any application would be left with no one,
// nothing changes.
export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const config = await getConfig();
    if (config?.status !== 'active') {
      return NextResponse.json({ error: 'Graders can only be removed while grading is open.' }, { status: 409 });
    }
    const body = await req.json().catch(() => null);
    const graderId = body?.graderId;
    if (!Number.isInteger(graderId)) return NextResponse.json({ error: 'graderId must be a grader id.' }, { status: 400 });

    const db = getDb();
    const g = await db.execute({ sql: `SELECT id, name FROM graders WHERE id = ? AND removed = 0`, args: [graderId] });
    if (g.rows.length === 0) return NextResponse.json({ error: 'That grader is not in this round.' }, { status: 404 });
    const name = g.rows[0].name as string;

    const pendingRows = (await db.execute({
      sql: `SELECT a.id, a.application_id, a.team, app.fields, app.row_index
            FROM assignments a JOIN applications app ON app.id = a.application_id
            WHERE a.grader_id = ? AND a.status = 'pending' ORDER BY app.row_index`,
      args: [graderId],
    })).rows;
    const pending = pendingRows.map((r) => ({ assignmentId: r.id as number, applicationId: r.application_id as number, team: (r.team as string) ?? '' }));

    const others = (await db.execute({
      sql: `SELECT g.id, g.manual_only, COUNT(a.id) as load FROM graders g LEFT JOIN assignments a ON a.grader_id = g.id
            WHERE g.removed = 0 AND g.id != ? GROUP BY g.id`,
      args: [graderId],
    })).rows;
    const teamRows = (await db.execute(`SELECT grader_id, team FROM grader_teams`)).rows;
    const candidates = others.map((o) => ({
      id: o.id as number,
      manualOnly: !!o.manual_only,
      load: Number(o.load ?? 0),
      teams: teamRows.filter((t) => t.grader_id === o.id).map((t) => t.team as string),
    }));
    const busy: Record<number, number[]> = {};
    if (pending.length > 0) {
      const taken = (await db.execute(`SELECT application_id, grader_id FROM assignments UNION SELECT application_id, grader_id FROM conflicts`)).rows;
      for (const t of taken) (busy[t.application_id as number] ??= []).push(t.grader_id as number);
    }

    const plan = planRedistribution(pending, candidates, busy);
    if (!plan.ok) {
      // Everyone else who could take these is already grading them or has a
      // conflict: the admin needs another grader before this removal can happen
      const stuck = pendingRows.filter((r) => plan.stuck.includes(r.id as number));
      const labels = stuck.map((r) => applicantLabel(config.csv_headers, JSON.parse(r.fields as string), r.row_index as number));
      const stuckTeams = [...new Set(stuck.map((r) => (r.team as string) ?? '').filter(Boolean))];
      const who = stuckTeams.length === 0 ? 'another grader'
        : stuckTeams.length === 1 ? `another ${stuckTeams[0]} grader`
        : `another grader to each of the ${stuckTeams.slice(0, -1).join(', ')} and ${stuckTeams.at(-1)} teams`;
      return NextResponse.json({
        error: `Cannot reassign ${labels.join(', ')}. Please add ${who} first: everyone else who could take ${labels.length === 1 ? 'them' : 'these'} is already grading them or has a conflict. ${name} has not been removed.`,
        stuck: labels,
      }, { status: 409 });
    }

    let moved = 0;
    for (const m of plan.moves) {
      const r = await reassignAssignment(db, m.assignmentId, m.toGraderId);
      if (!r.ok) {
        // Something changed meanwhile (they finished one, someone declared a conflict)
        return NextResponse.json({
          error: `Moved ${moved} of ${plan.moves.length} of ${name}'s applications, then something changed. ${name} is still in the round: refresh and try again.`,
        }, { status: 409 });
      }
      moved++;
    }
    // Only now, with nothing unfinished left on them
    await db.execute({
      sql: `UPDATE graders SET removed = 1 WHERE id = ? AND NOT EXISTS (SELECT 1 FROM assignments WHERE grader_id = ? AND status = 'pending')`,
      args: [graderId, graderId],
    });
    const still = await db.execute({ sql: `SELECT removed FROM graders WHERE id = ?`, args: [graderId] });
    if (!still.rows[0]?.removed) {
      return NextResponse.json({ error: `${name} got a new application meanwhile, so they're still in the round. Refresh and try again.` }, { status: 409 });
    }
    return NextResponse.json({ success: true, name, moved });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
