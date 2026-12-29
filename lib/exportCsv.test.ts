import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSafeCsv } from './exportCsv.ts';

const cell = (v: string) => toSafeCsv([{ a: v }]).split('\r\n')[1];

test('formula-looking cells are neutralized, including multi-line ones', () => {
  for (const v of ['=1+1', '=1+1\nfoo', '+cmd\r\nx', '@SUM(1)', '-2+3', '\t=x', '\r=x', '\n=x', '=HYPERLINK("http://evil.test","x")']) {
    assert.match(cell(v), /^"'/, JSON.stringify(v));
  }
});

test('ordinary text and numbers are left alone', () => {
  assert.equal(cell('Marketing at Berkeley'), 'Marketing at Berkeley');
  assert.equal(toSafeCsv([{ n: 4.25 }]).split('\r\n')[1], '4.25');
});
