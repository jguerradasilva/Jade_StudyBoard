# 031. Study music: YouTube Music and Spotify

- Status: accepted
- Date: 2026-12-20
- Brief reference: MVP 4 (ADR 025), ADR 024 (study browser), ADR 026 (study records), ADR 001
  (licences)

## Context

The owner asked for YouTube Music and Spotify inside the study suite: music at hand while
studying, without leaving the app for another window.

The two services are not alike for an app like this one.

- **YouTube Music** is a web site that plays in an ordinary Chromium, as YouTube does. It needs
  no key and no agreement with the app.
- **Spotify** plays full tracks on the web only through Widevine, the rights-management module
  of the commercial browsers. The Electron the app ships does not have it. Builds of Electron
  that add it exist, but the module is proprietary, has its own signing service, and is not a
  dependency the licence rule of ADR 001 allows. Without it the Spotify web player and its
  embeds play 30-second previews at most.
- Spotify's Web API can control playback on another device (the user's Spotify app), but it
  needs an application registered with Spotify, a sign-in flow in the app, and a paid Spotify
  account on the user's side. The app has no accounts and no backend (brief, privacy).

## Decision

**Saved playlists.** The app keeps a list of addresses the user pastes: a YouTube Music
playlist, album, artist or track, a YouTube video or playlist (YouTube Music plays them, which
covers the long "music to study" streams), and a Spotify playlist, album, track, artist, podcast
or episode. Core reads the address (`musicLinkOf`): HTTPS only, the two services only, and what
is stored is built again from the ids found in it, so tracking parameters and anything else in
the pasted text are dropped. A Spotify URI (`spotify:playlist:…`) is read too. Each entry has a
name, the user's or, without one, what the address is ("Spotify playlist").

A saved playlist is a study item of kind `playlist` (ADR 026), so it syncs like a sticky note:
last writer wins, removal travels. It is added under `syncSchemaVersion` 2, the version that
came with card media (ADR 030): no release was built between the two, so no app reads version 2
without knowing this kind.

**Desktop: a Music area.** The list on one side and, on the other, **YouTube Music in the
app**: a third web view of the study browser's kind (ADR 024), with the same session
(`persist:capture`) and the same rules: sandboxed, no preload, navigation limited to the web,
no downloads, nothing read from the page and no script put into it. Sharing the session means a
Google sign-in made for a lesson or for Gemini also holds for YouTube Music.

- A saved YouTube Music entry opens in that view. The view keeps playing while the user moves
  to the cards or the notebook; the frame shows that music is on and has a Stop button, which
  closes the page (the sign-in stays).
- A saved Spotify entry opens **in Spotify**: the Spotify app when it is installed (through its
  `spotify:` address), otherwise the entry's page in the system browser. The app does not embed
  Spotify.
- A saved YouTube Music entry can also be opened in the system browser, for a user who
  would rather keep the music out of the app.
- Closing the app window ends the music with it.

**Android: a Music screen** with the same list. Every entry opens outside the app, in the
YouTube Music or Spotify app when installed, else in the browser. A web view cannot keep
playing once the app is in the background, and the two apps do that properly. The phone opens
the entry's HTTPS address and lets Android route it: both apps claim their addresses, and
asking the system first whether a `spotify:` handler exists would need a package-visibility
declaration the app has no other use for.

## What is left out, and why

- **Spotify playback inside the app.** It would need Widevine (see Context). Recorded so nobody
  adds a patched Electron without looking at ADR 001 again.
- **Remote control of Spotify** (play, pause, next from the app, through the Web API). Possible
  later: it needs the owner to register an application with Spotify, a sign-in with PKCE whose
  token stays in the system vault like the model keys, and a paid Spotify account. It is a
  feature with an account, so it gets its own ADR.
- **Reading what is playing**, lyrics, or pausing the music when a Pomodoro break starts: all
  need the app to read or drive the page, which the study browser's rules forbid.
- **YouTube Music inside the app on Android.**

## Consequences

- Playing YouTube Music contacts Google, with the user's own sign-in if they made one. It
  happens only when the user opens the Music area or a saved entry. The release notes on data
  say so.
- The Music view is one more Chromium page alive while music plays: memory in the order of a
  browser tab.
- Not verified at the time of writing: YouTube Music playing inside the view (the build
  machines cannot reach it), Google's sign-in inside an embedded view (Google refuses some
  embedded browsers; the study browser has the same open point), playback going on while the
  view is hidden, and the `spotify:` hand-off on each system.
