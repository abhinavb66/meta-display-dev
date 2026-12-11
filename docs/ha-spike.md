# Glasses spike: does the HA app work on the glasses?

One session on the glasses that answers four questions. The answers decide how remote access gets built (issue #10).

Write answers only. **No URLs, IPs, tailnet names or tokens in this file.** The repo is public.

## Before you start

Do these in order. Each one waits on the one before it.

1. Merge the app PRs so GitHub Pages serves `ha/`. Merge #39 first. The rest of the chain can wait.
2. On the HA box, install the Tailscale add-on (home-assistant #17). Note HA's `https://…ts.net` name.
3. Deploy the `http:` config (home-assistant #21), then restart HA.
4. Create the `glasses` user and its token (home-assistant #19, and `ha/README.md` Setup steps 1 and 2).
5. Build the app URL (`ha/README.md` Setup step 3). Open it on the laptop first. You should see your rooms. If you see `Token rejected` or `Offline · never connected`, fix that before you try the glasses.
6. Connect the web app in the Meta AI app (`ha/README.md` Setup step 4).

## The four questions

Start with the phone on home Wi-Fi, with Tailscale on.

| # | Question | How to tell | Answer |
|---|----------|-------------|--------|
| Q1 | Does the app keep the `#url=…&token=…` part of the link? | You get the app, not the `Not set up` screen. | |
| Q2a | Does HA's `ts.net` name load with Tailscale **on** on the phone? | Rooms show, and the bottom bar starts with `Connected`. | |
| Q2b | Does it still load with Tailscale **off** on the phone (still on home Wi-Fi)? | Same. | |
| Q3 | Can the glasses open a WebSocket to HA? | Bottom bar after a few seconds: `WebSocket: ok` or `WebSocket: failed`. | |
| Q4 | Does it work away from home? | Phone on cellular, Tailscale on. The bottom bar starts with `Connected`. | |

## What each answer decides

- **Q1 no.** The setup link can't carry the token. Build a one-time token entry screen before anything else.
- **Q2a yes and Q4 yes.** Remote access already works through the phone's Tailscale. Epic E5 is mostly done, so close it with a note.
- **Q2a no.** The glasses don't go through the phone's tailnet. Remote access then needs Tailscale Funnel, with the hardening in story S5.2. Don't do that without reading S5.2 first.
- **Q3 ok.** You can turn on live updates: set `live: true` in `ha/config.mjs` (PR #43).
- **Q3 failed.** Leave `live: false`. Polling every 5 s still works.

## Results

Date:
Glasses software version:
Notes (anything odd: slow loads, focus problems, text too small):
