import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNewGrader } from './addGrader.ts';

const existing = ['g1@test.edu', 'g2@test.edu'];

test('accepts a name and email, lowercased and trimmed', () => {
  assert.deepEqual(parseNewGrader({ name: ' Pat Example ', email: ' Pat@Test.edu ' }, existing, []),
    { ok: true, grader: { name: 'Pat Example', email: 'pat@test.edu', teams: [] } });
});

test('needs a name and a real-looking email', () => {
  assert.equal(parseNewGrader({ name: '', email: 'pat@test.edu' }, existing, []).ok, false);
  assert.equal(parseNewGrader({ name: 'Pat', email: 'not an email' }, existing, []).ok, false);
  assert.equal(parseNewGrader(null, existing, []).ok, false);
  assert.equal(parseNewGrader({ name: 'x'.repeat(101), email: 'pat@test.edu' }, existing, []).ok, false);
});

test('refuses someone already grading this round', () => {
  const r = parseNewGrader({ name: 'Again', email: 'G1@test.edu' }, existing, []);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /already/);
});

test('with teams: needs at least one known team', () => {
  const teams = ['Strategy', 'Events'];
  assert.equal(parseNewGrader({ name: 'Pat', email: 'pat@test.edu' }, existing, teams).ok, false);
  assert.equal(parseNewGrader({ name: 'Pat', email: 'pat@test.edu', teams: ['Design'] }, existing, teams).ok, false);
  assert.deepEqual(parseNewGrader({ name: 'Pat', email: 'pat@test.edu', teams: ['Events', 'Events', 'Strategy'] }, existing, teams),
    { ok: true, grader: { name: 'Pat', email: 'pat@test.edu', teams: ['Events', 'Strategy'] } });
});

test('without teams: any teams sent are ignored', () => {
  assert.deepEqual(parseNewGrader({ name: 'Pat', email: 'pat@test.edu', teams: ['Strategy'] }, existing, []),
    { ok: true, grader: { name: 'Pat', email: 'pat@test.edu', teams: [] } });
});

test('odd input is refused, not a crash', () => {
  assert.equal(parseNewGrader({ name: 'Pat', email: 'pat@test.edu', teams: [{ toString: 1 }] }, existing, ['Strategy']).ok, false);
  assert.equal(parseNewGrader({ name: 'Pat', email: `${'a'.repeat(250)}@test.edu` }, existing, []).ok, false);
});
