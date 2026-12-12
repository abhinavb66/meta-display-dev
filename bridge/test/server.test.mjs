import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.mjs';

const token = 'tok123';
let server, base, busy = false;
const session = {
  state: (since) => ({ since, events: [] }),
  prompt: () => { if (busy) throw new Error('busy'); },
  decide: () => false,
  stop: () => {},
};

before(async () => {
  const publicDir = mkdtempSync(join(tmpdir(), 'pub-'));
  writeFileSync(join(publicDir, 'index.html'), '<h1>stub</h1>');
  server = createServer({ token, session, publicDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) =>
  fetch(`${base}/${token}/${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('rejects bad tokens', async () => {
  for (const p of ['/', '/wrong/', `/${token}x/`, `/${token}/../x`, '/wrong']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
    assert.equal(await r.text(), '');
  }
});

test('redirects token without slash', async () => {
  const r = await fetch(`${base}/${token}`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), `/${token}/`);
});

test('serves page and state', async () => {
  const page = await fetch(`${base}/${token}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const st = await fetch(`${base}/${token}/state?since=0`);
  assert.deepEqual(await st.json(), { since: 0, events: [] });
  for (const r of [page, st]) {
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
});

test('prompt validation', async () => {
  assert.equal((await post('prompt', { text: '  ' })).status, 400);
  assert.equal((await post('prompt', { text: 'a'.repeat(4001) })).status, 400);
  assert.equal((await post('prompt', 'not json')).status, 400);
  assert.equal((await post('prompt', { text: 'a'.repeat(70000) })).status, 413);
  assert.equal((await post('prompt', { text: 'hi' })).status, 202);
});

test('prompt while busy -> 409', async () => {
  busy = true;
  assert.equal((await post('prompt', { text: 'hi' })).status, 409);
  busy = false;
});

test('decide unknown id -> 404, stop -> 200', async () => {
  assert.equal((await post('decide', { id: 'nope', allow: true })).status, 404);
  assert.equal((await post('stop', '')).status, 200);
});

test('empty token server still 404s on //state', async () => {
  const s = createServer({ token: '', session, publicDir: tmpdir() });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/.//state`);
    assert.equal(r.status, 404);
  } finally { s.close(); }
});

test('start script rejects a missing --cwd folder without starting', async () => {
  const { spawnSync } = await import('node:child_process');
  const here = join(import.meta.dirname, '..', 'server.mjs');
  const r = spawnSync(process.execPath, [here, '--cwd', join(tmpdir(), 'no-such-folder-xyz')], { encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--cwd is not a folder/);
});

test('start script resolves a relative --cwd against INIT_CWD', async () => {
  const { spawn } = await import('node:child_process');
  const here = join(import.meta.dirname, '..', 'server.mjs');
  const base = mkdtempSync(join(tmpdir(), 'init-'));
  mkdirSync(join(base, 'proj'));
  const child = spawn(process.execPath, [here, '--cwd', 'proj', '--port', '0'], { env: { ...process.env, INIT_CWD: base } });
  let out = '';
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('no start line: ' + out)), 10000);
      child.stdout.on('data', (d) => { out += d; if (out.includes('\n')) { clearTimeout(t); res(); } });
      child.on('exit', () => rej(new Error('exited early: ' + out)));
    });
    assert.equal(out.split('\n')[0], `Claude starts in: ${join(base, 'proj')}`);
  } finally { child.kill(); }
});

test('start script prints usage when --cwd has no value', async () => {
  const { spawnSync } = await import('node:child_process');
  const here = join(import.meta.dirname, '..', 'server.mjs');
  const r = spawnSync(process.execPath, [here, '--cwd'], { encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Usage: node server\.mjs --cwd/);
});
