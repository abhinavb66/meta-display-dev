import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { server } from '../dev/mock.mjs';

const pw = await import('playwright-core').catch(() => null);
const jpeg = readFileSync(new URL('../dev/frame.jpg', import.meta.url));

describe('glasses page', { skip: !pw && 'playwright-core is not installed' }, () => {
  let browser, url;
  before(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${server.address().port}/dev/`;
    browser = await pw.chromium.launch({ channel: 'chrome', args: ['--enable-spatial-navigation'] });
  });
  after(async () => {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  });

  // Opens the page in its own context; `sent` collects the body of every command.
  async function open(t, { geolocation, routes = {}, prepare } = {}) {
    const context = await browser.newContext({ viewport: { width: 600, height: 600 }, geolocation });
    t.after(() => context.close());
    await context.grantPermissions(geolocation ? ['geolocation'] : []); // an empty list denies everything
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const sent = [];
    page.on('request', (r) => { if (r.url().endsWith('/do')) sent.push(r.postDataJSON()); });
    for (const [glob, handler] of Object.entries(routes)) await page.route(glob, handler);
    await prepare?.(page);
    await page.goto(url);
    const status = (text) => page.waitForFunction((s) => document.getElementById('status').textContent === s, text);
    const press = (name) => page.getByRole('button', { name, exact: true }).click();
    const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.textContent);
    return { page, sent, status, press, focused };
  }

  test('every button sends its command', async (t) => {
    const { page, sent, status, press, focused } = await open(t);
    assert.equal(await focused(), 'Zoom in');
    await page.getByRole('textbox', { name: 'Place name' }).fill(' Paris ');
    const buttons = {
      'Zoom in': 'in', 'Zoom out': 'out', Tilt: 'tilt', World: 'world',
      Planes: 'flights', Military: 'military', Satellites: 'satellites', Quakes: 'earthquakes',
      'Nearest plane': 'nearest', Cockpit: 'cockpit', Look: 'look', "What's this?": 'what', Go: 'go',
    };
    for (const [name, cmd] of Object.entries(buttons)) { await press(name); await status(cmd); }
    assert.deepEqual(sent, Object.values(buttons).map((cmd) => (cmd === 'go' ? { cmd, text: 'Paris' } : { cmd })));
  });

  test('Go without a place name asks for one', async (t) => {
    const { sent, status, press, focused } = await open(t);
    await press('Go');
    await status('Enter a place name');
    assert.equal(await focused(), 'place');
    assert.deepEqual(sent, []);
  });

  test('Fly then ArrowLeft sends {cmd:"left"}', async (t) => {
    const { page, sent, status, press, focused } = await open(t);
    await press('Fly');
    await status('Enter: menu');
    assert.equal(await focused(), 'view');
    assert.equal(await page.locator('#menu').isVisible(), false);
    const request = page.waitForRequest('**/do');
    await page.keyboard.press('ArrowLeft');
    await request;
    assert.deepEqual(sent, [{ cmd: 'left' }]);
    assert.equal(await focused(), 'view');
  });

  test('ten quick arrow presses send at most two pans', async (t) => {
    const { page, sent, press } = await open(t);
    await press('Fly');
    // Dispatched inside the page so a slow machine can't stretch them past 250 ms.
    await page.evaluate(() => {
      for (let i = 0; i < 10; i++) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    const count = sent.length;
    assert.ok(count >= 1 && count <= 2, `${count} pans`);
    await sleep(1000);
    assert.equal(sent.length, count);
    const request = page.waitForRequest('**/do');
    await page.keyboard.press('ArrowUp');
    await request;
    assert.deepEqual(sent.at(-1), { cmd: 'up' });
  });

  test('an answered pan still blocks the next one for 250 ms', async (t) => {
    const { page, press } = await open(t);
    await press('Fly');
    // The page's clock is frozen and its answers are instant, so machine speed doesn't matter.
    const counts = await page.evaluate(async () => {
      let now = performance.now(), sent = 0;
      performance.now = () => now;
      const real = window.fetch;
      window.fetch = async (path, ...rest) => {
        if (path !== 'do') return real(path, ...rest);
        sent++;
        return { ok: true, json: async () => ({ ok: true, text: '' }) };
      };
      const press = async () => {
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await new Promise((r) => setTimeout(r)); // the answer is handled before this resolves
        return sent;
      };
      const seen = [await press()];
      now += 249; seen.push(await press());
      now += 2; seen.push(await press());
      return seen;
    });
    assert.deepEqual(counts, [1, 1, 2]);
  });

  test('only one more pan goes out while one is unanswered', async (t) => {
    const waiting = [];
    const { page, sent, status, press } = await open(t, { routes: { '**/do': (route) => { waiting.push(route); } } });
    await press('Fly');
    await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 3; i++) { await sleep(300); await page.keyboard.press('ArrowRight'); }
    assert.deepEqual(sent, [{ cmd: 'left' }, { cmd: 'right' }]);
    await waiting[0].fulfill({ json: { ok: false, text: 'Blocked' } });
    await status('Blocked'); // the page has read the answer
    const request = page.waitForRequest('**/do');
    await page.keyboard.press('ArrowUp');
    await request;
    assert.deepEqual(sent, [{ cmd: 'left' }, { cmd: 'right' }, { cmd: 'up' }]);
  });

  test('Enter in fly mode opens the menu and sends nothing', async (t) => {
    const { page, sent, press, focused } = await open(t);
    await press('Fly');
    await page.keyboard.down('Enter');
    await sleep(350); // the menu ignores clicks for 300 ms after opening
    await page.keyboard.down('Enter'); // a held key repeats, now on the focused button
    await page.keyboard.up('Enter');
    assert.equal(await page.locator('#menu').isVisible(), true);
    assert.equal(await focused(), 'Zoom in');
    await press('Fly');
    // The glasses may deliver one tap as keydown and then click.
    await page.evaluate(() => {
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      document.activeElement.click();
    });
    assert.equal(await focused(), 'Zoom in');
    assert.deepEqual(sent, []);
  });

  test('denied location sends nearest without coordinates', async (t) => {
    const { sent, status, press } = await open(t);
    await press('Nearest plane');
    await status('nearest');
    assert.deepEqual(sent, [{ cmd: 'nearest' }]);
  });

  test('granted location sends its coordinates', async (t) => {
    const { sent, status, press } = await open(t, { geolocation: { latitude: 51.48, longitude: 0 } });
    await press('Nearest plane');
    await status('nearest');
    assert.deepEqual(sent, [{ cmd: 'nearest', lat: 51.48, lon: 0 }]);
  });

  test('an unanswered location prompt sends nearest without coordinates', async (t) => {
    const { page, sent, status, press } = await open(t, { prepare: async (page) => {
      await page.clock.install();
      await page.addInitScript(() => { Geolocation.prototype.getCurrentPosition = () => {}; });
    } });
    await press('Nearest plane');
    await status('Working…');
    assert.deepEqual(sent, []);
    await page.clock.fastForward(12000);
    await status('nearest');
    assert.deepEqual(sent, [{ cmd: 'nearest' }]);
  });

  test('a newer command drops a nearest that still waits for its location', async (t) => {
    const { page, sent, status, press } = await open(t, { prepare: (page) => page.addInitScript(() => {
      Geolocation.prototype.getCurrentPosition = (resolve) => { window.found = () => resolve({ coords: { latitude: 1, longitude: 2 } }); };
    }) });
    const found = () => page.evaluate(async () => { window.found(); await new Promise((r) => setTimeout(r, 100)); });
    await press('Nearest plane');
    await press('World');
    await status('world');
    await found();
    assert.deepEqual(sent, [{ cmd: 'world' }]);
    // Fly mode and a pan are no reason to drop it.
    await press('Nearest plane');
    await press('Fly');
    await page.keyboard.press('ArrowLeft');
    await found();
    await status('nearest');
    assert.deepEqual(sent.slice(1), [{ cmd: 'left' }, { cmd: 'nearest', lat: 1, lon: 2 }]);
  });

  test('three failed frames show Offline, keep the picture, and recover', async (t) => {
    let mode = 'up', failed = 0;
    const answer = (route, n) => route.fulfill({ body: jpeg, contentType: 'image/jpeg', headers: { 'X-Frame': String(n) } });
    const { page, status } = await open(t, { routes: { '**/frame?*': (route) => {
      if (mode === 'up') { mode = 'down'; return answer(route, 5); }
      if (mode === 'down') return ++failed % 2 ? route.abort() : route.fulfill({ status: 502 });
      if (route.request().url().endsWith('?after=0')) return answer(route, 1);
      // Nothing new: leave the request waiting, as the server does.
    } } });
    await page.waitForFunction(() => document.getElementById('pic').naturalWidth === 600);
    const kept = await page.locator('#pic').getAttribute('src');
    await status('Offline');
    assert.equal(failed, 5); // the three under way fail as one, then two lone retries
    assert.equal(await page.locator('#pic').getAttribute('src'), kept);
    assert.equal(await page.evaluate(() => document.getElementById('pic').naturalWidth), 600);
    mode = 'restarted'; // the laptop is back and counts frames from 1 again
    await status('');
    assert.notEqual(await page.locator('#pic').getAttribute('src'), kept);
  });

  test("a refusal's text is shown as text", async (t) => {
    const { page, status } = await open(t, { routes: { '**/do': (r) => r.fulfill({ json: { ok: false, text: '<b>No plane</b>' } }) } });
    await page.keyboard.press('Enter');
    await status('<b>No plane</b>');
    assert.equal(await page.locator('#status *').count(), 0);
  });

  test('an older picture never replaces a newer one', async (t) => {
    const waiting = new Map();
    const answer = (route, n) => route.fulfill({ body: jpeg, contentType: 'image/jpeg', headers: { 'X-Frame': String(n) } });
    const { page } = await open(t, { routes: { '**/frame?*': (route) => {
      const after = Number(new URL(route.request().url()).searchParams.get('after'));
      if (after === 0) return answer(route, 1);
      waiting.set(after, route);
    } } });
    const asked = async (after) => { while (!waiting.has(after)) await sleep(10); return waiting.get(after); };
    const [first, second] = [await asked(1), await asked(2), await asked(3)];
    const src = () => page.locator('#pic').getAttribute('src');
    const before = await src();
    await answer(second, 3);
    await page.waitForFunction((old) => document.getElementById('pic').src !== old, before);
    const newer = await src();
    await answer(first, 2);
    await asked(5); // the page has handled the late answer
    assert.equal(await src(), newer);
  });

  test('three frame requests are under way, each for a different picture', async (t) => {
    let n = 0, waiting = 0, most = 0;
    const afters = [], pending = new Set();
    const { page } = await open(t, { routes: { '**/frame?*': async (route) => {
      const after = new URL(route.request().url()).searchParams.get('after');
      assert.ok(!pending.has(after), `two requests after ${after}`);
      pending.add(after);
      afters.push(after);
      most = Math.max(most, ++waiting);
      await sleep(30);
      waiting--;
      pending.delete(after);
      await route.fulfill({ body: jpeg, contentType: 'image/jpeg', headers: { 'X-Frame': String(++n) } }).catch(() => {});
    } } });
    const setHidden = (hidden) => page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    const more = async () => { const seen = n; while (n < seen + 3) await sleep(10); };
    await more();
    for (let i = 0; i < 5; i++) { await setHidden(true); await setHidden(false); }
    await more();
    await setHidden(true);
    await sleep(300); // lets the request already under way finish
    const paused = afters.length;
    await sleep(300);
    assert.equal(afters.length, paused);
    await setHidden(false);
    await more();
    assert.equal(afters[paused], '0'); // the server may have restarted while hidden
    assert.equal(most, 3);
  });
});
