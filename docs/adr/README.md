# Architecture Decision Records

One file per decision: `NNN-short-title.md`, in English. Start from decisions D1–D20 in `docs/brief.md`.

Template:

```markdown
# NNN. Title

- Status: proposed | accepted | superseded by NNN
- Date: YYYY-MM-DD
- Brief reference: Dxx

## Context
## Decision
## Consequences
```

First ADRs to write: 001 build strategy (D16, D17), 002 monorepo and core boundary (D18),
003 sync file and merge rules (D15), 004 capture approach on Electron and Android WebView (D12).

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [001](001-build-and-distribution-strategy.md) | Build and distribution strategy | accepted |
| [002](002-monorepo-and-core-boundary.md) | Monorepo and core boundary | accepted |
| [003](003-sync-file-and-merge-rules.md) | Sync file and merge rules | proposed |
| [004](004-capture-approach.md) | Capture approach on Electron and Android WebView | proposed |
| [005](005-scheduling-model-and-derived-state.md) | Scheduling model and derived card state | proposed |
| [006](006-drafting-client-and-prompt-layout.md) | Drafting client and prompt layout | proposed |
| [007](007-desktop-process-model-and-ipc.md) | Desktop process model, IPC contract and window security | proposed |
| [008](008-collection-import-semantics.md) | Collection import semantics | proposed |
| [009](009-device-preferences-and-daily-reminder.md) | Device preferences and the daily reminder | proposed |
| [010](010-android-app-shell.md) | Android app shell | proposed |
| [011](011-android-backup-rules.md) | Android backup rules | proposed |
| [012](012-android-capture-scope.md) | Android capture scope in MVP 1 | proposed |
| [013](013-one-sync-file-per-device.md) | One sync file per device in a chosen folder | proposed |
| [014](014-mvp-2-scope-order-and-local-checks.md) | MVP 2 scope, order and the checks that stay on the device | proposed |
| [015](015-exam-domains-in-the-profile.md) | Exam domains in the generation profile, as card tags | proposed |
| [016](016-quality-check-of-drafts.md) | Quality check of drafts, on demand | proposed |
| [017](017-tutor-after-a-wrong-answer.md) | Tutor after a wrong answer, on demand | proposed |
| [018](018-readiness-by-exam-domain.md) | Readiness and coverage by exam domain | proposed |
| [019](019-scenario-questions.md) | Scenario questions as a profile choice | proposed |
| [020](020-source-change-alerts.md) | Alerts when a source page changes, checked on a new capture | proposed |
| [021](021-release-builds.md) | Release builds for macOS and Google Play | proposed |
| [022](022-chat-mode.md) | Asking Claude through the Claude chat, by copy and paste | proposed |
| [023](023-interface-language.md) | Interface language: English and Brazilian Portuguese | proposed |
| [024](024-study-browser.md) | Study browser on the desktop: the lesson and an assistant chat, side by side | accepted |
| [025](025-mvp-4-study-suite.md) | MVP 4: Jade StudyBoard, a study suite around the cards | accepted |
| [026](026-study-records.md) | Study records: notes, events, notebook pages and session logs | accepted |
| [027](027-exam-simulation.md) | Exam simulation | accepted |
| [028](028-model-providers.md) | Model providers: OpenAI and Gemini next to Claude | accepted |
| [029](029-notebook-ink.md) | Notebook pages: text and ink on one sheet | accepted |
| [030](030-card-media.md) | Video and audio on cards, and the collection package | accepted |
| [031](031-study-music.md) | Study music: YouTube Music and Spotify | accepted |
| [032](032-google-sign-in.md) | Google sign-in in the desktop web panes | accepted |
| [033](033-answer-sounds.md) | Answer sounds in a review | accepted |
| [034](034-course-run.md) | Course run: an autonomous pass over the pages of a course | accepted |
