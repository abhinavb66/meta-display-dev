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

## Then build (iOS)
- [ ] **A Mac with Xcode 26.4 or later.** ⚠ iOS apps can't be built on Windows. If you don't have a Mac, either use Android, or use [Web Apps](https://wearables.developer.meta.com/llms.txt). Web Apps run in the browser on Ray-Ban Display, need only HTTPS hosting, and work from Windows, but they can't use the glasses' camera or microphone.
- [ ] An iPhone on iOS 17.2 or later.
- [ ] **An Apple Developer account**, for signing and your `TeamID`. A free Apple ID is enough to put builds on your own iPhone. It isn't enough for TestFlight or sharing with others.
- [ ] Create a project ([Manage projects](https://wearables.developer.meta.com/docs/develop/dat/manage-projects)). This gives you the `MetaAppID` and `ClientToken`. You don't need them in Developer Mode, but you do once you ship to testers.
- [ ] In Xcode: File → Add Package Dependencies → `https://github.com/meta/meta-wearables-dat-ios`, pinned to a [tagged version](https://github.com/meta/meta-wearables-dat-ios/tags).
- [ ] In `Info.plist`, add the `MWDAT` dict (`AppLinkURLScheme`, `MetaAppID`, `ClientToken`, `TeamID`), `UIBackgroundModes: bluetooth-central`, and `NSBluetoothAlwaysUsageDescription`. Full example: [iOS integration, Step 1](https://wearables.developer.meta.com/docs/develop/dat/build-integration-ios/).
- [ ] Display UI: [Integrate Display (iOS)](https://wearables.developer.meta.com/docs/develop/dat/display-ios/).
- No glasses handy? Use [Mock Device Kit](https://wearables.developer.meta.com/docs/develop/dat/display-simulation/) (`pairGlasses(model: .metaRayBanDisplay)`). It previews the 600×600 display in the iOS Simulator or in Chrome.
- Developer Mode allows only one third-party app to be registered at a time. Registering a new one drops the previous one.

## Limits to know about
- iOS: the App Store doesn't support Device Access Toolkit apps yet. Share builds through release channels instead.
- Release channels: IDV makes your org count as verified (the docs say an org is verified if it has BV *or* at least one admin who passed IDV). Testers you invite don't need to be verified.
- Publishing to Production needs a "verified organization" plus app-ownership attestation. The docs don't say outright whether IDV alone is enough for submission, so check before you plan a public release.
