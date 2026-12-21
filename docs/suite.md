# Jade StudyBoard: the study suite

What the app is after MVP 6, for someone who has not followed the pull requests. The decisions
behind each part are in the ADRs named in brackets; `docs/brief.md` stays the source of truth
for the cards.

## The idea

One app for a study session, with the cards at the centre. A session usually goes: open the
lesson, read and take notes, turn the lesson into questions, review what is due, and now and
then sit a mock exam. Before MVP 4 the app covered the questions and the review; the rest
happened in other windows. The suite brings the rest in, each tool kept small, all of it
local: no backend, no account, no telemetry, and everything syncs through the same folder as
the cards.

## The areas

The same six areas on both apps; only the layout changes (a rail on the desktop, tabs and a
list of tools on Android). On the desktop the rail and the side panel can be put away
together, with a button or Ctrl+B, to give the work the whole window.

| Area | What it holds |
| --- | --- |
| **Board** | The first screen. Today in one place: cards to study, reviews done, minutes of focus, the streak, the agenda of today and what comes next, and shortcuts back to the drafts that wait, the notebook page changed last and the last simulation. Sticky notes sit under it on the desktop and one tap away on Android. It stores nothing of its own. |
| **Cards** | Everything of MVPs 1 to 3: capture from a page, drafting in the style of the exam, triage of drafts, collections, review with FSRS, stats, readiness by exam domain. The **autonomous mode** (ADR 034) does this in one step for the page on show, read as it stands, or for several pages of a course the user ticks: it turns the course's own practice questions into drafts, sets the collection's profile to their style and drafts each lesson with it; everything waits as drafts. Plus the **exam simulation** (ADR 027): choose the collections, the number of questions and the time; a focus mode with no feedback until the end; a report by domain. A simulation never changes the review schedule. A card may carry a **video or audio** with its question and with its explanation (ADR 030): a file the app keeps, or a link to YouTube or to a media file on the web. An export with media files is a zip package, and the sync folder carries the files. |
| **Browser** | On the desktop, the lesson and an assistant chat side by side (ADR 024), with capture from the lesson pane. On Android, the import browser. |
| **Notebook** | Pages of typed text with pen, highlighter and eraser on the same sheet, undo and redo (ADR 029). |
| **Calendar** | Study sessions, exam dates and other entries on a month, next to what each day holds: cards due, reviews done, focus minutes, simulations (ADR 026). |
| **Music** | The playlists of YouTube Music and Spotify the user studies to, saved by pasting their address, and synced (ADR 031). On the desktop YouTube Music plays inside the app, in a web view of the study browser's kind, and keeps playing while the user works in the other areas until they stop it; Spotify entries open in the Spotify app or the browser. On Android every entry opens in the YouTube Music or Spotify app. |

The **Pomodoro timer** is not an area: it sits in the frame, keeps counting while the user
moves around, and its finished focus periods feed the Board and the calendar. **Settings**
holds the language (English and Brazilian Portuguese, ADR 023), the model provider and the
sync folder.

## Models

Three providers, one at a time, chosen in Settings (ADR 028): Anthropic (Claude), OpenAI
(ChatGPT) and Google (Gemini). Each works in two ways:

- **API key**, kept only in the system vault. The app lists the models of the account and
  suggests one.
- **Chat mode** (ADR 022), for someone with a chat subscription and no API credit: the app
  writes the prompt, the user pastes it into the chat and pastes the answer back. On the
  desktop the chat can sit in the second pane of the browser.

The generation profile of the collection goes in every request, whichever the provider.

## Identity

Jade green `#00A86B` as the base colour, the heart drawn by the owner's daughter as the logo
(traced, never redrawn; `docs/brand/`), and a dark frame around a light work surface, after
the Adobe apps. Cards keep their look: inside a card, green means the correct answer and
nothing else.

## What each tool leaves out on purpose

