# Glasses → Home Assistant Monitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 600×600 web app on the Ray-Ban Display glasses that shows the state of the Home Assistant (HA) setup at a glance, lists what's wrong, and runs scenes and scripts with one tap. It works at home first, and later from anywhere.

**Architecture:** A static page in this repo at `ha/`, served by GitHub Pages at `https://abhinavb66.github.io/meta-display-dev/ha/`. It polls HA's REST API (`GET /api/states` every 5 s) and calls services with `POST /api/services/<domain>/<service>`. The HA base URL and a long-lived token for a dedicated **non-admin** HA user arrive once in the URL fragment (`#url=…&token=…`), which the browser never sends to GitHub. The page saves them to `localStorage` and removes them from the address bar. HA gets a valid HTTPS name from the Tailscale add-on on the HA box. Remote use reuses the same URL (see Epic E5).

**Tech Stack:** Plain HTML, CSS and JS ES modules (`.mjs`). No build step and no dependencies. `node --test` for the pure logic. Same visual rules as the root `index.html` starter.

**Spec:** No separate spec. The design was settled in chat on 2026-12-10 and is recorded here. Feature list source: the private `abhinavb66/home-assistant` repo (MEMORY.md, `config/*.yaml`). GitHub issues for every epic, feature and story are linked from the "Issue map" at the end.

## Design decisions (and why)

| Decision | Why | Rejected |
|---|---|---|
| REST polling, not the HA WebSocket API | The glasses' Web Apps docs don't document WebSocket or SSE (same finding as the bridge plan). Polling is proven there. | WebSocket now. It becomes story S6.3 once the spike shows WebSocket works. |
| Static page on GitHub Pages and a token in the URL fragment | The repo already deploys there. The fragment is never sent to any server, and nothing secret is committed. Typing a password on the glasses is impractical. | HA OAuth login on the glasses (too much typing). Hosting the page on HA `/local/` (unauthenticated over Funnel). Proxying through the laptop bridge (the laptop must stay on). |
| Dedicated non-admin HA user `glasses` | A leaked URL can then control devices, but can't change config, read secrets or add integrations. | Reusing the owner account's token. |
| HTTPS via the Tailscale add-on on HAOS | Gives a valid certificate for the HA box. Matches the earlier choice of Tailscale. | DuckDNS with a Let's Encrypt DNS challenge and local DNS overrides. More moving parts, and the router can't do local DNS. |
| Watch automations by their YAML `id` attribute | It's stable and known from the HA repo. Entity IDs are derived from aliases and drift when renamed. | Entity IDs. |
| Home-specific entity lists in `ha/config.mjs` | One file to edit. Entity IDs aren't secret. | Pulling them from HA at runtime: more code, no gain. |

**Open questions the spike (Task 4) answers before E5 is designed:** Does the Meta AI app keep the `#fragment` of a Connect Web App URL? Can the glasses reach a tailnet-only `https://*.ts.net` name while the phone runs Tailscale? Do WebSockets work on the glasses?

## Global Constraints

- **The repo is public.** Never commit an HA token, an HA URL, a tailnet name, an IP or a MAC address. `ha/config.mjs` holds entity IDs and schedule times only. Issue text in this repo follows the same rule. HA-box details go in the private `abhinavb66/home-assistant` repo.
- **The HA repo has its own workflow.** Every change there goes on a `feature/`, `bugfix/` or `chore/` branch and a PR the user merges (its `CLAUDE.md`). Never push to its `master`.
- **CORS.** HA must allow the origin `https://abhinavb66.github.io` via `http: cors_allowed_origins` (HA-repo story S1.2).
- **Tailscale proxy.** With the Tailscale add-on proxying, HA needs `http: use_x_forwarded_for: true` and `trusted_proxies: [127.0.0.1]` (same story).
- **Polling.** `GET /api/states` every 5000 ms while the page is visible. Stop when `document.hidden`, and poll once as soon as it becomes visible again.
- **Glasses UI** (from the starter `index.html` and the bridge): black background, `<meta name="viewport" content="width=device-width, initial-scale=1">`, real `<button>`s, a visible focus ring, no page scroll, body font 28px, tested at 600×600.
- **TV off-states.** `off`, `standby`, `unavailable` and `unknown` all mean "off". A powered-off Roku reports `standby`. Never send `media_player.turn_off` to a TV in one of these states. The app only calls `script.tvs_off`, which already has that guard.
- **Soil moisture scale.** The AY-303Z reads about 92% when saturated, not 100%. Calathea: low below 20%, target 40–60%. Pothos: same thresholds until there's history to say otherwise.
- **Battery low:** below 20%, for any entity with `device_class: battery`.

