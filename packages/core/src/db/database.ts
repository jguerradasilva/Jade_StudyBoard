import { sql } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type { Clock } from '../ports';
import type { IdFactory } from './ids';
import type * as schema from './schema';

/**
 * The database as core sees it: any synchronous Drizzle SQLite database with these tables.
 * The desktop app opens it with better-sqlite3 and the Android app with expo-sqlite.
 */
export type CoreDatabase = BaseSQLiteDatabase<'sync', unknown, typeof schema>;

/** What every repository needs. */
export interface DbContext {
  db: CoreDatabase;
  clock: Clock;
  ids: IdFactory;
}

/** Settings each new connection needs before use. */
export function configureConnection(db: CoreDatabase): void {
  // SQLite does not enforce foreign keys unless asked, per connection.
  db.run(sql`PRAGMA foreign_keys = ON`);
}

/** The time of a write, in the format stored in the database. */
export function nowText(clock: Clock): string {
  return clock.now().toISOString();
}

/**
 * `updatedAt` for a write to an existing record: the current time, and always at least one
 * millisecond after the previous value, so a later write on the same device always wins a merge
 * even when the clock did not move (ADR 003).
 */
export function nextUpdatedAt(clock: Clock, previous: string): string {
  const now = clock.now().getTime();
  const floor = new Date(previous).getTime() + 1;
  return new Date(Math.max(now, floor)).toISOString();
}
