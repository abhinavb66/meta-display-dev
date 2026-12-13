# God's Eye View on the Glasses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Explore the real [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) (GEV) globe from the Ray-Ban Display glasses: fly around, switch on planes and satellites, follow the plane nearest you, and look places up by name.

**Architecture:** The laptop runs GEV unmodified and opens it in a hidden 600×600 Chrome. A small server in `globe/` sends the newest picture to the glasses and turns a fixed list of commands into calls to GEV's own command runner. The glasses load one page from that server over Tailscale Funnel, behind a secret URL, the same way as `bridge/`.

**Tech Stack:** Node ESM (`.mjs`), `node:http`, `node --test`, `playwright-core` (drives the installed Chrome), plain HTML/CSS/JS. GEV needs Node 24.14+ or 26; this laptop has 26.14.

**Spec:** No separate spec. The request was "allow me to explore this on my glasses". The decisions below are the spec and need the user's review.

## Design decisions

| Decision | Why | Rejected |
|---|---|---|
| Laptop renders, glasses show pictures | Meta's docs don't mention WebGL or any GPU or memory limit, and GEV is a heavy 3D app (about 105 MB of JS heap when idle). This laptop has an RTX 4070. | **GEV directly in the glasses browser.** Even if WebGL works there, its UI is built for a mouse and a big screen, and exposing it would put a server with no login on the internet. GEV's README asks for an authentication proxy for remote access. |
| Drive GEV through `window.__gevVoiceCommands.runner(name, args)` | These are the actions behind GEV's voice and search box. They work without any AI key and return plain-English errors. | Simulated mouse clicks: fragile. Forking GEV: a large, fast-moving codebase to maintain. |
| Load GEV with `?embed=1` | GEV's own globe-only mode. It hides panels, the HUD, the welcome screen and the intro. | Custom CSS injection. |
| Long-poll JPEGs | Meta's docs don't mention WebSocket, MJPEG, video or WebRTC. `fetch` is known to work. Asking for one frame at a time adapts to the speed of the link. | WebRTC video. Consider it only if Task 5 shows this is too choppy. |
| Pin GEV to commit `a824c57fe1b701c99b1cd227db0544fe90ccad2c` | The command runner is an internal handle, not a documented API, so an update can break it. | Tracking `main`. |

**Left out:** GEV voice, public cameras, radio, time scrubbing, stories, turning your head to look around, running without the laptop. Each can be added later as a command.

## Global Constraints

- The repo is public. Never commit a token, a `ts.net` host name, a location or an API key. `globe/.token` is gitignored.
- Copy no GEV code or assets into this repo. GEV lives in its own clone at `C:\claude\gods-eye-view`.
- Both servers listen on this machine only. GEV uses port `4180` (its default `4173` collides with `testing/`). The globe server uses `8788` (the bridge uses `8787`). Only `8788` is ever exposed.
- Run GEV without API keys. If paid keys are added later, anyone holding the glasses URL can cause spending.
- Keep the map credits visible in the picture. The map providers require them.
- Glasses UI: black background, `<meta name="viewport" content="width=device-width, initial-scale=1">`, real `<button>`s with a visible focus ring, body text at least 20px, no page scroll.
- `playwright-core` is the only new dependency.
- One PR for the whole project, one commit per task. The user merges it.

## Review Focus

1. **Laptop sleeps or a server stops mid-flight:** keep the last picture, show `Offline`, recover without a reload (Task 4).
2. **Location permission denied or slow:** "Nearest plane" uses the map centre instead of failing (Tasks 2 and 4).
3. **Many quick swipes:** they must not pile up and keep moving the globe after the wearer stops (Task 4).
4. **Action can't be done** (Cockpit with no plane followed, flight feed down): show GEV's reason, never silence (Task 2).
5. **Several slow requests at once, or a client that disconnects while waiting:** the server keeps answering and no waiters leak (Task 3).

## File structure

