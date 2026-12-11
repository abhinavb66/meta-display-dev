export default {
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
    { name: 'Bedroom', entity: 'media_player.bedroom_roku' },
    { name: 'Living room', entity: 'media_player.living_room_tv' },
  ],
  timers: ['timer.cat_cartons'],
};
