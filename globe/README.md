# Globe on the glasses

Explore the [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) (GEV) globe from the Ray-Ban Display glasses. You fly around, switch on planes and satellites, follow the plane nearest you, and look places up by name.

The laptop runs GEV, unchanged, in a hidden 600×600 Chrome. A small server sends the newest picture to the glasses and turns each button into a call to GEV. The glasses load one page from that server over Tailscale Funnel, behind a secret URL. This works like `bridge/`.

Credit: GEV is by Bilawal Sidhu. Its code is MIT. Its map and flight data have their own terms. Check them before you share anything.

## Status

On this laptop:

- The automated tests pass.
- Every button was used on the real globe in a 600×600 Chrome.
- About 10 to 18 pictures per second on an RTX 4070 while the picture moves.

Not tried yet:

- Anything on the glasses.
- Tailscale Funnel.
- Ctrl+C closing the hidden Chrome.

Answer these on the first run. Write the answers here. No URLs.

- [ ] Do swipes move the globe in fly mode? Does Enter open the menu?
- [ ] How many pictures per second, at home and on mobile data? How long from swipe to movement?
- [ ] Can you read the globe outdoors? Is `Night vision` or `Noir` easier to see?
- [ ] Does "Nearest plane" ask for your location? Does it find the right plane?
- [ ] Does the place name field open the keyboard or dictation?

## Setup (once)

You need Node 24.14 or newer (or 26), Chrome, and a real GPU. Tailscale is not installed yet. Do the Tailscale steps in [bridge/README.md](../bridge/README.md), section Setup. They are the same here.

Run every command in this file from the repo root (the folder that contains `globe`).

Install GEV next to this repo. It is already done on this laptop. These commands download and run third-party code. The install reported known vulnerabilities in GEV's packages. That is one more reason never to expose port 4180.

```powershell
git clone https://github.com/bilawalsidhu/gods-eye-view.git C:\claude\gods-eye-view
git -C C:\claude\gods-eye-view checkout a824c57fe1b701c99b1cd227db0544fe90ccad2c
npm --prefix C:\claude\gods-eye-view ci
```

Install the globe server:

```powershell
npm --prefix globe install
```

Do not add API keys to GEV. Anyone with the glasses URL could then cause spending.

## Start

Open three PowerShell windows. Start them in this order.

1. GEV, on port 4180:

```powershell
npm --prefix C:\claude\gods-eye-view run dev -- --port 4180 --strictPort
```

2. The globe server. It opens the hidden Chrome and listens on port 8788:

```powershell
npm --prefix globe start
```

It prints `Globe ready (<graphics card>)`, then a line like `https://<your-funnel-host>/<token>/`. Swap in your real Funnel host. That is your URL. If it says GEV is not running, start window 1 first.

3. Funnel:

```powershell
tailscale funnel 8788
```

Test it first on your phone over mobile data. A wrong token must give a 404.

## Connect the glasses

Do this once. In the Meta AI app go to App Settings, then Apps, then Web Apps, then Connect Web App. Paste the URL and Save.

## Use it

The page starts with the menu open. Choose `Fly` to hide the menu and fly. In fly mode, swipes move the globe. Enter opens the menu again.

| Button | What it does |
|---|---|
| Zoom in, Zoom out | Moves the camera closer or farther. |
| Tilt | Tilts the view. Press again to look straight down. |
| World | Lets go of any followed plane and shows the whole Earth. |
| Planes, Military, Satellites, Quakes | Switches that layer on or off. |
| Nearest plane | Finds the plane nearest to you and follows it. |
| Cockpit | Enters the cockpit of the followed plane. Press again to leave. |
| Look | Cycles the look: Night vision, Thermal, Noir, Normal. |
| What's this? | Names the selected thing, or the first thing in view. |
| Place name, Go | Flies to the place you type or dictate. |
| Fly | Hides the menu. |

Good to know:

- From far out, swipes turn the Earth. Tilt says "Zoom in to tilt".
- While a plane is followed, swipes from far out circle the plane. World lets go of it.
- "Nearest plane" asks for your location. If there is none, it uses the middle of the map.
- If GEV cannot do something, you see its reason on the screen.

## Known limits

- The laptop must stay awake.
- The open menu covers the map credits. Fly mode shows them.
- `Offline` can take up to about 50 seconds to appear when the link hangs.
- Swiping `up` at the North Pole flips the picture.
- The bridge can use Funnel too. Running both at once is untested.

## Stop

Press Ctrl+C in all three windows. Press it in the globe window to close the hidden Chrome. The URL stops working at once.

## Rotate the token

If the URL leaks, delete `globe/.token` and start the globe server again. You get a new URL. Paste it into the Meta AI app again.

```powershell
Remove-Item globe\.token
```

## Update the GEV pin

GEV's command runner is an internal handle, not a documented API. An update can break it. That is why GEV is pinned to one commit. To move the pin, check out the new commit, then run `npm ci` and the check. GEV must be running on port 4180 for the check.

```powershell
git -C C:\claude\gods-eye-view checkout <new-commit>
npm --prefix C:\claude\gods-eye-view ci
npm --prefix globe run check
```

The check fails if Chrome uses software drawing, if any action fails, or if it shows fewer than 8 pictures per second. It also rewrites `globe/dev/frame.jpg`. Then update the commit in this file.

Run the automated tests with:

```powershell
npm --prefix globe test
```

## Security model

1. **Secret URL is the only lock.** The token is 256 random bits, so nobody can guess it. Anyone with the URL can see and steer the globe. They cannot reach files, GEV's settings, or the rest of the laptop through it. Keep the URL out of screenshots and chats.
2. **Only port 8788 is exposed.** Both servers listen on `127.0.0.1`. GEV has no login, so never run Funnel on port 4180.
3. **Off by default.** The globe answers only while all three windows run.
4. **Your location.** "Nearest plane" sends your location to your laptop. GEV then asks its flight and map providers about that area.
5. **Third-party code.** GEV and its packages run on your laptop. Stay on the pinned commit.

Never commit `globe/.token`. It is in `.gitignore`. This repo is public.
