# 024. Study browser on the desktop: the lesson and an assistant chat, side by side

- Status: accepted
- Date: 2026-12-19
- Brief reference: D12, D17 (embedded browser for capture), ADR 004, ADR 007, ADR 022 (chat mode)

## Context

The owner studies with two things open: the page of the lesson and a chat with Claude. Today the
desktop app has one embedded browser, inside Create cards, used to capture a page; the chat mode
(ADR 022) copies the prompt and opens claude.ai in the system browser, so every request means
leaving the app twice. The owner asked for a browser inside the app where both can be used.

## Decision

The desktop gets a **Browser** section with two panes, side by side:

- **Lesson** (left): the capture browser that already exists, the same web view and the same
  session (`persist:capture`). A page opened here is the page Create cards captures, and a
  sign-in made in one place holds in the other.
- **Assistant** (right): a second web view with shortcuts to Claude, ChatGPT and Gemini. It can
  open any web address, like the lesson pane.

Both panes follow the rules of the capture browser (ADR 004, ADR 007): a session apart from the
app's, sandboxed, no preload script and so no bridge to the main process, navigation limited to
`http`/`https`, no downloads, no new windows. The two panes share one session, so one Google or
company sign-in serves the lesson and the assistant.

**The app never drives the assistant page.** It injects no script into it, reads nothing from it
and never captures it: Capture works on the lesson pane only. What goes to the assistant is what
the user pastes, and what comes back is what the user copies. This keeps the app inside the
terms of the chat products (no automated access with the user's account) and keeps a hostile
lesson page from reaching a chat session through the app.

**Chat mode in the app.** When a prompt waits for the chat (ADR 022), the dialog offers "Open
the chat here": the Browser section opens with the assistant pane on show and a bar above the
panes that holds the same prompt: copy again, a field for the reply, Use the reply, Cancel. The
relay queue of core is unchanged; only where the prompt is shown changes.

The layout has three states, chosen with a toggle: both panes, lesson only, assistant only.

Android keeps what it has: a phone has no room for two panes, the WebView of the import flow is
the lesson pane, and the chat mode shares the prompt with the Claude app. This is a layout
difference, not a feature difference: both apps open the lesson and reach the chat.

## Consequences

- One window for the lesson, the chat and the cards. The system browser is still offered.
- Signing in with Google inside an embedded browser can be refused by Google ("this browser or
  app may not be secure"); this is the risk the brief already lists for the capture browser.
  Signing in with e-mail and a code is the way around it. Not verified against claude.ai,
  chatgpt.com or gemini.google.com from the build machine, which cannot reach them.
  ADR 032 records what the app does about it since MVP 5.
- A second web view costs memory (a Chromium renderer per pane) only while the section was
  opened; it is created on first use.
- A page in the assistant pane is as untrusted as a lesson page and is treated the same way.
