import type { Client } from '@libsql/client';

export type ReassignResult =
  | { ok: true; newGraderId: number; newGraderName: string }
  | { ok: false; status: number; error: string; noReplacement?: boolean };

// Hand a pending assignment to another grader: the one the admin picked
// (toGraderId), or else the eligible grader with the fewest assignments
// (never one added after setup: they only get what an admin hands them).
// Never one already on this application, and never one who declared a
// conflict of interest with it. The swap is one transaction, so the
// application never loses a grader.
export async function reassignAssignment(db: Client, assignmentId: number, toGraderId?: number): Promise<ReassignResult> {
  const asgnResult = await db.execute({
    sql: `SELECT id, application_id, grader_id, status, team FROM assignments WHERE id = ?`,
    args: [assignmentId],
  });
  if (asgnResult.rows.length === 0) return { ok: false, status: 404, error: 'Assignment not found' };
  const asgn = asgnResult.rows[0];
  if (asgn.status === 'completed') return { ok: false, status: 400, error: 'Cannot reassign a completed assignment' };

  const applicationId = asgn.application_id as number;
  const fromGraderId = asgn.grader_id as number;
  const team = (asgn.team as string) ?? '';

  const excluded = await db.execute({
    sql: `SELECT grader_id FROM assignments WHERE application_id = ?
          UNION SELECT grader_id FROM conflicts WHERE application_id = ?`,
    args: [applicationId, applicationId],
  });
  const excludedIds = new Set(excluded.rows.map((r) => r.grader_id as number));

  // Only graders on this assignment's team (everyone, when the round has no teams)
  const allGraders = await db.execute({
    sql: `SELECT g.id, g.manual_only, COUNT(a.id) as total
          FROM graders g
          LEFT JOIN assignments a ON a.grader_id = g.id
          WHERE g.removed = 0 AND (? = '' OR EXISTS (SELECT 1 FROM grader_teams t WHERE t.grader_id = g.id AND t.team = ?))
          GROUP BY g.id
          ORDER BY total ASC, g.id ASC`,
    args: [team, team],
  });
  if (toGraderId !== undefined) {
    const exists = await db.execute({ sql: `SELECT 1 FROM graders WHERE id = ? AND removed = 0`, args: [toGraderId] });
    if (exists.rows.length === 0) return { ok: false, status: 404, error: 'That grader is not in this round.' };
    if (!allGraders.rows.some((r) => r.id === toGraderId)) {
      return { ok: false, status: 409, error: `That grader isn't on the ${team} team. Pick one of its graders.` };
    }
    if (toGraderId === fromGraderId || excludedIds.has(toGraderId)) {
      return { ok: false, status: 409, error: 'That grader is already on this application or has a conflict with it. Pick someone else.' };
    }
  }
  const replacement = allGraders.rows.find((r) => {
    const gid = r.id as number;
    // An automatic pick never goes to a grader added after setup
    return toGraderId !== undefined ? gid === toGraderId : gid !== fromGraderId && !excludedIds.has(gid) && !r.manual_only;
  });
  if (!replacement) {
    return {
      ok: false,
      status: 409,
      error: allGraders.rows.some((r) => r.manual_only && r.id !== fromGraderId && !excludedIds.has(r.id as number))
        ? 'Only a grader you added later is free for this one, and they only get applications you pick for them: choose them from the list.'
        : 'No other grader can take this application: everyone else is already on it or has a conflict.',
      noReplacement: true,
    };
  }
  const newGraderId = replacement.id as number;

  const [del] = await db.batch(
    [
      {
        sql: `DELETE FROM assignments WHERE id = ? AND status = 'pending'
                AND NOT EXISTS (SELECT 1 FROM conflicts WHERE application_id = ? AND grader_id = ?)
                AND NOT EXISTS (SELECT 1 FROM assignments WHERE application_id = ? AND grader_id = ?)
                -- the new grader wasn't removed meanwhile
                AND EXISTS (SELECT 1 FROM graders WHERE id = ? AND removed = 0)`,
        args: [assignmentId, applicationId, newGraderId, applicationId, newGraderId, newGraderId],
      },
      { sql: `INSERT INTO assignments (application_id, grader_id, team) SELECT ?, ?, ? WHERE changes() > 0`, args: [applicationId, newGraderId, team] },
    ],
    'write',
  );
  if (del.rowsAffected === 0) {
    return { ok: false, status: 409, error: 'Something changed meanwhile (the grader finished it, or the new grader declared a conflict or was removed). Refresh and try again.' };
  }

  const name = await db.execute({ sql: `SELECT name FROM graders WHERE id = ?`, args: [newGraderId] });
  return { ok: true, newGraderId, newGraderName: (name.rows[0]?.name as string) ?? '' };
}
