import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeScores, type ScoreRow } from './normalize.ts';

const rows = (graderId: number, scores: Record<number, number>): ScoreRow[] =>
  Object.entries(scores).map(([app, score]) => ({ applicationId: Number(app), graderId, score }));

test('a harsh and an easy grader who agree on the order give the same adjusted scores', () => {
  // Grader 1 is 2 points harsher than grader 2 on every application
  const data = [...rows(1, { 1: 1, 2: 2, 3: 3 }), ...rows(2, { 1: 3, 2: 4, 3: 5 })];
  const { finalScores } = normalizeScores(data, [1, 2, 3], {}, { minApps: 1 });
  const r = (x: number | null | undefined) => Math.round((x ?? NaN) * 100) / 100;
  // Each app's two adjusted scores are equal, so finals are spaced evenly and ordered
  assert.ok(r(finalScores.get(1)) < r(finalScores.get(2)));
  assert.ok(r(finalScores.get(2)) < r(finalScores.get(3)));
  assert.equal(r(finalScores.get(2)), 3); // the middle app sits at the overall average
});

test('a narrow grader and a wide grader count equally (standard deviation, not only mean)', () => {
  // Same opinions; grader 1 uses 2-4, grader 2 uses 1-5
  const data = [...rows(1, { 1: 2, 2: 3, 3: 4 }), ...rows(2, { 1: 1, 2: 3, 3: 5 })];
  const { adjusted } = normalizeScores(data, [1, 2, 3], {}, { minApps: 1 });
  const g1 = adjusted.filter((a) => a.graderId === 1).map((a) => a.adjusted);
  const g2 = adjusted.filter((a) => a.graderId === 2).map((a) => a.adjusted);
  g1.forEach((v, i) => assert.ok(Math.abs(v - g2[i]) < 1e-9, `app ${i + 1}: ${v} vs ${g2[i]}`));
});

test('the factors report each grader mean and spread', () => {
  const data = [...rows(1, { 1: 2, 2: 3, 3: 4 }), ...rows(2, { 1: 1, 2: 3, 3: 5 })];
  const { factors } = normalizeScores(data, [1, 2, 3], { 1: 'Ana', 2: 'Ben' }, { minApps: 1 });
  const ana = factors.find((f) => f.graderId === 1)!;
  assert.equal(ana.graderName, 'Ana');
  assert.equal(ana.rawMean, 3);
  assert.equal(ana.rawSd, 0.82);
  assert.equal(factors.find((f) => f.graderId === 2)!.rawSd, 1.63);
});

test('a grader who gave every application the same score does not produce NaN', () => {
  const data = [...rows(1, { 1: 3, 2: 3, 3: 3 }), ...rows(2, { 1: 1, 2: 3, 3: 5 })];
  const { finalScores } = normalizeScores(data, [1, 2, 3], {}, { minApps: 1 });
  for (const id of [1, 2, 3]) assert.ok(Number.isFinite(finalScores.get(id)!), `app ${id}`);
});

test('an application scored by only one grader is not cut in half', () => {
  const data = [
    ...rows(1, { 1: 2, 2: 3, 3: 4 }),
    ...rows(2, { 1: 2, 2: 3 }), // grader 2 never scored app 3
  ];
  const { finalScores } = normalizeScores(data, [1, 2, 3], {}, { minApps: 1 });
  assert.ok(finalScores.get(3)! > finalScores.get(2)!, 'app 3 still ranks above app 2');
});

test('an application with no scores gets null', () => {
  const { finalScores } = normalizeScores(rows(1, { 1: 2, 2: 4 }), [1, 2, 3]);
  assert.equal(finalScores.get(3), null);
});

test('adjusted scores are not cut off at 1 or 5', () => {
  // Grader 1 is very harsh: their single 5 is far above their own usual score
  const data = [...rows(1, { 1: 1, 2: 1, 3: 1, 4: 5 }), ...rows(2, { 1: 3, 2: 3, 3: 4, 4: 4 })];
  const { adjusted } = normalizeScores(data, [1, 2, 3, 4], {}, { minApps: 1 });
  const top = adjusted.find((a) => a.graderId === 1 && a.applicationId === 4)!;
  assert.ok(top.adjusted > 5, `expected > 5, got ${top.adjusted}`);
});

test('final scores are rounded to 2 decimals so visibly equal scores tie', () => {
  const data = [...rows(1, { 1: 2, 2: 4, 3: 3 }), ...rows(2, { 1: 4, 2: 2, 3: 3 })];
  const { finalScores } = normalizeScores(data, [1, 2, 3], {}, { minApps: 1 });
  for (const v of finalScores.values()) assert.equal(v, Math.round(v! * 100) / 100);
  assert.equal(finalScores.get(1), finalScores.get(2));
});

test('a grader with fewer than minApps applications keeps their raw scores', () => {
  // Grader 9 was added late and graded one excellent application: 5, 5, 4 across three questions
  const base = [...rows(1, { 1: 2, 2: 3, 3: 4, 4: 3, 5: 2, 6: 4 }), ...rows(2, { 1: 3, 2: 2, 3: 4, 4: 2, 5: 3, 6: 3 })];
  const late = [{ applicationId: 7, graderId: 9, score: 5 }, { applicationId: 7, graderId: 9, score: 5 }, { applicationId: 7, graderId: 9, score: 4 }];
  const { adjusted, factors, finalScores } = normalizeScores([...base, ...late], [1, 2, 3, 4, 5, 6, 7], {}, { minApps: 5 });
  assert.deepEqual(adjusted.filter((a) => a.graderId === 9).map((a) => a.adjusted), [5, 5, 4]);
  assert.equal(finalScores.get(7), 4.67);
  const f9 = factors.find((f) => f.graderId === 9)!;
  assert.equal(f9.calibrated, false);
  assert.equal(f9.adjustment, 0);
  assert.equal(factors.find((f) => f.graderId === 1)!.calibrated, true);
});

test('minApps counts applications, not individual question scores', () => {
  // 4 applications x 3 questions = 12 scores, still under 5 applications
  const data = [1, 2, 3, 4].flatMap((app) => [1, 2, 3].map(() => ({ applicationId: app, graderId: 3, score: 4 })))
    .concat(rows(1, { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 }));
  const { factors } = normalizeScores(data, [1, 2, 3, 4, 5], {}, { minApps: 5 });
  assert.equal(factors.find((f) => f.graderId === 3)!.calibrated, false);
  assert.equal(factors.find((f) => f.graderId === 1)!.calibrated, true);
});

test('if no grader reaches minApps, everyone is calibrated as before (small rounds)', () => {
  const data = [...rows(1, { 1: 1, 2: 2, 3: 3 }), ...rows(2, { 1: 3, 2: 4, 3: 5 })];
  const withMin = normalizeScores(data, [1, 2, 3], {}, { minApps: 5 });
  const old = normalizeScores(data, [1, 2, 3], {}, { minApps: 1 });
  assert.deepEqual([...withMin.finalScores], [...old.finalScores]);
  assert.ok(withMin.factors.every((f) => f.calibrated));
});
