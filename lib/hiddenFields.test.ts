import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHiddenFields, withoutHidden, forGraders } from './hiddenFields.ts';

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

test('chat records sent to graders carry no contact details', () => {
  const chats = [
    { id: 1, kind: 'coffee_chat' as const, member: 'M', chatDate: '1/1', applicantName: 'Ana', applicantEmail: 'a@x.edu',
      notes: [{ label: 'Thoughts', value: 'great' }, { label: 'Applicant phone number', value: '555' }, { label: 'Personal Email', value: 'a@gmail.com' }, { label: 'Year', value: 'Junior' }] },
    { id: 2, kind: 'info_session' as const, member: '', chatDate: 'Mon 1/12', applicantName: 'Ana', applicantEmail: 'a@x.edu',
      notes: [{ label: 'Pronouns', value: 'she/her' }] },
  ];
  const out = forGraders(chats, ['Year']);
  assert.deepEqual(out[0].notes, [{ label: 'Thoughts', value: 'great' }]);
  assert.equal(out[0].applicantName + out[0].applicantEmail, '');
  assert.deepEqual(out[1].notes, []);
  assert.equal(out[1].chatDate, 'Mon 1/12');
});

test('drops notes whose value is an email or phone, or whose label is contact-like in other words', () => {
  const [c] = forGraders([{ id: 1, kind: 'coffee_chat', member: 'M', chatDate: '', applicantName: '', applicantEmail: '',
    notes: [
      { label: 'Thoughts', value: 'Great energy, asked about 3 projects' },
      { label: 'Best way to reach', value: 'ana.two@gmail.com' },
      { label: 'Follow up', value: '(510) 555-0199' },
      { label: 'Mobile', value: 'ask her' },
      { label: 'Instagram', value: '@ana' },
      { label: 'year ', value: 'Junior' },
    ] }], ['Year']);
  assert.deepEqual(c.notes, [{ label: 'Thoughts', value: 'Great energy, asked about 3 projects' }]);
});
