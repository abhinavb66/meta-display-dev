import test from 'node:test';
import assert from 'node:assert/strict';
import cfg from '../config.mjs';
import { rooms, plants, tvs, catTimer, confirmGate, waterForecast, sparkPath, seriesStats } from '../views.mjs';

const mk = (o) => new Map(Object.entries(o).map(([k, v]) => [k, { entity_id: k, ...(typeof v === 'object' ? v : { state: v }) }]));

test('rooms show dash for unavailable', () => {
  const s = mk({ 'sensor.zbeacon_th01_temperature': 'unavailable', 'sensor.zbeacon_th01_humidity': 'unknown' });
  assert.deepEqual(rooms(s, cfg)[0], { name: 'Bedroom', temp: '—', humidity: '—' });
});

test('rounds temperature and humidity', () => {
  const s = mk({ 'sensor.zbeacon_th02_temperature': '73.46', 'sensor.zbeacon_th02_humidity': '47.6' });
  assert.deepEqual(rooms(s, cfg)[1], { name: 'Living Room', temp: '73°', humidity: '48%' });
});

test('plant thresholds', () => {
  const label = (v) => plants(mk({ 'sensor.calthea_soil_moisture': v }), cfg)[0];
  assert.deepEqual(label('15'), { name: 'Calathea', pct: 15, label: 'Water now' });
  assert.equal(label('25').label, 'Water soon');
  assert.equal(label('45').label, 'OK');
  assert.deepEqual(label('unknown'), { name: 'Calathea', pct: null, label: '—' });
  assert.equal(plants(mk({}), cfg)[1].label, '—');
});

test('roku standby is off', () => {
  const s = mk({ 'media_player.bedroom_roku': 'standby' });
  assert.deepEqual(tvs(s, cfg)[0], { name: 'Bedroom TV', on: false, title: null });
});

test('playing shows media_title', () => {
  const s = mk({ 'media_player.living_room_tv': { state: 'playing', attributes: { media_title: 'Severance' } } });
  assert.deepEqual(tvs(s, cfg)[1], { name: 'Living room TV', on: true, title: 'Severance' });
});

test('cat timer active vs idle', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const active = mk({ 'timer.cat_cartons': { state: 'active', attributes: { finishes_at: '2026-12-10T12:41:10Z' } } });
  assert.equal(catTimer(active, cfg, now), '42 min left');
  assert.equal(catTimer(mk({ 'timer.cat_cartons': 'idle' }), cfg, now), null);
  assert.equal(catTimer(mk({}), cfg, now), null);
});

// --- problems ---
import { problems, lastDueSlot } from '../views.mjs';

const D = (d, h, m = 0) => new Date(2026, 11, d, h, m); // Dec 9 2026 = Wednesday, local time
const auto = (slug, id, last) => [`automation.${slug}`, { state: 'on', attributes: { id, friendly_name: slug, last_triggered: last && last.toISOString() } }];
const okAutos = (over = {}) => ({
  ...Object.fromEntries([
    auto('cat', 'youtube_wakeup_start', D(9, 5, 30)),
    auto('on', '1793673858789', D(9, 7)),
    auto('off', '1793673917649', D(8, 19)),
  ]),
  ...over,
});

test('weekend-only time not expected on Wednesday', () => {
  assert.deepEqual(problems(mk(okAutos()), cfg, D(9, 9)), []);
});

test('missed weekday run flagged', () => {
  const s = mk(okAutos(Object.fromEntries([auto('cat', 'youtube_wakeup_start', D(8, 5, 30))])));
  assert.deepEqual(problems(s, cfg, D(9, 9)), [{ kind: 'missed', text: "Morning cat TV didn't run" }]);
});

test('grace window', () => {
  const s = mk(okAutos(Object.fromEntries([auto('cat', 'youtube_wakeup_start', D(8, 5, 30))])));
  assert.deepEqual(problems(s, cfg, D(9, 5, 40)).filter((p) => p.kind === 'missed' && /cat/.test(p.text)), []);
});

