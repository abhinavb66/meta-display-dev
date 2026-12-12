import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchStates, fetchHistory, callService, askAssist, startPolling, AuthError } from '../hass.mjs';

const creds = { url: 'http://ha.local:8123', token: 'abc' };
const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const fakeFetch = (...responses) => {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  };
  fn.calls = calls;
  return fn;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 5000) => { for (const t = Date.now(); !ok() && Date.now() - t < ms;) await sleep(1); };
const makeDoc = (hidden = false) => {
  const doc = { hidden, handlers: [], removed: 0 };
  doc.addEventListener = (t, h) => { if (t === 'visibilitychange') doc.handlers.push(h); };
  doc.removeEventListener = (t, h) => { doc.removed++; doc.handlers = doc.handlers.filter((x) => x !== h); };
  return doc;
};

test('fetchStates sends bearer and maps by id', async () => {
  const f = fakeFetch(resp(200, [{ entity_id: 'light.a', state: 'on' }, { entity_id: 'light.b', state: 'off' }]));
  const m = await fetchStates(creds, f);
  assert.equal(f.calls[0].url, 'http://ha.local:8123/api/states');
  assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer abc');
  assert.equal(m.get('light.b').state, 'off');
  assert.equal(m.size, 2);
  if (AbortSignal.timeout) assert.ok(f.calls[0].opts.signal instanceof AbortSignal);
});

test('401 throws AuthError', async () => {
  await assert.rejects(fetchStates(creds, fakeFetch(resp(401, {}))), AuthError);
});

test('non-401 failure throws plain Error', async () => {
  await assert.rejects(fetchStates(creds, fakeFetch(resp(500, {}))), (e) => e instanceof Error && !(e instanceof AuthError));
});

test('callService posts JSON', async () => {
  const f = fakeFetch(resp(200, []));
  await callService(creds, 'scene', 'turn_on', { entity_id: 'scene.evening_lights' }, f);
  const { url, opts } = f.calls[0];
  assert.equal(url, 'http://ha.local:8123/api/services/scene/turn_on');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.headers['Content-Type'], 'application/json');
  assert.equal(opts.headers.Authorization, 'Bearer abc');
  assert.deepEqual(JSON.parse(opts.body), { entity_id: 'scene.evening_lights' });
});

test('fetchStates failure keeps last states', async () => {
  const f = fakeFetch(resp(200, [{ entity_id: 'a', state: 'on' }]), resp(500, {}));
  let states = 0, errors = 0;
  const stop = startPolling(creds, { onStates: () => states++, onError: () => errors++, onAuthError() {} },
    { intervalMs: 1, fetchFn: f, doc: makeDoc() });
  await until(() => f.calls.length > 2);
  stop();
  assert.equal(states, 1);
  assert.ok(errors >= 1);
  assert.ok(f.calls.length > 2, 'polling continued after failure');
});

test('401 stops polling and calls onAuthError once', async () => {
  const f = fakeFetch(resp(401, {}));
  let auth = 0;
  const stop = startPolling(creds, { onStates() {}, onError() {}, onAuthError: () => auth++ },
    { intervalMs: 1, fetchFn: f, doc: makeDoc() });
  await sleep(30);
  stop();
  assert.equal(auth, 1);
  assert.equal(f.calls.length, 1);
});

test('pauses while hidden and resumes on visibilitychange', async () => {
  const f = fakeFetch(resp(200, []));
  const doc = makeDoc(true);
  let states = 0;
  const stop = startPolling(creds, { onStates: () => states++, onError() {}, onAuthError() {} },
    { intervalMs: 1000, fetchFn: f, doc });
  await sleep(20);
  assert.equal(f.calls.length, 0);
  doc.hidden = false;
  doc.handlers.forEach((h) => h());
  await sleep(20);
  assert.equal(f.calls.length, 1);
  assert.equal(states, 1);
  stop();
  assert.equal(doc.handlers.length, 0, 'listener removed');
});

test('stop() during an in-flight fetch suppresses callbacks', async () => {
  let release;
  const f = async () => { await new Promise((r) => { release = r; }); return resp(200, []); };
  let states = 0, errors = 0;
  const stop = startPolling(creds, { onStates: () => states++, onError: () => errors++, onAuthError() {} },
    { intervalMs: 1, fetchFn: f, doc: makeDoc() });
  await sleep(5);
  stop();
  release();
  await sleep(10);
  assert.equal(states, 0);
  assert.equal(errors, 0);
});

