import { query } from '@anthropic-ai/claude-agent-sdk';

const MAX_EVENTS = 200;
const MAX_TEXT = 200;
const cap = (s) => String(s).slice(0, MAX_TEXT);

function summarize(tool, input) {
  if (tool === 'Bash') return cap(input.command);
  if (['Edit', 'Write', 'Read'].includes(tool)) return cap(input.file_path);
  return cap(JSON.stringify(input));
}

export function createSession({ cwd, queryFn = query, approvalTimeoutMs = 300_000 }) {
  let events = [];
  let nextId = 1;
  let sessionId;
  let turn = null; // current turn: { abort, pending }

  const add = (kind, text) => {
    events.push({ id: nextId++, kind, text });
    if (events.length > MAX_EVENTS) events.shift();
  };

  const clearPending = (t, result) => {
    const p = t.pending;
    if (!p) return;
    t.pending = null;
    clearTimeout(p.timer);
    p.resolve(result);
  };
  const deny = (message) => ({ behavior: 'deny', message });

  function canUseTool(t) {
    return (tool, input, { signal, toolUseID }) =>
      new Promise((resolve) => {
        clearPending(t, deny('Superseded'));
        const timer = setTimeout(() => clearPending(t, deny('No answer within timeout')), approvalTimeoutMs);
        t.pending = { id: toolUseID, tool, summary: summarize(tool, input), input, resolve, timer };
        signal?.addEventListener('abort', () => t.pending?.id === toolUseID && clearPending(t, deny('Aborted')), { once: true });
      });
  }

  async function run(t, text) {
    try {
      const options = { cwd, permissionMode: 'default', canUseTool: canUseTool(t), abortController: t.abort };
      if (sessionId) options.resume = sessionId;
      for await (const m of queryFn({ prompt: text, options })) {
        if (turn !== t) break; // stopped
        if (m.type === 'system' && m.subtype === 'init') sessionId = m.session_id;
        else if (m.type === 'assistant') {
          for (const b of m.message.content) {
            if (b.type === 'text') add('text', b.text);
            else if (b.type === 'tool_use') add('tool', cap(`${b.name}: ${summarize(b.name, b.input)}`));
          }
        } else if (m.type === 'result') {
          if (m.session_id) sessionId = m.session_id;
          if (m.subtype === 'success') add('result', m.result);
          else add('error', m.errors?.length ? m.errors.join('\n') : m.subtype);
        }
      }
    } catch (e) {
      if (turn === t) add('error', e.message);
    } finally {
      clearPending(t, deny('Turn ended'));
      if (turn === t) turn = null;
    }
  }

  return {
    state: (since) => ({
      busy: turn !== null,
      events: events.filter((e) => e.id > since),
      pending: turn?.pending ? { id: turn.pending.id, tool: turn.pending.tool, summary: turn.pending.summary } : null,
    }),
    prompt(text) {
      if (turn) throw new Error('busy');
      add('you', text);
      const t = (turn = { abort: new AbortController(), pending: null });
      run(t, text);
    },
    decide(id, allow) {
      const p = turn?.pending;
      if (!p || p.id !== id) return false;
      clearPending(turn, allow ? { behavior: 'allow', updatedInput: p.input } : deny('Denied from glasses'));
      return true;
    },
    stop() {
      if (!turn) return;
      const t = turn;
      turn = null;
      t.abort.abort();
      clearPending(t, deny('Stopped'));
      add('error', 'Stopped');
    },
  };
}
