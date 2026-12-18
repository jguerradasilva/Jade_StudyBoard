# 007. Desktop process model, IPC contract and window security

- Status: proposed
- Date: 2026-12-18
- Brief reference: D9, D18 (also F26; builds on ADR 002, "Desktop process split")

## Context

ADR 002 says that core runs in the Electron main process and that the renderer reaches it through
a typed IPC allowlist. The project rules add: context isolation on, Node integration off, the
capture browser isolated from the app, the API key only in the main process, and no network use
that the user did not ask for. This ADR fixes how the desktop app does that, so every later
desktop feature follows one pattern.

Facts checked on 2026-12-18 in a Linux container with Electron 45.8.2:

- `better-sqlite3` 13.2.0 loads in Electron 45 from its prebuilt binary, with no rebuild step.
- `app.enableSandbox()` together with the `--no-sandbox` switch stops the app from starting
  ("Running as root without --no-sandbox is not supported" in the child processes).
- Without the two switches below, Electron tried to reach `redirector.gvt1.com` (Chromium's
  component updater) at start-up. With them, the request was not seen again.

- `pnpm dev` opens the window from the Vite server (checked through the remote debugging port).

Not verified: Windows and macOS, a packaged app, and hot reload in development.

## Decision

### Processes

- **Main** owns the database (`better-sqlite3`, WAL, in the user data directory), runs core's
  migrations at start-up, and is the only process that will hold the API key and call the Claude
  API. A database written by a newer version of the app stops the start-up with a message; the
  file is not touched.
- **Preload** is one sandbox-compatible CommonJS file. It exposes a single function,
  `window.jade.invoke(channel, input)`, and refuses any channel that is not in the contract.
  `ipcRenderer` never reaches the page.
- **Renderer** is React DOM. It has no Node, no database, no file system and no network. Shared
  code it may import at run time is limited to modules without platform or data access, such as
  `@jade/core/design`.
- Core view-models that need the database (review session, draft triage) run in the main process.
  How their state reaches the renderer is decided with the first screen that uses one.

### IPC contract

- `src/shared/ipc.ts` lists every call with its input and output types. Adding a call means
  adding it to the contract, to the channel record and to the handlers; the compiler refuses a
  missing piece.
- Every call returns `{ ok: true, value }` or `{ ok: false, code, message }`. Codes:
  `invalid-input`, `not-found`, `forbidden`, `internal`. The message of `internal` is fixed text;
  what the error said is logged in the main process only, because it can contain paths or SQL.
- The main process checks each call twice before it runs: the sender (the top frame of the app
  window, on an app page) and the input (a strict zod schema per channel). Business rules stay in
  core; the IPC schema only bounds what crosses the bridge.

### Window security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`,
  `webSecurity: true`; `app.enableSandbox()` unless the process was started with `--no-sandbox`
  (test machines only). Developer tools only when the app is not packaged.
- The renderer is served from a custom scheme, `jade://app/`, not from `file:`. The handler
  serves only files inside the built renderer directory and adds a content security policy to
  each: `default-src 'none'`, scripts and styles from the app only, no inline script,
  `connect-src 'none'`.
- The session of the app window cancels every request that is not for the app itself, and every
  session denies all permission requests. New windows, `<webview>` and navigation away from the
  app are refused.
- Chromium's background requests are switched off (`disable-component-update`,
  `disable-background-networking`). The spell checker is off, because on Windows and Linux it
  downloads dictionaries from a third-party server.
- One instance at a time, since two would write to the same database file.

### Tests

- The rules that can be stated without Electron (`security.ts`, `ipc.ts`, `database.ts`) are unit
  tested with Vitest in Node.
- A smoke test launches the built app with Playwright's Electron support and checks the shell and
  the baseline from the inside: preferences of the window, no Node globals, calls outside the
  contract refused, network, navigation and new windows blocked, a path outside the renderer
  directory not served. CI runs it under Xvfb.

## Consequences

- Every feature costs a contract entry, a schema and a handler. In exchange, the renderer cannot
  do anything the contract does not name, and each handler is testable without a window.
- In development the renderer is loaded from the Vite server and the content security policy
  header is not applied; the request filter and the navigation rules still are.
- The capture browser (ADR 004) gets its own session and its own navigation rules. It has no
  preload script, so it cannot make IPC calls, and the sender check refuses it in any case.
- Left for the installer work: Electron fuses (`RunAsNode`, `EnableNodeCliInspectArguments`,
  ASAR integrity), code signing, and a decision on the spell checker.
- The Inter font is named in the design tokens but not bundled: it is under the SIL Open Font
  License, which is not in the licence allowlist of ADR 001. Until that is decided, the app uses
  Inter when the system has it and the system font otherwise.