test('two concurrent polls both 401 call onAuthError once', async () => {
  const releases = [];
  const f = async () => { await new Promise((r) => releases.push(r)); return resp(401, {}); };
  const doc = makeDoc();
  let auth = 0;
  startPolling(creds, { onStates() {}, onError() {}, onAuthError: () => auth++ },
    { intervalMs: 1000, fetchFn: f, doc });
  doc.handlers.forEach((h) => h()); // visibility flip mid-fetch starts a second poll
  await sleep(5);
  assert.equal(releases.length, 2);
  releases.forEach((r) => r());
  await sleep(10);
  assert.equal(auth, 1);
});

test('callService throws AuthError on 401', async () => {
  await assert.rejects(callService(creds, 'scene', 'turn_on', {}, fakeFetch(resp(401, {}))), AuthError);
});

test('fetch timeout (abort) reaches onError and polling continues', async () => {
  const abort = Object.assign(new Error('The operation was aborted'), { name: 'TimeoutError' });
  const f = fakeFetch(abort);
  let errors = 0;
  const stop = startPolling(creds, { onStates() {}, onError: () => errors++, onAuthError() {} },
    { intervalMs: 1, fetchFn: f, doc: makeDoc() });
  await sleep(30);
  stop();
  assert.ok(errors >= 2);
  assert.ok(f.calls.length >= 2, 'polling continued after abort');
});

test('fetchHistory parses minimal_response, drops non-numeric', async () => {
  const f = fakeFetch(resp(200, [
    [{ entity_id: 'sensor.a', state: '50', last_changed: '2026-12-08T00:00:00+00:00' },
      { state: 'unavailable', last_changed: '2026-12-08T01:00:00+00:00' },
      { state: '48.5', last_changed: '2026-12-08T02:00:00+00:00' }],
    [{ entity_id: 'sensor.b', state: '70', last_changed: '2026-12-08T00:00:00+00:00' }],
  ]));
  const start = new Date('2026-12-07T00:00:00Z');
  const m = await fetchHistory(creds, ['sensor.a', 'sensor.b'], start, f);
  assert.equal(f.calls[0].url, `http://ha.local:8123/api/history/period/${start.toISOString()}?filter_entity_id=sensor.a,sensor.b&minimal_response&no_attributes`);
  assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer abc');
  assert.deepEqual(m.get('sensor.a').map((p) => p.v), [50, 48.5]);
  assert.equal(m.get('sensor.a')[1].t.toISOString(), '2026-12-08T02:00:00.000Z');
  assert.equal(m.get('sensor.b').length, 1);
});

test('fetchHistory throws AuthError on 401 and Error otherwise', async () => {
  await assert.rejects(fetchHistory(creds, ['x'], new Date(), fakeFetch(resp(401, null))), AuthError);
  await assert.rejects(fetchHistory(creds, ['x'], new Date(), fakeFetch(resp(500, null))), (e) => !(e instanceof AuthError));
});

test('askAssist posts trimmed text and returns the plain speech', async () => {
  const f = fakeFetch(resp(200, { response: { speech: { plain: { speech: 'Done' } } } }));
  assert.equal(await askAssist(creds, '  lights on  ', f), 'Done');
  const { url, opts } = f.calls[0];
  assert.equal(url, 'http://ha.local:8123/api/conversation/process');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.headers.Authorization, 'Bearer abc');
  assert.equal(opts.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(opts.body), { text: 'lights on' });
});

test('askAssist falls back when speech is missing', async () => {
  assert.equal(await askAssist(creds, 'hi', fakeFetch(resp(200, { response: {} }))), '(no reply)');
  assert.equal(await askAssist(creds, 'hi', fakeFetch(resp(200, { response: { speech: { plain: { speech: '' } } } }))), '(no reply)');
});

test('askAssist maps 401 to AuthError and other failures to Error', async () => {
  await assert.rejects(askAssist(creds, 'hi', fakeFetch(resp(401, {}))), AuthError);
  await assert.rejects(askAssist(creds, 'hi', fakeFetch(resp(500, {}))), (e) => !(e instanceof AuthError) && /500/.test(e.message));
});

test('askAssist rejects empty text without fetching', async () => {
  const f = fakeFetch(resp(200, {}));
  await assert.rejects(askAssist(creds, '   ', f), { message: 'empty' });
  assert.equal(f.calls.length, 0);
});
