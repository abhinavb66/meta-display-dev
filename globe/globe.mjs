import { chromium } from 'playwright-core';

export async function startGlobe({ url, headless = true, onExit }) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
  });
  let closed = false;
  const exit = (reason) => { if (!closed) { closed = true; onExit?.(reason); } };
  browser.on('disconnected', () => exit('chrome closed'));
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 1 });
    page.on('crash', () => exit('page crashed'));
    await page.goto(`${url}/?embed=1`);
    await page.waitForFunction(
      () => window.__gevVoiceCommands?.runner && window.__godsEyeView,
      null,
      { timeout: 60000 },
    );

    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    });

    let latest = null;
    const waiters = new Set();
    const cdp = await page.context().newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      latest = { n: (latest?.n ?? 0) + 1, jpeg: Buffer.from(data, 'base64') };
      for (const w of [...waiters]) w(latest);
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 2 });

    return {
      renderer,
      frame(after, { waitMs = 10000, signal } = {}) {
        if (latest && latest.n > after) return Promise.resolve(latest);
        return new Promise((resolve) => {
          const done = (v) => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            waiters.delete(onFrame);
            resolve(v);
          };
          const onFrame = (f) => { if (f.n > after) done(f); };
          const onAbort = () => done(null);
          const timer = setTimeout(() => done(null), waitMs);
          if (signal?.aborted) return done(null);
          signal?.addEventListener('abort', onAbort);
          waiters.add(onFrame);
        });
      },
      call: (name, args) => page.evaluate(
        async ([n, a]) => JSON.parse(JSON.stringify(await window.__gevVoiceCommands.runner(n, a) ?? null)),
        [name, args],
      ),
      isEnabled: (id) => page.evaluate((i) => window.__godsEyeView.dataManager.isEnabled(i), id),
      async camera() {
        const c = await page.evaluate(() => window.__godsEyeView.styleManager.getCameraState());
        return c && { lat: c.lat, lon: c.lon, alt: c.alt, heading: c.heading, pitch: c.pitch };
      },
      async close() {
        closed = true;
        await browser.close();
      },
    };
  } catch (e) {
    closed = true;
    await browser.close().catch(() => {});
    throw e;
  }
}
