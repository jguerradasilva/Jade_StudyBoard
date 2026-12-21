# 004. Capture approach on Electron and Android WebView

- Status: proposed
- Date: 2026-12-18
- Brief reference: D12 (also D14, D17, F5–F9, F18, F23)

## Context

Cards are drafted from web content the user is entitled to study. Fetching raw HTML misses content
built by JavaScript, pages behind a sign-in and the hidden side of flip cards, so D12 captures
from a browser inside the app: an embedded browser in Electron and a WebView on Android. The brief
marks hidden content and sign-in as "verify" on both platforms.

Facts checked on 2026-12-18:

- `innerText` skips elements with `display: none`; `textContent` reads them. The back of a flip
  card built with CSS is in the DOM and readable without flipping it.
- Electron can run a script in every frame of a page from the main process, including cross-origin
  iframes. `capturePage` returns the visible area only.
- On Android, a script injected on demand runs in the main frame. `react-native-view-shot`
  captures the visible area of the view.
- Google blocks its sign-in inside embedded browsers.
- The Claude API downsizes very large images, so one screenshot of a long page becomes unreadable.

Not verified yet: whether the target course platform serves lessons inside cross-origin iframes,
whether its flip cards are DOM, canvas or loaded on click, and whether Android can reach iframe
content at all.

## Decision

### One extraction script in core

- A dependency-free script in `packages/core/src/capture/` runs inside a page frame and returns
  plain data: page URL and title, and per frame a list of text blocks and images.
- Each text block has a role (main content, navigation, other), an optional heading, its text and
  a `hidden` flag computed from the rendered style. Open shadow roots are traversed.
- The script does not click, dispatch events, navigate or make network requests. One page is
  captured per user action; the app never crawls a site. (ADR 034 adds one bounded exception:
  a course run, which opens the pages the user ticked on the course's own site.)
- The host validates the returned data with a Zod schema and enforces size limits before use.
- Blocks are labelled generically ("Main content", "Hidden content (3)", "Images (2)",
  "Navigation"). The capture review screen (F9) lets the user keep or cut each one.

### Electron

- A dedicated `WebContentsView` with its own persistent session partition, no preload script,
  `sandbox` on, `contextIsolation` on and `nodeIntegration` off.
- Permission requests are denied, downloads are blocked, and new windows are either loaded in the
  same view or denied.
- The main process runs the extraction script in each frame of the page.
- Images are fetched by the main process through the capture session, so signed-in images work;
  an image that cannot be fetched is clipped from the rendered page instead.
- Screenshots: the visible area, or the full page as viewport-sized tiles. Images are downscaled
  to a long edge of 1568 px before they are sent.

### Android

- `react-native-webview` with the same script, injected in the main frame when the user taps
  Capture. The result returns through `postMessage`, in chunks when large.
- Screenshots of the visible area with `react-native-view-shot`. A full page is a sequence of
  visible-area screenshots, if the spike shows this works.

### Sign-in and consent

- The user signs in by hand inside the embedded browser. Cookies stay in the capture session. The
  app never reads or stores credentials and does not change the user agent to get around a block.
- Before the first capture on a domain, the user confirms the right to use the content for
  personal study (F23). The robots.txt result is shown as information only.

### Captured content is untrusted

- It is never executed and never placed in the system prompt. It is sent in the user turn, clearly
  delimited, after the generation profile.

### Fallbacks and known limits

- Fallbacks, in order: screenshot read by the model, pasted text (F8), share from another app on
  Android (F18).
- Known limits: canvas and video content, content loaded only on interaction, closed shadow roots,
  Google sign-in, and (to be confirmed) cross-origin iframes on Android.

### Acceptance through the spike

This ADR is accepted when `spikes/capture-and-draft/` reports, over five real pages chosen by the
author with a ten-sentence checklist each:

- sign-in with e-mail and password works in Electron and survives a restart;
- at least 95% of checklist sentences are captured, and every flip-card back on the course page
  without the user flipping it;
- at least 90% of content images are captured, including signed-in ones;
- full-page tiles cover the page with no gaps, in under five seconds for ten viewports;
- the captured page cannot reach any app API.

Android results (main-frame coverage within five points of Electron, non-blank screenshots, iframe
reachability) are recorded and decide whether F6 on Android is full or best effort.

## Consequences

- One script and one data shape keep both platforms aligned where the platforms allow it.
- Desktop capture is expected to be stronger than Android capture. If the spike confirms this,
  strict parity for F6 and F7 (F26) needs an explicit decision.
- Not simulating clicks keeps the app within "captured only by a user action" and leaves some
  content to the screenshot or paste paths.
- If a key source cannot be captured at all, D12 is reviewed, as the brief already states.
