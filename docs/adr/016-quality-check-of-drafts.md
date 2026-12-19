# 016. Quality check of drafts, on demand

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 2: "a second call to Claude grades each draft and flags the weak
  ones"), risk "Claude drafts wrong answers or weak distractors", F4, F11

## Context

Drafting already rejects cards that break a mechanical rule (option count, "all of the above",
an option named by its letter). What it cannot see is meaning: two defensible answers, an
implausible distractor, an answer the page does not support. The brief asks for a second Claude
request that judges each draft. Every request spends the user's own API credit.

## Decision

- The check runs when the user asks for it ("Check quality" on the Drafts screen, both apps), not
  after every draft. One request covers all the drafts of a capture that are not discarded.
- The request is versioned like the drafting prompt (`prompts/quality-v1.ts`, version `q1`). Its
  system instruction is the rules of the check followed by the collection's generation profile,
  so it goes in every call as the rules require. The page goes in a cached block; the drafts follow.
- The model is the one chosen in Settings for drafting, at low effort. Structured output gives a
  verdict per draft: "ok", or "weak" with up to three short problems. A "weak" with no problem
  counts as "ok".
- The verdict is stored with the draft in a new nullable `drafts.quality` column (migration
  `0002_draft_quality`). Drafts stay on the device and are not in the sync file, so the sync
  format does not change. Editing a draft clears its verdict. A draft edited while the check ran
  does not get the verdict.
- The verdict is advice. Nothing is kept or discarded for the user.

## Consequences

- The cost of a check is visible and chosen. If testers always press it, a device preference to
  run it after each draft can come later.
- Like the drafting prompt, `q1` is only covered by tests with synthetic answers until real
  answers are recorded.
