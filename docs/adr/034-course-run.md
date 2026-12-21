# 034. Course run: an autonomous pass over the pages of a course the user picked

- Status: accepted
- Date: 2026-12-21
- Brief reference: MVP 6, D12, D13, D14, F3, F4, F5, F11, F23, F26; ADR 004 (capture approach),
  ADR 012 (Android capture scope), ADR 016 (quality check), ADR 022 (chat mode)

## Context

The owner asked for an "autonomous mode": the app takes the content of a course and the
questions the course already has, reads the format of those questions, and sets the collection
up so the drafted cards look as much as possible like the questions of the module.

Three earlier decisions stand in the way, and the owner was asked about each before this was
written:

- ADR 004 says "one page is captured per user action; the app never crawls a site", and the
  brief gives that as the answer to course platforms that forbid automated reading.
- The brief says no draft is saved without the user's approval, because a model can draft a
  wrong answer.
- A device in chat mode (ADR 022) has no API key: every request is a paste by the user.

The owner chose: the app walks a list of pages the user ticks; the questions of the course
become draft cards and the model of the style; the style goes into the profile fields that
exist; and the drafts go through a quick triage instead of straight into the collection.

## Decision

### What a course run is

A course run is one pass, started by the user, over pages of one site that the user picked,
for one collection. Core holds all of it (`viewmodels/course-run.ts`); each app gives it a way
to open an address in its capture browser and to read the page on show.

1. **Outline.** With the course page open, a second read-only script (`outline-script.js`, held
   to the same rules and the same test as the extraction script) lists the links of the page.
   Core keeps the links of the same site, drops addresses that look like account actions (sign
   out, delete, purchase, settings) and groups the rest under the heading they stand below.
   Links whose text reads like a quiz or an exercise are marked as question pages; links under
   the address of the course page are ticked to start with. The user changes both.
2. **Walk.** The run opens each ticked address in the capture browser, in the user's own
   session and in view, waits for the page to settle and reads it with the extraction script.
3. **Questions.** The question pages go to the model, which returns the questions they hold as
   draft cards and says, for each, whether the page shows the right answer.
4. **Style.** The questions found go to the model once more, which describes them; the profile
   of the collection is filled from that and from what can be counted.
5. **Drafts.** Each lesson page is drafted with the new profile, through the drafting path
   that exists, and the quality check (ADR 016) runs on its drafts.
6. **Triage.** Everything waits as drafts. One action keeps and saves the drafts no check
   objected to.

### The page on show, by itself

The first thing the mode offers is the smallest run: the page on show, read as it stands. The
owner's course (2026-12-21) plays a module as a set of screens under one address, with cards
that turn over; the owner moves from screen to screen and wants cards from each.

- Nothing is loaded: the run reads the page where the user left it, so what a click of theirs
  revealed is there. The text the page holds without showing (the back of a card, a closed
  section) is read and goes to the model marked as hidden, as in any capture.
- The user says whether the page is a lesson or a page of questions; a title or an address
  that reads like a quiz sets the first guess. The rest of the run is the same: questions
  become drafts and set the profile, a lesson is drafted with it.
- The user names the number of cards for the page, from one to ten; in a run over a list of
  pages the number is the most a lesson gives, and the amount of text decides below it.
- A lesson can be drafted about one part of the page, named by the user (the focus of the
  drafting prompt): reading the same page again with another focus gives cards about another
  part. Each read stores its own capture.
- When such a run ends, the next read is offered at once: the user moves on in the course and
  has the page on show read. The summary says how much text was read and how much of it the
  page did not show.
- On the desktop the address comes from the capture browser, never from the window
  (`course:readPage`). The app still clicks nothing: moving through the screens is the user's.

The list of pages stays for reading several pages in one go.

### The rule that replaces "never crawls" for a course run

ADR 004 keeps its rule for the Capture button. A course run may load pages on its own, within
these bounds, which are core's and are tested there:

- Only addresses the user ticked, only on the site of the course page, at most 40 a run.
- One page at a time, at least five seconds apart, in the visible capture browser. The user can
  stop the run at any moment.
- The run only loads an address and reads the page. It never clicks, types, submits a form,
  answers a quiz or scrolls, and the scripts stay read-only.
