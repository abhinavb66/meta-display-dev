export class AuthError extends Error {}

const headers = (token) => ({ Authorization: `Bearer ${token}` });

export async function fetchStates({ url, token }, fetchFn = fetch) {
  const res = await fetchFn(`${url}/api/states`, { headers: headers(token), signal: AbortSignal.timeout?.(10000) });
  if (res.status === 401) throw new AuthError('Unauthorized');
  if (!res.ok) throw new Error(`HA returned ${res.status}`);
  return new Map((await res.json()).map((s) => [s.entity_id, s]));
}

export async function callService({ url, token }, domain, service, data = {}, fetchFn = fetch) {
  const res = await fetchFn(`${url}/api/services/${domain}/${service}`, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout?.(10000),
  });
  if (res.status === 401) throw new AuthError('Unauthorized');
  if (!res.ok) throw new Error(`HA returned ${res.status}`);
}

export async function askAssist({ url, token }, text, fetchFn = fetch) {
  text = text.trim();
  if (!text) throw new Error('empty');
  const res = await fetchFn(`${url}/api/conversation/process`, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout?.(10000),
  });
  if (res.status === 401) throw new AuthError('Unauthorized');
  if (!res.ok) throw new Error(`HA returned ${res.status}`);
  return (await res.json()).response?.speech?.plain?.speech || '(no reply)';
}

export function startPolling(creds, { onStates, onError, onAuthError },
  { intervalMs = 5000, fetchFn = fetch, doc = document } = {}) {
  let timer = null;
  let stopped = false;

  const schedule = () => {
    if (!stopped && !doc.hidden) timer = setTimeout(poll, intervalMs);
  };
  async function poll() {
    timer = null;
    if (stopped || doc.hidden) return;
    try {
      const states = await fetchStates(creds, fetchFn);
      if (stopped) return;
      onStates(states, new Date());
    } catch (err) {
      if (stopped) return;
      if (err instanceof AuthError) {
        stop();
        onAuthError();
        return;
      }
      onError(err);
    }
    // a visibility flip during the fetch may already have started a new chain
    if (timer === null) schedule();
  }
  const onVisibility = () => {
    if (doc.hidden || stopped) return;
    clearTimeout(timer);
    poll();
  };
  function stop() {
    stopped = true;
    clearTimeout(timer);
    doc.removeEventListener('visibilitychange', onVisibility);
  }

  doc.addEventListener('visibilitychange', onVisibility);
  poll();
  return stop;
}

// minimal_response: array of arrays, one per entity; only the first item has entity_id, later ones just state + last_changed.
export async function fetchHistory({ url, token }, entityIds, start, fetchFn = fetch) {
  const res = await fetchFn(`${url}/api/history/period/${start.toISOString()}?filter_entity_id=${entityIds.join(',')}&minimal_response&no_attributes`,
    { headers: headers(token), signal: AbortSignal.timeout?.(10000) });
  if (res.status === 401) throw new AuthError('Unauthorized');
  if (!res.ok) throw new Error(`HA returned ${res.status}`);
  return new Map((await res.json()).filter((a) => a.length).map((a) => [a[0].entity_id, a
    .map((s) => ({ t: new Date(s.last_changed), v: s.state === '' ? NaN : Number(s.state) }))
    .filter((p) => Number.isFinite(p.v))]));
}
