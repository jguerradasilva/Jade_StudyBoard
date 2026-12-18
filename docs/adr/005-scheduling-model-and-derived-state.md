# 005. Scheduling model and derived card state

- Status: proposed
- Date: 2026-12-18
- Brief reference: D10 (also D15, F14, F15)

## Context

D10 chooses FSRS through `ts-fsrs`. ADR 003 requires that two devices holding the same review logs
compute the same card state, and that the state is recomputed by replaying the logs.

Facts checked on 2026-12-18 against `ts-fsrs` 6.0.1 as installed:

- Version 6 has a new scheduler API. The older `fsrs()` and `createEmptyCard()` functions are
  still exported but marked as deprecated.
- `DefaultScheduler()` returns a promise, because it loads the model with a dynamic import. Its
  default model is FSRS-7, which uses fractional days and a third memory value (`stabilityFast`).
- `defineScheduler({ model, chrono }).use(...).create({ config })` builds a scheduler
  synchronously from a model imported by name, such as `ts-fsrs/models/fsrs-6`.
- Fuzz is a separate policy (`schedulerFuzzingMiddleware`). It is off by default.
- The package declares Node 24 or later. On Node 22 the core tests pass, in five time zones.
- A card has `dueAt`, `lastReviewAt`, `stability`, `difficulty`, `state`, `reps`, `lapses`,
  `scheduledDays` and `learningStep`. There is no elapsed-days field.

Not verified: that the library runs on Hermes. The first Android build has to check it.

## Decision

- **Model:** FSRS-6, imported by name. The scheduler is composed in core from the policies of the
  library's default scheduler (desired retention, statistics, scheduled days, learning steps,
  maximum interval, monotonic interval) **without** the fuzzing policy. Fuzz cannot be turned on.
- **Days:** whole days (`fractionalDays: false`). The result does not depend on the time zone of
  the device.
- **Parameters:** stored in the `settings` table under `scheduling.params` and synced: model name,
  desired retention (default 0.9), maximum interval (36500 days), learning steps (`1m`, `10m`),
  relearning steps (`10m`) and the 21 weights. The default weights are copied into core, and a
  test fails if the library's defaults ever differ from the copy.
- **Derived state:** `card_state` is written by one code path only, a replay of all the logs of
  the card, ordered by (`reviewedAt` as a time, `id`). Rating a card appends a log and replays.
  Rating previews replay too. The stored row is never fed back into the scheduler.
- **A card without logs** has no `card_state` row. It is new and belongs to every day.
- **The day** ends at the next local midnight of the device. Review cards due before that moment
  belong to the day from its start. A card in a learning or relearning step belongs to the day but
  is shown only when its step is over.
- **No limit of new cards per day** in MVP 1.

Why FSRS-6 and not FSRS-7 (recommendation): the export snapshot in the brief carries stability and
difficulty only, which is the FSRS-6 memory state; FSRS-6 is the model the previous API of the
library used; and because the state is derived, moving to FSRS-7 later is a parameter change
followed by a replay, with no data migration.

## Consequences

- Same logs and same parameters give the same state on both devices, whatever order the logs
  arrived in. Tests pin a known history to exact numbers.
- Changing the parameters, importing a file or syncing means replaying the affected cards. A card
  has few logs, so this is cheap.
- Both devices must run a core with the same `ts-fsrs` major version to agree on due dates.
- An upgrade of `ts-fsrs` that changes results fails the pinned tests instead of silently
  rescheduling cards.
- If Hermes cannot run the library, the fallback is a transform of the package in the Metro
  bundle; this is checked with the first Android build (issue #22).
