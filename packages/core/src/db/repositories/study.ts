// The study records of MVP 4 (ADR 026): items the user edits and logs that only grow.
import { and, asc, eq, isNull } from 'drizzle-orm';

import {
  studyItemSchema,
  studyLogSchema,
  type StudyItem,
  type StudyItemKind,
  type StudyItemOf,
  type StudyLog,
  type StudyLogKind,
  type StudyLogOf,
} from '../../schema/study';
import { nextUpdatedAt, nowText, type DbContext } from '../database';
import { RecordNotFoundError } from '../errors';
import { studyItems, studyLogs } from '../schema';

type DataOf<K extends StudyItemKind> = StudyItemOf<K>['data'];
type LogDataOf<K extends StudyLogKind> = StudyLogOf<K>['data'];

/** A stored row as a study item, or null when it no longer fits the schema of its kind. */
function readItem(row: typeof studyItems.$inferSelect): StudyItem | null {
  const parsed = studyItemSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

/** Adds an item. Throws a ZodError when `data` does not fit its kind. */
export function createStudyItem<K extends StudyItemKind>(
  context: DbContext,
  kind: K,
  data: DataOf<K>,
): StudyItemOf<K> {
  const now = nowText(context.clock);
  const item = studyItemSchema.parse({
    id: context.ids.next('studyItem'),
    kind,
    data,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  context.db.insert(studyItems).values(item).run();
  return item as StudyItemOf<K>;
}

/** The item with this id and kind, deleted or not, or null. */
export function getStudyItem<K extends StudyItemKind>(
  context: DbContext,
  kind: K,
  id: string,
): StudyItemOf<K> | null {
  const row = context.db
    .select()
    .from(studyItems)
    .where(and(eq(studyItems.id, id), eq(studyItems.kind, kind)))
    .get();
  const item = row ? readItem(row) : null;
  return item && item.kind === kind ? (item as StudyItemOf<K>) : null;
}

/** The items of a kind that are not deleted, oldest first. Rows that no longer parse are left out. */
export function listStudyItems<K extends StudyItemKind>(
  context: DbContext,
  kind: K,
): StudyItemOf<K>[] {
  return context.db
    .select()
    .from(studyItems)
    .where(and(eq(studyItems.kind, kind), isNull(studyItems.deletedAt)))
    .orderBy(asc(studyItems.id))
    .all()
    .map(readItem)
    .filter((item): item is StudyItemOf<K> => item !== null && item.kind === kind);
}

/** Replaces the data of an item. Throws `RecordNotFoundError` when it is missing or deleted. */
export function updateStudyItem<K extends StudyItemKind>(
  context: DbContext,
  kind: K,
  id: string,
  data: DataOf<K>,
): StudyItemOf<K> {
  const existing = getStudyItem(context, kind, id);
  if (!existing || existing.deletedAt !== null) throw new RecordNotFoundError('study_items', id);
  const item = studyItemSchema.parse({
    ...existing,
    data,
    updatedAt: nextUpdatedAt(context.clock, existing.updatedAt),
  });
  context.db
    .update(studyItems)
    .set({ data: item.data, updatedAt: item.updatedAt })
    .where(eq(studyItems.id, id))
    .run();
  return item as StudyItemOf<K>;
}

/** Marks an item as deleted (the row stays, for sync). Returns false when there was nothing to do. */
export function deleteStudyItem(context: DbContext, kind: StudyItemKind, id: string): boolean {
  const existing = getStudyItem(context, kind, id);
  if (!existing || existing.deletedAt !== null) return false;
  const stamp = nextUpdatedAt(context.clock, existing.updatedAt);
  context.db
    .update(studyItems)
    .set({ deletedAt: stamp, updatedAt: stamp })
    .where(eq(studyItems.id, id))
    .run();
  return true;
}

/** Adds one log. There is no function to change or remove a log, and the database refuses both. */
export function appendStudyLog<K extends StudyLogKind>(
  context: DbContext,
  input: { kind: K; data: LogDataOf<K>; deviceId: string; at?: string },
): StudyLogOf<K> {
  const log = studyLogSchema.parse({
    id: context.ids.next('studyLog'),
    kind: input.kind,
    data: input.data,
    at: input.at ?? nowText(context.clock),
    deviceId: input.deviceId,
  });
  context.db.insert(studyLogs).values(log).run();
  return log as StudyLogOf<K>;
}

/** The logs of a kind, oldest first. Rows that no longer parse are left out. */
export function listStudyLogs<K extends StudyLogKind>(
  context: DbContext,
  kind: K,
): StudyLogOf<K>[] {
  return context.db
    .select()
    .from(studyLogs)
    .where(eq(studyLogs.kind, kind))
    .orderBy(asc(studyLogs.at), asc(studyLogs.id))
    .all()
    .map((row): StudyLog | null => {
      const parsed = studyLogSchema.safeParse(row);
      return parsed.success ? parsed.data : null;
    })
    .filter((log): log is StudyLogOf<K> => log !== null && log.kind === kind);
}
