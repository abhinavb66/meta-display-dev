import test from 'node:test';
import assert from 'node:assert/strict';
import { startLive } from '../live.mjs';

const creds = { url: 'http://ha.local:8123', token: 'secret-token' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const makeDoc = (hidden = false) => {
  const doc = { hidden, handlers: [] };
  doc.addEventListener = (t, h) => doc.handlers.push(h);
  doc.removeEventListener = (t, h) => { doc.handlers = doc.handlers.filter((x) => x !== h); };
  doc.set = (v) => { doc.hidden = v; doc.handlers.forEach((h) => h()); };
  return doc;
};
const setup = (opts = {}, doc = makeDoc()) => {
  const sockets = [];
  class FakeWS {
    constructor(url) { this.url = url; this.sent = []; this.closed = false; sockets.push(this); }
    send(d) { this.sent.push(JSON.parse(d)); }
    close() { this.closed = true; }
    push(m) { this.onmessage({ data: JSON.stringify(m) }); }
    drop() { this.onclose(); }
  }
  const calls = { states: [], errors: 0, auth: 0 };
  const stop = startLive(creds, {
    onStates: (m) => calls.states.push(m), onError: () => calls.errors++, onAuthError: () => calls.auth++,
  }, { WebSocketImpl: FakeWS, doc, reconnectMs: 5, throttleMs: 30, ...opts });
  return { sockets, calls, stop, doc };
};
const ready = (s, states = [{ entity_id: 'sensor.a', state: '1' }]) => {
  s.push({ type: 'auth_required' }); s.push({ type: 'auth_ok' });
  s.push({ type: 'result', id: 1, success: true, result: states });
};
const change = (id, state) => ({ type: 'event', event: { data: { entity_id: id, new_state: state && { entity_id: id, state } } } });

test('handshake order and url', () => {
  const { sockets } = setup();
  const s = sockets[0];
  assert.equal(s.url, 'ws://ha.local:8123/api/websocket');
  s.push({ type: 'auth_required' });
  assert.deepEqual(s.sent, [{ type: 'auth', access_token: 'secret-token' }]);
  s.push({ type: 'auth_ok' });
  assert.deepEqual(s.sent.slice(1), [{ id: 1, type: 'get_states' }, { id: 2, type: 'subscribe_events', event_type: 'state_changed' }]);
});

test('auth_invalid calls onAuthError once and never reconnects', async () => {
  const { sockets, calls } = setup();
  sockets[0].push({ type: 'auth_invalid' });
  sockets[0].drop();
  await sleep(30);
  assert.equal(calls.auth, 1);
  assert.equal(sockets.length, 1);
  assert.equal(calls.errors, 0);
});

test('get_states builds the map', () => {
  const { sockets, calls } = setup();
  ready(sockets[0], [{ entity_id: 'a', state: '1' }, { entity_id: 'b', state: '2' }]);
  assert.equal(calls.states.length, 1);
  assert.equal(calls.states[0].get('b').state, '2');
});

test('events update the map; burst gives one call plus a trailing call', async () => {
  const { sockets, calls } = setup();
  const s = sockets[0];
  ready(s);
  for (let i = 2; i < 7; i++) s.push(change('sensor.a', String(i)));
  assert.equal(calls.states.length, 1); // throttled
  await sleep(60);
  assert.equal(calls.states.length, 2);
  assert.equal(calls.states[1].get('sensor.a').state, '6');
  await sleep(60);
  assert.equal(calls.states.length, 2);
});

test('removed entity is deleted', async () => {
  const { sockets, calls } = setup({ throttleMs: 1 });
  ready(sockets[0]);
  await sleep(5);
  sockets[0].push(change('sensor.a', null));
  assert.equal(calls.states.at(-1).has('sensor.a'), false);
});

test('close triggers onError and reconnect', async () => {
  const { sockets, calls } = setup();
  sockets[0].drop();
  sockets[0].onerror(); // stale duplicate must not double-report
  assert.equal(calls.errors, 1);
  await sleep(30);
  assert.equal(sockets.length, 2);
});

test('nothing fires after stop', async () => {
  const { sockets, calls, stop, doc } = setup();
  const s = sockets[0];
  ready(s);
  s.push(change('sensor.a', '9'));
  stop();
  assert.ok(s.closed);
  assert.equal(doc.handlers.length, 0);
  s.push(change('sensor.a', '10')); s.drop();
  await sleep(60);
  assert.equal(calls.states.length, 1);
  assert.equal(calls.errors, 0);
  assert.equal(sockets.length, 1);
});

test('hidden closes the socket, visible reconnects', async () => {
  const { sockets, calls, doc } = setup();
  doc.set(true);
  assert.ok(sockets[0].closed);
  sockets[0].drop();
  await sleep(30);
  assert.equal(sockets.length, 1);
  assert.equal(calls.errors, 0);
  doc.set(false);
  assert.equal(sockets.length, 2);
});

test('token is never logged', () => {
  const seen = [];
  const orig = {};
  for (const k of ['log', 'warn', 'error', 'info', 'debug']) { orig[k] = console[k]; console[k] = (...a) => seen.push(a.join(' ')); }
  try {
    const { sockets } = setup();
    ready(sockets[0]); sockets[0].drop();
  } finally { Object.assign(console, orig); }
  assert.ok(!seen.join('\n').includes('secret-token'));
});

test('constructor throw routes to onError and schedules reconnect', async () => {
  let n = 0;
  const calls = { errors: 0 };
  const sockets = [];
  class W { constructor(u) { if (n++ === 0) throw new Error('SecurityError'); this.sent = []; sockets.push(this); } send() {} close() {} }
  const stop = startLive(creds, { onStates() {}, onError: () => calls.errors++, onAuthError() {} },
    { WebSocketImpl: W, doc: makeDoc(), reconnectMs: 5 });
  assert.equal(calls.errors, 1);
  await sleep(30);
  assert.equal(sockets.length, 1);
  stop();
});

test('old socket is ignored after reconnect; new socket handshakes again', async () => {
  const { sockets, calls } = setup();
  const old = sockets[0];
  ready(old);
  old.drop();
  await sleep(30);
  assert.equal(sockets.length, 2);
  const [states, errors] = [calls.states.length, calls.errors];
  old.push({ type: 'auth_required' }); old.push(change('sensor.a', '5')); old.drop();
  await sleep(30);
  assert.equal(calls.states.length, states);
  assert.equal(calls.errors, errors);
  assert.equal(sockets.length, 2);
  assert.deepEqual(old.sent.length, 3); // nothing sent after the swap
  ready(sockets[1]);
  assert.deepEqual(sockets[1].sent.map((m) => m.type), ['auth', 'get_states', 'subscribe_events']);
  assert.equal(calls.states.length, states + 1);
});

test('drop while hidden does not schedule a reconnect', async () => {
  const { sockets, doc } = setup();
  doc.hidden = true; // no visibilitychange event, socket still current
  sockets[0].drop();
  doc.hidden = false;
  await sleep(30);
  assert.equal(sockets.length, 1);
});

test('failed get_states is an error and reconnects', async () => {
  const { sockets, calls } = setup();
  sockets[0].push({ type: 'result', id: 1, success: false });
  assert.equal(calls.errors, 1);
  assert.equal(calls.states.length, 0);
  await sleep(30);
  assert.equal(sockets.length, 2);
});

test('failed subscribe_events is an error and reconnects', async () => {
  const { sockets, calls } = setup();
  ready(sockets[0]);
  sockets[0].push({ type: 'result', id: 2, success: false });
  assert.equal(calls.errors, 1);
  await sleep(30);
  assert.equal(sockets.length, 2);
  assert.equal(calls.errors, 1); // the close that follows the drop doesn't report again
});
