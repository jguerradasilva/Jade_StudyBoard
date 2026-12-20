# 032. Google sign-in in the desktop web panes

- Status: accepted
- Date: 2026-12-20
- Brief reference: MVP 5, ADR 004 (capture approach), ADR 012 (Android capture scope), ADR 024
  (study browser), ADR 031 (study music)

## Context

The owner could not sign in with Google in the assistant pane of the study browser: Google
answered with its page "Couldn't sign you in. This browser or app may not be secure"
(`accounts.google.com/v3/signin/rejected`). ADR 004 and ADR 024 already listed this as a risk.
It is now a fact, seen on the owner's machine.

Google refuses to sign people in inside embedded browsers as a matter of policy. It tells an
embedded Chromium apart from Chrome by more than one signal, and does not publish which. The
three web panes of the desktop app (lesson, assistant, music) are the same kind of embedded
Chromium, with one session between them, so the refusal applies to all of them. It matters
most where Google is the only way in: Gemini and YouTube Music. Claude and ChatGPT also sign in
with an e-mail address.

What the app can do about it:

- **A. Leave the pane.** Open the page in the system browser, where Google signs in as usual.
  Always works. The cost: the chat is then in another window, not beside the lesson.
- **B. Go by another name on Google's sign-in pages.** Other Electron applications that embed
  sites with Google sign-in present a user agent without the `Chrome/…` token on
  `accounts.google.com`, and report that Google then serves the sign-in as to a browser it does
  not know. This is a workaround, not something Google supports: it can stop working without
  notice, and it cannot be tested from the build machine, which has no Google account and no
  route to Google.
- **C. Sign in through the system browser and bring the session back.** Not possible: the
  cookies of the system browser are not the app's to read, and a sign-in flow that hands a
  token back needs an application registered with each site.

The owner chose A and B together.

## Decision

**The sign-in name (B).** On pages of `https://accounts.google.com`, and only there, a web pane
goes by the user agent of its Chromium without the `Chrome/…` token (and, as everywhere,
without the names of the app and of Electron). Two mechanisms carry it:

- The capture session rewrites the `User-Agent` header of main-frame requests to that host and
  drops the `sec-ch-ua` browser hints. This covers the first request also when a site redirects
  to the sign-in.
- Each page of the session sets its user agent as a main-frame navigation starts
  (`did-start-navigation`): the sign-in name when the navigation goes to the sign-in host, the
  browser's own name otherwise. This is what scripts of the page read.

When the name changes is part of the decision, because the alternatives were tried and are
unsafe in Electron 45:

- Setting it from `will-navigate` or `will-redirect` crashes the main process, and so does
  `did-redirect-navigation`.
- Setting it while a page is loading makes Chromium load that page again. On the way *into* the
  sign-in this is harmless and is used once: a page of the sign-in host reached by a redirect
  commits under the browser's own name, is given the sign-in name, and loads again. On the way
  *back* it would be a bug: the return address carries a one-time code, and asking for it twice
  can void the sign-in. So the own name is given back only as the next navigation starts or
  once the page of the other site has finished loading. The request that returns to the site,
  and that page until it has loaded, therefore still carry the sign-in name.

Nothing else about the pane changes. The page is not read and no script is run in it. Other
Google pages (Gemini, YouTube Music, search) are ordinary sites and see the browser's own name.

**The way out (A).** Every pane has an "Open this page in the system browser" button. The
address is the pane's own, as the main process holds it; the renderer only names the pane. On a
page of the sign-in host the button opens the page the user came from, since a sign-in page out
of its flow is of no use. Only `http` and `https` addresses are handed to the system.

**The notice.** While a pane shows Google's refusal page (the sign-in host with
`/signin/rejected` in its path), the app shows a notice above it: what happened, that an e-mail
sign-in on the site is the way around it where the site has one, and the button of A. In the
music pane the text says that music plays without signing in. The app knows the refusal by the
address alone, which Chromium tells about any tab.

**Android** is not changed. The WebView of the import flow has the same limit from Google; a
page that needs a Google sign-in is brought in as pasted text there (ADR 012). The assistant
chat on Android is the assistant's own app (ADR 022), where the sign-in is the system's.

## Consequences

- Whether B gets a person signed in is **not verified**. What is tested, against a stand-in for
  the sign-in host: the name each request and page goes by, that it changes only on that host,
  that the return to the site is asked for once, and the notice. The owner tests the real thing.
- B works against a rule Google states. If Google closes it, A and the e-mail sign-in remain,
  and the notice already says so. No further workaround is planned: the app does not pretend to
  be a browser it is not beyond dropping one token.
- A popup-style Google button (a small window that reports back to the page that opened it)
  still cannot complete: panes never open windows (ADR 004), the address loads in the same
  view. Sites usually fall back to a full-page flow. If one does not, A is the way.
- The session keeps the sign-in, as before: one sign-in holds for the three panes.
- One more rule on the capture session (a request filter for one host). No new dependency, no
  data-model change.
