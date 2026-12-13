import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.mjs';

const token = 'tok123';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
let server, base, resolveWaiting;
const waiting = new Promise((r) => { resolveWaiting = r; });
const globe = {
  frame(after, { signal }) {
    if (after < 5) return Promise.resolve({ n: 7, jpeg });
    if (after === 98) return Promise.resolve(null);
    resolveWaiting({ signal });
    return new Promise((r) => signal.addEventListener('abort', () => r(null)));
  },
};
const run = async (body) => (body.cmd === 'in' ? { ok: true, text: 'Zoomed in' } : null);

before(async () => {
  const publicDir = mkdtempSync(join(tmpdir(), 'pub-'));
  writeFileSync(join(publicDir, 'index.html'), '<h1>stub</h1>');
  server = createServer({ token, globe, run, publicDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const post = (path, body) =>
  fetch(`${base}/${token}/${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('rejects bad tokens', async () => {
  for (const p of ['/', '/wrong/', `/${token}x/`, `/${token}/../x`, '/wrong', `/wrong/frame?after=0`, `/${token}/nope`]) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
    assert.equal(await r.text(), '');
  }
  assert.equal((await fetch(`${base}/wrong/do`, { method: 'POST', body: '{"cmd":"in"}' })).status, 404);
});

test('a URL that cannot be parsed is 404', async () => {
  // A raw request, because fetch normalises the path.
  const [res] = await once(http.get({ port: server.address().port, host: '127.0.0.1', path: '//' }), 'response');
  res.resume();
  assert.equal(res.statusCode, 404);
});

test('redirects token without slash', async () => {
  const r = await fetch(`${base}/${token}`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), `/${token}/`);
});

test('serves the page', async () => {
  const page = await fetch(`${base}/${token}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.equal(await page.text(), '<h1>stub</h1>');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(page.headers.get('cache-control'), 'no-store');
});

test('frame returns the jpeg and its number', async () => {
  const r = await fetch(`${base}/${token}/frame?after=0`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal(r.headers.get('x-frame'), '7');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), jpeg);
});

test('frame with nothing new is 204', async () => {
  const r = await fetch(`${base}/${token}/frame?after=98`);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('do returns the command result', async () => {
  const r = await post('do', { cmd: 'in' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, text: 'Zoomed in' });
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
});

test('do rejects unknown commands, bad JSON and big bodies', async () => {
  assert.equal((await post('do', { cmd: 'nope' })).status, 400);
  assert.equal((await post('do', 'not json')).status, 400);
  assert.equal((await post('do', 'null')).status, 400);
  assert.equal((await post('do', JSON.stringify({ cmd: 'in', pad: 'x'.repeat(5000) }))).status, 413);
  assert.equal((await fetch(`${base}/${token}/do`)).status, 404);
});

test('a disconnected frame request is cancelled', async () => {
  const ac = new AbortController();
  const p = fetch(`${base}/${token}/frame?after=99`, { signal: ac.signal }).catch(() => {});
  const { signal } = await waiting;
  const aborted = once(signal, 'abort');
  ac.abort(); await p; await aborted;
});

test('a command is answered while frames are waiting', async () => {
  const ac = new AbortController();
  for (let i = 0; i < 4; i++) fetch(`${base}/${token}/frame?after=99`, { signal: ac.signal }).catch(() => {});
  assert.equal((await post('do', { cmd: 'in' })).status, 200);
  ac.abort();
});
