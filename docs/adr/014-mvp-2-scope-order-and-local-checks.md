# 014. MVP 2 scope, order and the checks that stay on the device

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 2), F22, D4

## Context

The brief puts MVP 2 ("better cards") after Gate 1: two weeks of creating on the PC and reviewing
on the phone every day. The owner asked to build MVP 1, 2 and 3 in one run, so MVP 2 starts before
Gate 1 has been observed. Its items are a second Claude call that grades drafts, near-duplicate
detection, a tutor for wrong answers, exam domains as tags, questions with more than one answer,
and basic statistics.

Two of these items need no Claude call: statistics and near-duplicates. The others add calls,
which cost the user's own API credit.

## Decision

- Order: (1) statistics and near-duplicates, (2) questions with more than one answer (F22),
  (3) exam domains as tags, (4) the quality check of drafts, (5) the tutor. The items with no
  API cost and no schema change come first; the schema change (domains) comes before the two
  features that read it.
- Statistics are computed in core from `review_logs` and the derived card state (ADR 005), never
  stored: due today, reviews today, the streak of days with a review, reviews per day for 30
  days, and the share of non-first reviews in those 30 days not rated Again ("remembered").
  Days are local days on the device.
- Near-duplicates are found on the device by word overlap (Jaccard similarity on normalised
  words, with English and Portuguese stop words removed). A draft at 0.6 or more against a saved
  card of the collection, or an earlier draft of the same capture, is flagged "Similar card" with
  the closest question. The flag is advice: the user can still keep the draft. No embeddings and
  no Claude call.

## Consequences

- Gate 1 has not been passed; findings from real daily use may change the MVP 2 priorities.
- Word overlap misses paraphrases with different words and can flag two questions that share
  words but ask different things. The threshold sits in one constant in core and can be tuned
  with real collections.
- Statistics cost one scan of the review logs per view; fine for the sizes the brief expects
  (thousands of reviews), to revisit if a collection grows much larger.
