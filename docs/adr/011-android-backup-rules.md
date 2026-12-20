# 011. Android backup rules

- Status: proposed
- Date: 2026-12-19
- Brief reference: F24 (also F1, ADR 003, ADR 010)

## Context

F24 asks for Android Auto Backup of the user's data, with the API key left out. The key is in
expo-secure-store (Android Keystore), and so is the device id (ADR 010). expo-secure-store has
its own backup rules, but they only *include* shared preferences: in an Android rule file, as
soon as one `<include>` is present, nothing else is backed up. With those rules the database
(kept by expo-sqlite in `files/SQLite`) would not be backed up at all. This was found by
reading the rules a local `expo prebuild` writes, not on a device.

## Decision

- A config plugin of the app (`apps/mobile/plugins/with-backup-rules.js`) writes the rules for
  both Android 11 and lower (`fullBackupContent`) and Android 12 and higher
  (`dataExtractionRules`, cloud backup and device transfer):
  - include `files/SQLite/` (the database and its WAL file);
  - include shared preferences;
  - exclude `SecureStore.xml`, the preferences file of expo-secure-store (API key, device id).
- expo-secure-store's own rules are turned off (`configureAndroidBackup: false`).
- `allowBackup` is set to true explicitly.

## Consequences

- A phone restored from a backup has the collections, cards, reviews and settings, but no API
  key (the user enters it again) and a new device id, so its reviews are told apart from the
  old phone's in a merge (ADR 003). Entries of the Keystore cannot be restored in any case.
- The rules are checked by reading the output of `expo prebuild`. A backup and restore on a
  device or emulator (`adb shell bmgr backupnow` and a reinstall) is still to be done by the
  owner before the release.
- A new place for user data (for example, sync files in another folder) must be added here.
- Added with ADR 030: the media files of the cards (`files/media/`) are in the device transfer
  rules only. The cloud backup holds 25 MB for the whole app and is skipped when the app passes
  it, so media stays out of it to keep the database's copy.
