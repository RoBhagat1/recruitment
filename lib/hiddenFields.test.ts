import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHiddenFields, withoutHidden } from './hiddenFields.ts';

const headers = ['Name', 'Phone', 'Why UMA'];

test('accepts real, unscored columns and drops repeats', () => {
  assert.deepEqual(parseHiddenFields(['Phone', 'Phone'], headers, ['Why UMA']), { ok: true, hidden: ['Phone'] });
  assert.deepEqual(parseHiddenFields(undefined, headers, ['Why UMA']), { ok: true, hidden: [] });
});

test('refuses an unknown column instead of silently showing it', () => {
  assert.equal(parseHiddenFields(['Phone '], headers, []).ok, false);
});

test('refuses to hide a scored column or a malformed list', () => {
  assert.equal(parseHiddenFields(['Why UMA'], headers, ['Why UMA']).ok, false);
  assert.equal(parseHiddenFields('Phone', headers, []).ok, false);
  assert.equal(parseHiddenFields([1], headers, []).ok, false);
});

test('graders get only known, visible columns (no overflow cells)', () => {
  const fields = { Name: 'Ana', Phone: '1', 'Why UMA': 'w', __parsed_extra: ['555-0100'] } as unknown as Record<string, string>;
  assert.deepEqual(withoutHidden(fields, headers, ['Phone']), { Name: 'Ana', 'Why UMA': 'w' });
});
