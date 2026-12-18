import { sql } from 'drizzle-orm';

import type { Clock } from '../ports';
import { nowText, type CoreDatabase } from './database';
import { MIGRATIONS } from './migrations.generated';

export interface Migration {
  tag: string;
  statements: string[];
}

/** The database was written by a newer version of the app than this one. */
export class DatabaseTooNewError extends Error {
  constructor(tag: string) {
    super(`The database has migration "${tag}", which this version of the app does not know.`);
    this.name = 'DatabaseTooNewError';
  }
}

/**
 * Brings the database to the current schema. Each migration runs once, inside a transaction, and
 * is recorded in `schema_migrations`. Returns the tags that were applied by this call.
 */
export function migrate(
  db: CoreDatabase,
  clock: Clock,
  migrations: readonly Migration[] = MIGRATIONS,
): string[] {
  db.run(
    sql`CREATE TABLE IF NOT EXISTS schema_migrations (tag text PRIMARY KEY NOT NULL, applied_at text NOT NULL)`,
  );
  const applied = new Set(
    db.all<{ tag: string }>(sql`SELECT tag FROM schema_migrations`).map((row) => row.tag),
  );
  const known = new Set(migrations.map((migration) => migration.tag));
  for (const tag of applied) {
    if (!known.has(tag)) throw new DatabaseTooNewError(tag);
  }

  const ran: string[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.tag)) continue;
    db.transaction((tx) => {
      for (const statement of migration.statements) tx.run(sql.raw(statement));
      tx.run(
        sql`INSERT INTO schema_migrations (tag, applied_at) VALUES (${migration.tag}, ${nowText(clock)})`,
      );
    });
    ran.push(migration.tag);
  }
  return ran;
}