```
globe/
  globe.mjs            # Owns hidden Chrome: frames out, GEV actions in
  check.mjs            # Laptop check: GPU used? frame rate? do the actions work?
  commands.mjs         # Glasses command -> GEV action(s) -> one line of text
  server.mjs           # Secret URL, page, frames, commands
  public/index.html    # Glasses page
  dev/mock.mjs         # Same server with a fake globe, for page tests
  dev/frame.jpg        # One captured picture for the mock
  test/commands.test.mjs
  test/server.test.mjs
  test/page.test.mjs
  package.json  README.md
```

`globe/server.mjs` imports `loadOrCreateToken` and `tokenMatches` from `../bridge/token.mjs`. That file has no dependencies.

---

### Task 1: Hidden globe on the laptop (go / no-go)

This proves the risky part before any glasses work.

**Files:** Create `globe/package.json`, `globe/globe.mjs`, `globe/check.mjs`, `globe/dev/frame.jpg`. Modify `.gitignore` (add `globe/node_modules/`, `globe/.token`).

**Interfaces:**
- Produces: `startGlobe({ url, headless = true, onExit }) -> Promise<Globe>`
- `Globe.renderer: string` (the WebGL renderer name)
- `Globe.frame(after: number, { waitMs = 10000, signal } = {}) -> Promise<{ n: number, jpeg: Buffer } | null>`: the newest frame at once if `n > after`, else waits for one. `null` on timeout or abort.
- `Globe.call(name: string, args: object) -> Promise<object>`: GEV's result, through a JSON round trip
- `Globe.isEnabled(layerId: string) -> Promise<boolean>`
- `Globe.camera() -> Promise<{ lat, lon, alt, heading, pitch } | null>` in degrees and metres; `null` when the camera has no position
- `Globe.close() -> Promise<void>`

- [ ] **Step 1: Install GEV.** This downloads third-party code and runs its install scripts, so get the user's OK first.

```powershell
git clone https://github.com/bilawalsidhu/gods-eye-view.git C:\claude\gods-eye-view
```
```powershell
git -C C:\claude\gods-eye-view checkout a824c57fe1b701c99b1cd227db0544fe90ccad2c
```
```powershell
npm --prefix C:\claude\gods-eye-view ci
```

- [ ] **Step 2: Start GEV and leave it running**

```powershell
npm --prefix C:\claude\gods-eye-view run dev -- --port 4180 --strictPort
```
Expected: `http://localhost:4180/?embed=1` in normal Chrome shows a globe with no panels.

- [ ] **Step 3: Create `globe/package.json`.** `"private": true`, `"type": "module"`, scripts `start` = `node server.mjs`, `check` = `node check.mjs`, `test` = `node --test`. Run `npm --prefix globe install playwright-core`.

- [ ] **Step 4: Implement `startGlobe` in `globe/globe.mjs`**
  - Launch `chromium` with `channel: 'chrome'` and args `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --force_high_performance_gpu`. Viewport 600×600, scale factor 1.
  - Open `${url}/?embed=1`, then wait up to 60 s for `window.__gevVoiceCommands?.runner` and `window.__godsEyeView`.
  - Frames: CDP `Page.startScreencast` with `{ format: 'jpeg', quality: 60, everyNthFrame: 2 }`. Acknowledge every frame. Keep only the newest, numbered from 1.
  - `isEnabled` reads `__godsEyeView.dataManager.isEnabled(id)`. `camera` reads `__godsEyeView.styleManager.getCameraState()`.
  - Call `onExit(reason)` if the page crashes or Chrome closes, but not after `close()`.

- [ ] **Step 5: Write `globe/check.mjs`.** It prints the renderer, then runs each action below, prints its `ok` and `error`, and prints frames per second over the 5 s after the first pan. It saves the last picture to `globe/dev/frame.jpg`, and exits 1 if any action fails or the renderer contains `SwiftShader`.

