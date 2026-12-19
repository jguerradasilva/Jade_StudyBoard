# 021. Release builds for macOS and Google Play

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 3: public release on Google Play and of the desktop installer,
  Windows and Mac), F27, ADR 001

## Context

MVP 1 ships an unsigned Windows installer from a version tag (ADR 001) and Android APKs from
EAS's `development` and `preview` profiles. A public release needs a Mac build and an app bundle
that Google Play accepts. Signing certificates and store accounts belong to the owner and cost
money, and the business decision (own key or subscription) is still open.

## Decision

- The `Release` workflow also builds a macOS disk image on a macOS runner, for Apple silicon
  only, and smoke-tests it as it does the Windows build. Both files go into the same draft
  release.
- The Mac app is signed ad hoc (`identity: '-'`, no hardened runtime). Apple silicon will not
  run code with no signature at all; an ad hoc signature needs no certificate. Users confirm
  the first launch once. Developer ID signing and notarization come with an Apple Developer
  membership.
- EAS gets a `production` profile that builds an app bundle, with the version code kept and
  raised by EAS (`appVersionSource: remote`), and a submit profile that uploads to the internal
  testing track as a draft. Store setup and keys stay with the owner (`docs/release.md`).
- iOS stays after the public Android and desktop releases, as the brief says.

## Consequences

- CLAUDE.md names only the `development` and `preview` EAS profiles; `production` is new and
  only used for Google Play.
- With the remote version source, the version code lives in EAS, not in `app.json`. The version
  name still comes from `app.json`.
- Intel Macs get no build. Unsigned builds show a warning on both desktop systems until the
  owner buys certificates.
- The Mac job and the Play profile are not run in this repository's CI on every change; they
  run on a version tag or by hand. The first tagged build is their real test.
