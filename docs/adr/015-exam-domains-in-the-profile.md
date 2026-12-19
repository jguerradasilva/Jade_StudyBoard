# 015. Exam domains in the generation profile, as card tags

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 2: "domains of the exam guide as tags"), F3, F4

## Context

Exam guides split their content into domains, often with weights. The brief asks for domains as
tags in MVP 2, so that MVP 3 can show readiness and coverage per domain. Cards already carry up to
twenty tags; the question is where the list of domains lives and how a card gets its domain.

## Decision

- The generation profile gains an optional `examDomains`: up to 15 names as the guide writes
  them, edited one per line. Optional rather than defaulted, because profiles are read from the
  database and from sync and export files without a migration: one that lacks the field has no
  domains.
- No new column and no new card field: a card's domain is one of its tags. The profile lists the
  domains in the system instruction, and prompt version 3 asks for the domain as the first tag of
  each card. Tags are stored in lower case, so a domain tag is the domain name in lower case.
- The user can still change any tag; nothing enforces that a card has a domain.

## Consequences

- Prompt v3 has synthetic reference answers, like v1 and v2, until real ones are recorded.
- A renamed domain does not rename the tags of existing cards. MVP 3 coverage matches tags to
  domains case-insensitively and can show cards whose domain tag matches no domain.
- Devices on an older version drop `examDomains` when they rewrite a profile they received.
  Both apps update together, so this is accepted.
