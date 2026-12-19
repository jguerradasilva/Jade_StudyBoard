# 026. Study records: notes, events, notebook pages and session logs

- Status: accepted
- Date: 2026-12-19
- Brief reference: "Pronto para sincronizar" (data model rules), ADR 003, ADR 013

## Context

MVP 4 adds five kinds of data: sticky notes, calendar events, notebook pages, finished Pomodoro
sessions and exam results. All of them must reach the other device, under the rules every
synced record follows: an id made on the device, `updatedAt`, deletion as a mark, and logs that
only grow and name their device.

A table per kind would mean five tables, five migrations, five repositories and five entries in
the sync file and in the merge, for records that are small, few, and never queried by anything
but their kind and a date.

## Decision

Two tables hold all five kinds.

- **`study_items`**: records the user edits. `id`, `kind` (`note`, `event`, `page`), `data`
  (JSON), `createdAt`, `updatedAt`, `deletedAt`. Merged like cards: per id, the last writer
  wins, deletion included.
- **`study_logs`**: records of something that happened. `id`, `kind` (`pomodoro`, `exam`),
  `data` (JSON), `at`, `deviceId`. Never updated, never deleted (triggers, as for
  `review_logs`). Merged by union.

`data` is validated by a Zod schema per kind, in core, on every write and on every read of a
sync file; a record that fails is refused with the file, as today.

- `note`: text, colour (one of a fixed set), order on the board, optional collection.
- `event`: title, local date, optional time and duration, kind (`study`, `exam`, `other`),
  notes, optional collection.
- `page`: title, text, and ink: strokes of a tool (`pen`, `highlighter`), a colour, a width
  and points on a fixed 1000-unit-wide sheet, so a page drawn on a phone looks the same on a
  desktop. Limits on strokes and points per page keep the sync file bounded.
- `pomodoro`: when a focus period ended, its length, optional collection.
- `exam`: the settings of a simulation and its result per question (ADR 027).

**Sync file.** The two lists are added to the snapshot as optional fields with an empty
default, and `syncSchemaVersion` stays 1: an older app reads a new file and drops the fields it
does not know; a new app reads an older file as having none. Because each device writes only
its own file (ADR 013), an older app cannot lose the study records of a newer one.

A kind added later is not known to this version, and a file that holds one is refused as a
whole. A new kind therefore comes with a higher `syncSchemaVersion`, so the older app says to
update instead of calling the file broken.

A reference from a study record to a collection is soft: it is not a foreign key and is not
checked in the sync file, so a note outlives its collection.

Exam answers and Pomodoro sessions never write `review_logs`: the FSRS state of a card depends
only on reviews (ADR 005).

## Consequences

- One migration and one merge rule for everything MVP 4 stores; a sixth kind is a schema, not a
  table.
- No SQL over the fields of `data`: lists are read by kind and filtered in memory. Fine for
  hundreds of notes and events; a notebook of thousands of pages would need an index table.
- Ink makes a page the largest record the app syncs. The limits (strokes, points, text length)
  bound it to a few hundred kilobytes.
- Pasted text in a note or a page goes through the same key-shaped-text check as the rest of
  the sync file.
