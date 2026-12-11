const { defineConfig } = require('@playwright/test');
const t = require('./target');

module.exports = defineConfig({
  testDir: '.',
  reporter: 'list',
  // Baselines live per platform: fonts render differently on Windows, macOS and Linux.
  snapshotPathTemplate: '{testDir}/baselines/{platform}/{arg}{ext}',
  use: {
    browserName: 'chromium',
    viewport: { width: 600, height: 600 }, // Meta Ray-Ban Display size
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    // Chromium's built-in spatial navigation: arrow keys move focus like the glasses' touchpad / Neural Band.
    launchOptions: { args: ['--enable-spatial-navigation'] },
  },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' } },
  webServer: t.isUrl ? undefined : {
    command: `node serve.js "${t.dir}" ${t.port}`,
    url: t.url,
    reuseExistingServer: false,
  },
});
