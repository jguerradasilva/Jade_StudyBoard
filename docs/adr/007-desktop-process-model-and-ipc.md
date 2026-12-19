# 007. Desktop process model, IPC contract and window security

- Status: proposed
- Date: 2026-12-18
- Brief reference: D9, D18 (also F1, F26; builds on ADR 002, "Desktop process split")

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
- With the spell checker left on for a session, Chromium downloads a dictionary from
  `redirector.gvt1.com` the first time a text field is used, even when the window has
  `spellcheck: false`. The request does not pass through the session's request filter. Read from
  Chromium's own network log (`--log-net-log`). With the checker off for the session, the log
  names no address at all. (The first version of this ADR blamed the component updater and said
  two command-line switches stopped the request. That was wrong: the request is intermittent in
  short runs, and its absence in one run was taken as proof.)
- On this container `safeStorage` reports no usable keychain (Linux, `basic_text` backend).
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
- The spell checker is off for every session (`setSpellCheckerEnabled(false)`, no languages),
  which is what stops the dictionary download. Chromium's component updater and background
  networking are switched off as well (`disable-component-update`,
  `disable-background-networking`); no request from them was observed either way.
- One instance at a time, since two would write to the same database file.

### API key (F1)

- The key is encrypted with `safeStorage` (the asynchronous API; the synchronous one is
  deprecated in Electron 45) and kept in `api-key.bin` in the user data directory, written
  atomically with owner-only permissions. It is not in the database, so it cannot reach an
  export or the sync file.
- On Linux without a keyring, Chromium falls back to a password that is the same on every
  machine (`basic_text`). That is not a vault: there the key is kept in memory until the app
  closes, nothing is written to disk, and the interface says so.
- The renderer sends a key once, when the user enters it. No call returns the key or any part of
  it. The main process checks it with core (`validateApiKey`) and stores it only when the API
  accepts it; a key that could not be checked (no connection) is not stored.
- The input of a call is never logged, and what is logged about an error goes through core's
  `redactKeys`.
- The first run asks for the key before anything else. "Set up later" opens the app without one:
  reviewing and importing do not need a key, and the choice is remembered on the device.
- Calls to the Claude API use Node's `fetch` in the main process, not a Chromium session, so the
  rule that the app window makes no network request stays absolute. Node's `fetch` does not use
  the system proxy settings; revisit if a user behind a proxy needs it.
- External pages are opened by name from a fixed list (`links:open`); the renderer never passes
  a URL to `shell.openExternal`.

### Capture browser (F5, F6, F7)

- The capture browser is one `WebContentsView` inside the app window, created the first time it
  is shown. It uses the session `persist:capture`, kept on disk so a sign-in lasts between runs,
  and never the session of the app. It has no preload script, a sandboxed renderer, context
  isolation, no Node and no `<webview>`.
- Its session denies every permission, cancels every download and every `file:` request. The
  session of the app does not serve `jade://` to it. Its pages may go to web addresses only; a
  link that asks for a new window opens in the same view. A page can still blank itself
  (`about:blank`); a page that is not on the web cannot be captured.
- The user agent of the capture session is the one of the Chromium inside, without the name of
  the app and of Electron: sites that check the browser treat an unknown name as unsupported.
  The user drives this browser by hand; the app does not hide that it reads the page from the
  user, and asks for the confirmation of each site first.
- The renderer places the view (`capture:show` with a rectangle, clamped to the window) and
  drives it through the contract: `capture:navigate` (a web address, or text that becomes one;
  never a file, a page of the app or a script), `capture:history`, `capture:state`. The main
  process sends `capture:stateChanged` events to the app window; the preload script exposes
  `on(event, listener)` for the events named in the contract and no other.
- `capture:run` is where the rules are applied, in the main process: no capture without a web
  page; no capture of a site the user has not confirmed (F23). For a new site it reads the
  site's `robots.txt` (without cookies) and returns `consent-needed` with what it says;
  `capture:confirmConsent` stores the confirmation only for the site that is on show at that
  moment, so the interface cannot confirm a site by naming it.