```js
const CHECKS = [
  ['zoom_to_globe', {}],
  ['move_camera', { motion: 'pan', direction: 'left', mode: 'once' }],
  ['fly_to_location', { query: 'Golden Gate Bridge', waitForArrival: true }],
  ['move_camera', { motion: 'pan', direction: 'up', mode: 'once' }],
  ['move_camera', { motion: 'tilt', pitchDeg: -35 }],
  ['adjust_camera_zoom', { direction: 'out', amount: 'medium' }],
  ['set_visual_style', { style: 'surveillance' }],
  ['set_visual_style', { style: 'normal' }],
  ['select_nearest_aircraft', { layerId: 'flights', locationId: 'sf' }],
  ['control_cockpit', { action: 'enter' }],
  ['control_cockpit', { action: 'exit' }],
  ['set_layer_visibility', { layerId: 'satellites', enabled: true }],
  ['get_entity_context', { scope: 'auto', limit: 1 }],
  ['stop_tracking', {}],
  ['zoom_to_globe', {}],
];
```

- [ ] **Step 6: Run it and decide**

Run: `npm --prefix globe run check`
Expected: the renderer names the NVIDIA or Intel GPU, every action is `ok`, at least 8 frames per second, and `frame.jpg` shows a globe with readable map credits.

If not:
  - `SwiftShader` or under 8 fps: retry with `headless: false`. If that fixes it, make it the default and say in the README that a Chrome window stays open.
  - Only whole-globe panning is refused: implement the four pans in `globe.mjs` as a 150 px mouse drag from the centre.
  - No map credits in the picture (GEV's clean view may hide them): after load, inject CSS that shows `#cesium-credits` and `#gev-credits`.
  - Anything else: stop and tell the user. Don't start Task 2.

- [ ] **Step 7: Commit** `feat(globe): run God's Eye View in a hidden Chrome`

---

### Task 2: Commands

**Files:** Create `globe/commands.mjs`. Test `globe/test/commands.test.mjs`.

**Interfaces:**
- Consumes: `Globe.call`, `Globe.isEnabled`, `Globe.camera`
- Produces: `createCommands(globe) -> run({ cmd, lat?, lon?, text? }) -> Promise<{ ok: boolean, text: string } | null>`. `null` means the command is unknown or its input is invalid. It never rejects.

| `cmd` | GEV action | `text` on success |
|---|---|---|
| `left` `right` `up` `down` | `move_camera {motion:'pan', direction:cmd, mode:'once'}` | `''` |
| `in` `out` | `adjust_camera_zoom {direction:cmd, amount:'medium'}` | `''` |
| `tilt` | `move_camera {motion:'tilt', pitchDeg}`: `-35` if the current pitch is below −60, else `-89` | `''` |
| `world` | `stop_tracking {}`, then `zoom_to_globe {}` | `''` |
| `flights` `military` `satellites` `earthquakes` | `set_layer_visibility {layerId:cmd, enabled: !isEnabled(cmd)}` | `Planes on` / `Planes off`; also `Military`, `Satellites`, `Quakes` |
| `nearest` | `select_nearest_aircraft {layerId:'flights', latitude, longitude}` from `lat`/`lon`, or from `camera()` if both are absent; if `camera()` is null, fail with `No location` | `UAL123 · 35,000 ft · 12 km` (parts GEV returns as null are left out) |
| `cockpit` | `control_cockpit {action:'enter'}`; if the last successful cockpit command entered, `{action:'exit'}` | `Cockpit` / `Outside view` |
| `look` | `set_visual_style`, cycling `surveillance`, `thermal`, `noir`, `normal` | `Night vision`, `Thermal`, `Noir`, `Normal` |
| `what` | `get_entity_context {scope:'auto', limit:1}` | `selected.name`, else `visible[0].name`, else `Nothing here. Try zooming in.` |
| `go` | `fly_to_location {query: text}`, trimmed, 1–160 characters | the result's `label`, else the query |

- [ ] **Step 1: Write the failing tests.** The fake globe records calls and returns queued results.

```js
test('pan maps to one move_camera call', async () => {
  const g = fake(); await createCommands(g)({ cmd: 'left' });
  assert.deepEqual(g.calls, [['move_camera', { motion: 'pan', direction: 'left', mode: 'once' }]]);
});
test('layer toggles from its current state', async () => {
  const g = fake({ enabled: ['flights'] });
  assert.deepEqual(await createCommands(g)({ cmd: 'flights' }), { ok: true, text: 'Planes off' });
  assert.deepEqual(g.calls[0], ['set_layer_visibility', { layerId: 'flights', enabled: false }]);
});
test('nearest formats feet and km', async () => {
  const g = fake({ results: [{ ok: true, label: 'UAL123', aircraft: { callsign: 'UAL123', altitudeM: 10668, distanceKm: 12.3 } }] });
  assert.equal((await createCommands(g)({ cmd: 'nearest', lat: 37, lon: -122 })).text, 'UAL123 · 35,000 ft · 12 km');
});
test('nearest without a location uses the map centre', async () => {
  const g = fake({ camera: { lat: 10, lon: 20, pitch: -89 } });
  await createCommands(g)({ cmd: 'nearest' });
  assert.deepEqual(g.calls[0][1], { layerId: 'flights', latitude: 10, longitude: 20 });
});
test('GEV refusals reach the wearer', async () => {
  const g = fake({ results: [{ ok: false, error: 'No aircraft is tracked' }] });
  assert.deepEqual(await createCommands(g)({ cmd: 'cockpit' }), { ok: false, text: 'No aircraft is tracked' });
});
test('a failed cockpit entry is retried as enter, not exit', async () => {
  const g = fake({ results: [{ ok: false, error: 'x' }, { ok: true }] });
  const run = createCommands(g); await run({ cmd: 'cockpit' }); await run({ cmd: 'cockpit' });
  assert.deepEqual(g.calls.map((c) => c[1].action), ['enter', 'enter']);
});
test('a thrown error becomes text', async () => {
  const g = fake(); g.call = async () => { throw new Error('boom'); };
  assert.deepEqual(await createCommands(g)({ cmd: 'in' }), { ok: false, text: 'The globe did not respond' });
});
test('unknown or invalid input returns null and calls nothing', async () => {
  const g = fake(), run = createCommands(g);
  for (const b of [{}, { cmd: 'constructor' }, { cmd: 'go', text: '  ' }, { cmd: 'go', text: 'a'.repeat(161) },
    { cmd: 'nearest', lat: 91, lon: 0 }, { cmd: 'nearest', lat: 5 }]) assert.equal(await run(b), null);
  assert.equal(g.calls.length, 0);
});
```
Also add: `nearest with no location and no camera says No location`, `what prefers the selected item's name and falls back to the nearest visible one`, `tilt goes to -35 from straight down and to -89 from oblique`, `look cycles through four styles and back`, `cockpit exits after a successful enter`, and `nearest`, `world` and `go` all reset cockpit to `enter`.

- [ ] **Step 2: Run** `npm --prefix globe test`. Expected: FAIL, cannot find `commands.mjs`.
- [ ] **Step 3: Implement `createCommands`.** A failed result's text is its `error`, else `That didn't work`.
- [ ] **Step 4: Run** `npm --prefix globe test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(globe): map glasses commands to globe actions`

---

### Task 3: Server

**Files:** Create `globe/server.mjs`. Test `globe/test/server.test.mjs`. Modify `.github/workflows/test.yml`.

**Interfaces:**
- Consumes: `startGlobe`, `createCommands`, `loadOrCreateToken(path)`, `tokenMatches(expected, given)`
- Produces: `createServer({ token, globe, run, publicDir }) -> http.Server`

| Request | Answer |
|---|---|
| Wrong or missing token, unknown route | `404`, empty body |
| `GET /<token>` | `301` to `/<token>/` |
| `GET /<token>/` | `index.html` |
| `GET /<token>/frame?after=N` | `200 image/jpeg` with header `X-Frame: <n>`, or `204` if nothing new within 10 s |
| `POST /<token>/do` with a JSON body | `200 {ok, text}`; `400` for bad JSON or when `run` gives `null`; `413` over 4 KB |

Every response has `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, as in `bridge/server.mjs`.

- [ ] **Step 1: Write the failing tests** with a stub globe, in the style of `bridge/test/server.test.mjs`: `rejects bad tokens`, `redirects token without slash`, `serves the page`, `frame returns the jpeg and its number`, `frame with nothing new is 204`, `do returns the command result`, `do rejects unknown commands, bad JSON and big bodies`, and:

```js
test('a disconnected frame request is cancelled', async () => {
  const ac = new AbortController();
  const p = fetch(`${base}/${token}/frame?after=99`, { signal: ac.signal }).catch(() => {});
  const { signal } = await waiting;          // the stub resolves this when frame() is called
  const aborted = once(signal, 'abort');
  ac.abort(); await p; await aborted;        // the test times out if the server doesn't pass it on
});
test('a command is answered while frames are waiting', async () => {
  const ac = new AbortController();
  for (let i = 0; i < 4; i++) fetch(`${base}/${token}/frame?after=99`, { signal: ac.signal }).catch(() => {});
  assert.equal((await post('do', { cmd: 'in' })).status, 200);
  ac.abort();
});
```

- [ ] **Step 2: Run** `npm --prefix globe test`. Expected: FAIL, cannot find `server.mjs`.
- [ ] **Step 3: Implement `createServer` and the start-up code**
  - Load `globe.mjs` with a dynamic `import()` inside the start-up code only, so tests and CI don't need `playwright-core`.
  - Options: `--port` (default `8788`) and `--gev` (default `http://localhost:4180`). Listen on `127.0.0.1`. Token file: `globe/.token`.
  - On success print `Globe ready (<renderer>)` and `Open https://<your-funnel-host>/<token>/ (run: tailscale funnel 8788)`.
  - If GEV isn't reachable, print `God's Eye View is not running at <url>` and exit 1. If the port is in use, say so and exit 1. On `onExit`, print the reason and exit 1. On Ctrl+C, close Chrome.
- [ ] **Step 4: Add a CI step** named `Globe` that runs `node --test globe/test/*.test.mjs`.
- [ ] **Step 5: Run** `npm --prefix globe test`. Expected: PASS. Then start it for real and open the printed path on `http://127.0.0.1:8788`. The page isn't there until Task 4, but `/<token>/frame?after=0` must show the globe.
- [ ] **Step 6: Commit** `feat(globe): serve frames and commands behind a secret URL`

---

### Task 4: Glasses page

**Files:** Create `globe/public/index.html`, `globe/dev/mock.mjs`, `globe/test/page.test.mjs`, and a baseline PNG under `testing/baselines/win32/`.

**Interfaces:**
- Consumes: the Task 3 routes
- Produces: `mock.mjs` serves the real page at `http://127.0.0.1:8798/dev/` using token `dev`, `dev/frame.jpg` as frame 1, and a `run` that answers `{ ok: true, text: cmd }`

**Behaviour:**
- The picture fills the 600×600 screen. A status line at the top (`aria-live="polite"`) shows the latest command text, `Working…`, or `Offline`.
- **Menu (open at start).** A panel along the bottom with real buttons at least 72px high. The browser's own spatial navigation moves the focus. `Zoom in` has focus on load. The picture shifts up while the menu is open so its centre stays visible.

| | | | |
|---|---|---|---|
| Zoom in | Zoom out | Tilt | World |
| Planes | Military | Satellites | Quakes |
| Nearest plane | Cockpit | Look | What's this? |
| Place name (text input, two columns) | | Go | Fly |

- **Fly mode.** The `Fly` button hides the menu and focuses the full-screen element `#view` (`role="application"`, labelled `Globe. Arrows move, Enter opens the menu`). Arrows pan the globe, with `preventDefault`. Enter reopens the menu with `Zoom in` focused, and must not also click it. The status line shows `Enter: menu` for 3 s.
- **Frames.** One `frame?after=<last>` request at a time, the next one right after the answer. Show each picture through an object URL and revoke the old one. Pause while `document.hidden`.
- **Pans** are sent at most every 250 ms. Swipes in between are dropped, not queued.
- **Nearest plane** asks `navigator.geolocation` (`timeout: 10000`, `maximumAge: 60000`). On any error it sends the command without coordinates.
- **Offline.** Show `Offline` after 3 failed requests in a row, keep the last picture, retry every 2 s, clear it on the first success.
- Server text is written with `textContent` only.

- [ ] **Step 1: Write `globe/dev/mock.mjs`** using `createServer`.
- [ ] **Step 2: Write the failing tests** in `globe/test/page.test.mjs`: `playwright-core`, installed Chrome, 600×600, `--enable-spatial-navigation`, requests observed or faked with `page.route`. Skip the whole file when `playwright-core` can't be imported, so CI stays dependency-free.
  - `Fly then ArrowLeft sends {cmd:"left"}`
  - `ten quick arrow presses send at most two pans` (pressed within 250 ms; after 1 s the count is unchanged)
  - `Enter in fly mode opens the menu and sends nothing`
  - `denied location sends nearest without coordinates`
  - `granted location sends its coordinates`
  - `three failed frames show Offline, keep the picture, and recover`
  - `a refusal's text is shown as text` (answer `<b>No plane</b>`, expect that literal text)
  - `frame requests never overlap`
- [ ] **Step 3: Run** `npm --prefix globe test`. Expected: the page tests FAIL.
- [ ] **Step 4: Implement `globe/public/index.html`.** Take the colours and focus style from `bridge/public/index.html`.
- [ ] **Step 5: Run** `npm --prefix globe test`. Expected: PASS.
- [ ] **Step 6: Run the display checks.** Start `node globe/dev/mock.mjs`, then:

```powershell
npm --prefix testing test -- http://127.0.0.1:8798/dev/ --grep-invert HTTPS
```
Expected: all pass, except that the first run fails once to write the baseline. Look at that PNG before committing it. `--grep-invert HTTPS` skips a check that a local address can't pass.

- [ ] **Step 7: Try it on the laptop with the real globe.** Use every button once at 600×600.
- [ ] **Step 8: Commit** `feat(globe): glasses page with fly mode and menu`

---

### Task 5: On the glasses

**Files:** Create `globe/README.md`.

- [ ] **Step 1: Write `globe/README.md`** in the style of `bridge/README.md`: what it is, setup (Task 1 Step 1 plus Tailscale), the three windows to start, connecting the glasses, stopping, rotating the token, updating the GEV pin (run `npm --prefix globe run check` afterwards), and credit to GEV (MIT code; its data has separate terms). Security notes:
  - Anyone with the URL can see and steer the globe. They can't reach files, GEV's settings, or the rest of the laptop through it.
  - "Nearest plane" sends your location to your laptop. GEV then asks its flight and map providers about that area.
- [ ] **Step 2 (user): Install Tailscale** and turn on HTTPS certificates and Funnel (`bridge/README.md`, Setup). It isn't on this laptop yet.
- [ ] **Step 3 (user): Start three windows**

```powershell
npm --prefix C:\claude\gods-eye-view run dev -- --port 4180 --strictPort
```
```powershell
npm --prefix globe start
```
```powershell
tailscale funnel 8788
```

- [ ] **Step 4 (user): Open the URL on the phone over mobile data first.** A wrong token must give a 404.
- [ ] **Step 5 (user): Connect it.** Meta AI app > App Settings > Apps > Web Apps > Connect Web App. Paste the URL.
- [ ] **Step 6 (user): Try it and write the answers in the README's Status section.** No URLs.
  - Do swipes move the globe in fly mode, and does Enter open the menu?
  - Roughly how many pictures per second, at home and on mobile data? How long from swipe to movement?
  - Is the globe readable outdoors? Is `Night vision` or `Noir` easier to see?
  - Does "Nearest plane" ask for location and find the right plane?
  - Does the place name field open the keyboard or dictation?
- [ ] **Step 7: Tune from the answers.** If it's choppy, lower the JPEG quality in `globe.mjs` from 60 to 40, then use 480×480 frames. If it's still under 3 pictures per second, stop and discuss video streaming.
- [ ] **Step 8: Commit** `docs(globe): setup and first results on the glasses`, then open the PR.