test("yesterday's slot counts after midnight", () => {
  const c = { ...cfg, watch: [{ id: 'x', name: 'Night', slots: [{ at: '23:00', days: [0, 1, 2, 3, 4, 5, 6] }], graceMin: 15 }], plants: [] };
  const s = mk(Object.fromEntries([auto('n', 'x', new Date(2026, 11, 8, 22, 59))]));
  assert.deepEqual(problems(s, c, new Date(2026, 11, 10, 0, 30)), [{ kind: 'missed', text: "Night didn't run" }]);
  assert.equal(lastDueSlot(c.watch[0].slots, new Date(2026, 11, 10, 0, 30), 15).getTime(), D(9, 23).getTime());
});

test('never-triggered automation is missed', () => {
  const s = mk(okAutos(Object.fromEntries([auto('cat', 'youtube_wakeup_start', null)])));
  assert.equal(problems(s, cfg, D(9, 9))[0].text, "Morning cat TV didn't run");
});

test('battery name already ending in Battery is not doubled', () => {
  const s = mk({ ...okAutos(), 'sensor.d': { state: '12', attributes: { device_class: 'battery', friendly_name: 'Front door Battery' } } });
  assert.deepEqual(problems(s, cfg, D(9, 9)), [{ kind: 'battery', text: 'Front door battery 12%' }]);
});

test('low battery', () => {
  const s = mk({ ...okAutos(), 'sensor.k': { state: '12', attributes: { device_class: 'battery', friendly_name: 'Key' } }, 'sensor.ok': { state: '80', attributes: { device_class: 'battery' } } });
  assert.deepEqual(problems(s, cfg, D(9, 9)), [{ kind: 'battery', text: 'Key battery 12%' }]);
});

test('offline list skips ignored, unknown and automations', () => {
  const s = mk({
    ...okAutos(),
    'switch.living_room_basil_light': 'unavailable',
    'sensor.x': { state: 'unavailable', attributes: { friendly_name: 'Door' } },
    'sensor.y': 'unknown',
    'automation.z': 'unavailable',
  });
  assert.deepEqual(problems(s, cfg, D(9, 9)), [{ kind: 'offline', text: 'Door offline' }]);
});

test('plant Water now becomes a problem', () => {
  const s = mk({ ...okAutos(), 'sensor.calthea_soil_moisture': '15' });
  assert.deepEqual(problems(s, cfg, D(9, 9)), [{ kind: 'plant', text: 'Water the Calathea (15%)' }]);
});

test('watched automation missing from HA', () => {
  const o = okAutos();
  delete o['automation.cat'];
  assert.deepEqual(problems(mk(o), cfg, D(9, 9)), [{ kind: 'offline', text: 'Morning cat TV not found in HA' }]);
});

test('confirm action needs a second tap', () => {
  let t = 1000;
  const gate = confirmGate(() => t);
  assert.equal(gate('a'), false);
  t += 1000;
  assert.equal(gate('a'), true);
  const g2 = confirmGate(() => t);
  assert.equal(g2('a'), false);
  t += 4000;
  assert.equal(g2('a'), false);
});

test('confirm gate: different key resets', () => {
  let t = 0;
  const gate = confirmGate(() => t);
  gate('a');
  assert.equal(gate('b'), false);
  assert.equal(gate('a'), false);
});

test('battery named just Battery falls back to the name', () => {
  const s = mk({ ...okAutos(), 'sensor.b': { state: '12', attributes: { device_class: 'battery', friendly_name: 'Battery' } } });
  assert.deepEqual(problems(s, cfg, D(9, 9)), [{ kind: 'battery', text: 'Battery battery 12%' }]);
});

test('whitespace-only state is not a number', () => {
  assert.deepEqual(plants(mk({ 'sensor.calthea_soil_moisture': '  ' }), cfg)[0], { name: 'Calathea', pct: null, label: '—' });
});

test('expired active timer is hidden', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const s = mk({ 'timer.cat_cartons': { state: 'active', attributes: { finishes_at: '2026-12-10T11:59:00Z' } } });
  assert.equal(catTimer(s, cfg, now), null);
});

