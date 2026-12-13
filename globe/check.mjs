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
for (const [i, [name, args]] of CHECKS.entries()) {
  const r = await globe.call(name, args);
  console.log(`${name} ${JSON.stringify(args)} -> ok=${r?.ok} error=${r?.error ?? ''}`);
  console.log('  ', JSON.stringify(r));
  if (!r?.ok) failed = true;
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