- The capture pipeline (`src/main/capture/pipeline.ts`) runs the extraction script of core in
  every frame, hands the raw results to `assembleCapture` in core, which validates them, and
  then fetches the images through the capture session, so that images behind the sign-in are
  reachable. Only responses the server calls an image are read, up to 15 MB each, and they are
  scaled to 1568 px on the long edge. An image without an address, or one that cannot be
  fetched, is cut from the rendered page when it is visible in the main frame. Screenshots are
  the visible area or the whole page as viewport tiles. The page is scrolled for clips and
  tiles and put back where it was; nothing is clicked or typed.
- The result that crosses the bridge is the validated capture plus a description of each image
  and screenshot. The bytes stay in the main process, in one pending capture, until the user
  keeps or discards it.
- Body sizes are enforced while reading: an image or `robots.txt` response is read in pieces
  and the download is cancelled at the limit, so a response without a length, or one that never
  ends, cannot fill the memory of the main process.

### Create screen and drafting (F4, F8, F9, F10)

- The capture panel lists the **parts** of the waiting capture (`listCaptureParts` in core: page
  text, hidden content, each embedded frame, each image the main process has bytes for, the
  screenshot, page furniture). The renderer sends back only the ids of the parts the user kept.
  The main process cuts the capture down with `selectCaptureParts` and drafts from that; what
  is stored as the capture is the kept parts, not the whole page.
- `drafts:create` does the whole step in the main process: it reads the API key from the vault,
  reads the generation profile of the chosen collection from the database and passes it to
  `draftCards` (F4: the renderer cannot leave the profile out or send another), adds the kept
  images and screenshot as base64, and on success stores the capture and its drafts. The ranges
  of the settings are core's. One request runs at a time; `drafts:cancel` aborts it. A failure
  is returned as a kind and a sentence, and the capture keeps waiting so the user can retry.
- `capture:paste` makes the same kind of waiting capture from pasted text (F8). There is no
  site, so there is no consent question.
- `capture:preview` gives the panel a small picture of one image part or of the screenshot as a
  `data:` address (allowed by `img-src 'self' data:`). Full-size bytes never cross the bridge.
- The images and screenshots of a stored capture are written to
  `<userData>/captures/<captureId>/` with a manifest, so cards can be drafted again from the
  same capture (F20). They are outside the database on purpose: not in an export, not in the
  sync file. If writing them fails the drafts are kept and the problem is logged.
- The Create screen stays mounted while another section is on show, so a capture survives a
  visit to Settings (for example to add the key). The capture browser is a native view drawn
  over the page, so the screen tells the main process where its stage is (`capture:show`) and
  takes the view away (`capture:hide`) whenever the stage is not on show. Nothing of the app
  page may overlap the stage: the consent question lives in the panel, not in a dialog.
- **Test hook.** When the app is not packaged and `JADE_E2E_CLAUDE_REPLAY` names a file, the
  Claude client is replaced by one that answers from that file and logs the requests next to
  it (`src/main/replay-claude.ts`). The end-to-end tests use it to cover capture → draft without
  the network and without a real key. A packaged app never reads the variable; the same rule
  already applies to `ELECTRON_RENDERER_URL`.

### Drafts screen (F11, F12, F20)

- The screen is a thin layer over core's draft triage view model (ADR 002). The view model runs
  in the main process, next to the database, and is built again for each call: `drafts:open`,
  `drafts:decide`, `drafts:edit`, `drafts:save`, `drafts:discardAll`. The state it returns is
  the state the screen draws. The rules of a card are core's; an edit that breaks one comes back
  as a list of issues in words, and the main process only bounds the sizes of what it accepts.
- **A draft is kept unless the user unticks it.** The desktop table shows one tick per draft
  (prototype D2), so `drafts:save` keeps every draft that is still undecided and then saves, in
  one action. Core keeps its three decisions (keep, discard, undecided), which the mobile layout
  may show differently.
- **Regenerate all** (`drafts:regenerate`) drafts again from the stored capture: the same kept
  parts, the images and screenshots read back from `<userData>/captures/<captureId>/`, the
  collection's current profile, as many cards with as many options as the drafts being replaced,
  and an optional sentence about what should change (F19). The focus typed on the Create screen
  is not stored, so it is not sent again; storing the settings of an import would be a change to
  the data model and is left for a later decision. The manifest of the capture files is checked
  before any file is read (names that follow the pattern the app writes, nothing outside the
  directory).