## Review Focus

1. **HA restarts or Wi-Fi drops.** The app should keep the last data, mark it stale with its age ("updated 2 min ago"), and keep retrying. It must not show a blank screen (Task 2 `fetchStates failure keeps last states`, Task 7 manual check).
2. **Token revoked or wrong.** A `401` should clear the stored setup and show the setup instructions. It must not loop retries against HA's login ban (Task 2 `401 clears credentials and stops polling`).
3. **Sensor `unavailable` or `unknown`.** Show `—`, never `NaN` or `unavailable°F` (Task 5 `rooms show dash for unavailable`).
4. **Weekday-only and weekend-only routines.** The morning YouTube automation has a 05:30 trigger gated to weekdays and an 08:00 trigger gated to weekends. It must not be flagged as missed on days it isn't due (Task 6 `weekend-only time not expected on Wednesday`). The same applies around midnight: a 23:00 run is "yesterday" at 00:30 (Task 6 `yesterday's slot counts after midnight`).
5. **Accidental taps.** Directional focus plus a stray tap can turn off every light. "Good night" and "TVs Off" need a second tap within 3 s (Task 7 `confirm action needs a second tap`).

---

## File structure

```
ha/
  index.html        # Shell, styles, three screens (Home / Problems / Controls), wiring
  setup.mjs         # Read #url/#token once, save to localStorage, strip from the address bar
  hass.mjs          # REST client: fetchStates, callService, polling loop
  config.mjs        # Home-specific entity IDs, watched automations, scene/script buttons
  views.mjs         # Pure functions: rooms, plants, tvs, problems → plain view objects
  test/
    setup.test.mjs
    hass.test.mjs
    views.test.mjs
docs/ha-spike.md    # Results of the Task 4 spike
```

Run every test with `node --test ha/test/` from the repo root.

---

### Task 1: Setup from the URL fragment

**Files:** Create `ha/setup.mjs` and `ha/test/setup.test.mjs`.

**Interfaces:**
- Produces: `readSetup(loc: {hash: string}, storage: Storage, replaceState: (url: string) => void) → {url: string, token: string} | null` and `clearSetup(storage) → void`. The storage keys are `ha.url` and `ha.token`.

- [ ] **Step 1: Write the failing tests**
  - `saves fragment and strips it`: hash `#url=https%3A%2F%2Fha.example.ts.net&token=abc`. The result is `{url:'https://ha.example.ts.net', token:'abc'}`, storage holds both, and `replaceState` is called once with a URL that has no `#`.
  - `falls back to storage`: with an empty hash and storage already filled, the result is the stored pair and `replaceState` is not called.
  - `rejects non-https url`: `#url=http%3A%2F%2Fhomeassistant.local%3A8123&token=x` returns `null` and stores nothing.
  - `trailing slash trimmed`: a `url` ending in `/` is returned without it.
  - `null when nothing`: an empty hash and empty storage return `null`.
- [ ] **Step 2:** Run `node --test ha/test/setup.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement it.** Use `URLSearchParams` on `hash.slice(1)`. Wrap storage access in try/catch, as the starter does. Tests pass a `Map`-backed fake that has `getItem`/`setItem`/`removeItem`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ha): read HA url and token from URL fragment`.

### Task 2: REST client and polling

**Files:** Create `ha/hass.mjs` and `ha/test/hass.test.mjs`.

