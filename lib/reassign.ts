import type { Client } from '@libsql/client';

export type ReassignResult =
  | { ok: true; newGraderId: number; newGraderName: string }
  | { ok: false; status: number; error: string; noReplacement?: boolean };

// Hand a pending assignment to the eligible grader with the fewest
// assignments: never one already on this application, and never one who
// declared a conflict of interest with it. The swap is one transaction, so the
// application never loses a grader.
export async function reassignAssignment(db: Client, assignmentId: number): Promise<ReassignResult> {
  const asgnResult = await db.execute({
    sql: `SELECT id, application_id, grader_id, status FROM assignments WHERE id = ?`,
    args: [assignmentId],
  });
  if (asgnResult.rows.length === 0) return { ok: false, status: 404, error: 'Assignment not found' };
  const asgn = asgnResult.rows[0];
  if (asgn.status === 'completed') return { ok: false, status: 400, error: 'Cannot reassign a completed assignment' };

  const applicationId = asgn.application_id as number;
  const fromGraderId = asgn.grader_id as number;

  const excluded = await db.execute({
    sql: `SELECT grader_id FROM assignments WHERE application_id = ?
          UNION SELECT grader_id FROM conflicts WHERE application_id = ?`,
    args: [applicationId, applicationId],
  });
  const excludedIds = new Set(excluded.rows.map((r) => r.grader_id as number));

  const allGraders = await db.execute(`
    SELECT g.id, COUNT(a.id) as total
    FROM graders g
    LEFT JOIN assignments a ON a.grader_id = g.id
    GROUP BY g.id
    ORDER BY total ASC, g.id ASC
  `);
  const replacement = allGraders.rows.find((r) => {
    const gid = r.id as number;
    return gid !== fromGraderId && !excludedIds.has(gid);
  });
  if (!replacement) {
    return {
      ok: false,
      status: 409,
      error: 'No other grader can take this application: everyone else is already on it or has a conflict.',
      noReplacement: true,
    };
  }
  const newGraderId = replacement.id as number;

  const [del] = await db.batch(
    [
      { sql: `DELETE FROM assignments WHERE id = ? AND status = 'pending'`, args: [assignmentId] },
      { sql: `INSERT INTO assignments (application_id, grader_id) SELECT ?, ? WHERE changes() > 0`, args: [applicationId, newGraderId] },
    ],
    'write',
  );
  if (del.rowsAffected === 0) {
    return { ok: false, status: 409, error: 'That grader just finished this application; refresh the page.' };
  }

  const name = await db.execute({ sql: `SELECT name FROM graders WHERE id = ?`, args: [newGraderId] });
  return { ok: true, newGraderId, newGraderName: (name.rows[0]?.name as string) ?? '' };
}
