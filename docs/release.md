# Releasing Jade StudyBoard

How a version gets to users (MVP 3, ADR 001, ADR 021). The steps marked **owner** need the
owner's own accounts, which are never stored in this repository.

## Desktop: Windows and macOS

1. Set the version: push a tag such as `v0.2.0` from `main`.
2. The `Release` workflow builds, on runners of each system:
   - the Windows installer (`Jade-StudyBoard-Setup-<version>-x64.exe`, NSIS, per user);
   - the macOS disk image for Apple silicon (`Jade-StudyBoard-<version>-arm64.dmg`).

   Each build is started once on its runner and must create its database before it is kept.
3. Both files land in a **draft** GitHub release. **Owner:** install each one on a real machine,
   review a few cards, then publish the release.

Neither build is code-signed yet:

- Windows: SmartScreen says the publisher is unknown. "More info", then "Run anyway".
- macOS: the app is signed ad hoc, not by an Apple developer, so Gatekeeper blocks the first
  launch. Open it once with right-click, Open; on macOS 15 and later, open System Settings,
  Privacy & Security, and press "Open Anyway" under the message about the app.

Signing removes these steps. It needs a code-signing certificate for Windows and an Apple
Developer membership (signing and notarization) for macOS. Both are paid, so they wait for the
business decision of MVP 3. The certificates would go into GitHub secrets, never into the
repository.

An Intel Mac build is not made: GitHub's Intel macOS runners are being retired. It can be added
with a cross-architecture build if testers ask for it.

## Android: Google Play

The app is built with EAS (`apps/mobile/eas.json`):

| Profile | What it makes | For |
| --- | --- | --- |
| `development` | APK with the development client | Working on the app |
| `preview` | APK | Testers who install a file |
| `production` | App bundle (AAB), version code raised by EAS | Google Play |

**Owner**, once:

1. Create the app in the Google Play Console with the package
   `io.github.jguerradasilva.jadeflashcards` and the name "Jade StudyBoard".
2. Let EAS create and keep the upload key (`eas credentials`), or upload your own.
3. Fill in the store listing, the content rating and the target audience.
4. Data safety form. Facts to declare: the app has no account, no analytics and no ads; it keeps
   its data on the device and in a sync file the user chooses. Page content and cards that the
   user chooses to draft from are sent to the API of the model provider the user chose
   (Anthropic, OpenAI or Google, ADR 028) with the user's own key, when the user asks. How Google classifies that transfer is for you to confirm in the form's help. A card's video link plays from YouTube or from the site of the file (ADR 030), and a saved playlist opens in YouTube Music or Spotify (ADR 031): each contacts that service only when the user plays or opens it, with the user's own sign-in there if they made one.
5. A privacy policy URL is required. It can say the same as the form.
6. For `eas submit`, create a Google service account with access to the app and keep its JSON
   key on your machine only.

**Owner**, for each version:

```bash
cd apps/mobile
eas build --platform android --profile production
eas submit --platform android --profile production
```

The submit profile uploads to the **internal testing** track as a draft. Promote it to closed
or production testing in the Play Console after checking it on a phone.

## Before any release

- `main` is green in CI (typecheck, lint, unit tests, desktop end-to-end tests, the Android
  bundle check, licences).
- The prompt answers in `packages/core/src/claude/prompts/reference/answers/` are synthetic. Record
  real ones once (it costs a few cents, see the README there) and read the cards before a
  public release.
