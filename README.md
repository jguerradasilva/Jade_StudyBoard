# Jade StudyBoard

Local-first study suite for professional certification exams, built around multiple-choice cards. Capture a
block of content from a web page, get cards drafted by a model in the style of the exam, approve them, and
review with spaced repetition (FSRS). Around the cards: a Board with the work of the day, a study browser, exam
simulations, a notebook with pen and highlighter, a calendar, sticky notes, a Pomodoro timer and study music
(YouTube Music and Spotify playlists). Same features
on desktop (Electron) and Android (Expo), synced through a file in the user's own cloud folder. Users bring
their own API key (Anthropic, OpenAI or Google), or use the chat of their assistant by copy and paste.

Status: MVPs 1 to 6 are built; the course run of MVP 6 is on the desktop only for now. What is not verified yet is listed in [`docs/suite.md`](docs/suite.md).

- Project brief (source of truth): [`docs/brief.md`](docs/brief.md)
- The suite at a glance: [`docs/suite.md`](docs/suite.md)
- Screens: [`docs/prototype/`](docs/prototype/)
- Architecture decisions: [`docs/adr/`](docs/adr/)
- Release builds: [`docs/release.md`](docs/release.md)
- Instructions for Claude Code: [`CLAUDE.md`](CLAUDE.md)

## Structure

```
packages/core     business logic shared by both apps (schema, FSRS, model clients, capture, sync, view-models)
apps/desktop      Electron app (Workspace layout)
apps/mobile       Expo / React Native app for Android (Focus layout)
docs/             brief, prototype, ADRs
```

## Development

Requires Node 22 and pnpm 10.

```bash
pnpm install
pnpm typecheck        # TypeScript strict, including the core platform boundary
pnpm lint             # ESLint and Prettier
pnpm test             # Vitest in core and in the desktop app, plus the repository scripts
pnpm check:licenses   # dependency licence policy (docs/adr/001-build-and-distribution-strategy.md)
```

Desktop app:

```bash
pnpm --filter @jade/desktop dev        # run the app with hot reload
pnpm --filter @jade/desktop test:e2e   # build the app and run the Electron smoke test
```

On Linux without a display, run the smoke test under `xvfb-run -a`.

`packages/core` may not import Node, Electron, React, React Native or Expo modules; the TypeScript
config and an ESLint rule enforce this. `spikes/` is throwaway code outside the workspace.

Not affiliated with or endorsed by Anthropic, OpenAI or Google. Works with their APIs using the user's own key.
