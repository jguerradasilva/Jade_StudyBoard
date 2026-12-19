# 028. Model providers: OpenAI and Gemini next to Claude

- Status: accepted
- Date: 2026-12-19
- Brief reference: MVP 4 (ADR 025), D3, F1, F4; ADR 006, ADR 022

## Context

Until MVP 4 the app asked one provider, with the user's own Anthropic API key (D3) or through
the Claude chat by copy and paste (ADR 022). The owner asked for OpenAI and Gemini too, "by API
as well". Three things make this more than a second URL:

- The key rules of the project (vault only, never logged, never exported) must hold for every
  key, and an export must never carry any of them.
- The prompts are written and regression-tested for Claude (ADR 006). Nobody has run them
  against the other two with a real key: this session has no keys and makes no real API calls.
- The lists of models of OpenAI and Google change often, and an id that is wrong fails at the
  first request.

## Decision

**One port, three adapters.** `ClaudeApi` (`createMessage`, `checkKey`) stays the only thing
the rest of core knows. It keeps its name; it is the provider-neutral port now. The Anthropic
adapter is the SDK client of ADR 006, unchanged. OpenAI and Gemini get one adapter each, in
core, written over plain `fetch` (`claude/openai.ts`, `claude/gemini.ts`, shared plumbing in
`claude/http.ts`). No new dependency: each adapter is one POST and one GET, and a second and
third SDK would add weight and licence review for nothing.

- OpenAI: Chat Completions, `Authorization: Bearer`. Gemini: `generateContent`, with the key in
  the `x-goog-api-key` header and never in the URL.
- **JSON, not strict schemas.** Both are asked for a JSON object (`response_format:
  json_object`, `responseMimeType: application/json`) and the JSON Schema goes at the end of
  the system text. The answer is read with the reader of the chat mode and then validated by
  the same card schema as every draft. The strict structured-output modes of the two providers
  each accept a different subset of JSON Schema, and a wrong guess fails every request; this
  cannot be checked without a key, so the looser mode that both document was chosen.
- No token limit is sent. On these models the limit counts reasoning too, and a limit that is
  too low returns nothing; the model's own maximum is the safe default.
- The generation profile of the collection is in the system text of every request (F4), as
  before: the adapters translate the request, they do not build it.
- Errors are the same `ClaudeError` kinds, with the provider recorded, so the message names
  whose API failed. Anything key-shaped is taken out of every message, for all three shapes.
- Same safety net as the SDK: a time limit, the user's cancel, two more tries after a rate
  limit, a 5xx or a dropped connection.

**The provider is a device preference** (`device.provider`: `anthropic`, `openai`, `gemini`;
default `anthropic`), like the model and the chat mode: never synced (ADR 009). It selects the
API adapter, the key, the model, and the chat named in the chat mode.

**One vault entry per provider.** Desktop: `api-key.bin` (as before), `api-key-openai.bin`,
`api-key-gemini.bin`, each encrypted by `safeStorage`. Android: one Keystore entry per
provider. A key is only ever handed to the adapter of its own provider. The export and sync
check that refuses content holding a key now knows all three shapes.

**Models are listed, not hard-coded.** Claude keeps its short tested list. For OpenAI and
Gemini the app asks the provider which models the key can use (the same call checks the key and
costs no tokens), filters out what cannot draft (embeddings, audio, image and so on), and
offers the rest. The first key that works picks the newest general model by the shape of its
name; the user can choose another from the list. Until a model is chosen, drafting says so
instead of guessing. A model id is checked against a strict pattern before it is stored or put
in a URL.

**Chat mode for all three.** The copy-and-paste flow of ADR 022 is the same; the screens name
the chosen assistant and open its chat (the study browser on desktop already had the three
sites, ADR 024). An answer is recorded with the model name `claude-chat`, `chatgpt-chat` or
`gemini-chat`.

**What stays Claude-only.** The server-side fallback after a refusal exists only on the
Anthropic API; the other adapters ignore that field. The prompts stay in English and stay the
same for every provider.

## Consequences

- D3 no longer names one provider. CLAUDE.md's key rule covers every provider's key.
- **Not verified with real keys.** The request and response shapes of the two adapters follow
  the providers' public documentation and are covered by tests against recorded-shape
  responses, not by a live call. The first real use may show a difference; the failure would be
  a clear error message, not a wrong card, because every answer still passes the card schema.
- **Quality is not promised.** The prompts are tuned and regression-tested with Claude. Other
  models may follow the card rules less closely; Settings says so next to the model, and the
  draft review step is where a weak card is caught. Tuning prompts per provider is later work.
- Costs differ per provider and the app does not show prices for OpenAI or Gemini.
- The model heuristic (names starting with `gpt-` or `gemini-`) will need a look when a
  provider renames its families; the list still shows every model that can draft.
- The identifier `ClaudeApi` now means "a model API". Renaming it across core and both apps is
  mechanical and was left out to keep this change reviewable.
