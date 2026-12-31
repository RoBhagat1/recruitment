import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDraft, saveDraft, clearDraft, draftKey } from './draft.ts';

const mem = () => { const m = new Map<string, string>(); return {
  getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
  removeItem: (k: string) => { m.delete(k); }, get size() { return m.size; }, raw: m }; };

test('saves and restores scores and the note for one assignment', () => {
  const s = mem();
  saveDraft(s, 7, { scores: { Q1: 4 }, comment: 'good' }, 1000);
  assert.deepEqual(loadDraft(s, 7, ['Q1', 'Q2'], 2000), { scores: { Q1: 4 }, comment: 'good' });
  assert.equal(loadDraft(s, 8, ['Q1'], 2000), null);
});

test('an empty draft is not stored', () => {
  const s = mem();
  saveDraft(s, 7, { scores: {}, comment: '  ' }, 1000);
  assert.equal(s.size, 0);
});

test('only valid scores for this application\'s questions come back', () => {
  const s = mem();
  s.setItem(draftKey(7), JSON.stringify({ scores: { Q1: 9, Q2: 3, Gone: 4, Q3: 2.5, Q4: '5' }, comment: 42, savedAt: 1000 }));
  assert.deepEqual(loadDraft(s, 7, ['Q1', 'Q2', 'Q3', 'Q4'], 2000), { scores: { Q2: 3 }, comment: '' });
});

test('garbage or very old drafts are ignored and removed', () => {
  const s = mem();
  s.setItem(draftKey(7), '{not json');
  assert.equal(loadDraft(s, 7, ['Q1'], 2000), null);
  assert.equal(s.size, 0);
  saveDraft(s, 8, { scores: { Q1: 2 }, comment: '' }, 0);
  assert.equal(loadDraft(s, 8, ['Q1'], 31 * 24 * 3600 * 1000), null);
  assert.equal(s.size, 0);
});

test('clearDraft removes it; storage errors never throw', () => {
  const s = mem();
  saveDraft(s, 7, { scores: { Q1: 4 }, comment: '' }, 1000);
  clearDraft(s, 7);
  assert.equal(s.size, 0);
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('x'); } };
  assert.doesNotThrow(() => saveDraft(broken, 7, { scores: { Q1: 4 }, comment: '' }, 1));
  assert.equal(loadDraft(broken, 7, ['Q1'], 1), null);
  assert.doesNotThrow(() => clearDraft(broken, 7));
  assert.doesNotThrow(() => saveDraft(null, 7, { scores: { Q1: 4 }, comment: '' }, 1));
});