- The request logic shared by `drafts:create` and `drafts:regenerate` lives in
  `src/main/drafting.ts`: one request at a time, the key read from the vault for that request
  only, `drafts:cancel` stops it.
- Drafts are rows of the database, so they are there after a restart; they are not part of an
  export or of the sync file (ADR 003). Saving or discarding removes the capture, its drafts and
  its files.
- Keyboard: J and K move between drafts, Space keeps or drops the selected one, E moves to the
  editor. They are ignored while the keyboard is writing in a field; Escape leaves a field.
- Not in this screen yet: regenerating a single draft (the prototype shows the button), adding
  or removing options, and editing tags. The card editor of the collection screen (F16) is the
  place for the last two.

### Review screen (F13, F14, F15, F28)

- The review session is core's view model (ADR 002) and lives in the main process, one at a
  time: `review:start` makes it for one collection or for everything due today, and
  `review:answer`, `review:reveal` and `review:rate` act on the card it has on show. Each call
  returns the state the screen draws. Before an answer that state has the question and the
  shuffled options and nothing else: which option is right, the explanation and the source
  cross the bridge only in the state that follows an answer.
- **Showing the answer without a choice** (Space, F28) is a new action of the view model,
  `reveal`: the correct option is marked, nothing is marked wrong, and the card can be rated.
- **Device id.** Every review log carries the id of the device (ADR 003). On the desktop it is
  made on the first start and kept in `<userData>/device.json`, outside the database, so a
  database that is copied or restored on another machine does not bring the identity along. A
  file that does not hold a device id is replaced by a new one.
- **Source link.** `review:openSource` takes no address. The main process opens, in the system
  browser, the stored address of the card on show, only once its answer is on show and only if
  it is an `http` or `https` address. The interface cannot name a page to open.
- The screen lets the user choose what to review, everything or one collection, with the
  number of cards of the day next to each name (F15). The prototype's "about N min left" is
  left out: there is no measured time per card to base it on.
- Keyboard: 1–9 answer with the option in that position, Space shows the answer, then 1–4 rate.
  The option buttons are not `disabled` after an answer (they are `aria-disabled`): a button
  that is disabled while it has the focus stops key events, and the next keys are the ratings.
- A screen with single-key shortcuts (Review, Drafts) moves the focus to its main area when it
  appears. After a click in the sidebar the focus would otherwise stay on that button, where
  Space presses the button again.
- An edit typed in the Drafts editor and not stored yet is held by the app shell, so it is
  still in the editor after a visit to another section. It is not kept across a restart.

### Collection screen (F2, F3, F15, F16)

- What the screen lists is core's view model `getCollectionCards` (ADR 002), run in the main
  process by `cards:list`: the cards of the collection with the state and the next review that
  follow from their review logs, the sources for the filter, and the counts of the header. The
  search (question, options and tags, without case or accents) and the filters by state and by
  source are applied there too, so both apps find the same cards.
- With no row chosen the panel on the right is the generation profile, with every field of F3
  and the warning about reference questions; a row puts the card editor in its place. The rules
  of a profile and of a card are core's (`editGenerationProfile`, `editCard`): an edit that
  breaks one comes back as sentences and nothing is stored.
- **The source of a card is not editable as an address.** `cards:update` takes the section and
  the excerpt and keeps the stored address; `cards:openSource` takes the id of a card and opens
  its stored `http` or `https` address in the system browser. As in Review, the interface cannot
  name a page to open.
- An edit is stored with "Save changes", and also before the editor moves to another row or is
  closed; an edit that breaks a rule keeps the editor where it is. An edit of a card or of the
  profile that was not stored is held by the app shell, like the one of a draft, so it is still
  there after a visit to another section. It is not kept across a restart.
- Deleting a card or a collection asks first. Both are soft deletes in core (`deletedAt`), so
  they reach the other device through the sync file. Deleting a collection also drops the
  captures whose drafts were waiting for it, with their files: those drafts had nowhere to go.
- A change to the cards ends the review session held in the main process; the Review screen
  starts a new one when it is opened.
