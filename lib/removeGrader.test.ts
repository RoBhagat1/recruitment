import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRedistribution, behindStatus } from './removeGrader.ts';

const g = (id: number, teams: string[], load: number, manualOnly = false) => ({ id, teams, load, manualOnly });

test('spreads pending apps across the team, least loaded first', () => {
  const plan = planRedistribution(
    [{ assignmentId: 1, applicationId: 10, team: 'S' }, { assignmentId: 2, applicationId: 11, team: 'S' }, { assignmentId: 3, applicationId: 12, team: 'S' }],
    [g(2, ['S'], 5), g(3, ['S'], 4), g(4, ['E'], 0)],
    {},
  );
  assert.ok(plan.ok);
  assert.deepEqual(plan.moves.map((m) => m.toGraderId), [3, 2, 3]);
});

test('never someone already on that application or with a conflict', () => {
  const plan = planRedistribution(
    [{ assignmentId: 1, applicationId: 10, team: 'S' }],
    [g(2, ['S'], 0), g(3, ['S'], 9)],
    { 10: [2] },
  );
  assert.ok(plan.ok);
  assert.deepEqual(plan.moves, [{ assignmentId: 1, toGraderId: 3 }]);
});

test('setup graders first; an added-later grader only when no one else can', () => {
  const two = planRedistribution(
    [{ assignmentId: 1, applicationId: 10, team: 'S' }, { assignmentId: 2, applicationId: 11, team: 'S' }],
    [g(2, ['S'], 50), g(9, ['S'], 0, true)],
    { 11: [2] },
  );
  assert.ok(two.ok);
  assert.deepEqual(two.moves, [{ assignmentId: 1, toGraderId: 2 }, { assignmentId: 2, toGraderId: 9 }]);
});

test('refuses the whole removal if any app would be left with no one', () => {
  const plan = planRedistribution(
    [{ assignmentId: 1, applicationId: 10, team: 'S' }, { assignmentId: 2, applicationId: 11, team: 'E' }],
    [g(2, ['S'], 0)],
    {},
  );
  assert.equal(plan.ok, false);
  assert.deepEqual((plan as { stuck: number[] }).stuck, [2]);
});

test('no teams: anyone can take it', () => {
  const plan = planRedistribution([{ assignmentId: 1, applicationId: 10, team: '' }], [g(2, [], 0)], {});
  assert.ok(plan.ok);
  assert.deepEqual(plan.moves, [{ assignmentId: 1, toGraderId: 2 }]);
});

test('behindStatus: below the group average with work left is behind; sorted most behind first', () => {
  const r = behindStatus([
    { id: 1, completed: 10, total: 10 },
    { id: 2, completed: 2, total: 10 },
    { id: 3, completed: 6, total: 10 },
    { id: 4, completed: 0, total: 0 },
  ]);
  assert.deepEqual(r.map((x) => [x.id, x.behind]), [[2, true], [3, false], [1, false], [4, false]]);
  assert.equal(r.find((x) => x.id === 2)!.pct, 20);
});

test('behindStatus: graders at the same % are never "behind" each other (no float drift)', () => {
  const same = (n: number, c: number, t: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, completed: c, total: t }));
  assert.ok(behindStatus(same(3, 11, 12)).every((g) => !g.behind));
  assert.ok(behindStatus(same(6, 5, 6)).every((g) => !g.behind));
});