**Interfaces:**
- Consumes: `{url, token}` from Task 1.
- Produces:
  - `fetchStates({url, token}, fetchFn = fetch) → Promise<Map<string, State>>`, where `State` is HA's `{entity_id, state, attributes, last_changed}`. It throws `AuthError` on 401 and `Error` on any other failure.
  - `callService({url, token}, domain, service, data = {}, fetchFn = fetch) → Promise<void>`.
  - `startPolling(creds, {onStates(map, at: Date), onError(err), onAuthError()}, {intervalMs = 5000, fetchFn, doc = document}) → stop()`.

- [ ] **Step 1: Write the failing tests** (the fake `fetchFn` records calls and returns `{ok, status, json()}`):
  - `fetchStates sends bearer and maps by id`: the request goes to `${url}/api/states` with header `Authorization: Bearer abc`. The map is keyed by `entity_id`.
  - `401 throws AuthError`.
  - `callService posts JSON`: `callService(c,'scene','turn_on',{entity_id:'scene.evening_lights'})` sends `POST ${url}/api/services/scene/turn_on` with that JSON body and `Content-Type: application/json`.
  - `fetchStates failure keeps last states`: a poll succeeds, then the next one fails. `onStates` was called once, `onError` once, and polling continues. Use `intervalMs: 1` and a fake `doc = {hidden:false, addEventListener(){}}`.
  - `401 clears credentials and stops polling`: `onAuthError` is called once and no further fetches happen.
  - `pauses while hidden`: with `doc.hidden = true`, no fetch happens. Dispatching the `visibilitychange` handler with `hidden=false` triggers one fetch.
- [ ] **Step 2:** Run `node --test ha/test/hass.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement it.** Poll with `setTimeout` chaining, not `setInterval`, so slow responses never overlap.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ha): REST client with visibility-aware polling`.

### Task 3: Connection page (also the spike probe)

**Files:** Create `ha/index.html`.

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: `#status` text, one of `Not set up` / `Connecting…` / `Connected · N entities` / `Offline · updated Xs ago` / `Token rejected`. It also includes a `#probe` line that tries `new WebSocket(url.replace(/^http/,'ws') + '/api/websocket')` and prints `WebSocket: ok` (an `auth_required` message arrived) or `WebSocket: failed`.

- [ ] **Step 1:** Build the shell. Copy the starter's `<head>`, styles and focus ring. Add a `<main>` with `#status` and `#probe`. Show setup instructions when `readSetup` returns `null`: "Open this app from the URL with #url=…&token=… once."
- [ ] **Step 2:** Wire `startPolling` to update `#status`. On `onAuthError`, call `clearSetup` and show `Token rejected`.
- [ ] **Step 3: Verify in Chrome.** In DevTools set the viewport to 600×600. Open `ha/index.html#url=<HA https url>&token=<token>` against the real HA (served with `npx serve` or the Pages preview). Expected: `Connected · N entities` and the address bar shows no `#`. Prerequisite: HA-repo stories S1.1 and S1.2 are done.
- [ ] **Step 4: Commit** `feat(ha): connection status page with WebSocket probe`. Push and wait for Pages to redeploy (about 1 min).

### Task 4: Spike on the glasses (manual, no code)

**Files:** Create `docs/ha-spike.md`.

- [ ] **Step 1:** In the Meta AI app, Connect Web App with `https://abhinavb66.github.io/meta-display-dev/ha/#url=…&token=…`. Open it on the glasses at home, with the phone on home Wi-Fi.
- [ ] **Step 2:** Record each answer in `docs/ha-spike.md`, with no URLs or tokens:
  - Q1: Is the fragment kept? (`#status` is not `Not set up`.)
  - Q2: Does the tailnet-only HA name load, with the phone running Tailscale? Is it reachable with Tailscale off?
  - Q3: What does `#probe` say about WebSocket?
  - Q4: Is it still `Connected` with the phone on cellular?
- [ ] **Step 3:** Use the answers to decide:
  - If Q1 is no, design a fallback before going on (one-time token entry screen).
  - If Q2 works on the tailnet only, remote access (E5) is already done through the phone's Tailscale.
  - If Q2 doesn't work, E5 uses Tailscale Funnel with the hardening in S5.2.

  Comment on epic E1 with the outcome.
- [ ] **Step 4: Commit** `docs(ha): glasses connectivity spike results`.

