# 022. Asking Claude through the Claude chat, by copy and paste

- Status: proposed
- Date: 2026-12-19
- Brief reference: D3 (the user's own key), F4, F10, F20; MVP 2 quality check and tutor

## Context

D3 makes every request go to the Claude API with the user's own key. The owner, testing the
desktop app, has a Claude subscription and no API credit, and does not want to pay for the API
on top of the subscription. A Claude subscription does not include API access, and third-party
apps may not sign in with a claude.ai account to use it. A backend with a subscription of Jade's
own is the business decision left for MVP 3 and goes against "no backend".

What the subscription does allow is the user pasting text into a chat with Claude and copying
the reply. Every request Jade makes is a single message with a system instruction, some text and
a JSON Schema for the answer, so it can be written out as one text and its answer read back.

## Decision

A device can ask Claude in one of two ways, chosen in Settings and stored on the device
(`device.draftVia`, never synced): with the API key (`api`, the default), or through the Claude
chat (`chat`).

- Core turns a request into one text: the system instruction (with the generation profile, F4),
  the content, and how to answer: one JSON object in a code block, matching the schema, which is
  included (`renderChatPrompt`).
- Core reads the pasted reply: the JSON of the first code block, or of the text from the first
  `{` to the last `}`, and its required top-level fields (`readChatAnswer`). A reply that is not
  that is refused while the prompt is still on show, so the user can paste again.
- `createChatClaudeApi` is a `ClaudeApi` that carries each request to the user and the reply
  back. The drafter uses it in the chat mode instead of the SDK client, so drafting, regenerating,
  the quality check and the tutor keep every check they have with the API. No key is read.
- `createChatRelayQueue` holds the one prompt that waits for the user, with `answer` and
  `cancel`. Both apps use it: the desktop main process sends the prompt to the window with an
  event (`chat:prompt`) and takes the reply with a call (`chat:answer`); the Android app shows a
  sheet over every screen. Cancel ends the request as `cancelled`, as with the API.
- The chat mode sends text only: images and screenshots of a capture are left out, and a
  capture of images alone has nothing to draft from.
- The desktop copies the prompt to the clipboard through the main process (the window has no
  clipboard permission) and opens claude.ai in the system browser. Android shares the prompt with
  the system share sheet, which offers the Claude app and Copy.
- The first-run screen offers "Use the Claude chat instead", and in the chat mode the app does
  not ask for a key. Settings hides the key and the model, which belong to the API.

## Consequences

- Jade works with a Claude subscription and no API key, with no backend and nothing new stored.
  D3 stays the default; the chat mode is an alternative, not a replacement.
- Each request costs the user two pastes. The model is whatever the chat uses; the app's model
  choice, effort, structured output and server-side fallback do not apply, so a reply can break
  the format more often. The checks of core still decide which cards are kept.
- Answers through the chat are recorded with the model name `claude-chat`.
- Images are not sent. Attaching them by hand in the chat would not reach the cards' checks, so
  it is not offered.
- Prompts are long when a page is long. The Claude chat accepts long pastes; a share on Android
  goes through the system and is limited by it (about a megabyte), far above a capture's text.
