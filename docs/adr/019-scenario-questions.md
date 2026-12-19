# 019. Scenario questions as a profile choice

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 3: "scenario questions, closer to the real exams"), F3, F4

## Context

Certification exams mostly ask scenario questions: a short situation, then the best action or
the cause. Until now a profile could only hint at this in its free-text style instructions, and
the drafting rules said every card must be answerable from the page alone, which reads as a ban
on invented situations.

## Decision

- The generation profile gets an optional `questionStyle`: `direct`, `scenario` or `mixed`
  (about half and half). Without it the questions are direct, so older collections, export files
  and sync files stay valid and draft as before.
- Drafting prompt `v4` adds the style to the rendered profile and one rule: the situation is
  invented, but the principle that decides the answer comes from the captured content, and the
  excerpt quotes that principle. Details in the situation are needed or a plausible distraction,
  never a hint.
- The "long" question length no longer says "scenario": length and style are separate choices.
- Both profile editors show "Kind of question" (Direct, Scenario, Mixed). The free-text field
  keeps its label "Question style".
- The quality check (`q1`) and the tutor (`t1`) keep rendering the profile as `v3` did. A new
  version of either can add the style later.

## Consequences

- The sync format gains an optional field. Older app versions reading a newer sync file drop it
  (the profile schema is not strict), so nothing breaks; they simply draft direct questions. A
  profile saved on such an older version loses the field, so every device should update.
- Like `v3`, `v4` is covered only by synthetic answers until real ones are recorded. Whether the
  scenario rule produces good distractors is the open question for the testers.