### Task 5: Home screen data (rooms, plants, TVs)

**Files:** Create `ha/config.mjs` and `ha/views.mjs`. Test: `ha/test/views.test.mjs`.

**Interfaces:**
- Produces `config` (default export):
  - `rooms: [{name, temp, humidity}]`, with Bedroom `sensor.zbeacon_th01_temperature` / `_humidity` and Living Room `sensor.zbeacon_th02_temperature` / `_humidity`.
  - `plants: [{name, moisture, low: 20, saturated: 92}]`, with Calathea `sensor.calthea_soil_moisture` and Pothos `sensor.pothos_soil_moisture`.
  - `growLight: 'light.living_room_basil_light'`.
  - `tvs: [{name, entity}]`: Bedroom `media_player.bedroom_roku`, Living room `media_player.living_room_tv`.
  - `timers: ['timer.cat_cartons']`.
- Produces, each taking `(states: Map, cfg)` and returning plain objects:
  - `rooms() → [{name, temp: '73°'|'—', humidity: '48%'|'—'}]`.
  - `plants() → [{name, pct: number|null, label: 'OK'|'Water soon'|'Water now'|'—'}]`. `Water now` is below `low`. `Water soon` is below `low + 10`. Percentages are shown as raw sensor values.
  - `tvs() → [{name, on: boolean, title: string|null}]`.
  - `catTimer(states, now) → string|null`, for example `'42 min left'`, using the `finishes_at` attribute.

- [ ] **Step 1: Write the failing tests:**
  - `rooms show dash for unavailable`.
  - `rounds temperature`: `73.46` gives `73°`.
  - `plant thresholds`: 15 gives `Water now`, 25 gives `Water soon`, 45 gives `OK`, and `unknown` gives `—`.
  - `roku standby is off`.
  - `playing shows media_title`.
  - `cat timer active vs idle`: idle gives `null`.
- [ ] **Step 2:** Run `node --test ha/test/views.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** in `views.mjs`, with the config in `config.mjs`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ha): home screen view model`.

### Task 6: Problems list

**Files:** Modify `ha/config.mjs` and `ha/views.mjs`. Test: `ha/test/views.test.mjs`.

**Interfaces:**
- Config adds:
  - `watch: [{id, name, slots: [{at:'HH:MM', days:[0-6]}], graceMin: 15}]`. Days use JS `getDay()`, where 0 is Sunday.
    - `youtube_wakeup_start`, "Morning cat TV": slots `05:30` Mon–Fri and `08:00` Sat–Sun.
    - `'1793673858789'`, "Basil light on": `07:00` every day.
    - `'1793673917649'`, "Basil light off": `19:00` every day.
  - `ignoreUnavailable: ['switch.living_room_basil_light']`.
- Produces:
  - `problems(states, cfg, now: Date) → [{kind: 'missed'|'plant'|'battery'|'offline', text}]`, in that order.
  - `lastDueSlot(slots, now) → Date|null`: the latest slot at or before `now - graceMin` within the past 7 days.
  - An automation is missed when `lastDueSlot > last_triggered`. Look it up by `attributes.id`.

