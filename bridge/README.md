# Claude Code bridge

Drive Claude Code on your Windows laptop from the Ray-Ban Display glasses. You dictate a prompt, read the reply, and tap Allow or Deny on every tool use.

It uses the Claude Code login already on this laptop. No API key is needed.

## Status

Tested with automated tests only. Not verified yet:

- It has never run against real Claude.
- It has never run on the glasses.
- Arrow-key (spatial) navigation is untested.

Use the first run checklist at the bottom to find out.

## Setup (once)

Tailscale is not installed yet. Do these steps first:

1. Install Tailscale from https://tailscale.com/download and sign in.
2. In the Tailscale admin console, enable HTTPS certificates and Funnel for this machine.
3. Check that Funnel works, then press Ctrl+C:

```powershell
tailscale funnel 8787
```

It should print `https://<laptop>.<tailnet>.ts.net/` pointing at `http://127.0.0.1:8787`.

Then install the bridge dependencies:

```powershell
cd bridge
npm install
```

## Start

Open two PowerShell windows. In the first, start the bridge. Replace the path with the project Claude should work in.

```powershell
npm start -- --cwd C:\path\to\project
```

In the second, start Funnel:

```powershell
tailscale funnel 8787
```

The bridge prints a line like `https://<your-funnel-host>/<token>/`. Swap in your real Funnel host. That is your URL.

## Connect the glasses

Do this once. In the Meta AI app go to App Settings, then Apps, then Web Apps, then Connect Web App. Paste the URL and Save. The app appears at the bottom of the app grid on the glasses.

## Stop

Press Ctrl+C in both windows. The URL stops working at once.

## Rotate the token

If the URL leaks, delete `bridge/.token` and start again. You get a new URL. Paste it into the Meta AI app again.

```powershell
Remove-Item bridge\.token
```

## Security model

1. **Secret URL.** The URL is `https://<laptop>.<tailnet>.ts.net/<token>/`. The token is 256 random bits, so it can't be guessed. Anyone who sees the URL gets in. Keep it out of screenshots and chats.
2. **Second gate on every action.** Even with the URL, nothing touches the laptop without a tap on Allow. Edits, commands and all other tool uses wait for it. Pending requests auto-deny after 5 minutes.
3. **Off by default.** The bridge only answers while `npm start` and `tailscale funnel` are both running.
4. **Narrow scope.** Claude works only in the `--cwd` folder. The server listens on `127.0.0.1`, so other devices on your Wi-Fi can't reach it directly.

It does not protect against someone who has both the URL and your glasses or phone. Meta's app also stores the URL. If that matters later, add a PIN screen, or use Tailscale without Funnel if the glasses can join a tailnet.

Never commit `bridge/.token`. It is in `.gitignore`. This repo is public.

## First run checklist

- [ ] Tailscale installed, signed in, HTTPS and Funnel enabled.
- [ ] `npm install` done in `bridge/`.
- [ ] Bridge and Funnel running. URL pasted into the Meta AI app.
- [ ] Dictate a prompt on the glasses and get a reply.
- [ ] Allow one tool use. It runs.
- [ ] Deny one tool use. Claude carries on without it.
- [ ] Note anything the polling or the composer does differently on the glasses.
- [ ] Wrong token returns 404. Run this and expect `404`:

```powershell
curl.exe -s -o NUL -w "%{http_code}" https://<your-funnel-host>/wrongtoken/
```
