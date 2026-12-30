import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignTeams } from './assignments.ts';

const count = (as: { graderId: number }[]) => as.reduce((m, a) => m.set(a.graderId, (m.get(a.graderId) ?? 0) + 1), new Map<number, number>());

test('no teams: every application gets 2 distinct graders, evenly spread', () => {
  const { assignments, short } = assignTeams([{ team: '', graderIds: [1, 2, 3], applicationIds: [10, 11, 12, 13, 14, 15] }]);
  assert.equal(short.length, 0);
  assert.equal(assignments.length, 12);
  for (const app of [10, 11, 12, 13, 14, 15]) {
    const gs = assignments.filter((a) => a.applicationId === app).map((a) => a.graderId);
    assert.equal(new Set(gs).size, 2);
  }
  assert.deepEqual([...count(assignments).values()].sort(), [4, 4, 4]);
});

test('overlapping graders: an applicant in both teams still gets 2 per team, never the same grader twice', () => {
  // Strategy {1,2,4}, Events {2,3,4}; app 10 applied to both
  const { assignments, short } = assignTeams([
    { team: 'Strategy', graderIds: [1, 2, 4], applicationIds: [10, 11] },
    { team: 'Events', graderIds: [2, 3, 4], applicationIds: [10, 12] },
  ]);
  assert.equal(short.length, 0);
  const a10 = assignments.filter((a) => a.applicationId === 10);
  assert.equal(a10.length, 4);
  assert.equal(new Set(a10.map((a) => a.graderId)).size, 4);
  assert.equal(a10.filter((a) => a.team === 'Strategy').length, 2);
  for (const a of assignments) assert.ok((a.team === 'Strategy' ? [1, 2, 4] : [2, 3, 4]).includes(a.graderId), 'graders only grade for their own teams');
});

test('not enough distinct graders: reports the short application instead of doubling up', () => {
  // both teams are the same two graders; app 10 applied to both
  const { assignments, short } = assignTeams([
    { team: 'S', graderIds: [1, 2], applicationIds: [10] },
    { team: 'E', graderIds: [1, 2], applicationIds: [10] },
  ]);
  assert.equal(new Set(assignments.map((a) => a.graderId)).size, assignments.length);
  assert.deepEqual(short, [{ applicationId: 10, team: 'E', got: 0 }]);
});
