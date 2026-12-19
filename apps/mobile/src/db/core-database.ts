// Brings any Drizzle SQLite database to the schema of core and gives what every repository
// needs. On the phone the database is expo-sqlite's; the tests hand in a better-sqlite3 one.
import {
  configureConnection,
  createIdFactory,
  migrate,
  type Clock,
  type CoreDatabase,
  type DbContext,
  type RandomSource,
} from '@jade/core';

export const systemClock: Clock = { now: () => new Date() };

export interface ReadyDatabase {
  context: DbContext;
  /** Tags of the migrations that this start applied. */
  migrated: string[];
}

/** Throws `DatabaseTooNewError` when the data was written by a newer version of the app. */
export function prepareDatabase(
  db: CoreDatabase,
  random: RandomSource,
  clock: Clock = systemClock,
): ReadyDatabase {
  configureConnection(db);
  const migrated = migrate(db, clock);
  return { context: { db, clock, ids: createIdFactory(clock, random) }, migrated };
}
