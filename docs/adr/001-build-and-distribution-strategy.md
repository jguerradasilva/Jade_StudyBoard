# 001. Build and distribution strategy

- Status: accepted
- Date: 2026-12-18
- Brief reference: D16, D17 (also F27 and the "Licences" non-functional requirement)

## Context

MVP 1 ships two apps from one repository: an Android app (Expo / React Native) and a desktop app
(Electron), Windows first. The author works part time and does not want to maintain an Android
toolchain locally. The app is meant to be sold later, so no copyleft code may enter the product.

Facts checked on 2026-12-18:

- `electron` and `electron-builder` are MIT on npm. The Electron runtime that ends up in the
  installer also contains Chromium and a dynamically linked FFmpeg library (LGPL-2.1-or-later).
  A licence check over the npm tree does not see these.
- The brief allows only MIT, Apache-2.0, BSD and ISC. Common transitive packages use other
  permissive or data licences: `caniuse-lite` is CC-BY-4.0, `argparse` is PSF-2.0, `lightningcss`
  is MPL-2.0 and `node-forge` is `(BSD-3-Clause OR GPL-2.0)`. Whether each one is in our tree
  depends on the final toolchain, but a four-licence allowlist is expected to fail CI as soon as
  Vite or Expo is installed.

## Decision

### Android

- Build with EAS Build. Two profiles in `eas.json`:
  - `development`: development client, internal distribution, for day-to-day work on a real phone.
  - `preview`: release-mode APK, internal distribution, for the MVP 1 exit check and for testers.
- Fallback when the free EAS quota runs out: local build with the Android SDK
  (`expo prebuild` followed by Gradle). The fallback is documented, not automated.
- No Google Play submission in MVP 1.

### Desktop

- Package with electron-builder. Windows x64 NSIS installer first (F27); macOS is built later and
  is not required for the MVP 1 gate.
- The installer is built in GitHub Actions on a Windows runner when a version tag is pushed.
- The installer is not code-signed in MVP 1. The SmartScreen warning is accepted for personal use
  and revisited before any public release.
- No auto-update in MVP 1. It would add a network call that the local-first rule does not need yet.
- Native modules (`better-sqlite3`) are rebuilt for the Electron ABI by electron-builder and kept
  outside the asar archive.

### Secrets

- No keys or tokens are committed. EAS manages the Android signing credentials. CI reads
  `EXPO_TOKEN` from GitHub secrets once the APK build enters CI.
- The user's Anthropic API key is never part of any build, log or artefact.

### Licence policy

- CI checks the whole npm dependency tree (production and development) on every pull request,
  using `pnpm licenses list --json` and a small script in `scripts/check-licenses.mjs`.
- Allowed: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, and the permissive equivalents 0BSD,
  MIT-0, BlueOak-1.0.0, CC0-1.0, Unlicense, Python-2.0 and PSF-2.0.
- CC-BY-4.0 is allowed only for data-only packages named in the script (today: `caniuse-lite`).
- A dual-licensed package passes when at least one alternative is allowed; we use it under that
  alternative.
- MPL-2.0 is allowed only for build-time tools named one by one in an exception list. Nothing
  under MPL-2.0 is bundled into the apps.
- Another permissive licence is allowed only for a build-time tool named with it in the script
  (today: `truncate-utf8-bytes`, WTFPL, used by electron-builder; added 2026-12-19). Nothing
  under such an exception is bundled into the apps.
- Denied: GPL, AGPL, LGPL, SSPL, and any package with a missing or unrecognised licence.
- The desktop installer keeps Electron's `LICENSE` and `LICENSES.chromium.html`, which cover
  Chromium and FFmpeg.

## Consequences

- No local Android toolchain is needed; build time and quota depend on EAS.
- Windows users see a SmartScreen warning until the installer is signed.
- The licence policy is wider than the wording in the brief. It keeps the intent (no copyleft in
  the product) and makes the CI check passable. The owner confirmed the widening on
  2026-12-18.
- The installer is not literally "MIT, Apache, BSD and ISC only": it ships FFmpeg under the LGPL
  as a separate library, which is how every Electron app is distributed.
- Every new exception (data-only or MPL-2.0) is a reviewed change to the script.
