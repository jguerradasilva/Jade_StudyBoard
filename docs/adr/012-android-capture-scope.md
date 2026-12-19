# 012. Android capture scope in MVP 1

- Status: proposed
- Date: 2026-12-19
- Brief reference: F5, F6, F7, F8, F9, F10, F23, F26 (also ADR 004, ADR 006, ADR 010)

## Context

ADR 004 plans the Android capture with `react-native-webview` and `react-native-view-shot` and
leaves full-page screenshots and cross-origin iframes to the spike. The Android spike has not run
on a device yet. Issue #26 needs a capture that works now and can grow later. The desktop
capture also had drafting and storage rules in its main process that Android needs too.

## Decision

- **Script and checks.** The core extraction script runs in the main frame when the user taps
  Capture. Its answer comes back in one `postMessage`, tagged with a one-time request id. Answers
  over 8 MB are ignored rather than split into chunks: core's limits keep a real capture far
  below that. Core validates the answer (`assembleCapture`) as on the desktop.
- **Frames.** The capture covers the main frame only. Android cannot inject into cross-origin
  frames. Their text is missing, and the screenshot and pasted text are the fallbacks.
- **Images.** No image bytes are sent from the phone yet. The review screen says so when the page
  has images, and offers the screenshot instead.
- **Screenshot.** "Include a screenshot" captures the visible area of the WebView as JPEG,
  downscaled to a long edge of 1568 px. Full-page tiles wait for the spike.
- **Browser.** The WebView keeps cookies and storage between sessions (the user's sign-in). It
  gets no file access and no new windows. Only http(s) top-level navigation is allowed
  (`isAllowedCaptureNavigation`, now in core).
- **Consent.** The first capture of a site asks first, with the robots.txt result, exactly as
  on the desktop (F23). The check runs before the script reads anything.
- **Shared drafting.** The one-request-at-a-time drafter, storing a capture with its drafts, and
  drafting again are core view models (`createDrafter`, `draftFromCapture`,
  `regenerateDrafts`). Both apps call them.
- **Pending capture.** A capture waiting for review stays in memory only, as on the desktop.

## Consequences

- F6 and F7 on Android are best effort in MVP 1: text of the main frame and one visible-area
  screenshot. This is weaker than the desktop. Strict parity (F26) for images, iframes and
  full-page screenshots needs the Android spike results and a later decision.
- The behaviour on a real phone is not verified: sign-in persistence, the bridge, the
  screenshot, and pages with flip cards still have to be checked on a device.
