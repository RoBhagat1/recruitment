// Grader calibration by standard deviation (z-scores).
//
// Each grader's scores are put on a common scale: how far a score is from
// that grader's own average, measured in that grader's own spread. The result
// is mapped back onto the group's scale (group mean + z * group SD) so final
// scores still read like 1-5 averages. Harsh vs easy graders (mean) and
// narrow vs wide graders (spread) then count equally.

export interface ScoreRow {
  applicationId: number;
  graderId: number;
  score: number;
}

export interface NormalizationFactor {
  graderId: number;
  graderName: string;
  rawMean: number;
  rawSd: number;
  /** groupMean - graderMean: how far this grader's average sits from the group's */
  adjustment: number;
}

export interface NormalizationResult {
  factors: NormalizationFactor[];
  adjusted: Array<ScoreRow & { adjusted: number }>;
  /** Final score per application on the 1-5 scale, rounded to 2 decimals; null if never scored */
  finalScores: Map<number, number | null>;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[], m: number) => Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
const round2 = (x: number) => Math.round(x * 100) / 100;

export function normalizeScores(
  rows: ScoreRow[],
  applicationIds: number[],
  graderNames: Record<number, string> = {}
): NormalizationResult {
  const finalScores = new Map<number, number | null>(applicationIds.map((id) => [id, null]));
  if (rows.length === 0) return { factors: [], adjusted: [], finalScores };

  const all = rows.map((r) => r.score);
  const groupMean = mean(all);
  // If every score in the round is identical there is no spread to match; use 1
  const groupSd = sd(all, groupMean) || 1;

  const byGrader = new Map<number, number[]>();
  for (const r of rows) {
    if (!byGrader.has(r.graderId)) byGrader.set(r.graderId, []);
    byGrader.get(r.graderId)!.push(r.score);
  }

  const stats = new Map<number, { mean: number; sd: number; rawSd: number }>();
  for (const [gid, scores] of byGrader) {
    const m = mean(scores);
    const s = sd(scores, m);
    // A grader with one score or no spread (all the same) gets only the mean
    // shift: we can't measure their spread, so assume it matches the group's.
    stats.set(gid, { mean: m, rawSd: s, sd: scores.length >= 2 && s > 0 ? s : groupSd });
  }

  const adjusted = rows.map((r) => {
    const g = stats.get(r.graderId)!;
    return { ...r, adjusted: groupMean + ((r.score - g.mean) / g.sd) * groupSd };
  });

  const perApp = new Map<number, number[]>();
  for (const a of adjusted) {
    if (!perApp.has(a.applicationId)) perApp.set(a.applicationId, []);
    perApp.get(a.applicationId)!.push(a.adjusted);
  }
  // Average only the scores that exist, so a half-graded application is not penalized
  for (const [appId, vals] of perApp) {
    if (finalScores.has(appId)) finalScores.set(appId, round2(mean(vals)));
  }

  const factors: NormalizationFactor[] = [...stats].map(([gid, g]) => ({
    graderId: gid,
    graderName: graderNames[gid] ?? `Grader ${gid}`,
    rawMean: round2(g.mean),
    rawSd: round2(g.rawSd),
    adjustment: round2(groupMean - g.mean),
  }));

  return { factors, adjusted, finalScores };
}
