// Hands-off checks for a Meta Ray-Ban Display Web App at 600x600 with directional navigation.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const t = require('./target');

const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const CONTROLS = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable=""], [contenteditable="true"]';

// Opens the app fresh and records console errors, page errors and failed requests.
async function open(page) {
  const problems = [];
  page.on('console', m => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', e => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', r => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  await page.goto(t.url);
  // shortcut: fixed settle time instead of networkidle (apps that poll never go idle); raise it if a slow app flakes.
  await page.waitForTimeout(500);
  return problems;
}

// Tags every visible, enabled control with data-ctl=<index> and returns their descriptions.
function tagControls(page) {
  return page.evaluate(sel => [...document.querySelectorAll(sel)]
    .filter(el => !el.disabled && el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length)
    .map((el, i) => {
      el.dataset.ctl = i;
      return { i, tag: el.tagName.toLowerCase(), type: el.type || '', desc: el.outerHTML.slice(0, 80) };
    }), CONTROLS);
}

const activeCtl = page => page.evaluate(() => document.activeElement?.dataset.ctl ?? null);
const focusCtl = (page, i) => page.evaluate(i => document.querySelector(`[data-ctl="${i}"]`).focus(), i);

// Decodes PNGs in a blank page's canvas, so no image library is needed.
async function pixelStats(context, a, b) {
  const p = await context.newPage();
  const r = await p.evaluate(async ([a, b]) => {
    const load = async b64 => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d');
      g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data;
    };
    const A = await load(a), B = b && await load(b);
    let lum = 0, changed = 0;
    for (let k = 0; k < A.length; k += 4) {
      lum += (0.2126 * A[k] + 0.7152 * A[k + 1] + 0.0722 * A[k + 2]) / 255;
      if (B && Math.max(Math.abs(A[k] - B[k]), Math.abs(A[k + 1] - B[k + 1]), Math.abs(A[k + 2] - B[k + 2])) > 48) changed++;
    }
    return { meanLum: lum / (A.length / 4), changed };
  }, [a.toString('base64'), b?.toString('base64')]);
  await p.close();
  return r;
}

test('viewport meta is set and the page loads without errors', async ({ page }) => {
  const problems = await open(page);
  const vp = await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.content);
  expect(vp, 'missing <meta name="viewport">').toBeTruthy();
  expect(vp).toMatch(/width\s*=\s*device-width/);
  expect(vp, 'Meta: keep browser scaling, omit user-scalable=no').not.toMatch(/user-scalable\s*=\s*(no|0)/);
  expect(problems).toEqual([]);
});

test('served over HTTPS (glasses refuse plain HTTP)', async ({ page }) => {
  test.skip(!t.isUrl, 'local file: check the hosted URL instead');
  const insecure = [];
  page.on('request', r => /^(http|ws):/.test(r.url()) && insecure.push(r.url()));
  await open(page);
  expect(new URL(t.url).protocol).toBe('https:');
  expect(insecure, 'mixed content').toEqual([]);
});

test('no horizontal overflow at 600x600', async ({ page }) => {
  await open(page);
  const w = await page.evaluate(() => document.scrollingElement.scrollWidth);
  expect(w, 'page is wider than the display').toBeLessThanOrEqual(600);
});

test('every control is reachable with arrow keys and on screen when focused', async ({ page }) => {
  await open(page);
  const controls = await tagControls(page);
  test.skip(!controls.length, 'no interactive controls');
  // The glasses give the page initial focus on the first arrow press, like Chromium's spatial navigation.
  let start = await activeCtl(page);
  if (start === null) { await page.keyboard.press('ArrowDown'); start = await activeCtl(page); }
  expect(start, 'no control takes focus from the arrow keys').not.toBeNull();

  const seen = new Set([start]), queue = [start], offscreen = [];
  while (queue.length) {
    const from = queue.shift();
    for (const key of ARROWS) {
      await focusCtl(page, from);
      await page.keyboard.press(key);
      const to = await activeCtl(page);
      if (to === null || seen.has(to)) continue;
      seen.add(to); queue.push(to);
      const r = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());
      if (r.left < 0 || r.top < 0 || r.right > 600 || r.bottom > 600) offscreen.push(controls[to].desc);
    }
  }
  const unreachable = controls.filter(c => !seen.has(String(c.i))).map(c => c.desc);
  expect(unreachable, 'controls arrow keys never reach').toEqual([]);
  expect(offscreen, 'controls not fully on screen after navigating to them').toEqual([]);
});

test('Enter activates each control exactly once', async ({ page }) => {
  await open(page);
  // Text fields open the system composer on the glasses and selects open a picker; Enter is not a click there.
  const controls = (await tagControls(page)).filter(c =>
    !['textarea', 'select'].includes(c.tag) && !(c.tag === 'input' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'image'].includes(c.type)) && !c.desc.includes('contenteditable'));
  const bad = [];
  for (const c of controls) {
    await open(page); await tagControls(page);
    await page.evaluate(() => {
      window.__clicks = 0;
      // Count, and stop links / submits from leaving the page mid-test; app handlers still run.
      document.addEventListener('click', e => { window.__clicks++; e.preventDefault(); }, true);
    });
    await focusCtl(page, c.i);
    await page.keyboard.press('Enter');
    const n = await page.evaluate(() => window.__clicks);
    if (n !== 1) bad.push(`${c.desc} -> ${n} clicks`);
  }
  expect(bad).toEqual([]);
});

test('each control shows a visible focus ring', async ({ page, context }) => {
  await open(page);
  const controls = await tagControls(page);
  const weak = [];
  for (const c of controls) {
    await focusCtl(page, c.i); // focusing scrolls the control into view, as navigating to it would
    const box = await page.locator(`[data-ctl="${c.i}"]`).boundingBox();
    const x = Math.max(0, box.x - 8), y = Math.max(0, box.y - 8);
    const clip = { x, y, width: Math.min(600, box.x + box.width + 8) - x, height: Math.min(600, box.y + box.height + 8) - y };
    if (clip.width <= 0 || clip.height <= 0) { weak.push(`${c.desc} (off screen when focused)`); continue; }
    const on = await page.screenshot({ clip });
    await page.evaluate(() => document.activeElement.blur());
    const off = await page.screenshot({ clip });
    // Approximates WCAG 2.4.13: a clearly changed area at least as big as a 2px ring round the control.
    const need = 4 * (box.width + box.height);
    const { changed } = await pixelStats(context, on, off);
    if (changed < need) weak.push(`${c.desc} (${changed} of ${Math.round(need)} px changed)`);
  }
  expect(weak, 'focus indicator missing or too faint').toEqual([]);
});

test('no WCAG A/AA accessibility violations, including color contrast', async ({ page }) => {
  await open(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(v => `${v.id}: ${v.help} (${v.nodes.map(n => n.target.join(' ')).join(', ')})`)).toEqual([]);
});

test('additive display: screen stays mostly unlit', async ({ page, context }) => {
  await open(page);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // Black is transparent on the glasses; a bright full-screen background washes over the real world.
  const { meanLum } = await pixelStats(context, await page.screenshot());
  expect(meanLum, `average brightness too high (body background ${bg})`).toBeLessThanOrEqual(0.25);
});

test('matches the visual baseline', async ({ page }) => {
  await open(page);
  await expect(page).toHaveScreenshot(`${t.name}.png`);
});