- "Add cards" opens Create with the collection already chosen. Export and import (F17) are not
  on the screen yet.
- Keyboard events that repeat while a key is held are ignored by the single-key shortcuts of
  Review and Drafts: holding an answer key must not also rate the card.

### Tests

- The rules that can be stated without Electron (`security.ts`, `ipc.ts`, `database.ts`) are unit
  tested with Vitest in Node.
- A smoke test launches the built app with Playwright's Electron support and checks the shell and
  the baseline from the inside: preferences of the window, no Node globals, calls outside the
  contract refused, network, navigation and new windows blocked, a path outside the renderer
  directory not served. CI runs it under Xvfb.
- The capture browser is tested in the real app against the fixture pages of core, served from
  two local origins: text of every frame, hidden content, images, tiles, the refusal of a page
  that tampers with the extraction, and the isolation (own session, no bridge, no Node, no app
  page, no file, no permission, no download, no new window). Removing the download rule, the
  separate session or the capture rules makes one of these tests fail. The navigation rule is
  the exception: Chromium refuses the same navigations by itself, so the test shows the outcome
  and the rule is a second barrier, covered as a function by a unit test.
- The Create screen is tested in the real app with the replayed Claude API: consent before the
  first capture, the default parts, cutting parts, the request that would be sent (profile in
  the system instruction, kept text and images only, focus and counts), drafts stored, files
  written, the capture kept through a visit to Settings, an API failure, pasted text, and the
  missing-key and no-collection states.
- The Drafts screen is tested the same way: decisions with the keyboard, an edit that is refused
  and one that is stored, one save that turns the ticked drafts into cards, drafting again from
  the same capture (the second request carries the same text and images and the adjustment),
  drafts still there after a restart, and discarding, which removes the capture files.
- The Review screen is tested the same way, on cards saved from drafts: an answer by number
  key marked in words and classes, the explanation and source, the four ratings with their
  intervals, Space, a card rated "Again" staying in the day's queue, one collection alone, the
  schedule and the device id still there after a restart.
- The collection screen is tested the same way: the table and its search and filters, an edit
  that is refused and one that is stored and still there after a restart, an option added, tags,
  deleting a card, an unsaved edit kept through a visit to Settings, the profile fields and
  their arrival in the system instruction of the next draft request, "Add cards" choosing the
  collection, renaming, and deleting a collection with the drafts that waited for it.
- A click in these tests is instantaneous, which hides what a page does between the button going
  down and coming up. Where that matters (the "Go" button takes the focus from the address
  field) the test holds the button for a moment, as a person does.
- One of these tests starts the app with `--log-net-log`, uses the text fields, and fails if
  Chromium's network log names any address outside the app. This is the check for "no request
  the user did not ask for"; watching a proxy or a firewall for a few runs is not.

## Consequences

- Every feature costs a contract entry, a schema and a handler. In exchange, the renderer cannot
  do anything the contract does not name, and each handler is testable without a window.
- In development the renderer is loaded from the Vite server and the content security policy
  header is not applied; the request filter and the navigation rules still are.
- The capture browser (ADR 004) has its own session and its own navigation rules. It has no
  preload script, so it cannot make IPC calls, and the sender check refuses it in any case.
- The main process fetches image addresses a page names. It reaches what the page itself could
  already load in that session, and keeps only what the server calls an image.
- Pages in the capture browser can make any web request a browser can. Local-first applies to
  the app, not to the sites the user chooses to open in it.
- Left for the installer work: Electron fuses (`RunAsNode`, `EnableNodeCliInspectArguments`,
  ASAR integrity) and code signing.
- No spell checking in text fields on Windows and Linux. Bringing it back means shipping the
  dictionaries with the app instead of letting Chromium download them.
- The Inter font is named in the design tokens but not bundled: it is under the SIL Open Font
  License, which is not in the licence allowlist of ADR 001. Until that is decided, the app uses
  Inter when the system has it and the system font otherwise.
- Files the user chooses are read and written by the main process (`collections:export`,
  `collections:import`). The renderer never names a path: it asks, the main process shows the
  system dialog, and the result carries no path back. An import reads at most 20 MB.
