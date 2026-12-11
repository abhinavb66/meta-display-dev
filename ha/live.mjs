// Live updates over the HA WebSocket API. Same callbacks as startPolling; the token is never logged.
export function startLive(creds, { onStates, onError, onAuthError },
  { WebSocketImpl = globalThis.WebSocket, doc = document, reconnectMs = 5000, throttleMs = 1000 } = {}) {
  let ws = null, stopped = false, map = null, reconnect = null, trailing = null, lastEmit = 0;

  const emit = () => { trailing = null; lastEmit = Date.now(); onStates(new Map(map), new Date()); };
  const throttled = () => {
    if (trailing) return;
    const wait = lastEmit + throttleMs - Date.now();
    if (wait <= 0) emit(); else trailing = setTimeout(emit, wait);
  };
  const closeSocket = () => { const s = ws; ws = null; clearTimeout(trailing); trailing = null; try { s?.close(); } catch {} };
  const drop = (s, err) => { // connection lost (not auth): report and retry
    if (stopped || s !== ws) return;
    fail(err);
    try { s.close(); } catch {}
  };
  const fail = (err) => {
    ws = null;
    clearTimeout(trailing); trailing = null;
    onError(err);
    if (!doc.hidden) reconnect = setTimeout(connect, reconnectMs);
  };
  function connect() {
    reconnect = null;
    if (stopped || doc.hidden || ws) return;
    map = null;
    let s;
    try { s = ws = new WebSocketImpl(creds.url.replace(/^http/, 'ws') + '/api/websocket'); } catch (err) { return fail(err); }
    const send = (m) => s.send(JSON.stringify(m));
    s.onmessage = (e) => {
      if (stopped || s !== ws) return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'auth_required') send({ type: 'auth', access_token: creds.token });
      else if (m.type === 'auth_invalid') { stop(); onAuthError(); }
      else if (m.type === 'auth_ok') { send({ id: 1, type: 'get_states' }); send({ id: 2, type: 'subscribe_events', event_type: 'state_changed' }); }
      else if (m.type === 'result' && m.id === 1) {
        if (!m.success || !Array.isArray(m.result)) return drop(s, new Error('get_states failed'));
        map = new Map(m.result.map((x) => [x.entity_id, x])); emit();
      }
      else if (m.type === 'result' && m.id === 2 && !m.success) return drop(s, new Error('subscribe_events failed'));
      else if (m.type === 'event' && map && m.event?.data) {
        const { entity_id, new_state } = m.event.data;
        if (new_state) map.set(entity_id, new_state); else map.delete(entity_id);
        throttled();
      }
    };
    s.onclose = () => drop(s, new Error('WebSocket closed'));
    s.onerror = () => drop(s, new Error('WebSocket error'));
  }
  const onVisibility = () => {
    if (stopped) return;
    if (doc.hidden) { clearTimeout(reconnect); reconnect = null; closeSocket(); } else connect();
  };
  function stop() {
    stopped = true;
    clearTimeout(reconnect);
    closeSocket();
    doc.removeEventListener('visibilitychange', onVisibility);
  }

  doc.addEventListener('visibilitychange', onVisibility);
  connect();
  return stop;
}
