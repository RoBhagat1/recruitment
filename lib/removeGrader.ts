// Removing a grader mid-round: their unfinished applications are spread over
// the rest of their team; what they already graded stays and still counts.

export interface PendingItem { assignmentId: number; applicationId: number; team: string }
export interface Candidate { id: number; teams: string[]; load: number; manualOnly: boolean }

/** Who takes each pending application: on its team (anyone, without teams),
 *  not already on that application or in conflict with it (`busy`), fewest
 *  assignments first, graders from setup before ones added later. All or
 *  nothing: if any application has no one, nothing moves. */
export function planRedistribution(
  pending: PendingItem[],
  candidates: Candidate[],
  busy: Record<number, number[]>,
): { ok: true; moves: { assignmentId: number; toGraderId: number }[] } | { ok: false; stuck: number[] } {
  const load = new Map(candidates.map((c) => [c.id, c.load]));
  const taken = new Map<number, Set<number>>(Object.entries(busy).map(([app, ids]) => [Number(app), new Set(ids)]));
  const moves: { assignmentId: number; toGraderId: number }[] = [];
  const stuck: number[] = [];
  for (const p of pending) {
    const onApp = taken.get(p.applicationId) ?? new Set<number>();
    const pick = candidates
      .filter((c) => (p.team === '' || c.teams.includes(p.team)) && !onApp.has(c.id))
      .sort((a, b) => Number(a.manualOnly) - Number(b.manualOnly) || load.get(a.id)! - load.get(b.id)! || a.id - b.id)[0];
    if (!pick) { stuck.push(p.assignmentId); continue; }
    moves.push({ assignmentId: p.assignmentId, toGraderId: pick.id });
    load.set(pick.id, load.get(pick.id)! + 1);
    onApp.add(pick.id);
    taken.set(p.applicationId, onApp);
  }
  return stuck.length > 0 ? { ok: false, stuck } : { ok: true, moves };
}

/** Each grader's % done, and whether they're behind: work left and below the
 *  group's average %. Most behind first; graders with nothing assigned last. */
export function behindStatus<T extends { id: number; completed: number; total: number }>(graders: T[]): (T & { pct: number; behind: boolean })[] {
  const active = graders.filter((g) => g.total > 0);
  const avg = active.length ? active.reduce((s, g) => s + (g.completed / g.total) * 100, 0) / active.length : 0;
  return graders
    .map((g) => {
      const pct = g.total > 0 ? Math.round((g.completed / g.total) * 100) : 0;
      // The small margin keeps graders at the same % from being "behind" each other
      return { ...g, pct, behind: g.total > 0 && g.completed < g.total && (g.completed / g.total) * 100 < avg - 1e-6 };
    })
    .sort((a, b) => Number(a.total === 0) - Number(b.total === 0) || a.pct - b.pct || a.id - b.id);
}
