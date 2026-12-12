# Home Assistant on the glasses

A small web app for the Ray-Ban Display glasses. It shows what's wrong at home and gives you a few buttons to fix it. It talks straight to your Home Assistant (HA) over HTTPS. There is no server in between.

Live at https://abhinavb66.github.io/meta-display-dev/ha/ (it does nothing until you give it a URL with a token, see Setup).

## Status

Tested with automated tests and a local mock HA only. Not verified yet:

- It has never run against the real HA.
- It has never run on the glasses.

Still to do on the HA box. These are tracked in the private home-assistant repo:

- Install the Tailscale add-on, so HA has an HTTPS `*.ts.net` name.
- Deploy the `http:` config: CORS for `https://abhinavb66.github.io`, plus the trusted proxy.
- Create the `glasses` user.

## Setup (once)

1. In HA go to Settings, then People, then Add person. Name it `glasses`. Switch on "Allow person to login", set a username and password, and store the password in a password manager. Leave "Administrator" off.
2. Log in as `glasses`. Go to Profile, then Security, then Long-lived access tokens, and create one. Copy it now, HA shows it only once.
3. Build the app URL. The HA address must be `https://` (or `http://127.0.0.1` for the local mock). This PowerShell line URL-encodes it (placeholder values, swap in your own):

```powershell
$ha = [uri]::EscapeDataString('https://homeassistant.<tailnet>.ts.net')
"https://abhinavb66.github.io/meta-display-dev/ha/#url=$ha&token=<token>"
```

4. In the Meta AI app go to App Settings, then Apps, then Web Apps, then Connect Web App. Paste the URL and Save. The app appears at the bottom of the app grid on the glasses.

## What you see

- **Home:** room temperature and humidity, plants, TVs, the grow light, the cat timer. Plants that are OK or due soon also show a rough watering forecast (`water in ~6d`), fitted from the last few days of soil history.
- **7-day history:** tap (or press Enter on) a room or plant card to see a week-long sparkline with min / max / now; Back returns to Home.
- **Problems:** missed routines, batteries under 20%, offline devices, plants that need water.
- **Controls:** buttons for scenes, scripts and the basil light. Good Night and TVs Off need two taps (tap, then confirm).
- **Ask:** type (or dictate) a command like "turn on the lights" and Send. It runs as the non-admin `glasses` user through HA's local Assist; the reply shows on screen and "Say it" reads it aloud.

## Editing what's shown

Edit `ha/config.mjs`, then push to `main`. Pages redeploys in about a minute. It lists the rooms, plants, TVs, timers and control buttons by entity id.

Watched automations (`watch`) are how Problems spots a missed routine:

```js
{ id: '1793673858789', name: 'Basil light on', graceMin: 15,
  slots: [{ at: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }] }
```

- `id` is the `id:` line of the automation in its YAML. HA matches on that, not on the entity name.
- Each slot is a time `at` (24 hour `HH:MM`) and the `days` it should run. Days are 0 to 6, Sunday is 0.
- If a slot was due more than `graceMin` minutes ago (within the last 7 days) and the automation has not triggered since, it shows under Problems. An id HA does not know shows as not found.

## Developing locally

Run the mock HA from the repo root. Leave it running:

```powershell
node ha/dev/mock-ha.mjs
```

It serves the app and a fake HA on port 8124. Open this URL in Chrome (the token is `dev`):

```
http://127.0.0.1:8124/ha/#url=http%3A%2F%2F127.0.0.1%3A8124&token=dev
```

Run the tests:

```powershell
node --test "ha/test/*.test.mjs"
```

## Live mode (experimental)

Set `live: true` in `ha/config.mjs` to use the HA WebSocket instead of polling. It stays off until the on-device spike confirms WebSockets work on the glasses (the `WebSocket:` line in the footer is that probe).

## Rotate the token

If the URL leaks:

1. In HA, log in as `glasses`, go to Profile, then Security, and delete the token.
2. Create a new one and build a new URL (Setup, steps 2 and 3).
3. Paste it into the Meta AI app again (Setup, step 4).

Once the old token is gone, HA answers 401. On its next poll the app notices, shows `Token rejected` and clears the copy it stored.

## Security model

1. **The URL is the key.** Anyone with it can read states and control the devices the `glasses` user can reach. They can't change HA config, because that user isn't an administrator.
2. **The fragment stays local.** Everything after the `#` is never sent to GitHub or to any server. The page reads it in the browser and removes it from the address bar.
3. **The Meta AI app stores the URL.** That includes the token.
4. **The glasses keep the token.** It is saved in the browser's localStorage on the glasses.
5. **GitHub Pages shares one origin.** Every project under `abhinavb66.github.io` runs on the same origin, so script on any of them can read `localStorage['ha.token']`, and HA's CORS allowance covers them all.
6. **Browser history keeps the full URL.** It records the fragment, token included, when you navigate, before the page strips it.
7. **Keep the URL out of screenshots and chats.** This repo is public. Never commit a real URL or token.

If the URL leaks, rotate the token (see above).
