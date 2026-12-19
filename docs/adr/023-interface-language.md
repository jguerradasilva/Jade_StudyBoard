# 023. Interface language: English and Brazilian Portuguese

- Status: proposed
- Date: 2026-12-19
- Brief reference: D11 (interface in English), open question on the interface language

## Context

D11 kept the interface in English until testers asked for Portuguese. The owner, the first
tester, asked for a language choice with Brazilian Portuguese. Both apps have the same features
(fixed rule), so both need the same texts, and some texts come from core: error messages of the
Claude client, sync messages, the labels of the profile choices, "Today" and "In 3 days".

## Decision

The interface has two languages, English (`en`, the fallback) and Brazilian Portuguese (`pt-BR`).

- **Choice.** Settings (and the first-run screen of the desktop) offer "Same as the system",
  English and Português (Brasil), each language named in itself. The choice is a device setting
  (`device.language`, stored as `system` when the user follows the system) and is never synced:
  two devices of the same person may show different languages. Any Portuguese system language
  gives `pt-BR`; anything else gives English.
- **Catalogs.** Texts are typed catalogs, one object per language with the same shape, checked
  by the compiler and by a test that compares the shapes (functions with the same number of
  parameters). Plurals and word order live in the catalog as small functions, not in the screens.
  No i18n library: the two catalogs and `pick` are a few lines, with no new dependency.
  - Core has the texts core produces (`coreMessages()`).
  - Each app has its own catalog for its screens (`t()` in the desktop renderer), because the
    layouts differ; the main process of the desktop has a small catalog of its own.
- **Active language.** One language is active per process (`setLocale`, `getLocale`). The desktop
  main process sets it from the preference and `app.getLocale()`; the window reads the preference
  before its first paint. A change in Settings is sent to the main process, which switches its own
  texts, and the window switches the active language. The App listens to the language and draws
  every screen again, so nothing is lost: no reload, no unsaved edit dropped. On Android one
  process holds everything: the language comes from the preference and the phone's locale (as
  Intl reports it) when the database opens, and each component reads its texts through `useT()`,
  which draws it again on a change. Labels built by core and held in state (the parts of a
  capture) are built again when the language changes.
- **What is not translated.**
  - The prompts sent to Claude stay in English. The language of the cards is the profile's
    (F3), independent of the interface.
  - Model names, brand names and texts written by Claude (explanations, quality findings) are
    shown as they are.
  - Messages already stored keep the language they were written in (the last sync message).
  - Validation details of the import file and of internal ids stay in English; the common ones a
    user meets while editing (blank field, web address, language tag) are translated.
- **Formatting.** Numbers and dates use the active language (`formatNumber`, `toLocaleDateString`
  with `getLocale()`), so `1.5 years` is `1,5 anos`.

## Consequences

- Every new text needs both languages; the compiler refuses a catalog with a missing entry.
- Android has its own catalog for its screens (`apps/mobile/src/i18n/`), with the same shape check
  as the desktop's, and the language choice in Settings and on the first screen.
- CLAUDE.md and the brief no longer say the interface is English only. Code, comments, commits and
  documentation stay in English.
- A third language means a third catalog of each kind and one entry in `LOCALES`.
