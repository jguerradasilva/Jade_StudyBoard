# 010. Android app shell

- Status: proposed
- Date: 2026-12-19
- Brief reference: D16, F26 (also ADR 001, ADR 002)

## Context

Issue #22 starts the Android app: Expo Router, the database on expo-sqlite, EAS profiles and the
navigation of the Focus layout. Some choices were left for this issue: the package id, the Expo
SDK, how core gets randomness on Hermes, and how the app is checked without a phone in CI.

## Decision

- **Expo SDK 58** (React Native 0.88, React 19.3), the latest stable SDK when the app was
  started. Versions of Expo modules come from the map the `expo` package ships
  (`bundledNativeModules.json`), the same source `expo install` uses.
- **Package id `io.github.jguerradasilva.jadeflashcards`.** It sits under a domain the owner
  controls (the GitHub account) and has no "Anki", "Claude" or "Anthropic". It cannot change
  after the first release on a store, so it is to be confirmed by the owner before #30.
- **Routes in `apps/mobile/app/`**, as CLAUDE.md lays out; screens' code outside routes in
  `apps/mobile/src/`. Navigation: a stack with the tabs (Review, "+" for a new import,
  Collections) and Settings, reached from the gear at the top of each main screen. The tab bar
  is drawn by the app (`expo-router/js-tabs`), to follow the prototype's round "+".
- **Database:** `expo-sqlite` through Drizzle's `expo-sqlite` driver, WAL journal, the same
  core migrations as the desktop. Opening the database is synchronous, before the first screen.
- **Randomness:** `expo-crypto`'s `getRandomBytes`, given to core as its `RandomSource`; Hermes
  has no `crypto.getRandomValues` of its own.
- **Checks without a phone:** CI bundles the app for Android with Metro and compiles it to
  Hermes bytecode (`bundle:check`), so a core change that Metro or Hermes cannot take fails the
  build. The logic of the app is tested in Node; a Maestro flow (`.maestro/smoke.yaml`) is run
  on a phone or emulator by hand until the release work adds a device to CI.
- **No app icon yet.** Expo's template images are not used; the icon arrives with the
  installers (#30).

## Consequences

- The development build (`eas build --profile development`) and the Maestro flow need the
  owner's Expo account and a phone: they are not run by CI.
- Upgrading the SDK is a pull request of its own, with `bundle:check` and the Maestro flow.
