import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCrossSiteWrite } from './origin.ts';

const h = (origin: string | null, host = 'recruitment-blush.vercel.app', secFetchSite: string | null = null) =>
  ({ origin, host, secFetchSite });

test('reads are never blocked', () => {
  assert.equal(isCrossSiteWrite('GET', h('https://evil.test')), false);
});
test('same-site writes are allowed', () => {
  assert.equal(isCrossSiteWrite('POST', h('https://recruitment-blush.vercel.app')), false);
  assert.equal(isCrossSiteWrite('PATCH', h('http://localhost:3000', 'localhost:3000')), false);
  assert.equal(isCrossSiteWrite('POST', h(null)), false);
});
test('cross-site writes are blocked', () => {
  assert.equal(isCrossSiteWrite('POST', h('https://evil.test')), true);
  assert.equal(isCrossSiteWrite('DELETE', h('https://recruitment-blush.vercel.app.evil.test')), true);
  assert.equal(isCrossSiteWrite('POST', h('null')), true);
  assert.equal(isCrossSiteWrite('POST', h(null, undefined, 'cross-site')), true);
});
test('APP_URL host is also allowed', () => {
  assert.equal(isCrossSiteWrite('POST', h('https://uma.example.com'), ['uma.example.com']), false);
});