- The run stops when a page ends on another site (a sign-in, a paywall) and skips a page that
  does not load or has almost no text. It never retries on its own.
- The site's consent (F23) is asked before the outline is read, with the robots.txt result as
  information, exactly as for a capture.
- It never drives the chat page of an assistant. In chat mode every request of a run is still a
  prompt the user pastes and an answer the user pastes back.

Whether a course platform's terms allow this is the user's call, as in D14: the app gives no
verdict. The setup screen says so, and says that the questions must be the course's practice
questions, never questions of the real exam.

### Questions of the course

- `extractCourseQuestions` (prompt `cq1`) takes the question pages in batches and returns each
  question with its options, the right ones, an explanation, an excerpt and the page it is on.
  The cards pass the same checks as any draft, except the number of options and of right
  answers, which are the question's own ("choose two" comes in as it is, F22).
- A question whose page does not show the answer still gets the model's best answer, and its
  draft carries a quality verdict "weak: the page does not show the answer". The quick triage
  leaves it for the user.
- They are stored as drafts of the capture of their page, so the triage, the source of each
  card and the duplicate check work unchanged.

### Style, in the profile that exists

No field is added to the generation profile.

- Counted by core from the questions: `defaultOptionsPerCard` (the most common number of
  options), `questionLength` (median length of the questions) and `referenceQuestions` (up to
  20, spread over the pages, each with its options and the right ones marked).
- Described by the model (`describeCourseStyle`, prompt `cs1`): `styleInstructions`, which
  names each kind of question found and its share; `questionStyle`; `difficulty`;
  `explanationLength`; `questionLanguage`; and `examDomains`, taken from the module names of
  the outline when they read like domains.
- The profile is applied to the collection at once. The profile it replaces is kept on the
  device (the setting `device.coursePreviousProfile.<collectionId>`, never synced), and the
  summary of the run offers to put it back.
- Drafted cards keep one right answer (prompt `v4` is unchanged). The style request is told so,
  so the instructions describe what the drafter can follow; "choose two" questions of the course
  are in the collection as imported cards only.
- A run without question pages leaves the profile alone.

### Drafting and the quick triage

- A lesson page is drafted from its text only, with no images or screenshots. The number of
  cards follows the amount of text, between 3 and the cap the user sets (10 at most).
- The quality check runs after each page with an API key. In chat mode it is off unless the
  user turns it on, because it costs one more paste a page.
- `keepAllClear` keeps the undecided drafts that have no "weak" verdict. A run offers it over
  all its captures and then saves them (F11). Nothing is saved without that action.

### Platforms

- Desktop: the main process drives the capture pane, and the window shows the run. The run is
  in the Create screen, beside the browser ("Autonomous mode"). The main process keeps the outline
  it read last and a run takes only pages of it: the window says which pages and of what kind,
  never an address. While the pages are read the browser's controls are locked, and a run ends
  if its browser leaves the screen.
- Android: the same run drives the WebView of the browser screen, with the limits of ADR 012
  (main frame only). The run is created by that screen and lives as long as it: its panel
  ("Autonomous mode") takes the place of the capture panel under the page, the address bar and the
  page take no touch while the pages are read, and leaving the screen stops the run, also
  while it drafts. A page that fails to load, or takes more than 45 seconds, is skipped on
  both platforms; the run goes on with the next one.
- The state of a run is in memory and on the device. Nothing about it is synced; the cards it
  leads to sync as any card.

## Consequences

- The app can now load pages without a click for each. The bounds above are the whole of the
  mitigation; the brief's risk table says so. A platform may still object to it, and an account
  may be limited for it: the user decides.
- In chat mode a run is not hands-free: about two pastes for the questions and the style, and
  one for each lesson.
- The questions of a course are third-party content in the user's collection. They are for
  personal study (D14); an exported collection carries them, and sharing it is the user's
  responsibility.
- A wrong answer key can come in when a page hides it. The verdict and the triage are what
  stand between it and the collection.
- Not verified: any real course platform. The walk is tested on a local course made for the
  tests; how a real platform lists its lessons, and whether its quiz pages show their answers,
  is for the owner to try.
