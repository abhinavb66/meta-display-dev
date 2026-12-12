const num = (states, id) => {
  const s = states.get(id)?.state;
  const n = s == null || String(s).trim() === '' ? NaN : Number(s);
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
  return Number.isNaN(ms) || ms <= now ? null : `${Math.ceil((ms - now) / 60000)} min left`;
};

// shortcut: uses the glasses' local time zone, not HA's; fine while both are in the same zone. Upgrade: read time_zone from /api/config.
export const lastDueSlot = (slots, now, graceMin = 0) => {
  const limit = now.getTime() - graceMin * 60000;
  let best = null;
  for (let i = 0; i <= 7; i++) {
    for (const s of slots) {
      const [h, m] = s.at.split(':').map(Number);
      const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, h, m);
      if (s.days.includes(t.getDay()) && t.getTime() <= limit && t.getTime() > now.getTime() - 7 * 864e5 && (!best || t > best)) best = t;
    }
  }
  return best;
};

export const problems = (states, cfg, now) => {
  const all = [...states.values()];
  const byText = (a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0);
  const missed = [], offline = [];
  for (const w of cfg.watch ?? []) {
    const e = all.find((x) => x.entity_id.startsWith('automation.') && x.attributes?.id === w.id);
    if (!e) { offline.push({ kind: 'offline', text: `${w.name} not found in HA` }); continue; }
    const due = lastDueSlot(w.slots, now, w.graceMin);
    const last = Date.parse(e.attributes.last_triggered); // NaN when never run
    if (due && !(last >= due.getTime())) missed.push({ kind: 'missed', text: `${w.name} didn't run` });
  }
  const plant = plants(states, cfg).filter((p) => p.label === 'Water now')
    .map((p) => ({ kind: 'plant', text: `Water the ${p.name} (${p.pct}%)` }));
  const name = (e) => e.attributes?.friendly_name || e.entity_id;
  const battery = all.flatMap((e) => {
    if (e.attributes?.device_class !== 'battery') return [];
    const v = num(states, e.entity_id);
    if (v === null || v >= 20) return [];
    const n = name(e);
    return [{ kind: 'battery', text: `${n.replace(/\s*battery$/i, '') || n} battery ${v}%` }];
  });
  for (const e of all) {
    if (e.state === 'unavailable' && !e.entity_id.startsWith('automation.') && !(cfg.ignoreUnavailable ?? []).includes(e.entity_id)) {
      offline.push({ kind: 'offline', text: `${name(e)} offline` });
    }
  }
  return [missed, plant, battery, offline].flatMap((l) => l.sort(byText));
};

// True only on a second call with the same key within 3 s; a different key (or a success) resets.
export const confirmGate = (clock = Date.now) => {
  let key = null, at = 0;
  return (k) => {
    const now = clock();
    if (k === key && now - at <= 3000) { key = null; return true; }
    key = k; at = now;
    return false;
  };
};

// Days until the series drops below `low`, from a least-squares fit of the last 72 h since the last watering (a rise of >= 10).
export const waterForecast = (points, low, now) => {
  let from = 0;
  for (let i = 1; i < points.length; i++) if (points[i].v - points[i - 1].v >= 10) from = i;
  const pts = points.slice(from).filter((p) => p.t.getTime() >= now - 72 * 3600e3);
  if (pts.length < 2) return null;
  const x = pts.map((p) => (p.t.getTime() - now) / 864e5), n = pts.length;
  if (x[n - 1] - x[0] < 0.5) return null;
  const mx = x.reduce((a, b) => a + b) / n, my = pts.reduce((a, p) => a + p.v, 0) / n;
  const slope = x.reduce((a, xi, i) => a + (xi - mx) * (pts[i].v - my), 0) / x.reduce((a, xi) => a + (xi - mx) ** 2, 0);
  if (slope >= -0.5) return null;
  const latest = pts[n - 1].v;
  return latest < low ? 0 : (latest - low) / -slope;
};

const byTime = (points) => [...points].sort((a, b) => a.t - b.t);

// SVG path for a series: time on x, value on y (higher is up), inside w×h with padding.
export const sparkPath = (points, w, h, pad = 4) => {
  if (points.length < 2) return '';
  const p = byTime(points);
  const t0 = +p[0].t, dt = (+p[p.length - 1].t - t0) || 1;
  const vs = p.map((q) => q.v), lo = Math.min(...vs), span = Math.max(...vs) - lo;
  const r = (n) => Math.round(n * 10) / 10;
  return p.map((q, i) => `${i ? 'L' : 'M'} ${r(pad + (w - 2 * pad) * (+q.t - t0) / dt)} ${r(span ? h - pad - (h - 2 * pad) * (q.v - lo) / span : h / 2)}`).join(' ');
};

export const seriesStats = (points) => {
  if (!points.length) return null;
  const vs = points.map((q) => q.v);
  return { min: Math.min(...vs), max: Math.max(...vs), last: byTime(points).at(-1).v };
};
