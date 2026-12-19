# 017. Tutor after a wrong answer, on demand

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 2: "a tutor that explains why the chosen option is wrong and can
  draft a contrast card"), F4, F13, F14

## Context

The card's own explanation says why the right answer is right. It rarely says why the option the
user picked is wrong, which is what a wrong answer needs. The brief asks for a tutor that explains
it and may draft a contrast card: a card whose answer turns on the difference between the two.
Every request spends the user's own API credit, and review works offline.

## Decision

- The tutor shows only after a wrong answer, and asks only when the user presses "Why was my
  answer wrong?" (both apps). Review never waits for it and stays offline otherwise.
- The request is versioned like the other prompts (`prompts/tutor-v1.ts`, version `t1`). Its
  system instruction is the tutor's rules followed by the collection's generation profile (F4).
  The message holds the card as JSON and the options the user chose.
- The model is the one chosen in Settings, at low effort. Structured output gives an explanation
  and at most one contrast card.
- The contrast card goes through the same checks as a drafted card (schema, option count, one
  right answer, no "all of the above"). A card that fails is dropped and only the explanation
  shows.
- The contrast card is offered, never saved on its own. "Add this card" adds it to the same
  collection, with the same source as the card it came from. It is new, so it is due at once.
- The explanation is not stored. Asking again costs another request.
- On the desktop, the main process holds the card on show and the last contrast card. The
  renderer cannot pick another card or add a card it made up, and the card is added at most once.

## Consequences

- No new table and no change to the sync format.
- If testers want the explanation kept, it can become a note on the card later.
- Like `v3` and `q1`, `t1` is covered only by tests with synthetic answers until real answers are
  recorded.
