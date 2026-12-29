import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeScores, type ScoreRow } from './normalize.ts';

const rows = (graderId: number, scores: Record<number, number>): ScoreRow[] =>
  Object.entries(scores).map(([app, score]) => ({ applicationId: Number(app), graderId, score }));

test('a harsh and an easy grader who agree on the order give the same adjusted scores', () => {
  // Grader 1 is 2 points harsher than grader 2 on every application
  const data = [...rows(1, { 1: 1, 2: 2, 3: 3 }), ...rows(2, { 1: 3, 2: 4, 3: 5 })];
  const { finalScores } = normalizeScores(data, [1, 2, 3]);
  const r = (x: number | null | undefined) => Math.round((x ?? NaN) * 100) / 100;
  // Each app's two adjusted scores are equal, so finals are spaced evenly and ordered
  assert.ok(r(finalScores.get(1)) < r(finalScores.get(2)));
  assert.ok(r(finalScores.get(2)) < r(finalScores.get(3)));
  assert.equal(r(finalScores.get(2)), 3); // the middle app sits at the overall average
});

test('a narrow grader and a wide grader count equally (standard deviation, not only mean)', () => {
  // Same opinions; grader 1 uses 2-4, grader 2 uses 1-5
  const data = [...rows(1, { 1: 2, 2: 3, 3: 4 }), ...rows(2, { 1: 1, 2: 3, 3: 5 })];
  const { adjusted } = normalizeScores(data, [1, 2, 3]);
  const g1 = adjusted.filter((a) => a.graderId === 1).map((a) => a.adjusted);
  const g2 = adjusted.filter((a) => a.graderId === 2).map((a) => a.adjusted);
  g1.forEach((v, i) => assert.ok(Math.abs(v - g2[i]) < 1e-9, `app ${i + 1}: ${v} vs ${g2[i]}`));
});

test('the factors report each grader mean and spread', () => {
  const data = [...rows(1, { 1: 2, 2: 3, 3: 4 }), ...rows(2, { 1: 1, 2: 3, 3: 5 })];
  const { factors } = normalizeScores(data, [1, 2, 3], { 1: 'Ana', 2: 'Ben' });
  const ana = factors.find((f) => f.graderId === 1)!;
  assert.equal(ana.graderName, 'Ana');
  assert.equal(ana.rawMean, 3);
  assert.equal(ana.rawSd, 0.82);
  assert.equal(factors.find((f) => f.graderId === 2)!.rawSd, 1.63);
});

test('a grader who gave every application the same score does not produce NaN', () => {
  const data = [...rows(1, { 1: 3, 2: 3, 3: 3 }), ...rows(2, { 1: 1, 2: 3, 3: 5 })];
  const { finalScores } = normalizeScores(data, [1, 2, 3]);
  for (const id of [1, 2, 3]) assert.ok(Number.isFinite(finalScores.get(id)!), `app ${id}`);
});

test('an application scored by only one grader is not cut in half', () => {
  const data = [
    ...rows(1, { 1: 2, 2: 3, 3: 4 }),
    ...rows(2, { 1: 2, 2: 3 }), // grader 2 never scored app 3
  ];
  const { finalScores } = normalizeScores(data, [1, 2, 3]);
  assert.ok(finalScores.get(3)! > finalScores.get(2)!, 'app 3 still ranks above app 2');
});

test('an application with no scores gets null', () => {
  const { finalScores } = normalizeScores(rows(1, { 1: 2, 2: 4 }), [1, 2, 3]);
  assert.equal(finalScores.get(3), null);
});

test('adjusted scores are not cut off at 1 or 5', () => {
  // Grader 1 is very harsh: their single 5 is far above their own usual score
  const data = [...rows(1, { 1: 1, 2: 1, 3: 1, 4: 5 }), ...rows(2, { 1: 3, 2: 3, 3: 4, 4: 4 })];
  const { adjusted } = normalizeScores(data, [1, 2, 3, 4]);
  const top = adjusted.find((a) => a.graderId === 1 && a.applicationId === 4)!;
  assert.ok(top.adjusted > 5, `expected > 5, got ${top.adjusted}`);
});

test('final scores are rounded to 2 decimals so visibly equal scores tie', () => {
  const data = [...rows(1, { 1: 2, 2: 4, 3: 3 }), ...rows(2, { 1: 4, 2: 2, 3: 3 })];
  const { finalScores } = normalizeScores(data, [1, 2, 3]);
  for (const v of finalScores.values()) assert.equal(v, Math.round(v! * 100) / 100);
  assert.equal(finalScores.get(1), finalScores.get(2));
});
