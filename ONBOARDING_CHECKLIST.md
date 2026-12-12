# Meta Ray-Ban Display: solo developer onboarding checklist

Sources (checked 2026-12-10): [Onboarding & org management](https://wearables.developer.meta.com/docs/develop/dat/onboarding-and-organization-management/), [Developer account verification](https://wearables.developer.meta.com/docs/develop/verification/), [Identity verification](https://wearables.developer.meta.com/docs/develop/verification/identity/), and Wearables MCP `search_dat_docs` (DAT docs v1.1).

As a solo developer you are the whole "organization": the admin, the only member, and the tester.

## Account (one-time)
- [ ] **Be 18 or older.** Developer Center and Developer Mode are 18+ only.
- [ ] **Sign up** at [Wearables Developer Center](https://wearables.developer.meta.com/). Sign-up sends you to work.meta.com to set up your Managed Meta Account (MMA) and organization. Accept it; you become the org admin.
  - Use your **legal name exactly as it appears on your ID**, or identity verification will fail. You can fix the name later in [Admin Center Directory](https://work.meta.com/admin/employees_manager).
  - The docs tell companies to use their official company name for the org. They don't say what a solo developer should use; your own name is the obvious choice.
- [ ] **Identity verification (IDV), not business verification (BV).** Go to Developer Center → Team → Verification → **Verify my identity**. You need an original, unexpired government photo ID and a live selfie. It's run by Persona and usually takes a few minutes. **Required since Dec 9, 2026 to use Developer Mode at all.**
- [ ] **Designate your test account:** Team → Members → **Connect** on your row → enter the *personal* Meta account email you use in the Meta AI app → Get link → open the link while signed in to that account → accept. Your row should show **Connected**.

## Phone and glasses
- [ ] Check that the Meta AI app and glasses firmware are at or above the versions on [Version dependencies](https://wearables.developer.meta.com/docs/develop/dat/version-dependencies/). Check the glasses version under Devices → gear → General → About → Version.
- [ ] Turn on Developer Mode. In the Meta AI app, signed in to the designated account: Settings → App Info → tap the **App version** number 5 times → toggle Developer Mode on.
- [ ] Ray-Ban Display only: with the glasses on, press **Install** in Dev Mode to put the Device Access Toolkit on the glasses (takes about 5–10 seconds; keep the app open).

## Skip as a solo developer
- Inviting members, team management, Admin Center admin roles.
- Business verification and shared team accounts (BV-only, up to 10 per org).

## Then build (Web Apps, works from Windows)
Web Apps run in the browser on the Ray-Ban Display glasses. They can't use the glasses' camera or microphone; that needs the native toolkit (Android, or iOS on a Mac).
- [ ] **Host over public HTTPS.** HTTP-only URLs don't load on the glasses. GitHub Pages, Vercel, Netlify and Cloudflare Pages all work; GitHub Pages can serve straight from this repo.
  - Starter app (`index.html` in this repo) is live at https://abhinavb66.github.io/meta-display-dev/. Each push to `main` redeploys it in about a minute.
- [ ] Add `<meta name="viewport" content="width=device-width, initial-scale=1">` and size the layout from the viewport. The display is 600×600, but treat that as a size to test at, not a hard-coded layout.
- [ ] Use real buttons and links. The glasses move focus between visible controls with directional navigation, so you don't need a custom focus manager.
- [ ] Test on Windows first: Chrome DevTools at 600×600, plus Chrome started with `--enable-spatial-navigation` (arrow keys + Enter) and the Meta Ray-Ban Display Simulator.
- [ ] **Run the automated checks** before each push: `npm --prefix testing test` (or `-- <page or URL>`). See [testing/README.md](testing/README.md).
- [ ] **Load the app on the glasses:** Meta AI app → App Settings → Apps → Web Apps → **Connect Web App** → paste the HTTPS URL → Save. The app shows up at the bottom of the app grid on the glasses.
- [ ] Optional: a [Meta Wearables app manifest](https://wearables.developer.meta.com/docs/develop/webapps/build/app-icons/) sets the app's icon on the glasses. A favicon doesn't.
- Docs: [Setup](https://wearables.developer.meta.com/docs/develop/webapps/setup/) · [Build](https://wearables.developer.meta.com/docs/develop/webapps/build/overview/) · [Test](https://wearables.developer.meta.com/docs/develop/webapps/test/) · [Release channels](https://wearables.developer.meta.com/docs/develop/webapps/set-up-release-channels/). Ask the Wearables MCP with `search_webapps_docs`.

## Claude Code bridge
- [ ] Optional: drive Claude Code on this laptop from the glasses. Setup and security notes are in [`bridge/README.md`](bridge/README.md).
- [ ] Optional: watch Home Assistant from the glasses (problems and a few controls). Setup and security notes are in [`ha/README.md`](ha/README.md).

## Later: native iOS (needs a Mac)
- Xcode 26.4 needs macOS Tahoe 26.2 or later. Every Apple Silicon Mac (M1 or newer) runs it; Intel Macs, including every Intel Mac mini, mostly don't.
- An iPhone on iOS 17.2 or later, an Apple ID for signing (a paid account only for TestFlight or sharing), then the [iOS integration guide](https://wearables.developer.meta.com/docs/develop/dat/build-integration-ios/).

## Limits to know about
- Web Apps also load through Developer Mode, which the DAT docs say needs identity verification since Dec 9, 2026. The Web Apps docs don't mention verification, so expect it to apply.
- Release channels: IDV makes your org count as verified (the docs say an org is verified if it has BV *or* at least one admin who passed IDV). Testers you invite don't need to be verified.
- Publishing to Production needs a "verified organization" plus app-ownership attestation. The docs don't say outright whether IDV alone is enough for submission, so check before you plan a public release.
