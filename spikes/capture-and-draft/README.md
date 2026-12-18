# Spike: capture a page and draft cards

Throwaway code for issues #1 and #2. It answers the questions the brief marks as "verify" before
any product code is written, and its results decide whether ADR 004 (capture approach) is accepted.

**This is not product code.** It sits outside the pnpm workspace, has its own `package.json`, and
nothing in `packages/` or `apps/` may import it. What survives goes to `packages/core` as a
rewrite, with tests.

Everything the spike writes goes to `results/`, which is git-ignored. Captured pages and model
responses are third-party content: never commit them.

## What it has

| Part | File | What it does |
| --- | --- | --- |
| Extraction script | `src/extract/extract.js` | One dependency-free function, run inside each frame of the page. Returns text blocks (with `hidden`, a reason, a role and the nearest heading), images, frames and long `data-*` texts. Never clicks. |
| Capture host | `src/capture/` | Electron window with a toolbar and an isolated browser (`persist:capture` session, sandbox, no preload). Runs the script in every frame, validates the result with Zod, fetches images through the browser session, takes screenshots. |
| Selftest | `npm run selftest` | Captures local fixture pages and checks 39 expectations. No network, no account. |
| Coverage score | `src/score/coverage.mjs` | Compares a capture with a hand-written checklist of sentences. |
| Drafting | `src/draft/draft.mjs` | Sends profile + capture to the Claude API with structured output and prompt caching; checks every card; logs tokens, cache reads, latency, cost and stop reason. |

## Setup

Node 22 or newer.

```bash
cd spikes/capture-and-draft
npm install
npm run selftest
```

The first Electron run downloads the Electron binary (about 100 MB). The selftest should end with
`Selftest passed.` On Linux without a display or GPU, run it as
`xvfb-run -a npx electron --no-sandbox --disable-gpu . --selftest`.

## 1. Capture (issue #1)

```bash
npm run capture
```

Type the address, sign in by hand if the site needs it, go to the lesson and press **Capture
page**. Tick **Full-page screenshots** to also save the page as viewport-sized tiles. Each capture
goes to `results/<time>-<title>/`:

- `capture.json`: everything (frames, blocks, images, tiles, timings, statistics);
- `text.md`: the text as the model will see it, with `[hidden]` marks, for a quick read;
- `images/`, `tiles/`, `visible.jpg`.

### Protocol

Choose five real pages you are entitled to study. At least one must be a course page with flip
cards, and at least one must need a sign-in. For each page:

1. Before capturing, write `results/<name>.gold.txt`: ten sentences copied from the page, one per
   line. Start a line with `[back]` when the sentence is on the hidden side of a flip card (or
   anything that only shows after a click). Do not flip the cards before capturing.
2. Capture with full-page screenshots on.
3. Score it:

   ```bash
   npm run score -- results/<capture-folder> results/<name>.gold.txt
   ```

   The table is printed and a row is added to `results/coverage.csv`.
4. Open `images/` and count the content images of the lesson that are missing.
5. Open `tiles/` and check that the tiles, in order, show the page with no gap.

Also check once:

- **S1 sign-in**: sign in with e-mail and password, close the app, open it again: still signed in?
  Try Google sign-in on one site and write down what happens (it is expected to be blocked).
- **Pages in frames**: `capture.json` → `stats.frames` and `framesFailed`.
- **Content that is not in the DOM**: if a flip-card back is missing, look at `attributeTexts` in
  `capture.json` and note whether the site loads the back only on click, or draws it on a canvas.

### Thresholds (from ADR 004)

| # | Check | Target |
| --- | --- | --- |
| S1 | E-mail and password sign-in works and survives a restart | yes |
| S2 | Checklist sentences captured | ≥ 95% |
| S2 | Flip-card backs captured without flipping, flagged hidden | 100% |
| S3 | Content images saved, long edge ≤ 1568 px | ≥ 90% |
| S4 | Full-page tiles with no gap, ten viewports | < 5 s |
| S5 | Page cannot reach any app API; tampered result rejected | yes (selftest) |

## 2. Drafting (issue #2)

Credentials come from the environment only:

```bash
ant auth login   # or set ANTHROPIC_API_KEY
```

Copy `profiles/example-profile.json`, describe your exam in it, then:

```bash
# 10 cards from a capture, default model claude-sonnet-5-5, effort medium
npm run draft -- --capture results/<capture-folder> --profile profiles/my-exam.json

# cache check: the second call, within 5 minutes, should show "cache read" above zero
npm run draft -- --capture results/<capture-folder> --profile profiles/my-exam.json --repeat 2

# effort comparison on two pages
npm run draft -- --capture results/<capture-folder> --effort low
npm run draft -- --capture results/<capture-folder> --effort high

# pasted text instead of a capture (F8)
npm run draft -- --paste notes.txt --count 5

# see the request without calling the API
npm run draft -- --capture results/<capture-folder> --dry-run
```

