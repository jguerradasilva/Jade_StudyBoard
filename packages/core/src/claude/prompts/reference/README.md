# Reference pages and answers for the drafting prompt

Regression material for `packages/core/src/claude/prompts/`.

- `pages/` holds captured pages (`CapturedPage` JSON). `lesson.json` is the capture of the local
  fixture lesson (flip cards, accordion, tabs, shadow root, iframe). `pasted-notes.json` is pasted
  text. No third-party content is stored here.
- `cases.ts` pairs each page with a generation profile, import settings and the properties the
  drafted cards must have.
- `requests/<version>/` holds the exact request built for each case. `reference.test.ts` compares
  against it, so a change to the prompt, to the output schema or to how a capture is rendered
  shows up as a diff. Such a change is a new prompt version.
- `answers/<version>/` holds one answer per case. `reference.test.ts` replays them offline through
  the same code the apps use and checks the expected properties.

## Origin of the answers

Each answer file says where it came from in `origin`:

- `synthetic`: written by hand. It proves the pipeline, not the prompt.
- `recorded`: a real answer from the API, with the model and the date.

All answers of versions `v1` to `v4` are synthetic until someone records real ones. The
`v2` answers are the `v1` ones under the new version: the change (screenshots) does not touch the
cases here. The `v3` answers are the `v2` ones with the exam domain as the first tag of the
lesson's cards, the case that now lists domains. The `v4` answers are the `v3` ones: the lesson case now asks for scenario questions, which
only a recorded answer can judge.

## Recording real answers

This calls the API with your own key and costs tokens (a few cents for all cases).

Set `ANTHROPIC_API_KEY` in your shell first (PowerShell: `$env:ANTHROPIC_API_KEY = "..."`), then:

```bash
pnpm --filter @jade/core record:reference
```

Without the variable the command skips every case and calls nothing.

It overwrites `answers/<version>/*.json`. Run `pnpm --filter @jade/core test` afterwards and commit
the files only if the cards look right to you.

## Changing the prompt

1. Copy the current `prompts/vN.ts` to the next version, change `PROMPT_VERSION` and point `prompts/index.ts`
   at it.
2. Run `pnpm --filter @jade/core test -- -u` to write the new request files, and read the diff.
3. Record new answers and review them.
