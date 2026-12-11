const num = (states, id) => {
  const s = states.get(id)?.state;
  const n = s == null || s === '' ? NaN : Number(s);
  return Number.isFinite(n) ? n : null;
};

export const rooms = (states, cfg) => cfg.rooms.map((r) => {
  const t = num(states, r.temp), h = num(states, r.humidity);
  return { name: r.name, temp: t === null ? '—' : `${Math.round(t)}°`, humidity: h === null ? '—' : `${Math.round(h)}%` };
});

export const plants = (states, cfg) => cfg.plants.map((p) => {
  const pct = num(states, p.moisture);
  const label = pct === null ? '—' : pct < p.low ? 'Water now' : pct < p.low + 10 ? 'Water soon' : 'OK';
  return { name: p.name, pct, label };
});

const OFF = new Set(['off', 'standby', 'unavailable', 'unknown']);
export const tvs = (states, cfg) => cfg.tvs.map((t) => {
  const e = states.get(t.entity);
  const on = !!e && !OFF.has(e.state);
  return { name: t.name, on, title: on ? e.attributes?.media_title ?? null : null };
});

export const catTimer = (states, cfg, now = Date.now()) => {
  const e = states.get(cfg.timers[0]);
  if (e?.state !== 'active') return null;
  const ms = Date.parse(e.attributes?.finishes_at);
  return Number.isNaN(ms) ? null : `${Math.max(0, Math.ceil((ms - now) / 60000))} min left`;
};
