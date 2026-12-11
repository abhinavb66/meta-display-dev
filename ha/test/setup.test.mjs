import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSetup, clearSetup } from '../setup.mjs';

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

test('saves fragment and strips it', () => {
  const storage = fakeStorage();
  const calls = [];
  const result = readSetup(
    { hash: '#url=https%3A%2F%2Fha.example.ts.net&token=abc' },
    storage,
    (url) => calls.push(url),
  );
  assert.deepEqual(result, { url: 'https://ha.example.ts.net', token: 'abc' });
  assert.equal(storage.getItem('ha.url'), 'https://ha.example.ts.net');
  assert.equal(storage.getItem('ha.token'), 'abc');
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].includes('#'), `replaceState url still has a fragment: ${calls[0]}`);
});

test('falls back to storage', () => {
  const storage = fakeStorage({ 'ha.url': 'https://ha.example.ts.net', 'ha.token': 'stored' });
  const calls = [];
  const result = readSetup({ hash: '' }, storage, (url) => calls.push(url));
  assert.deepEqual(result, { url: 'https://ha.example.ts.net', token: 'stored' });
  assert.equal(calls.length, 0);
});

test('rejects non-https url', () => {
  const storage = fakeStorage();
  const result = readSetup(
    { hash: '#url=http%3A%2F%2Fhomeassistant.local%3A8123&token=x' },
    storage,
    () => {},
  );
  assert.equal(result, null);
  assert.equal(storage.getItem('ha.url'), null);
  assert.equal(storage.getItem('ha.token'), null);
});

test('trailing slash trimmed', () => {
  const storage = fakeStorage();
  const result = readSetup(
    { hash: '#url=https%3A%2F%2Fha.example.ts.net%2F&token=abc' },
    storage,
    () => {},
  );
  assert.deepEqual(result, { url: 'https://ha.example.ts.net', token: 'abc' });
  assert.equal(storage.getItem('ha.url'), 'https://ha.example.ts.net');
});

test('null when nothing', () => {
  const calls = [];
  const result = readSetup({ hash: '' }, fakeStorage(), (url) => calls.push(url));
  assert.equal(result, null);
  assert.equal(calls.length, 0);
});

test('clearSetup removes both keys', () => {
  const storage = fakeStorage({ 'ha.url': 'https://ha.example.ts.net', 'ha.token': 'abc' });
  clearSetup(storage);
  assert.equal(storage.getItem('ha.url'), null);
  assert.equal(storage.getItem('ha.token'), null);
});

test('blocked storage does not throw', () => {
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  const calls = [];
  const result = readSetup(
    { hash: '#url=https%3A%2F%2Fha.example.ts.net&token=abc' },
    blocked,
    (url) => calls.push(url),
  );
  assert.deepEqual(result, { url: 'https://ha.example.ts.net', token: 'abc' });
  assert.equal(readSetup({ hash: '' }, blocked, () => {}), null);
  assert.doesNotThrow(() => clearSetup(blocked));
});

test('allows http for localhost', () => {
  const storage = fakeStorage();
  const result = readSetup(
    { hash: '#url=http%3A%2F%2F127.0.0.1%3A8124&token=dev' },
    storage,
    () => {},
  );
  assert.deepEqual(result, { url: 'http://127.0.0.1:8124', token: 'dev' });
  assert.equal(
    readSetup({ hash: '#url=http%3A%2F%2Flocalhost%3A8124&token=dev' }, fakeStorage(), () => {}).url,
    'http://localhost:8124',
  );
});