Other flags: `--count 1..30`, `--options 2..5`, `--focus "only the section on caching"`,
`--adjustment "harder this time"`, `--model`, `--no-images`, `--max-images`, `--tiles` (attach the
page screenshots), `--include-chrome` (keep navigation and footer), `--no-fallback`,
`--max-tokens`.

Each run writes `drafts/<run>/drafts.md` inside the capture folder (rate every card there: keep,
edit or discard), `cards.json`, the raw `response.json`, and one row in `results/metrics.csv`.

How the request is built:

- `system`: app rules, then the generation profile, with a cache breakpoint after the profile.
- `user`: images, then the captured page inside `<captured_content>` with a second cache
  breakpoint, then the import settings (count, options, focus), which are never cached.
- Structured output through `output_config.format` with a loose schema; the strict checks
  (option count, one correct answer, excerpt ≤ 300 characters and present in the capture, no
  option letters in the explanation) run per card afterwards.
- The server-side refusal fallback (`fallbacks: "default"`, a beta) is on unless `--no-fallback`
  is given. `metrics.csv` records whether a fallback model served the answer.
- A cache prefix shorter than the model's minimum is silently not cached. With a short profile,
  the first breakpoint may show no cache read; the second one (profile + page) should.

### Thresholds

| Check | Target |
| --- | --- |
| Cards passing the checks on the first try, over 5 pages × 10 cards | ≥ 48 of 50, no run under 9 |
| Source excerpts found in the capture | ≥ 90% |
| Second call within 5 minutes | `cache_read_input_tokens` > 0 |
| Latency per call (effort low, medium, high on two pages) | median < 45 s, max < 60 s |
| Cost of a text-only import | < US$ 0.10 |
| Cards you would keep without editing | ≥ 70% |
| Correct answers that contradict the source | 0 |
| Explanations that mention an option letter or position | 0 |

## Results

### Verified with the selftest (Linux container, Electron 45.8.2, 2026-12-18)

These prove the mechanics on synthetic pages. They say nothing yet about real course platforms.

- Hidden content is read without any click and flagged with a reason: back of a CSS flip card
  (3D transform with `backface-visibility`), `display: none`, `opacity: 0`, `visibility: hidden`,
  closed `<details>`, collapsed panels, inactive tabs, screen-reader-only text.
- A flipped card is read correctly: its back is visible and its front is the hidden side.
- Open shadow roots and slotted content are read. Text written by scripts is read.
- A cross-site iframe is captured as its own frame from the main process.
- Images: fetched through the browser session (an image that needs the session cookie works),
  lazy images from `data-src` (with or without a placeholder `src`), images inside closed accordions; inline SVG and canvas are clipped
  from the rendered page; a 2400 px image is downscaled to 1568 px.
- Full-page tiles cover the page with no gap (4 viewports in about 0.4 s).
- The page sees no Node or app API, permission requests are denied, and a page that tampers with
  the extraction result is rejected by the schema.
- Finding: with an ES module entry point, `await app.whenReady()` at the top level never
  resolves, because Electron emits `ready` only after the entry module finished loading. Use
  `app.whenReady().then(...)`.
- The drafting request was checked against a local mock of the API only (request shape, parsing,
  metrics). No real call has been made yet.

### To fill in on the owner's machine

| Page | Sign-in | Sentences | Flip backs | Images | Tiles (count, ms) | Frames (failed) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | /10 | / | / | | | |
| 2 | | /10 | / | / | | | |
| 3 | | /10 | / | / | | | |
| 4 | | /10 | / | / | | | |
| 5 | | /10 | / | / | | | |

| Page | Effort | Valid cards | Excerpts found | Latency | Cache read | Cost | Kept / edited / discarded |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | medium | /10 | /10 | | | | |
| 2 | medium | /10 | /10 | | | | |
| 3 | medium | /10 | /10 | | | | |
| 4 | medium | /10 | /10 | | | | |
| 5 | medium | /10 | /10 | | | | |

Decisions to record after the runs: accept or change ADR 004; SDK or direct `fetch` as the
transport (ADR 002: the SDK works in Node, but its README says React Native is not supported);
default effort for drafting.

## Known limits

- Content that the site only loads after a click is not in the DOM and is not captured. The
  fallbacks are the screenshot tiles (`--tiles` when drafting) and pasted text.
- Canvas and video are captured as pictures only. Closed shadow roots are not readable.
- Clipping an element from the page works in the main frame only, and a sticky header can cover
  part of the clip. Images inside frames are fetched, not clipped.
- Tiles follow the scroll of the page itself. A page that scrolls inside an inner panel yields a
  single tile.
- A link that opens a new window loads in the same view, so a sign-in that depends on a popup
  talking back to its opener will not complete.
- GIF and WebP images are kept as they are (not downscaled).
