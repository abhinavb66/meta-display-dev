import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

export async function startGlobe({ url, headless = true, onExit }) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu',
      // Without this, the first picture after a quiet spell often freezes for about 0.45 s while the GPU wakes up.
      '--disable-direct-composition'],
  });
  let closed = false;
  const exit = (reason) => { if (!closed) { closed = true; onExit?.(reason); } };
  browser.on('disconnected', () => exit('chrome closed'));
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 1 });
    page.on('crash', () => exit('page crashed'));
    await page.exposeFunction('__globeLost', () => exit('3D graphics were lost'));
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

    // Only the globe's own canvas: GEV loses the 3D graphics of its throwaway canvases on purpose.
    await page.evaluate(() => window.__godsEyeView.viewer.canvas.addEventListener('webglcontextlost', () => window.__globeLost()));

    // GEV draws an idle globe only 3 times a second, and a command shows nothing until the next draw.
    await page.evaluate(() => {
      const { scene } = window.__godsEyeView.viewer;
      let until = 0, drawing = false;
      const draw = () => {
        drawing = performance.now() < until;
        if (!drawing) return;
        scene.requestRender();
        requestAnimationFrame(draw);
      };
      window.__globeWake = () => { until = performance.now() + 500; if (!drawing) draw(); };
    });

    let latest = null;
    const waiters = new Set();
    let lastDrag = Promise.resolve();
    const cdp = await page.context().newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      latest = { n: (latest?.n ?? 0) + 1, jpeg: Buffer.from(data, 'base64') };
      for (const w of [...waiters]) w(latest);
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 40, everyNthFrame: 2 });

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
        async ([n, a]) => {
          window.__globeWake();
          return JSON.parse(JSON.stringify(await window.__gevVoiceCommands.runner(n, a) ?? null));
        },
        [name, args],
      ),
      // Drags the picture by (dx, dy) pixels, one drag at a time.
      drag(dx, dy) {
        const drag = lastDrag.then(async () => {
          // Centred on the picture: starting at its centre drifts towards a pole on every sideways drag.
          await page.evaluate(() => {
            window.__globeWake();
            // 1 is off in Cesium. Otherwise a drag this short keeps the globe spinning after the release.
            window.__godsEyeView.viewer.scene.screenSpaceCameraController.inertiaSpin = 1;
          });
          const at = (f) => page.mouse.move(300 + dx * f, 300 + dy * f);
          await at(-0.5);
          try {
            await page.mouse.down();
            for (let i = 1; i <= 6; i++) { await at(i / 6 - 0.5); await sleep(25); }
          } finally {
            await page.mouse.up();
          }
        });
        lastDrag = drag.catch(() => {});
        return drag;
      },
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
