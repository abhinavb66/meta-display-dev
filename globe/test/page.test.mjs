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
  async function open(t, { geolocation, routes = {} } = {}) {
    const context = await browser.newContext({ viewport: { width: 600, height: 600 }, geolocation });
    t.after(() => context.close());
    await context.grantPermissions(geolocation ? ['geolocation'] : []); // an empty list denies everything
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const sent = [];
    page.on('request', (r) => { if (r.url().endsWith('/do')) sent.push(r.postDataJSON()); });
    for (const [glob, handler] of Object.entries(routes)) await page.route(glob, handler);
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

  test('presses while a pan is unanswered send nothing', async (t) => {
    const waiting = [];
    const { page, sent, press } = await open(t, { routes: { '**/do': (route) => { waiting.push(route); } } });
    await press('Fly');
    await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 3; i++) { await sleep(300); await page.keyboard.press('ArrowRight'); }
    assert.deepEqual(sent, [{ cmd: 'left' }]);
    const answered = page.waitForResponse('**/do');
    await waiting[0].fulfill({ json: { ok: true, text: '' } });
    await (await answered).finished();
    await sleep(100); // let the page read the answer
    const request = page.waitForRequest('**/do');
    await page.keyboard.press('ArrowUp');
    await request;
    assert.deepEqual(sent, [{ cmd: 'left' }, { cmd: 'up' }]);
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
    const { sent, status, press } = await open(t, { geolocation: { latitude: 37.77, longitude: -122.42 } });
    await press('Nearest plane');
    await status('nearest');
    assert.deepEqual(sent, [{ cmd: 'nearest', lat: 37.77, lon: -122.42 }]);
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
    assert.equal(failed, 3);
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

  test('frame requests never overlap', async (t) => {
    let n = 0, waiting = 0, most = 0;
    const afters = [];
    const { page } = await open(t, { routes: { '**/frame?*': async (route) => {
      afters.push(new URL(route.request().url()).searchParams.get('after'));
      most = Math.max(most, ++waiting);
      await sleep(30);
      waiting--;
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
    assert.equal(most, 1);
  });
});
