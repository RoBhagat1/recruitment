export interface Assignment {
  applicationId: number;
  graderId: number;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function assignGraders(
  applicationIds: number[],
  graderIds: number[]
): Assignment[] {
  if (graderIds.length < 2) {
    throw new Error('At least 2 graders are required for independent scoring.');
  }

  const n = applicationIds.length;
  const g = graderIds.length;

  // Build a pool of (n * 2) grader slots evenly distributed, then shuffle
  const slotsNeeded = n * 2;
  const pool: number[] = [];
  for (let i = 0; i < slotsNeeded; i++) {
    pool.push(graderIds[i % g]);
  }
  const shuffled = shuffle(pool);

  const assignments: Assignment[] = [];

  for (let i = 0; i < n; i++) {
    const appId = applicationIds[i];
    const first = shuffled[i * 2];
    let second = shuffled[i * 2 + 1];

    // Ensure distinct graders for this application
    if (second === first) {
      // Find a swap target from remaining pool positions
      let swapped = false;
      for (let j = i * 2 + 2; j < shuffled.length; j++) {
        if (shuffled[j] !== first) {
          // Swap
          [shuffled[i * 2 + 1], shuffled[j]] = [shuffled[j], shuffled[i * 2 + 1]];
          second = shuffled[i * 2 + 1];
          swapped = true;
          break;
        }
      }
      if (!swapped) {
        // Fallback: pick the next different grader in the original list
        const alt = graderIds.find((id) => id !== first);
        if (alt !== undefined) second = alt;
      }
    }

    assignments.push({ applicationId: appId, graderId: first });
    assignments.push({ applicationId: appId, graderId: second });
  }

  return assignments;
}

export interface TeamPlan {
  team: string;
  graderIds: number[];
  /** Applications that applied to this team */
  applicationIds: number[];
}

export interface TeamAssignment extends Assignment {
  team: string;
}

/**
 * Give every application 2 graders from each team it applied to. A grader
 * never gets the same applicant twice (even across two teams), and load is
 * spread evenly: at each pick, the least-loaded grader wins, preferring
 * graders on fewer teams so overlapping graders stay free for their other
 * team. Applications that can't get 2 distinct graders for a team are
 * reported in `short` rather than doubled up.
 */
export function assignTeams(plans: TeamPlan[], perTeam = 2): { assignments: TeamAssignment[]; short: { applicationId: number; team: string; got: number }[] } {
  const load = new Map<number, number>();
  const teamCount = new Map<number, number>();
  for (const p of plans) for (const g of new Set(p.graderIds)) teamCount.set(g, (teamCount.get(g) ?? 0) + 1);
  const tieBreak = new Map<number, number>([...teamCount.keys()].map((g) => [g, Math.random()]));

  const teamsByApp = new Map<number, TeamPlan[]>();
  for (const p of plans) for (const a of p.applicationIds) teamsByApp.set(a, [...(teamsByApp.get(a) ?? []), p]);

  const assignments: TeamAssignment[] = [];
  const short: { applicationId: number; team: string; got: number }[] = [];
  for (const appId of shuffle([...teamsByApp.keys()])) {
    const onApp = new Set<number>();
    // Teams with the fewest graders pick first: they have the least room
    const teams = [...teamsByApp.get(appId)!].sort((a, b) => a.graderIds.length - b.graderIds.length);
    teams.forEach((p, i) => {
      // Graders this applicant's later teams could also use are picked last,
      // so those teams aren't left short
      const later = new Set(teams.slice(i + 1).flatMap((t) => t.graderIds));
      const picks = [...new Set(p.graderIds)]
        .filter((g) => !onApp.has(g))
        .sort((a, b) =>
          Number(later.has(a)) - Number(later.has(b)) ||
          (load.get(a) ?? 0) - (load.get(b) ?? 0) ||
          (teamCount.get(a) ?? 0) - (teamCount.get(b) ?? 0) ||
          tieBreak.get(a)! - tieBreak.get(b)!)
        .slice(0, perTeam);
      for (const g of picks) {
        onApp.add(g);
        load.set(g, (load.get(g) ?? 0) + 1);
        assignments.push({ applicationId: appId, graderId: g, team: p.team });
      }
      if (picks.length < perTeam) short.push({ applicationId: appId, team: p.team, got: picks.length });
    });
  }
  return { assignments, short };
}
