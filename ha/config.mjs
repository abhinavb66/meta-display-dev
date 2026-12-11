export default {
  live: false, // WebSocket live updates instead of polling; see README
  rooms: [
    { name: 'Bedroom', temp: 'sensor.zbeacon_th01_temperature', humidity: 'sensor.zbeacon_th01_humidity' },
    { name: 'Living Room', temp: 'sensor.zbeacon_th02_temperature', humidity: 'sensor.zbeacon_th02_humidity' },
  ],
  plants: [
    { name: 'Calathea', moisture: 'sensor.calthea_soil_moisture', low: 20, saturated: 92 },
    { name: 'Pothos', moisture: 'sensor.pothos_soil_moisture', low: 20, saturated: 92 },
  ],
  growLight: 'light.living_room_basil_light',
  tvs: [
    { name: 'Bedroom TV', entity: 'media_player.bedroom_roku' },
    { name: 'Living room TV', entity: 'media_player.living_room_tv' },
  ],
  timers: ['timer.cat_cartons'],
  watch: [
    { id: 'youtube_wakeup_start', name: 'Morning cat TV', graceMin: 15, slots: [{ at: '05:30', days: [1, 2, 3, 4, 5] }, { at: '08:00', days: [0, 6] }] },
    { id: '1793673858789', name: 'Basil light on', graceMin: 15, slots: [{ at: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }] },
    { id: '1793673917649', name: 'Basil light off', graceMin: 15, slots: [{ at: '19:00', days: [0, 1, 2, 3, 4, 5, 6] }] },
  ],
  ignoreUnavailable: ['switch.living_room_basil_light'],
  controls: [
    { label: 'Evening Lights', domain: 'scene', service: 'turn_on', entity_id: 'scene.evening_lights' },
    { label: 'Living Movie', domain: 'scene', service: 'turn_on', entity_id: 'scene.living_room_movie_mode' },
    { label: 'Bedroom Movie', domain: 'scene', service: 'turn_on', entity_id: 'scene.bedroom_movie_mode' },
    { label: 'Bright Day', domain: 'scene', service: 'turn_on', entity_id: 'scene.bright_day' },
    { label: 'Dim Night', domain: 'scene', service: 'turn_on', entity_id: 'scene.dim_night' },
    { label: 'Party Lights', domain: 'scene', service: 'turn_on', entity_id: 'scene.party_lights' },
    { label: 'All Off', domain: 'scene', service: 'turn_on', entity_id: 'scene.all_off' },
    { label: 'Good Night', domain: 'script', service: 'turn_on', entity_id: 'script.good_night', confirm: true },
    { label: 'Cat Cartons', domain: 'script', service: 'turn_on', entity_id: 'script.cat_cartons' },
    { label: 'TVs Off', domain: 'script', service: 'turn_on', entity_id: 'script.tvs_off', confirm: true },
    { label: 'Basil Light', domain: 'light', service: 'toggle', entity_id: 'light.living_room_basil_light' },
  ],
};
