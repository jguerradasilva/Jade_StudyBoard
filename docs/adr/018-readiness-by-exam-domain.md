# 018. Readiness and coverage by exam domain

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 3: "readiness and coverage by exam domain"), ADR 015

## Context

With exam domains in the profile (ADR 015), each drafted card carries its domain as a tag. The
user wants to know, before the exam, which domains are weak and which have no cards at all.
Nothing is sent anywhere: this is computed on the device from what is already stored.

## Decision

- A card belongs to the first domain of the profile that one of its tags names, compared without
  case. Cards whose tags name no domain are counted apart ("in no domain").
- Readiness of a domain is the mean chance of recalling its cards today, from the FSRS-6
  forgetting curve with the stored stability and the time since the last review. A card never
  reviewed counts as 0. So a domain is ready only when most of its cards were studied and are
  still remembered.
- Coverage is the number of domains with at least one card. The domains with none are named.
- Readiness is shown per collection on the Stats screen of both apps, as a table with bars on the
  desktop and as a list with bars on Android. "All collections" has no domains.
- It is a hypothesis that this number predicts the exam score. It is labeled "Ready", not
  "Score", and has no pass mark.

## Consequences

- No schema change and no change to the sync format.
- Domains renamed in the profile lose their cards until the tags are edited to match. Retagging
  in bulk can come later if testers rename domains.
- The weight of each domain in the exam is not used. If the exam guide gives weights, a weighted
  overall number is a small change.
