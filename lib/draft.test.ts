import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDraft, saveDraft, clearDraft, draftKey, pruneDrafts, clearAllDrafts } from './draft.ts';

const mem = () => { const m = new Map<string, string>(); return {
  get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null,
  getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
  removeItem: (k: string) => { m.delete(k); }, get size() { return m.size; }, raw: m }; };

test('saves and restores scores and the note for one assignment', () => {
  const s = mem();
  saveDraft(s, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: 'good' }, 1000);
  assert.deepEqual(loadDraft(s, 'g1@test.edu', 7, ['Q1', 'Q2'], 2000), { scores: { Q1: 4 }, comment: 'good' });
  assert.equal(loadDraft(s, 'g1@test.edu', 8, ['Q1'], 2000), null);
});

test('an empty draft is not stored', () => {
  const s = mem();
  saveDraft(s, 'g1@test.edu', 7, { scores: {}, comment: '  ' }, 1000);
  assert.equal(s.size, 0);
});

test('only valid scores for this application\'s questions come back', () => {
  const s = mem();
  s.setItem(draftKey('g1@test.edu', 7), JSON.stringify({ scores: { Q1: 9, Q2: 3, Gone: 4, Q3: 2.5, Q4: '5' }, comment: 42, savedAt: 1000 }));
  assert.deepEqual(loadDraft(s, 'g1@test.edu', 7, ['Q1', 'Q2', 'Q3', 'Q4'], 2000), { scores: { Q2: 3 }, comment: '' });
});

test('garbage or very old drafts are ignored and removed', () => {
  const s = mem();
  s.setItem(draftKey('g1@test.edu', 7), '{not json');
  assert.equal(loadDraft(s, 'g1@test.edu', 7, ['Q1'], 2000), null);
  assert.equal(s.size, 0);
  saveDraft(s, 'g1@test.edu', 8, { scores: { Q1: 2 }, comment: '' }, 0);
  assert.equal(loadDraft(s, 'g1@test.edu', 8, ['Q1'], 31 * 24 * 3600 * 1000), null);
  assert.equal(s.size, 0);
});

test('clearDraft removes it; storage errors never throw', () => {
  const s = mem();
  saveDraft(s, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: '' }, 1000);
  clearDraft(s, 'g1@test.edu', 7);
  assert.equal(s.size, 0);
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('x'); } };
  assert.doesNotThrow(() => saveDraft(broken, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: '' }, 1));
  assert.equal(loadDraft(broken, 'g1@test.edu', 7, ['Q1'], 1), null);
  assert.doesNotThrow(() => clearDraft(broken, 'g1@test.edu', 7));
  assert.doesNotThrow(() => saveDraft(null, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: '' }, 1));
});

test('drafts belong to one grader: another account on the same browser never sees them', () => {
  const s = mem();
  saveDraft(s, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: 'mine' }, 1000);
  assert.equal(loadDraft(s, 'g2@test.edu', 7, ['Q1'], 2000), null);
  assert.equal(loadDraft(s, 'G1@test.edu', 7, ['Q1'], 2000)?.comment, 'mine');
});

test('saveDraft reports whether it saved', () => {
  const s = mem();
  assert.equal(saveDraft(s, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: '' }, 1), true);
  assert.equal(saveDraft(null, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: '' }, 1), false);
  assert.equal(saveDraft({ getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem: () => {}, length: 0, key: () => null }, 'g1@test.edu', 7, { scores: { Q1: 4 }, comment: '' }, 1), false);
});

test('pruneDrafts drops old and broken drafts only; clearAllDrafts drops every draft', () => {
  const s = mem();
  saveDraft(s, 'g1@test.edu', 1, { scores: { Q1: 4 }, comment: '' }, 0);
  saveDraft(s, 'g1@test.edu', 2, { scores: { Q1: 4 }, comment: '' }, 40 * 24 * 3600 * 1000);
  s.setItem(draftKey('g1@test.edu', 3), 'junk');
  s.setItem('someone-else', 'keep');
  pruneDrafts(s, 41 * 24 * 3600 * 1000);
  assert.deepEqual([...s.raw.keys()].sort(), [draftKey('g1@test.edu', 2), 'someone-else'].sort());
  clearAllDrafts(s);
  assert.deepEqual([...s.raw.keys()], ['someone-else']);
});
