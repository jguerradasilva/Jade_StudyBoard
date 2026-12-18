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

Not affiliated with or endorsed by Anthropic. Works with the Claude API using the user's own key.
