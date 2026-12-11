import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadOrCreateToken, tokenMatches } from '../token.mjs';

test('creates a 43-char base64url token once', () => {
  const p = join(mkdtempSync(join(tmpdir(), 'tok-')), '.token');
  const a = loadOrCreateToken(p);
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(loadOrCreateToken(p), a);
});

test('tokenMatches', () => {
  assert.equal(tokenMatches('abc', 'abc'), true);
  assert.equal(tokenMatches('abc', 'abd'), false);
  assert.equal(tokenMatches('abc', 'abcd'), false);
  assert.equal(tokenMatches('abc', ''), false);
  assert.equal(tokenMatches('abc', undefined), false);
  assert.equal(tokenMatches('a'.repeat(3), 'é'.repeat(3)), false);
});

test('empty or whitespace token file is replaced', () => {
  for (const c of ['', '  \n']) {
    const p = join(mkdtempSync(join(tmpdir(), 'tok-')), '.token');
    writeFileSync(p, c);
    const t = loadOrCreateToken(p);
    assert.match(t, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(loadOrCreateToken(p), t);
  }
});

test('tokenMatches rejects empty expected', () => {
  assert.equal(tokenMatches('', ''), false);
});
