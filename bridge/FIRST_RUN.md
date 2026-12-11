# First run

Do these in order. Nothing here has run against real Claude or on the glasses yet, so write down anything odd.

Run commands from the repo root in PowerShell. Use a throwaway project folder as `--cwd`, not a real one.

## 1. Start the server

```powershell
npm --prefix bridge start -- --cwd C:\path\to\throwaway-project
```

You should see `Claude starts in: <your folder>`, then `Open https://<your-funnel-host>/<token>/ ...`.

If it says `--cwd is not a folder`, fix the path. If it says `Port 8787 is already in use`, the old bridge is still running: close its window, or close whatever else uses the port.

## 2. Wrong token gives 404

```powershell
curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:8787/wrongtoken/
```

You should see `404`. Anything else: stop the bridge and note it.

## 3. Open the page on the laptop

Open `http://127.0.0.1:8787/<token>/` in a browser. Use the token from the printed line. Make the window about 600 by 600 (browser dev tools, device mode).

You should see a status line, a text box and a Send button. No page scrollbars. Press Tab: the focused control gets a white border.

If the page is blank, open dev tools and check the Console and Network tabs.

## 4. Send a trivial prompt

Type `say hello in five words` and press Send.

You should see your text, then Claude's reply, then status `Ready`. No Allow screen should appear.

If it shows an error such as "not logged in", run `claude` once in a normal terminal, log in, then retry. If nothing happens for a minute, check the bridge window for errors.

## 5. Allow an edit

In the throwaway folder, ask: `create a file hello.txt containing hi`.

You should see a full-screen Allow/Deny prompt naming the tool and file. Deny is focused. Press Allow. The file should appear and Claude should say so.

If no prompt appears and the file is made anyway, stop now and note it. That means approval is being skipped.

## 6. Deny an edit

Ask: `create a file nope.txt containing no`. Press Deny.

You should see Claude say it was not allowed, and `nope.txt` must not exist.

## 7. Auto-deny after 5 minutes

Ask for another file edit. Leave the Allow screen alone for 5 minutes.

You should see the prompt disappear on its own and Claude report the edit was denied. The file must not exist.

## 8. Stop

Ask something long, like `count slowly from 1 to 50 in a message`. While it says Working, press Stop.

You should see `Stopped` and the Send box return. Send another prompt to check it still works.

If it hangs on Working, press Ctrl+C in the bridge window and start again.

## 9. Start Funnel

In a second PowerShell window:

```powershell
tailscale funnel 8787
```

It prints your real host. Put it in place of `<your-funnel-host>` in the bridge URL.

Check from outside the laptop, for example a phone on mobile data: open the URL. You should see the page. A wrong token should give a blank 404 page.

## 10. Connect the web app

Meta AI app: App Settings, Apps, Web Apps, Connect Web App. Paste the full URL and Save. Open it from the app grid on the glasses.

You should see the same page. If it fails to load, check the URL ends with `/`, and that both windows are still running.

## 11. Repeat on the glasses

Repeat steps 4, 5, 6 and 8 on the glasses. Dictate the prompts.

Write down:

- Can you reach Send, Allow, Deny and Stop with arrow keys?
- Is the white focus border easy to see?
- Is the text readable? Does anything get cut off?
- Does the status ever say `Offline`?

## 12. Stop everything

Press Ctrl+C in both windows. Then, on the phone or laptop, open the URL again. It must not load.

If it still loads, run `tailscale funnel status` and `tailscale funnel reset`.

## If the URL leaks

Delete `bridge\.token` and start again. Paste the new URL into the Meta AI app.
