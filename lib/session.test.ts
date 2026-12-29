import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession, safeNext, parseAdminEmails, SESSION_MAX_AGE } from './session.ts';
import { buildGoogleAuthUrl, checkIdTokenClaims, decodeJwtPayload } from './google.ts';

const SECRET = 'test-secret-that-is-long-enough-123456';
const now = 1_800_000_000;

test('a signed session verifies and returns the lowercased email', () => {
  const c = signSession({ email: 'Grader@Berkeley.edu', name: 'G' }, SECRET, now);
  const s = verifySession(c, SECRET, now + 10);
  assert.equal(s?.email, 'grader@berkeley.edu');
  assert.equal(s?.name, 'G');
});

test('a tampered session is rejected', () => {
  const c = signSession({ email: 'a@x.com', name: 'A' }, SECRET, now);
  const [body, sig] = c.split('.');
  const forged = Buffer.from(JSON.stringify({ email: 'admin@x.com', name: 'A', exp: now + 999 })).toString('base64url');
  assert.equal(verifySession(`${forged}.${sig}`, SECRET, now), null);
  assert.equal(verifySession(`${body}.${sig.slice(0, -2)}xx`, SECRET, now), null);
  assert.equal(verifySession(c, 'a-different-secret-xxxxxxxxxxxxxxxxx', now), null);
});

test('an expired or malformed session is rejected', () => {
  const c = signSession({ email: 'a@x.com', name: 'A' }, SECRET, now);
  assert.equal(verifySession(c, SECRET, now + SESSION_MAX_AGE + 1), null);
  for (const bad of ['', 'abc', 'a.b.c', '.', undefined]) assert.equal(verifySession(bad, SECRET, now), null);
});

test('signing refuses a missing or short secret', () => {
  assert.throws(() => signSession({ email: 'a@x.com', name: 'A' }, '', now));
  assert.throws(() => signSession({ email: 'a@x.com', name: 'A' }, 'short', now));
  assert.equal(verifySession('x.y', '', now), null);
});

test('safeNext only allows same-site paths', () => {
  assert.equal(safeNext('/admin/dashboard'), '/admin/dashboard');
  assert.equal(safeNext('/grade/12?x=1'), '/grade/12?x=1');
  assert.equal(safeNext('/admin/dashboard#top'), '/admin/dashboard#top');
  for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', '', null, 'admin',
                     '/\t/evil.com', '/\n/evil.com', '/\r/evil.com', '/\u0000x'])
    assert.equal(safeNext(bad as string | null), null, String(bad));
});

test('admin emails are parsed case-insensitively from a comma list', () => {
  const s = parseAdminEmails(' Rohan@Berkeley.edu, ari@berkeley.edu ,, ');
  assert.deepEqual([...s].sort(), ['ari@berkeley.edu', 'rohan@berkeley.edu']);
  assert.equal(parseAdminEmails(undefined).size, 0);
  const want = ['ari@berkeley.edu', 'rohan@berkeley.edu'];
  for (const raw of [
    '"rohan@berkeley.edu, ari@berkeley.edu"',
    "'rohan@berkeley.edu','ari@berkeley.edu'",
    'rohan@berkeley.edu; ari@berkeley.edu',
    'rohan@berkeley.edu\nari@berkeley.edu',
    'rohan@berkeley.edu ari@berkeley.edu',
    'Rohan <rohan@berkeley.edu>, Ari <ari@berkeley.edu>',
    '["rohan@berkeley.edu","ari@berkeley.edu"]',
    'ADMIN_EMAILS=rohan@berkeley.edu,ari@berkeley.edu',
    'rohan@berkeley.edu,\u00a0ari@berkeley.edu\u200b',
  ]) assert.deepEqual([...parseAdminEmails(raw)].sort(), want, JSON.stringify(raw));
});

test('the Google URL carries the client id, redirect, state and openid email scope', () => {
  const u = new URL(buildGoogleAuthUrl('cid.apps.googleusercontent.com', 'https://app.test/api/auth/google/callback', 'st8'));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('client_id'), 'cid.apps.googleusercontent.com');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://app.test/api/auth/google/callback');
  assert.equal(u.searchParams.get('state'), 'st8');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('scope'), 'openid email profile');
  assert.equal(u.searchParams.get('prompt'), 'select_account');
});

const goodClaims = {
  iss: 'https://accounts.google.com', aud: 'cid', exp: now + 300,
  email: 'Ari@Berkeley.edu', email_verified: true, name: 'Ari F',
};

test('valid Google claims give the lowercased email and name', () => {
  assert.deepEqual(checkIdTokenClaims(goodClaims, 'cid', now), { email: 'ari@berkeley.edu', name: 'Ari F' });
  assert.deepEqual(checkIdTokenClaims({ ...goodClaims, iss: 'accounts.google.com' }, 'cid', now)?.email, 'ari@berkeley.edu');
});

test('bad Google claims are rejected', () => {
  const cases: Record<string, unknown>[] = [
    { ...goodClaims, aud: 'someone-else' },
    { ...goodClaims, iss: 'https://evil.com' },
    { ...goodClaims, exp: now - 1 },
    { ...goodClaims, email_verified: false },
    { ...goodClaims, email: undefined },
  ];
  for (const c of cases) assert.equal(checkIdTokenClaims(c, 'cid', now), null, JSON.stringify(c));
});

test('decodeJwtPayload reads the middle part and rejects junk', () => {
  const p = Buffer.from(JSON.stringify({ a: 1 })).toString('base64url');
  assert.deepEqual(decodeJwtPayload(`h.${p}.s`), { a: 1 });
  assert.equal(decodeJwtPayload('nope'), null);
  assert.equal(decodeJwtPayload('h.!!!.s'), null);
});
