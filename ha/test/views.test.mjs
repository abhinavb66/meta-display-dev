import test from 'node:test';
import assert from 'node:assert/strict';
import cfg from '../config.mjs';
import { rooms, plants, tvs, catTimer } from '../views.mjs';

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
  assert.deepEqual(tvs(s, cfg)[0], { name: 'Bedroom', on: false, title: null });
});

test('playing shows media_title', () => {
  const s = mk({ 'media_player.living_room_tv': { state: 'playing', attributes: { media_title: 'Severance' } } });
  assert.deepEqual(tvs(s, cfg)[1], { name: 'Living room', on: true, title: 'Severance' });
});

test('cat timer active vs idle', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const active = mk({ 'timer.cat_cartons': { state: 'active', attributes: { finishes_at: '2026-12-10T12:41:10Z' } } });
  assert.equal(catTimer(active, cfg, now), '42 min left');
  assert.equal(catTimer(mk({ 'timer.cat_cartons': 'idle' }), cfg, now), null);
  assert.equal(catTimer(mk({}), cfg, now), null);
});
