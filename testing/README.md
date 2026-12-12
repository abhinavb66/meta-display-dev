# Display app tests

Automated checks for any Meta Ray-Ban Display Web App at 600×600, driven by arrow keys + Enter the way the glasses drive it. It uses Playwright's Chromium with `--enable-spatial-navigation`, plus axe-core. Research and sources: [FINDINGS.md](FINDINGS.md).

## Setup (once)
```powershell
cd testing; npm install; npx playwright install chromium
```

## Run
```powershell
npm --prefix testing test
```
With no argument it tests the starter `index.html`. Pass a page path or an HTTPS URL to test something else:
```powershell
npm --prefix testing test -- bridge/public/index.html
```
```powershell
npm --prefix testing test -- https://abhinavb66.github.io/meta-display-dev/
```
Local paths are served from their own folder at `http://localhost:4173`. Any extra arguments go to Playwright, for example `--update-snapshots` or `--headed`.

## What it checks
| Test | Fails when |
|---|---|
| viewport + load | no `width=device-width` viewport meta, `user-scalable=no`, console errors, uncaught exceptions, failed requests |
| HTTPS | the URL isn't `https:`, or it loads `http:`/`ws:` resources (URLs only; skipped for local files) |
| overflow | the page is wider than 600 px |
| reachability | arrow keys (in a search from the first focused control) never reach a visible control, or a control isn't fully on screen after you navigate to it |
| Enter | Enter on a button, link, checkbox or radio fires 0 or 2+ clicks (text fields and selects are skipped; they open the system composer) |
| focus ring | focusing a control changes fewer pixels than a 2 px ring around it would |
| axe | WCAG 2.0–2.2 A/AA violations, including color contrast |
| additive display | the screen's average brightness is above 25%. Black adds no light, so big bright areas wash over the wearer's view |
| visual baseline | the 600×600 screenshot differs from `baselines/<platform>/<page>.png` by more than 1% |

**New app or intended visual change:** the first run of a new page fails with "snapshot doesn't exist" and writes the baseline. Look at the PNG in `testing/baselines/win32/`, then commit it. After a deliberate UI change, rerun with `-- <page> --update-snapshots`.

Two limits: an app that scrolls vertically on purpose is fine (only horizontal overflow fails). The 25% brightness limit is a rule of thumb; Meta gives no number for it.

## Still needs you on the glasses
The [Test docs](https://wearables.developer.meta.com/docs/develop/webapps/test/) say desktop checks "do not replace device validation". After the harness is green:
- Readability against bright and dark real-world scenes, and how comfortable the focus ring is to see.
- Touchpad and Neural Band feel: spatial order near the display edges, one activation per press.
- Back: the native shell calls `history.back()`. `pushState` history is capped at 5 entries.
- Text fields opening the system composer (keyboard, handwriting, dictation).
- Speech, sensors, location, storage eviction and offline cold start on the real device.
- Optional middle ground: the [Simulator Chrome extension](https://chromewebstore.google.com/detail/jpjlmmodokemlepklkdbimceggpbjcll) shows additive blending over background scenes and runs its own QA checklist. You have to drive it by hand; see FINDINGS.md.
