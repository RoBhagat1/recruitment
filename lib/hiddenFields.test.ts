import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHiddenFields, withoutHidden } from './hiddenFields.ts';

const headers = ['Name', 'Phone', 'Why UMA'];

test('accepts real, unscored columns and drops unknown ones and repeats', () => {
  assert.deepEqual(parseHiddenFields(['Phone', 'Phone', 'Nope'], headers, ['Why UMA']), { ok: true, hidden: ['Phone'] });
  assert.deepEqual(parseHiddenFields(undefined, headers, ['Why UMA']), { ok: true, hidden: [] });
});

test('refuses to hide a scored column or a malformed list', () => {
  assert.equal(parseHiddenFields(['Why UMA'], headers, ['Why UMA']).ok, false);
  assert.equal(parseHiddenFields('Phone', headers, []).ok, false);
  assert.equal(parseHiddenFields([1], headers, []).ok, false);
});

test('withoutHidden strips only the hidden columns', () => {
  assert.deepEqual(withoutHidden({ Name: 'Ana', Phone: '1', 'Why UMA': 'w' }, ['Phone']), { Name: 'Ana', 'Why UMA': 'w' });
});
