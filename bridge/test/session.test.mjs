import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../session.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const fake = (script, calls = []) => (args) => {
  calls.push(args);
  return script(args);
};
const msgs = (...m) => async function* () { yield* m; };
const result = { type: 'result', subtype: 'success', result: 'done', session_id: 's1' };
// a turn that blocks until released
const gated = () => {
  let release;
  const gate = new Promise((r) => (release = r));
  return { release, script: async function* () { await gate; } };
};

test('records init session_id and resumes it next turn', async () => {
  const calls = [];
  const s = createSession({ cwd: 'c', queryFn: fake(msgs({ type: 'system', subtype: 'init', session_id: 's1' }), calls) });
  s.prompt('a'); await tick();
  s.prompt('b'); await tick();
  assert.equal(calls[0].options.resume, undefined);
  assert.equal(calls[1].options.resume, 's1');
});

test('turns assistant text and results into events', async () => {
  const s = createSession({ cwd: 'c', queryFn: fake(msgs({ type: 'assistant', message: { content: [{ type: 'text', text: 'hi' }, { type: 'thinking' }] } }, result)) });
  s.prompt('q'); await tick();
  const st = s.state(0);
  assert.deepEqual(st.events.map((e) => [e.kind, e.text]), [['you', 'q'], ['text', 'hi'], ['result', 'done']]);
  assert.equal(st.busy, false);
});

test('tool_use blocks become tool events', async () => {
  const s = createSession({ cwd: 'c', queryFn: fake(msgs({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } })) });
  s.prompt('q'); await tick();
  assert.deepEqual(s.state(0).events[1], { id: 2, kind: 'tool', text: 'Bash: ls' });
});

test('error result becomes error event', async () => {
  const s = createSession({ cwd: 'c', queryFn: fake(msgs({ type: 'result', subtype: 'error_during_execution', errors: ['boom'] })) });
  s.prompt('q'); await tick();
  assert.deepEqual(s.state(0).events[1], { id: 2, kind: 'error', text: 'boom' });
});

test('thrown error becomes error event and resets busy', async () => {
  const s = createSession({ cwd: 'c', queryFn: () => (async function* () { throw new Error('kaput'); })() });
  s.prompt('q'); await tick();
  assert.equal(s.state(0).events[1].text, 'kaput');
  assert.equal(s.state(0).busy, false);
});

test('rejects prompt while busy', () => {
  const g = gated();
  const s = createSession({ cwd: 'c', queryFn: fake(g.script) });
  s.prompt('a');
  assert.throws(() => s.prompt('b'), /busy/);
  g.release();
});

function approvalSession(opts = {}) {
  const out = {};
  const g = gated();
  const s = createSession({
    cwd: 'c', ...opts,
    queryFn: ({ options }) => (async function* () {
      out.p = options.canUseTool('Bash', { command: 'ls' }, { signal: options.abortController.signal, toolUseID: 't1', requestId: 'r1' });
      yield* [];
      await g.script().next();
    })(),
  });
  return { s, out, g };
}

test('approval allow/deny', async () => {
  for (const allow of [true, false]) {
    const { s, out, g } = approvalSession();
    s.prompt('q'); await tick();
    assert.deepEqual(s.state(0).pending, { id: 't1', tool: 'Bash', summary: 'ls' });
    assert.equal(s.decide('nope', true), false);
    assert.equal(s.decide('t1', allow), true);
    assert.deepEqual(await out.p, allow ? { behavior: 'allow', updatedInput: { command: 'ls' } } : { behavior: 'deny', message: 'Denied from glasses' });
    assert.equal(s.state(0).pending, null);
    g.release();
  }
});

test('pending approval times out to deny', async () => {
  const { s, out, g } = approvalSession({ approvalTimeoutMs: 20 });
  s.prompt('q'); await tick();
  assert.deepEqual(await out.p, { behavior: 'deny', message: 'No answer within timeout' });
  assert.equal(s.state(0).pending, null);
  g.release();
});

test('stop aborts and clears pending; idle stop is a no-op', async () => {
  let signal, p;
  const s = createSession({ cwd: 'c', queryFn: ({ options }) => {
    signal = options.abortController.signal;
    return (async function* () { p = options.canUseTool('Bash', { command: 'ls' }, { signal, toolUseID: 't1' }); await new Promise(() => {}); })();
  } });
  s.stop();
  assert.equal(s.state(0).events.length, 0);
  s.prompt('q'); await tick();
  s.stop();
  assert.equal(signal.aborted, true);
  assert.equal((await p).behavior, 'deny');
  const st = s.state(0);
  assert.equal(st.busy, false);
  assert.equal(st.pending, null);
  assert.deepEqual(st.events.at(-1), { id: 2, kind: 'error', text: 'Stopped' });
});

test('summarizes and caps tool input', async () => {
  const long = 'x'.repeat(300);
  const block = (name, input) => ({ type: 'tool_use', name, input });
  const s = createSession({ cwd: 'c', queryFn: fake(msgs({ type: 'assistant', message: { content: [block('Bash', { command: long }), block('Edit', { file_path: 'f.txt' }), block('Grep', { a: 1 })] } })) });
  s.prompt('q'); await tick();
  const t = s.state(0).events.slice(1).map((e) => e.text);
  assert.equal(t[0].length, 200);
  assert.equal(t[1], 'Edit: f.txt');
  assert.equal(t[2], 'Grep: {"a":1}');
});

test('caps event buffer', async () => {
  const s = createSession({ cwd: 'c', queryFn: fake(msgs(...Array.from({ length: 249 }, () => ({ type: 'assistant', message: { content: [{ type: 'text', text: 't' }] } })))) });
  s.prompt('q'); await tick();
  const ev = s.state(0).events;
  assert.equal(ev.length, 200);
  assert.equal(ev.at(-1).id, 250);
});

test('ignores settings files', async () => {
  const calls = [];
  const s = createSession({ cwd: 'c', queryFn: fake(msgs(result), calls) });
  s.prompt('a'); await tick();
  assert.deepEqual(calls[0].options.settingSources, []);
});

test('pending summary has its own cap and truncation marker', async () => {
  for (const [n, want] of [[2000, 'x'.repeat(1500) + '… [truncated, 500 more chars]'], [300, 'x'.repeat(300)]]) {
    let p;
    const s = createSession({ cwd: 'c', queryFn: ({ options }) => (async function* () {
      p = options.canUseTool('Bash', { command: 'x'.repeat(n) }, { signal: options.abortController.signal, toolUseID: 't1' });
      await new Promise(() => {});
    })() });
    s.prompt('q'); await tick();
    assert.equal(s.state(0).pending.summary, want);
    s.stop(); await p;
  }
});
