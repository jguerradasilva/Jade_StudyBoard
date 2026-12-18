# Jade Flashcards

Local-first flashcard app for professional certification study. Capture a block of content from a web page,
get multiple-choice cards drafted by Claude in the style of the exam, approve them, and review with spaced
repetition (FSRS). Same features on desktop (Electron) and Android (Expo), synced through a file in the user's
own cloud folder. Users bring their own Anthropic API key.

Status: MVP 1 in planning.

- Project brief (source of truth): [`docs/brief.md`](docs/brief.md)
- Screens: [`docs/prototype/`](docs/prototype/)
- Architecture decisions: [`docs/adr/`](docs/adr/)
- Instructions for Claude Code: [`CLAUDE.md`](CLAUDE.md)

## Planned structure

```
packages/core     business logic shared by both apps (schema, FSRS, Claude client, capture, sync)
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

Not affiliated with or endorsed by Anthropic. Works with the Claude API using the user's own key.