- [ ] **Step 1: Write the failing tests** (use a fixed `now`):
  - `weekend-only time not expected on Wednesday`: on Wed 09:00 with `last_triggered` Wed 05:30, nothing is flagged.
  - `missed weekday run flagged`: on Wed 09:00 with `last_triggered` Tue 05:30, the result includes "Morning cat TV didn't run".
  - `grace window`: on Wed 05:40 with grace 15, nothing is flagged.
  - `yesterday's slot counts after midnight`: a 23:00 daily slot at 00:30 with `last_triggered` at 22:59 two days ago is flagged.
  - `low battery`: `device_class: battery` with state `12` gives a `battery` problem.
  - `offline list skips ignored`.
  - `plant Water now becomes a problem`.
  - `watched automation missing from HA`: if no entity has that `attributes.id`, the result is an `offline` problem "Morning cat TV not found in HA".
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** `lastDueSlot` and `problems` using local time. Add this comment: `// shortcut: uses the glasses' local time zone, not HA's; fine while both are in the same zone. Upgrade: read time_zone from /api/config.`
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ha): problems list (missed routines, batteries, offline, plants)`.

### Task 7: Screens and controls

**Files:** Modify `ha/config.mjs` and `ha/index.html`. Test: `ha/test/views.test.mjs`.

**Interfaces:**
- Config adds `controls: [{label, domain, service, entity_id, confirm?: true}]`:
  - Scenes, using `scene/turn_on`: `scene.evening_lights`, `scene.living_room_movie_mode`, `scene.bedroom_movie_mode`, `scene.bright_day`, `scene.dim_night`, `scene.party_lights`, `scene.all_off`.
  - Scripts, using `script/turn_on`: `script.good_night` (confirm), `script.cat_cartons`, `script.tvs_off` (confirm).
  - `light/toggle` on `light.living_room_basil_light`.
- Produces `confirmGate(nowMs) → (key) => boolean`: true on the second call with the same key within 3000 ms.

- [ ] **Step 1: Write the failing tests:**
  - `confirm action needs a second tap`: the first call returns false, a second call at +1 s returns true, and a second call at +4 s returns false.
  - `different key resets`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** `confirmGate` in `views.mjs`.
- [ ] **Step 4: Build the UI.**
  - A bottom tab row of three buttons: `Home`, `Problems (N)`, `Controls`.
  - Home: a rooms row, plant cards, TV lines, the cat timer and a basil dot.
  - Problems: a list, or "All good" when empty.
  - Controls: a grid of buttons. A confirm button relabels to "Tap again" for 3 s.
  - After any service call, poll once immediately.
  - Keep `#status` as a small footer line showing staleness.
- [ ] **Step 5: Verify manually.** In Chrome at 600×600, launched with `--enable-spatial-navigation`: arrow keys reach every button, nothing scrolls, and the focus ring is visible. Tapping Evening Lights changes the real lights. Stopping HA's network (unplug or block) shows `Offline · updated Xs ago` with the last data still visible.
- [ ] **Step 6:** Run `node --test ha/test/`. Expected: all PASS.
- [ ] **Step 7: Commit** `feat(ha): home, problems and controls screens`. Then connect the clean URL (with the fragment) in the Meta AI app and check it on the glasses.

### Task 8: Docs

**Files:** Create `ha/README.md`. Modify `ONBOARDING_CHECKLIST.md` (one line under the "Claude Code bridge" section, linking to `ha/README.md`).

- [ ] **Step 1:** Write `ha/README.md`. Cover setup: create the `glasses` non-admin user, make its long-lived token, build the fragment URL, then Connect Web App. Also cover how to rotate the token (delete it in HA and reconnect with a new URL) and the security model: the URL holder controls devices but can't change config, and the fragment is never sent to GitHub. Include no real hostnames.
- [ ] **Step 2: Commit** `docs(ha): setup and security README`.

Epics E5 (remote) and E6 (later) are planned as issues only. They get their own plan once the spike answers Q2 and Q3.

---

## Issue map

Labels: `epic`, `feature`, `story`. Children are linked as GitHub sub-issues. HA-box stories (marked 🔒) live in the private `abhinavb66/home-assistant` repo.

| Epic | Features → stories (plan task) |
|---|---|
| #3 Connect at home | #4 HTTPS: 🔒 HA#17 Tailscale add-on, 🔒 HA#18 CORS and proxy config, 🔒 HA#19 `glasses` user · #5 App connects: #6 (T1), #7 (T2), #8 (T3) · #9 Spike: #10 (T4) |
| #11 Home screen | #12: #13 (T5), #14 (T7) |
| #15 Problems | #16: #17 (T6) · #18: #19 (T6) · #20: #21 (T6) |
| #22 Controls | #23: #24 (T7), #25 (T7), #26 (T8) |
| #27 Remote | #28: #29, 🔒 HA#20 hardening, #30 |
| #31 Later | #32 Assist · #33 feeder watchdog · #34 WebSocket · #35 sparklines · #36 water forecast · #37 icon |

**Build order:** HA#17 → HA#18 → HA#19 → T1 → T2 → T3 → T4 (spike) → T5 → T6 → T7 → T8.
