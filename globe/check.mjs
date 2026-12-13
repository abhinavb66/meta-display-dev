import { writeFileSync } from 'node:fs';
import { startGlobe } from './globe.mjs';

const CHECKS = [
  ['zoom_to_globe', {}],
  ['move_camera', { motion: 'pan', direction: 'left', mode: 'once' }],
  ['fly_to_location', { query: 'Golden Gate Bridge', waitForArrival: true }],
  ['move_camera', { motion: 'pan', direction: 'up', mode: 'once' }],
  ['move_camera', { motion: 'tilt', pitchDeg: -35 }],
  ['adjust_camera_zoom', { direction: 'out', amount: 'medium' }],
  ['set_visual_style', { style: 'surveillance' }],
  ['set_visual_style', { style: 'normal' }],
  ['select_nearest_aircraft', { layerId: 'flights', locationId: 'sf' }],
  ['control_cockpit', { action: 'enter' }],
  ['control_cockpit', { action: 'exit' }],
  // The three calls behind "Nearest plane" when no plane is within about 25 km.
  ['select_nearest_aircraft', { layerId: 'flights', latitude: 51.48, longitude: 0 }],
  ['analyst_query', { layers: ['flights'], scope: { kind: 'radius', center: { lat: 51.48, lon: 0 }, km: 400 },
    filters: [{ field: 'onGround', op: 'eq', value: false }], sortBy: 'distance', sortDir: 'asc', limit: 1 }],
  ['track_entity', (r) => ({ layerId: 'flights', query: r?.items?.[0]?.icao24 ?? 'no plane found' })],
  ['set_layer_visibility', { layerId: 'satellites', enabled: true }],
  ['get_entity_context', { scope: 'auto', limit: 1 }],
  ['stop_tracking', {}],
  ['zoom_to_globe', {}],
];

const globe = await startGlobe({ url: 'http://localhost:4180', onExit: (r) => console.error('exited:', r) });
console.log('renderer:', globe.renderer);
let failed = /SwiftShader/i.test(globe.renderer);
let last = null;
let fps = null;
let r;
for (const [i, [name, a]] of CHECKS.entries()) {
  const args = typeof a === 'function' ? a(r) : a; // some arguments come from the previous answer
  r = await globe.call(name, args);
  console.log(`${name} ${JSON.stringify(args)} -> ok=${r?.ok} error=${r?.error ?? ''}`);
  console.log('  ', JSON.stringify(r));
  if (!r?.ok && r?.stage !== 'nearest') failed = true; // the next calls cover a 'nearest' refusal
  if (i === 1) { // frames over the 5 s after the first pan
    const end = Date.now() + 5000;
    let n = (await globe.frame(0)).n;
    const start = n, t0 = Date.now();
    while (Date.now() < end) {
      const f = await globe.frame(n, { waitMs: 1000 });
      if (!f) break;
      n = f.n; last = f;
    }
    fps = (n - start) / ((Date.now() - t0) / 1000);
    console.log('fps:', fps.toFixed(1));
  }
}
await new Promise((r) => setTimeout(r, 3000)); // let the final zoom settle
last = await globe.frame(0);
if (last) writeFileSync(new URL('dev/frame.jpg', import.meta.url), last.jpeg);
await globe.close();
if (!(fps >= 8)) failed = true;
process.exit(failed ? 1 : 0);
