// Pixels to drag for each pan: a quarter of the globe's width in World view, opposite to where the view goes.
const DRAG = { left: [70, 0], right: [-70, 0], up: [0, 70], down: [0, -70] };
const PAN = Object.keys(DRAG);
// Above this height GEV's own pan slides past the Earth and an oblique view misses it.
const FAR_OUT_M = 2_500_000;
const LAYERS = { flights: 'Planes', military: 'Military', satellites: 'Satellites', earthquakes: 'Quakes' };
const LOOKS = [['surveillance', 'Night vision'], ['thermal', 'Thermal'], ['noir', 'Noir'], ['normal', 'Normal']];
const COMMANDS = new Set([...PAN, 'in', 'out', 'tilt', 'world', 'nearest', 'cockpit', 'look', 'what', 'go', ...Object.keys(LAYERS)]);
const inRange = (v, max) => Number.isFinite(v) && Math.abs(v) <= max;

export function createCommands(globe) {
  let inCockpit = false; // true after a successful enter
  let looks = 0;

  // Runs one GEV action; a refusal becomes its reason, success becomes `text`.
  async function act(name, args, text = '') {
    const r = await globe.call(name, args);
    if (r?.ok !== true) return { ok: false, text: r?.error || "That didn't work", result: r };
    return { ok: true, text: typeof text === 'function' ? text(r) : text, result: r };
  }

  const handlers = {
    pan: async ({ cmd }) => {
      if (!((await globe.camera())?.alt > FAR_OUT_M)) return act('move_camera', { motion: 'pan', direction: cmd, mode: 'once' });
      await globe.drag(...DRAG[cmd]);
      return { ok: true, text: '' };
    },
    tilt: async () => {
      const c = await globe.camera();
      const farOut = c?.alt > FAR_OUT_M;
      if (farOut && c.pitch < -85) return { ok: false, text: 'Zoom in to tilt' };
      return act('move_camera', { motion: 'tilt', pitchDeg: !farOut && c?.pitch < -60 ? -35 : -89 });
    },
    world: async () => {
      const stopped = await act('stop_tracking', {});
      return stopped.ok ? act('zoom_to_globe', {}) : stopped;
    },
    nearest: async (b) => {
      const at = b.lat === undefined ? await globe.camera() : { lat: b.lat, lon: b.lon };
      if (!at) return { ok: false, text: 'No location' };
      const describe = (a, label) => [a.callsign ?? label,
        a.altitudeM != null && `${Math.round(a.altitudeM * 3.28084).toLocaleString('en-US')} ft`,
        a.distanceKm != null && `${Math.round(a.distanceKm)} km`].filter(Boolean).join(' · ');
      const near = await act('select_nearest_aircraft', { layerId: 'flights', latitude: at.lat, longitude: at.lon },
        (r) => describe(r.aircraft ?? {}, r.label));
      if (near.ok || near.result?.stage !== 'nearest') return near;
      // GEV only looked about 25 km around, but it has loaded planes much farther out.
      const found = await act('analyst_query', { layers: ['flights'],
        scope: { kind: 'radius', center: { lat: at.lat, lon: at.lon }, km: 400 },
        filters: [{ field: 'onGround', op: 'eq', value: false }], sortBy: 'distance', sortDir: 'asc', limit: 1 });
      if (!found.ok) return found;
      const plane = found.result.items?.[0];
      if (!plane) return { ok: false, text: 'No plane within 400 km' };
      return act('track_entity', { layerId: 'flights', query: plane.icao24 }, (r) => describe(plane, r.label));
    },
    cockpit: async () => {
      const entering = !inCockpit;
      const r = await act('control_cockpit', { action: entering ? 'enter' : 'exit' }, entering ? 'Cockpit' : 'Outside view');
      // After any exit attempt the next press enters: a refused exit means it was already off.
      if (r.ok || !entering) inCockpit = entering;
      return r;
    },
    look: async () => {
      const [style, text] = LOOKS[looks++ % LOOKS.length]; // counted before the call, so an overlapping press gets the next one
      let r;
      try {
        r = await act('set_visual_style', { style }, text);
        return r;
      } finally {
        if (!r?.ok) looks--;
      }
    },
    what: () => act('get_entity_context', { scope: 'auto', limit: 1 },
      (r) => r.selected?.name || r.visible?.[0]?.name || 'Nothing here. Try zooming in.'),
    go: async (b) => act('fly_to_location', { query: b.text.trim() }, (r) => r.label || b.text.trim()),
  };

  return async function run(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || !COMMANDS.has(body.cmd)) return null;
    const { cmd, lat, lon, text } = body;
    if (cmd === 'go' && !(typeof text === 'string' && text.trim().length >= 1 && text.trim().length <= 160)) return null;
    if (cmd === 'nearest' && !(lat === undefined && lon === undefined) && !(inRange(lat, 90) && inRange(lon, 180))) return null;
    try {
      const handler = handlers[cmd]
        ?? (PAN.includes(cmd) ? handlers.pan
          : cmd === 'in' || cmd === 'out' ? () => act('adjust_camera_zoom', { direction: cmd, amount: 'medium' })
          : async () => {
            const on = !(await globe.isEnabled(cmd));
            return act('set_layer_visibility', { layerId: cmd, enabled: on }, `${LAYERS[cmd]} ${on ? 'on' : 'off'}`);
          });
      const { ok, text: out } = await handler(body);
      // Tracking changes end any cockpit ride.
      if (ok && (cmd === 'nearest' || cmd === 'world' || cmd === 'go')) inCockpit = false;
      return { ok, text: out };
    } catch {
      return { ok: false, text: 'The globe did not respond' };
    }
  };
}
