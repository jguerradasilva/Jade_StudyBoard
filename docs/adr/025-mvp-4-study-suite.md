# 025. MVP 4: Jade StudyBoard, a study suite around the cards

- Status: accepted
- Date: 2026-12-19
- Brief reference: roadmap (MVP 4 is new), D3, D4, D11; fixed rules of CLAUDE.md

## Context

MVPs 1 to 3 are done: cards from web pages, spaced repetition, sync, quality checks, readiness.
The owner asked for a fourth MVP that turns the app into a complete study suite, with a new
name, **Jade StudyBoard**, jade green (`#00A86B`) as the base colour, a logo drawn by the
owner's daughter (a heart, to be kept in exactly its shape), and a refined look with the Adobe
suite as the reference. The owner accepted every recommendation in advance.

The request goes against three things written before, named here so the change is deliberate:

1. The brief describes a flashcards app and lists "scope growing" as a risk. MVP 4 widens the
   product on purpose. The cards stay the centre; every new tool is small and local.
2. The brief and CLAUDE.md name one model provider (the Claude API, D3). MVP 4 adds OpenAI and
   Gemini (ADR 028).
3. "Desktop and Android have the same features." It holds for MVP 4 with one stated exception:
   the two-pane study browser is a desktop layout (ADR 024).

## Decision

**Scope**, in build order. Each block is merged on its own.

1. Study browser on the desktop (ADR 024).
2. The new identity: name, colour, logo, the shell of both apps.
3. Exam simulation: a timed, focused mock exam from the cards (ADR 027).
4. Pomodoro timer, sticky notes and a calendar, on a shared record model (ADR 026).
5. Notebook: pages of text with pen, highlighter and eraser (ADR 026).
6. OpenAI and Gemini, by API key and through their chats (ADR 028).
7. The Board: a home screen that gathers today's work, and the rename of the repository.

**Structure of the suite.** Five areas, the same on both apps: **Board** (home: what is due
today, the next events, the sticky notes), **Cards** (everything of MVPs 1 to 3, plus the exam
simulation), **Browser** (desktop two-pane; on Android the import browser), **Notebook** and
**Calendar**. The Pomodoro timer is not an area: it sits in the frame of the app and keeps
running while the user moves between areas. Settings stays where it is.

**The Board as built.** It is the first screen of both apps. It stores nothing: core reads the
day from the cards, the calendar, the session logs, the simulations and the notebook
(`viewmodels/board.ts`), and each line leads to the screen that owns the data. On the desktop
the sticky notes sit under the day; on Android the Board is the first tab, Review the second,
and the notes are one tap away with the other tools. This moves Review off the first screen of
the Android prototype of MVP 1, on purpose: the Board offers "Review now" whenever cards are due.

**Identity.**

- Name: Jade StudyBoard, on both apps, the installers and the repository. No "Anki", "Claude"
  or "Anthropic" in it (fixed rule).
- The application ids (`io.github.jguerradasilva.jadeflashcards`) and the URL scheme (`jade`)
  do **not** change: a new id is a new app to Windows, macOS and Android, which would orphan the
  data, the vault key and the installed copies of the testers. The desktop keeps its data
  directory by name for the same reason, and the Expo slug stays `jade-flashcards`.
- Logo: the heart, traced from the drawing as a vector outline with no redrawing
  (`docs/brand/`). Its colour may change; its shape does not.
- Colour: jade `#00A86B` is the brand and the primary colour. White on jade does not reach a
  4.5:1 contrast, so text on a jade button is deep ink, and jade text on a light surface uses a
  darker step (`#007A4D`).
- Cards keep their presentation. Inside a card, green means one thing only, the correct answer;
  a selected option, a focus ring or a button next to the options is ink, never jade.
- Look: after the Adobe apps: a dark neutral frame (a slim rail of areas and a dark side
  panel) around a light work surface, compact type, few colours, the accent used sparingly.
  The light work surface keeps the cards and long texts as readable as they are today.

**Rules that do not change.** Local-first, no backend, no accounts, no telemetry; business
rules in core; keys only in the system vault; permissive licences only; multiple choice only;
the generation profile in every request to a model.

## Consequences

- The product is larger to maintain. Each tool is kept basic: the notebook is not a word
  processor, the calendar has no invitations or recurrence, the notes have no rich text.
- The brief, CLAUDE.md, the README and the prototype notes are updated to the new name and to
  the MVP 4 scope; D3 and the requirement list gain the entries of ADR 026 to 028.
- On macOS and Linux the system keychain names its entry after the app. The app therefore
  starts under its old name, which is when the keychain reads it, and takes the new one once it
  is ready, so the stored API key stays readable. Windows ties the key to the user account.
  This path is not tested on a Mac: if it fails there, the key is typed again once; the cards
  and the settings stay either way.
- The repository is renamed last, when everything else is merged; GitHub redirects the old
  address.
