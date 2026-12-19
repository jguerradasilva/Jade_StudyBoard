# 013. One sync file per device in a chosen folder

- Status: proposed
- Date: 2026-12-19
- Brief reference: F25, D15 (settles the open question of ADR 003)

## Context

ADR 003 left open whether devices share one sync file (option A) or each write their own
(option B), to be settled by a probe on an Android phone. That probe needs a device and has not
run. Meanwhile `expo-file-system` 58 offers `Directory.pickDirectoryAsync`, which gives the app a
persistent grant to a whole folder through the Storage Access Framework, so the phone can list and
read every file in the folder, not just one.

## Decision

- Option B. Each device writes only `jade-sync-<deviceId>.json` in the folder the user chooses:
  a local folder kept by the cloud provider's app on the desktop, a folder picked through the
  system picker on Android.
- Each sync reads every file in the folder whose name starts with `jade-sync-` and ends in
  `.json`, merges them all (ADR 003 rules) and writes the device's own file when it lacks
  anything. Conflict copies the provider makes are read in the same way and left in place.
- A file of another device that fails validation is skipped and named in the result; the
  device's own file that fails validation, or comes from a newer version, stops the sync and is
  not overwritten.
- The own file is rewritten only when it misses a record other than another device's entry.
  Device entries change on every write, so rewriting for them alone would make two devices
  answer each other's writes forever; they travel with the next real change.
- Files over 64 MB are not read.
- Core keeps the folder location and the outcome of the last sync as device settings
  (`device.syncFolder`, `device.lastSync`); they are never synced. Core gives both apps the
  status sentence and the device list.
- Triggers: when the app opens, when it closes or goes to the background (best effort), and from
  Sync now.

## Consequences

- No device overwrites another's file, so concurrent writes cannot lose data even before the
  merge runs.
- The folder holds one file per device that ever synced. A device that is retired leaves its file
  behind; deleting it is safe because every other file holds the same records once merged.
- On Android, whether Google Drive's provider gives fresh content through a folder grant is not
  verified. If it does not, the fallback is ADR 003's option A with a single picked file.
- ADR 003 stays the source of the merge rules; this ADR only replaces its file layout.
