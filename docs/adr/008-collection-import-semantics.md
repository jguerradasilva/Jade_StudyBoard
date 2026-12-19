# 008. Collection import semantics

- Status: proposed
- Date: 2026-12-19
- Brief reference: F17 (also D15, ADR 003)

## Context

F17 asks for a collection to be exported as JSON, with its generation profile and optionally its
scheduling, and for the same JSON to be imported. The brief fixes the file format (schema v1) and
says an import is validated as a whole and reports which card failed, and that the importing
device recomputes FSRS state from `reviewLogs` (ADR 003).

It does not say what an import does to records that are already on the device. The file carries
the ids of the collection, its cards and its reviews, so two readings are possible:

1. **Restore by id:** a record with a known id replaces or merges with the local one, like a sync.
2. **Copy:** the file always becomes a new collection with new ids.

The cases an export is used for are a backup kept by the user, a collection passed to another
person, and a collection moved to a device that does not sync. Keeping two devices in step is the
job of the sync file (ADR 003), which carries deleted records, sources and every collection, and
has merge rules that are tested to be commutative and idempotent.

## Decision

An import is a copy.

- The collection, every card and every review log get new ids from the importing device. Nothing
  already on the device is changed or removed, whatever ids the file carries.
- Importing the same file twice gives two collections. When a live collection already has the
  name in the file, the new one is called "Name (imported)", then "Name (imported 2)", and so on.
- A card keeps its `createdAt` from the file; its `updatedAt` is the time of the import. Cards
  are not linked to a `sources` record (the file has none); the URL, section and excerpt travel
  on the card.
- With `includesScheduling`, review logs are copied with their rating, `reviewedAt` and
  `deviceId`, pointing at the new card ids. The FSRS state of the imported cards is then
  recomputed from those logs with this device's parameters. The `scheduling` block of the file is
  not read.
- The file is checked as a whole before anything is stored (`parseExportFile`): any problem and
  nothing is imported, and every problem is listed, naming the card where there is one. The
  store itself runs in one transaction.
- A file larger than 20 MB is refused before it is parsed.
- The logic lives in core (`exportCollection`, `importCollection`); the apps only pick the file
  and show the result.

## Consequences

- An import can never damage a collection the user has, and there is no merge to explain.
- Restoring a backup on a device that still has the collection gives a second copy, which the
  user deletes by hand. Two devices that should stay equal must use sync, not export and import.
- Reviews keep the id of the device that made them, so the history shows reviews from devices
  that are not in this device's sync list. Nothing uses that list to read reviews.
- A later format that wants restore-by-id adds it as a separate action with its own ADR.
