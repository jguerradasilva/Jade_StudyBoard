# 003. Sync file and merge rules

- Status: proposed
- Date: 2026-12-18
- Brief reference: D15 (also D2, D6, D10, F17, F24, F25)

## Context

The author creates cards on the desktop and reviews on the phone, so both devices need the same
collections, cards and review history. There is no backend and no account (D2). D15 chooses a file
in the user's own cloud folder: a locally synced folder on the desktop, and a file picked through
the system picker on Android. The data model is already sync-ready: ULID ids, `updatedAt` on every
record, `deletedAt` instead of deletion, and an append-only `review_logs` table with `deviceId`.

Facts checked on 2026-12-18:

- `expo-file-system` 58 can pick a file with `ACTION_OPEN_DOCUMENT` and takes a persistable URI
  permission, so no custom native module is expected. Whether Google Drive's provider honours
  writes and returns fresh content through that URI is not verified yet.
- The README of `ts-fsrs` 6 shows `enable_fuzz: true` in its example configuration. With fuzz on,
  two devices replaying the same reviews can compute different due dates.
- The export example in the brief carries an FSRS snapshot per card but no review history, while
  the brief also says FSRS state is recomputed from the reviews. A collection imported from such a
  file has state that cannot be re-derived.

## Decision

### What is exchanged

- A versioned JSON file (`syncSchemaVersion`), validated with Zod before any merge.
- Included: collections with their generation profiles, cards, sources, review logs, FSRS
  parameters, and the list of known devices. Deleted records are included with `deletedAt`.
- Excluded: the API key, drafts, captures, per-domain consents, device settings, and the derived
  `card_state` table.

### Merge rules

- Collections, profiles, cards, sources and the device list: last writer wins per record, by
  `updatedAt`. The whole record wins, including `deletedAt`.
- Ties (two versions of a record with the same `updatedAt`) are broken by comparing the records
  as text with sorted keys: the version that sorts higher wins. The choice is arbitrary but the
  same on every device. An earlier draft of this ADR broke ties by the higher `deviceId`; records
  do not store which device wrote them, and this rule gives the same guarantee without a new
  column.
- FSRS parameters: last writer wins. Defaults that a device stores on first use are dated at the
  start of time, so they never replace parameters a user chose on another device.
- Review logs: union by id. A log is never updated or deleted. If a file holds a log whose id
  exists locally with other content, the local log stays and the sync reports the count.
- `card_state`: recomputed after the merge for every card that gained logs, and for every card
  when the parameters changed, by replaying its logs ordered by (`reviewedAt`, `id`) through
  `ts-fsrs` with fuzz disabled and the synced parameters.
- The merge is commutative, associative and idempotent. Property tests in core enforce this.
- Timestamps are ISO 8601 in UTC with millisecond precision. Device clocks are trusted. On each
  write, `updatedAt` is at least one millisecond after the record's previous value.
- Tombstones are kept indefinitely in MVP 1.

### Safety

- A file that fails validation, or has a newer `syncSchemaVersion` than the app understands, is
  never merged and never overwritten. For a newer file, the user is told to update the app on
  this device.
- Every reference in a file (card to collection, card to source, review log to card) must point
  at a record in the same file.
- Core does no file access. `syncWithFile` takes the text of the file and returns the text to
  write, or nothing when the file already holds everything. The database changes in one
  transaction.
- A file is not written when any text in it looks like an API key; the sync stops and names the
  field.
- Each device's entry in the device list records the last time that device wrote the file.
- The desktop writes to a temporary file and renames it over the target.
- Merge runs when the app opens, when it closes (best effort) and from "Sync now".
- `deviceId` is created on first run and stored outside the database, so restoring an Android
  backup onto a new phone does not clone the id.

### Export

- When `includesScheduling` is true, the export contains the review logs of the exported cards, so
  the importing device can derive the same FSRS state. The `scheduling` snapshot stays as
  informative data. This changes the schema in the brief; the owner confirmed it on
  2026-12-18.

### Open question: one shared file or one file per device

- Option A, one shared file (as drawn in the prototype): each device reads, merges and writes the
  same file. Simple to explain. Two devices writing while offline make the cloud provider create
  conflict copies, which the Android app cannot see through a single-file permission.
- Option B, one file per device: each device writes only its own file and reads the others. No
  device ever overwrites another, so conflict copies cannot happen. On Android the user picks the
  computer's file once and creates the phone's file once.
- With either option, the desktop also merges any sibling file in the folder that validates as a
  sync file, and leaves it in place; idempotent merge makes that harmless.
- The choice is made after the spike probe that reads and writes a Drive file on Android.

## Consequences

- No server and no Drive API; the user's data stays in the user's cloud account.
- Record-level last-writer-wins loses the older of two concurrent edits to the same card. With
  one user and two devices this is accepted.
- Clock skew between devices can pick the wrong winner. Accepted for MVP 1 and covered by tests
  so that it never corrupts data.
- Review history is never lost in a merge, and both devices compute the same schedule from it.
- The file grows with the review history; at the scale of MVP 1 (thousands of cards) this stays
  in the low megabytes.
- This ADR stays proposed until the Android probe is done and the file layout is chosen.
