# 027. Exam simulation

- Status: accepted
- Date: 2026-12-19
- Brief reference: MVP 4 (ADR 025), F13, F14; ADR 005, ADR 015, ADR 026

## Context

Reviewing a card gives the answer at once and asks for a rating. An exam does neither: a fixed
number of questions, a clock, no feedback until the end, and a score. The owner asked for a mode
that feels like a test centre: choose the number of questions, the time and the collections, then
answer in a screen with nothing else on it.

## Decision

**One view-model in core** (`createExamSession`), used by both apps.

- **Set-up.** One or more collections, the number of questions (1 to 200), a time limit in
  minutes or none, and a pass mark in percent or none. The apps suggest 20 questions, 90 seconds
  per question rounded up to five minutes, and 70%.
- **Draw.** The questions are a uniform random sample of the cards of the chosen collections,
  each card once, with its options shuffled once. They are copied when the simulation starts: an
  edit or a sync during it changes nothing.
- **Answering.** One question on screen. The answer can change until the end; a question can be
  left blank or flagged to come back to. Next, Previous, and a list of all questions that shows
  which are answered and flagged and jumps to any. Nothing says whether an answer is right.
- **Clock.** The deadline is fixed at the start. Every action checks it, so no answer is taken
  after it, and the simulation ends by itself however late the screen noticed. There is no pause.
- **End.** By the user, after a confirmation that names the blank questions, or by the clock.
  The result has the score, the pass or fail, the time used, the score by exam domain (ADR 015)
  and every question with the options marked, the explanation and the source.
- **Focus.** While a simulation runs, the app shows only it: no rail, no side panel, no sync
  banner. Leaving it asks first, and discards it.

**A simulation is not a review.** It writes no `review_logs` and never changes `card_state`:
the FSRS schedule depends on reviews with a rating made right after seeing the answer (ADR 005),
and an answer under exam conditions is a different signal. The Pomodoro timer and the calendar
do not touch the schedule either.

**What is stored.** One `study_logs` record of kind `exam` per finished simulation (ADR 026):
start, end, collections, limit, pass mark, how it ended, and per question the card, the options
chosen, whether it was right and the domain at the time. A simulation that is left is not
stored. The history shows the score of every finished simulation, from every device.

## Consequences

- The history survives the cards: a deleted card still counts in an old score, because the
  result holds what was answered, not a reference to follow.
- The text of the questions is not stored again, so an old result can list its score and its
  domains but not replay the questions as they were. Replaying them would mean a copy of every
  card in the sync file.
- A uniform draw can over-represent a domain with many cards. A draw weighted by the weights of
  an exam guide is left for later: profiles do not hold weights today.
- The session lives in memory. Closing the app during a simulation loses it, as a test centre
  would not; this is accepted for a practice tool.