test('plant thresholds at exactly 20 and 30', () => {
  const label = (v) => plants(mk({ 'sensor.calthea_soil_moisture': v }), cfg)[0].label;
  assert.equal(label('20'), 'Water soon');
  assert.equal(label('30'), 'OK');
});

test('weekday-only slot is not due on Saturday morning', () => {
  const c = { ...cfg, plants: [], watch: [{ id: 'x', name: 'Wk', slots: [{ at: '05:30', days: [1, 2, 3, 4, 5] }], graceMin: 15 }] };
  const s = mk(Object.fromEntries([auto('w', 'x', D(11, 5, 30))])); // Fri Dec 11 2026
  assert.deepEqual(problems(s, c, D(12, 6)), []);
});

const H = 3600e3, NOW = Date.parse('2026-12-10T12:00:00Z');
const series = (...vs) => vs.map(([h, v]) => ({ t: new Date(NOW - h * H), v }));

test('waterForecast: steady decline of 3/day from 50 is ~10 days to 20', () => {
  const pts = series([72, 59], [48, 56], [24, 53], [0, 50]);
  assert.ok(Math.abs(waterForecast(pts, 20, NOW) - 10) < 0.01);
});
test('waterForecast ignores points before the last watering', () => {
  // before the jump the slope is steep; after it is 2/day from 60
  const pts = series([70, 90], [60, 60], [49, 30], [48, 60], [24, 58], [0, 56]);
  assert.ok(Math.abs(waterForecast(pts, 20, NOW) - 18) < 0.01);
});
test('waterForecast: flat, too few, too short give null', () => {
  assert.equal(waterForecast(series([48, 50], [24, 50], [0, 50]), 20, NOW), null);
  assert.equal(waterForecast(series([0, 50]), 20, NOW), null);
  assert.equal(waterForecast([], 20, NOW), null);
  assert.equal(waterForecast(series([6, 55], [0, 50]), 20, NOW), null);
});
test('waterForecast: already below low gives 0', () => {
  assert.equal(waterForecast(series([48, 30], [24, 25], [0, 15]), 20, NOW), 0);
});

test('waterForecast: live point appended to a stale series shortens the forecast', () => {
  const stale = series([82, 59], [58, 56], [34, 53], [10, 50]);
  const live = [...stale, { t: new Date(NOW), v: 46 }];
  assert.ok(waterForecast(live, 20, NOW) < waterForecast(stale, 20, NOW));
});
test('waterForecast: live value 20 above the last point is a watering, gives null', () => {
  const stale = series([48, 50], [24, 47], [10, 44]);
  assert.equal(waterForecast([...stale, { t: new Date(NOW), v: 64 }], 20, NOW), null);
});

const pt = (day, v) => ({ t: new Date(Date.UTC(2026, 0, day)), v });

test('sparkPath: 2 rising points run bottom-left to top-right', () => {
  assert.equal(sparkPath([pt(1, 0), pt(2, 10)], 100, 50, 4), 'M 4 46 L 96 4');
});
test('sparkPath: flat values draw a mid-height line', () => {
  assert.equal(sparkPath([pt(1, 5), pt(2, 5)], 100, 50, 4), 'M 4 25 L 96 25');
});
test('sparkPath: fewer than 2 points is empty', () => {
  assert.equal(sparkPath([], 100, 50), '');
  assert.equal(sparkPath([pt(1, 1)], 100, 50), '');
});
test('sparkPath: unsorted input is drawn in time order', () => {
  assert.equal(sparkPath([pt(2, 10), pt(1, 0)], 100, 50, 4), 'M 4 46 L 96 4');
});
test('sparkPath: rounds to 1 decimal', () => {
  assert.equal(sparkPath([pt(1, 0), pt(2, 3), pt(4, 1)], 100, 50, 4), 'M 4 46 L 34.7 4 L 96 32');
});

test('seriesStats: min, max, last (by time)', () => {
  assert.deepEqual(seriesStats([pt(3, 2), pt(1, 9), pt(2, 1)]), { min: 1, max: 9, last: 2 });
});
test('seriesStats: null when empty', () => {
  assert.equal(seriesStats([]), null);
});
