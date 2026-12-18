# 002. Monorepo and core boundary

- Status: proposed
- Date: 2026-12-18
- Brief reference: D18, D20 (also D9, F26)

## Context

Desktop and Android must offer the same features and behave the same way (F26). D18 puts every
business rule in `packages/core`; the apps hold only interface and platform integration. D20
proposes react-native-web in the desktop renderer to reuse Android components, marked "verify".

Facts checked on 2026-12-18:

- The README of `@anthropic-ai/sdk` 1.22.0 lists Node.js 20+, Deno, Bun, Cloudflare Workers and
  browsers as supported, and states that React Native is not supported at this time.
- `react-native-web` 0.22 needs `react` and `react-dom` 19. Expo modules (router, SQLite, secure
  store, WebView) do not run in an Electron renderer, so shared components would have to be pure
  React Native primitives living in a fourth package that D18 does not list.
- D9 gives each platform its own layout. The desktop-only parts (three-pane shell, card table,
  keyboard shortcuts, embedded browser) have no Android counterpart.

## Decision

### Workspace

- pnpm workspaces with `packages/core`, `apps/desktop` and `apps/mobile`. `spikes/` stays outside
  the workspace, with its own `package.json`.
- `node-linker=hoisted` in `.npmrc`, because Metro and electron-builder resolve packages from a
  flat `node_modules`. To be confirmed when each app is scaffolded.
- TypeScript `strict` everywhere, with `noUncheckedIndexedAccess`.

### Core

- Pure TypeScript, consumed as source by Vite (desktop), Metro (Android) and Vitest. No build step.
- Core may not import `node:*`, `electron`, `react`, `react-native` or `expo-*`. Its `tsconfig`
  has no DOM library, and an ESLint rule blocks those imports.
- One exception: the capture script in `capture/` runs inside the captured page, so it is compiled
  with the DOM library. It has no imports.
- Platform capabilities are interfaces in core, implemented by each app:
  - database: Drizzle over a synchronous SQLite driver (`better-sqlite3` in the Electron main
    process, `expo-sqlite` on Android), same schema and migrations from core;
  - clock and randomness (Hermes has no `crypto.getRandomValues` by default; ULIDs need it);
  - HTTP `fetch`;
  - file read and write for export, import and sync.
- The API key is read from the system vault by the app and handed to the core drafting client per
  call. Core never stores or logs it.
- One code path for the Claude API on both platforms. The spike decides which: the official SDK
  with an injected `fetch` if it runs on Hermes, otherwise direct `fetch` on both.
- Besides the folders in the brief (`db`, `schema`, `scheduling`, `claude`, `capture`, `sync`),
  core gets `viewmodels/`: framework-free state for the review session, draft triage and form
  validation. The apps bind these to their own components.

### Desktop process split

- Core runs in the Electron main process (database, drafting client, sync). The renderer talks to
  it through a typed IPC allowlist exposed by the preload script. The renderer never receives the
  API key.

### Interface code (supersedes D20)

- react-native-web is not used. The desktop renderer is React DOM; the Android app is React Native.
- Shared between the two: the core view-models and one module of design tokens (colours, radii,
  spacing from `docs/prototype/README.md`).
- Alternative considered: react-native-web plus a `packages/ui` package. Rejected because the
  reusable set is small (about eight to ten simple components), while the cost is a fourth
  package, bundler aliasing, a React version tied to the Expo SDK, and weaker support for tables,
  hover and keyboard handling on desktop.

### Tests

- Vitest in core carries schema, scheduling, prompts, capture and merge tests.
- One Playwright smoke test for the Electron app and one Maestro smoke test for Android.
- Jest with React Native Testing Library is added only when a mobile component has logic worth
  testing on its own. This is narrower than the test row in the brief.

## Consequences

- Behaviour cannot diverge where it matters: scheduling, validation, drafting and merge run from
  the same code and the same tests.
- A few presentational components are written twice (option row, feedback, rating bar, editor
  fields). Visual drift is possible and is limited by the shared tokens.
- Core needs discipline: anything platform-specific must go through an interface.
- Dropping react-native-web changes a closed decision in the brief (D20, which itself allows this
  after verification) and adds `viewmodels/` to the core structure. Both need the owner's
  confirmation before this ADR is accepted.
