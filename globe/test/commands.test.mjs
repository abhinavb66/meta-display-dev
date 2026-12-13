import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommands } from '../commands.mjs';

function fake({ results = [], enabled = [], camera = null } = {}) {
  const g = {
    calls: [],
    call: async (name, args) => { g.calls.push([name, args]); return results.length ? results.shift() : { ok: true }; },
    isEnabled: async (id) => enabled.includes(id),
    camera: async () => camera,
    drags: [],
    drag: async (dx, dy) => { g.drags.push([dx, dy]); },
  };
  return g;
}

test('pan maps to one move_camera call', async () => {
  const g = fake(); await createCommands(g)({ cmd: 'left' });
  assert.deepEqual(g.calls, [['move_camera', { motion: 'pan', direction: 'left', mode: 'once' }]]);
});
test('close to the ground a pan still uses move_camera', async () => {
  const g = fake({ camera: { lat: 0, lon: 0, alt: 10000, pitch: -89 } });
  await createCommands(g)({ cmd: 'up' });
  assert.deepEqual(g.calls, [['move_camera', { motion: 'pan', direction: 'up', mode: 'once' }]]);
  assert.deepEqual(g.drags, []);
});
test('far out a pan drags the globe the opposite way', async () => {
  const g = fake({ camera: { lat: 0, lon: 0, alt: 18e6, pitch: -90 } }), run = createCommands(g);
  for (const cmd of ['left', 'right', 'up', 'down']) assert.deepEqual(await run({ cmd }), { ok: true, text: '' });
  assert.deepEqual(g.drags.map((d) => d.map(Math.sign)), [[1, 0], [-1, 0], [0, 1], [0, -1]]);
  assert.deepEqual(g.calls, []);
});
test('a drag that fails becomes text', async () => {
  const g = fake({ camera: { lat: 0, lon: 0, alt: 18e6, pitch: -90 } }); g.drag = async () => { throw new Error('x'); };
  assert.deepEqual(await createCommands(g)({ cmd: 'left' }), { ok: false, text: 'The globe did not respond' });
});
test('far out tilt only straightens the view', async () => {
  const down = fake({ camera: { lat: 0, lon: 0, alt: 18e6, pitch: -89 } });
  assert.deepEqual(await createCommands(down)({ cmd: 'tilt' }), { ok: false, text: 'Zoom in to tilt' });
  assert.deepEqual(down.calls, []);
  for (const pitch of [-35, -63.6]) {
    const oblique = fake({ camera: { lat: 0, lon: 0, alt: 5.4e6, pitch } });
    await createCommands(oblique)({ cmd: 'tilt' });
    assert.deepEqual(oblique.calls, [['move_camera', { motion: 'tilt', pitchDeg: -89 }]]);
  }
});
test('zoom maps to adjust_camera_zoom', async () => {
  const g = fake();
  assert.deepEqual(await createCommands(g)({ cmd: 'out' }), { ok: true, text: '' });
  assert.deepEqual(g.calls, [['adjust_camera_zoom', { direction: 'out', amount: 'medium' }]]);
});
test('layer toggles from its current state', async () => {
  const g = fake({ enabled: ['flights'] });
  assert.deepEqual(await createCommands(g)({ cmd: 'flights' }), { ok: true, text: 'Planes off' });
  assert.deepEqual(g.calls[0], ['set_layer_visibility', { layerId: 'flights', enabled: false }]);
});
test('layer names read well when switched on', async () => {
  const run = createCommands(fake());
  const texts = [];
  for (const cmd of ['flights', 'military', 'satellites', 'earthquakes']) texts.push((await run({ cmd })).text);
  assert.deepEqual(texts, ['Planes on', 'Military on', 'Satellites on', 'Quakes on']);
});
test('nearest formats feet and km', async () => {
  const g = fake({ results: [{ ok: true, label: 'UAL123', aircraft: { callsign: 'UAL123', altitudeM: 10668, distanceKm: 12.3 } }] });
  assert.equal((await createCommands(g)({ cmd: 'nearest', lat: 37, lon: -122 })).text, 'UAL123 · 35,000 ft · 12 km');
});
test('nearest leaves out parts GEV returns as null', async () => {
  const g = fake({ results: [{ ok: true, aircraft: { callsign: 'UAL123', altitudeM: null, distanceKm: 3 } }] });
  assert.equal((await createCommands(g)({ cmd: 'nearest', lat: 1, lon: 2 })).text, 'UAL123 · 3 km');
});
const farAway = { ok: false, stage: 'nearest', error: 'no airborne aircraft is loaded' };
test('nearest looks up to 400 km away when GEV finds no plane close by', async () => {
  const g = fake({ results: [{ ok: true }, farAway, { ok: true, items: [{ icao24: '3c542a', callsign: 'BCS8KH', altitudeM: 10355.58, distanceKm: 43.6 }] },
    { ok: true, label: 'BCS8KH' }] }), run = createCommands(g);
  await run({ cmd: 'cockpit' });
  assert.deepEqual(await run({ cmd: 'nearest', lat: 51.48, lon: 0 }), { ok: true, text: 'BCS8KH · 33,975 ft · 44 km' });
  assert.deepEqual(g.calls.slice(2), [
    ['analyst_query', { layers: ['flights'], scope: { kind: 'radius', center: { lat: 51.48, lon: 0 }, km: 400 },
      filters: [{ field: 'onGround', op: 'eq', value: false }], sortBy: 'distance', sortDir: 'asc', limit: 1 }],
    ['track_entity', { layerId: 'flights', query: '3c542a' }],
  ]);
  await run({ cmd: 'cockpit' });
  assert.equal(g.calls.at(-1)[1].action, 'enter');
});
test('nearest with no plane within 400 km says so', async () => {
  const g = fake({ results: [farAway, { ok: true, count: 0, items: [] }] });
  assert.deepEqual(await createCommands(g)({ cmd: 'nearest', lat: 1, lon: 2 }), { ok: false, text: 'No plane within 400 km' });
  assert.equal(g.calls.length, 2);
});
test('nearest passes on a refusal at another stage', async () => {
  const g = fake({ results: [{ ok: false, stage: 'refresh', error: 'The refresh did not complete' }] });
  assert.deepEqual(await createCommands(g)({ cmd: 'nearest', lat: 1, lon: 2 }), { ok: false, text: 'The refresh did not complete' });
  assert.equal(g.calls.length, 1);
});
test('nearest without a location uses the map centre', async () => {
  const g = fake({ camera: { lat: 10, lon: 20, pitch: -89 } });
  await createCommands(g)({ cmd: 'nearest' });
  assert.deepEqual(g.calls[0][1], { layerId: 'flights', latitude: 10, longitude: 20 });
});
test('nearest with no location and no camera says No location', async () => {
  const g = fake();
  assert.deepEqual(await createCommands(g)({ cmd: 'nearest' }), { ok: false, text: 'No location' });
  assert.equal(g.calls.length, 0);
});
test('GEV refusals reach the wearer', async () => {
  const g = fake({ results: [{ ok: false, error: 'No aircraft is tracked' }] });
  assert.deepEqual(await createCommands(g)({ cmd: 'cockpit' }), { ok: false, text: 'No aircraft is tracked' });
});
test('a refusal without a reason gets a default', async () => {
  const g = fake({ results: [{ ok: false }] });
  assert.deepEqual(await createCommands(g)({ cmd: 'in' }), { ok: false, text: "That didn't work" });
});
test('cockpit exits after a successful enter', async () => {
  const g = fake();
  const run = createCommands(g);
  assert.deepEqual(await run({ cmd: 'cockpit' }), { ok: true, text: 'Cockpit' });
  assert.deepEqual(await run({ cmd: 'cockpit' }), { ok: true, text: 'Outside view' });
  assert.deepEqual(g.calls.map((c) => c[1].action), ['enter', 'exit']);
});
test('a failed cockpit entry is retried as enter, not exit', async () => {
  const g = fake({ results: [{ ok: false, error: 'x' }, { ok: true }] });
  const run = createCommands(g); await run({ cmd: 'cockpit' }); await run({ cmd: 'cockpit' });
  assert.deepEqual(g.calls.map((c) => c[1].action), ['enter', 'enter']);
});
test('nearest, world and go all reset cockpit to enter', async () => {
  for (const b of [{ cmd: 'nearest', lat: 1, lon: 2 }, { cmd: 'world' }, { cmd: 'go', text: 'Paris' }]) {
    const g = fake(), run = createCommands(g);
    await run({ cmd: 'cockpit' }); await run(b); await run({ cmd: 'cockpit' });
    const actions = g.calls.map((c) => c[1].action).filter(Boolean);
    assert.deepEqual(actions, ['enter', 'enter'], b.cmd);
  }
});
test('tilt goes to -35 from straight down and to -89 from oblique', async () => {
  const down = fake({ camera: { lat: 0, lon: 0, pitch: -89 } }), oblique = fake({ camera: { lat: 0, lon: 0, pitch: -35 } });
  await createCommands(down)({ cmd: 'tilt' }); await createCommands(oblique)({ cmd: 'tilt' });
  assert.deepEqual(down.calls[0], ['move_camera', { motion: 'tilt', pitchDeg: -35 }]);
  assert.deepEqual(oblique.calls[0], ['move_camera', { motion: 'tilt', pitchDeg: -89 }]);
});
test('world stops tracking then zooms to the globe', async () => {
  const g = fake();
  assert.deepEqual(await createCommands(g)({ cmd: 'world' }), { ok: true, text: '' });
  assert.deepEqual(g.calls, [['stop_tracking', {}], ['zoom_to_globe', {}]]);
});
test('look cycles through four styles and back', async () => {
  const g = fake(), run = createCommands(g), texts = [];
  for (let i = 0; i < 5; i++) texts.push((await run({ cmd: 'look' })).text);
  assert.deepEqual(texts, ['Night vision', 'Thermal', 'Noir', 'Normal', 'Night vision']);
  assert.deepEqual(g.calls.map((c) => c[1].style), ['surveillance', 'thermal', 'noir', 'normal', 'surveillance']);
});
test('two overlapping looks get two styles', async () => {
  const g = fake(), run = createCommands(g);
  const texts = (await Promise.all([run({ cmd: 'look' }), run({ cmd: 'look' })])).map((r) => r.text);
  texts.push((await run({ cmd: 'look' })).text);
  assert.deepEqual(texts, ['Night vision', 'Thermal', 'Noir']);
});
test('a refused or failed look does not skip a style', async () => {
  const g = fake({ results: [{ ok: false, error: 'x' }] }), run = createCommands(g), { call } = g;
  await run({ cmd: 'look' });
  g.call = async () => { throw new Error('boom'); };
  await run({ cmd: 'look' });
  g.call = call;
  assert.equal((await run({ cmd: 'look' })).text, 'Night vision');
});
test("what prefers the selected item's name and falls back to the nearest visible one", async () => {
  const run = (r) => createCommands(fake({ results: [r] }))({ cmd: 'what' });
  assert.equal((await run({ ok: true, selected: { name: 'UPS5799' }, visible: [{ name: 'X' }] })).text, 'UPS5799');
  assert.equal((await run({ ok: true, selected: null, visible: [{ name: 'Alcatraz' }] })).text, 'Alcatraz');
  assert.equal((await run({ ok: true, visible: [] })).text, 'Nothing here. Try zooming in.');
});
test('go trims the query and shows the result label', async () => {
  const g = fake({ results: [{ ok: true, label: 'Golden Gate Bridge' }, { ok: true }] });
  const run = createCommands(g);
  assert.equal((await run({ cmd: 'go', text: '  golden gate ' })).text, 'Golden Gate Bridge');
  assert.deepEqual(g.calls[0], ['fly_to_location', { query: 'golden gate' }]);
  assert.equal((await run({ cmd: 'go', text: 'Paris' })).text, 'Paris');
});
test('a thrown error becomes text', async () => {
  const g = fake(); g.call = async () => { throw new Error('boom'); };
  assert.deepEqual(await createCommands(g)({ cmd: 'in' }), { ok: false, text: 'The globe did not respond' });
});
test('a throwing isEnabled or camera becomes text too', async () => {
  const g = fake(); g.isEnabled = async () => { throw new Error('x'); }; g.camera = () => { throw new Error('x'); };
  const run = createCommands(g);
  for (const cmd of ['flights', 'tilt', 'nearest']) assert.deepEqual(await run({ cmd }), { ok: false, text: 'The globe did not respond' });
});
test('unknown or invalid input returns null and calls nothing', async () => {
  const g = fake(), run = createCommands(g);
  for (const b of [{}, { cmd: 'constructor' }, { cmd: 'go', text: '  ' }, { cmd: 'go', text: 'a'.repeat(161) },
    { cmd: 'nearest', lat: 91, lon: 0 }, { cmd: 'nearest', lat: 5 }]) assert.equal(await run(b), null);
  assert.equal(g.calls.length, 0);
});
test('untrusted bodies of any shape return null', async () => {
  const g = fake(), run = createCommands(g);
  for (const b of [null, undefined, [], 'left', 5, { cmd: 5 }, { cmd: ['left'] }, { cmd: 'go', text: 5 },
    { cmd: 'go' }, { cmd: 'nearest', lat: '1', lon: '2' }, { cmd: 'nearest', lat: NaN, lon: 0 }, { cmd: '__proto__' }])
    assert.equal(await run(b), null);
  assert.equal(g.calls.length, 0);
});
test('a refused cockpit exit is followed by enter', async () => {
  const g = fake({ results: [{ ok: true }, { ok: false, error: 'Cockpit was already inactive' }, { ok: true }] });
  const run = createCommands(g);
  await run({ cmd: 'cockpit' });
  assert.deepEqual(await run({ cmd: 'cockpit' }), { ok: false, text: 'Cockpit was already inactive' });
  await run({ cmd: 'cockpit' });
  assert.deepEqual(g.calls.map((c) => c[1].action), ['enter', 'exit', 'enter']);
});
