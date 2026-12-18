# 006. Drafting client and prompt layout

- Status: proposed
- Date: 2026-12-18
- Brief reference: D3, D13 (also D4, D6, F1, F4, F10, F19, F20)

## Context

Both apps call the Claude API with the user's own key to check the key and to draft cards. The
rules for this live in core, and the key may only exist in the system vault and in the memory of
the process that makes the call.

Facts checked on 2026-12-18 against `@anthropic-ai/sdk` 1.22.0 as installed, with a fake `fetch`
and no real API call:

- The SDK takes a custom `fetch`, so a platform can supply its own.
- It sends an API key as `Authorization: Bearer <key>`. It reads `ANTHROPIC_BASE_URL`,
  `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_API_KEY` from the process environment unless the client
  is given explicit values.
- `client.beta.messages.stream(...).finalMessage()` accumulates `stop_details` and
  `usage.iterations`. A served fallback shows as a `fallback_message` entry in `usage.iterations`.
- `client.models.list({ limit: 1 })` needs a valid key and uses no tokens.
- The SDK's README says React Native is not supported.

Not verified: a real request, the quality of the cards, and whether the SDK works on Hermes with
`expo/fetch`. Issues #2 and #3 cover these.

## Decision

- **One seam.** Core talks to the API through the `ClaudeApi` interface (`createMessage`,
  `checkKey`). `createSdkClaudeApi({ apiKey, fetch })` implements it with the official SDK and is
  the only file that imports the SDK. If the SDK cannot run on Android, only this adapter gets a
  second implementation; prompts, checks and errors stay shared.
- **Key handling.** The app reads the key from the vault and passes it to the adapter for one use.
  The adapter pins the base URL to `https://api.anthropic.com`, ignores credentials from the
  environment and turns the SDK's logging off. Every failure is thrown as a `ClaudeError` that
  has a kind, no `cause`, and a detail text with anything key-shaped removed.
- **Request layout, in cache order.** System: app rules, then the generation profile of the
  collection (F4), with a cache breakpoint. User message: attached images, then the captured
  content, with a second breakpoint, then the import settings (card count, options per card,
  focus, one-off adjustment). Nothing that changes between calls comes before a breakpoint.
- **Captured content is data.** It is wrapped in `<captured_content>` tags, tags of that name
  inside the page text are neutralised, and the rules tell the model that page text is not
  instructions.
- **Loose output schema, strict checks.** Structured output uses one fixed JSON schema. Each card
  is then checked on its own against the card schema and the prompt rules (option count, exactly
  one correct option, no duplicate options, no "all of the above", no reference to an option by
  letter or position). Cards that fail are reported with the reason, not shown. A card whose
  excerpt is not found in the page is kept and flagged.
- **Models and effort.** `claude-sonnet-5-5` by default, `claude-opus-5-5` as the other choice,
  effort `medium`, adaptive thinking left at the model default, streaming always.
- **Refusal fallback on.** Requests ask for the server-side fallback (`fallbacks: "default"`,
  beta `server-side-fallback-2026-07-01`). The result says which model answered. A refusal that
  still comes back is its own error kind.
- **Prompt versions.** A prompt version is one file in `claude/prompts/`. Reference pages, the
  exact request of each case and one answer per case are stored next to it; tests rebuild the
  request and replay the answer offline. Recording real answers is a separate command that needs
  the developer's key.
- **Version 2 adds screenshots (F7).** A request can carry screenshots of the page after the
  images, each labelled with its position from top to bottom, at most eight. The rules tell the
  model to use them for diagrams, tables and layout, and to quote excerpts from the captured
  text only, because the app checks an excerpt against that text. `v1` stays in the repository
  with its stored requests.

## Consequences

- The apps contain no prompt text and no API code: they supply the key, a `fetch` if the platform
  needs one, and the images of the capture.
- Changing a word of the prompt or the schema changes a stored request, so it shows in review.
- The stored answers of `v1` and `v2` are written by hand. They prove the pipeline, not the prompt. Real
  answers have to be recorded before the prompt is called good (#2).
- The fallback is a beta. If it is withdrawn or refused for an account, the request fails with a
  `bad-request` error and the adapter needs a change.
- Retries are left to the SDK (two, with its own backoff). The screens get one error at the end.
- Open: the Android transport (#3). Until it is decided, the adapter is only proven on Node.