The suite is a set of basic tools, not a replacement for a full editor or planner.

- Notebook: no rich text, images, shapes or handwriting recognition.
- Calendar: no recurrence, invitations or link to an outside calendar.
- Sticky notes: plain text, six colours.
- Exam simulation: multiple choice only, as the cards; no question bank outside the user's own.
- Card media: one item with the question and one with the explanation, files up to 50 MB;
  no images, no recording inside the app, no trimming.
- Music: Spotify does not play inside the app (its web player needs a rights-management
  module the app cannot ship, ADR 031) and the app does not control either service: no
  play, pause or "now playing" of its own, no pause on a Pomodoro break.
- Browser: no extensions, downloads manager or password manager; sign-in to a site happens on
  the site, in a session the app cannot read. Google refuses sign-in inside embedded browsers:
  on its sign-in pages the panes go by a name without the Chrome token, every pane can open
  its page in the system browser, and a notice says so when Google refuses all the same
  (ADR 032).
- Autonomous mode (ADR 034): it reads the page on show as it stands, or several pages of a
  course in one run: at most 40 pages, on the site of the course page only, five seconds
  apart. It never clicks, types or answers a quiz: in a course that plays a module as a set
  of screens, the user moves from screen to screen and has each one read. A page is read
  with the text it holds without showing (the back of a card, a closed section).
  Drafted cards keep one right answer even when the course has "choose two" questions. In the
  chat mode every request of a run is still a prompt to paste. On Android the run lives in
  the browser screen and reads the main frame only (ADR 012): leaving that screen stops it.
- Review: a short sound marks a right and a wrong answer, made by the app itself; a switch in
  Settings turns it off on each device, and the exam simulation stays silent (ADR 033).

## Not verified yet

Stated here so nobody takes them for tested (the pull requests say the same):

- No real request was sent to OpenAI or Gemini: the adapters follow the public documentation
  and are tested against recorded shapes. Prompt quality was tuned on Claude only.
- The Android screens of MVP 4 (notebook drawing, provider settings, timer notifications) were
  type-checked and bundled, not run on a device.
- The macOS keychain path after the rename, and signing in to the assistant sites inside the
  study browser. Whether Google accepts the sign-in under the sign-in name of ADR 032 is not
  verified either: the tests run against a stand-in for Google's sign-in host.
- Answer sounds (ADR 033): how they feel to the ear, and their playback on an Android device.
- Course run (ADR 034): no real course platform was tried (there is no account to try with).
  The walk is tested on a small local course; how a real platform lists its lessons, whether
  its quiz pages show their answers, and what a real model answers to the two new prompts
  (`cq1`, `cs1`) are for the owner to try. A run in the chat mode was not exercised in the app.
  The owner's course player (screens under one address, cards that turn over) was not seen
  from the inside: whether it keeps only the screen on show in the page, and whether its
  cards hold their back in the page before they are turned, decides what one read takes in.
  On Android the run was never executed: its screen was type-checked and bundled, not run on
  a device, so how the WebView reports a page that loads, fails or moves on is not confirmed.
- Card media: YouTube playback in the player (the build machines cannot reach YouTube), a
  real video file played and sought on the desktop, and every media screen on an Android
  device (file picker, players, package export and import, media in the sync folder).
- Music: YouTube Music loading and playing inside the desktop view, Google's sign-in in it,
  playback going on while the view is off the window, and the hand-off of a Spotify entry to
  the Spotify app on each system. The build machines cannot reach either service.

## What could come next

Candidates, not commitments; each would need its own ADR.

1. A device pass on Android and a first real run against OpenAI and Gemini, to close the list
   above.
2. Cards from a notebook page: select text in a page and draft questions from it, with the
   page as the source.
3. Study plan: from an exam date in the calendar and the readiness by domain, suggest what to
   study each day.
4. Recurring calendar entries.
5. Images in notebook pages (screenshots of a lesson).
