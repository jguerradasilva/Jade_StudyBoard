import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

// @ts-expect-error The script is plain JavaScript without type declarations.
import { renderMigrationsModule } from '../../scripts/embed-migrations.mjs';
import { createTestDatabase } from '../testing/db';
import { DatabaseTooNewError, migrate } from './migrate';
import { MIGRATIONS } from './migrations.generated';

describe('migrations', () => {
  it('creates every table once and is safe to run again', () => {
    const { context, clock, sqlite } = createTestDatabase();
    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual([
      'captures',
      'card_state',
      'cards',
      'collections',
      'devices',
      'domain_consents',
      'drafts',
      'review_logs',
      'schema_migrations',
      'settings',
      'source_alerts',
      'sources',
      'study_items',
      'study_logs',
    ]);
    expect(migrate(context.db, clock)).toEqual([]);
    expect(
      context.db.all<{ tag: string }>(sql`SELECT tag FROM schema_migrations ORDER BY tag`),
    ).toEqual(MIGRATIONS.map((migration) => ({ tag: migration.tag })));
  });

  it('applies a later migration on top of an existing database', () => {
    const { context, clock } = createTestDatabase();
    const next = { tag: '9999_test', statements: ['CREATE TABLE extra (id text PRIMARY KEY)'] };
    expect(migrate(context.db, clock, [...MIGRATIONS, next])).toEqual(['9999_test']);
    expect(context.db.all(sql`SELECT * FROM extra`)).toEqual([]);
  });

  it('rolls a failing migration back as a whole', () => {
    const { context, clock } = createTestDatabase();
    const broken = {
      tag: '9999_broken',
      statements: ['CREATE TABLE half_done (id text PRIMARY KEY)', 'THIS IS NOT SQL'],
    };
    expect(() => migrate(context.db, clock, [...MIGRATIONS, broken])).toThrow();
    expect(() => context.db.all(sql`SELECT * FROM half_done`)).toThrow();
    expect(migrate(context.db, clock)).toEqual([]);
  });

  it('refuses a database written by a newer version of the app', () => {
    const { context, clock } = createTestDatabase();
    expect(() => migrate(context.db, clock, MIGRATIONS.slice(0, 1))).toThrow(DatabaseTooNewError);
  });

  it('has an embedded module that matches the SQL files', async () => {
    const { readFileSync } = await import('node:fs');
    const current = readFileSync(new URL('./migrations.generated.ts', import.meta.url), 'utf8');
    expect((renderMigrationsModule as () => string)()).toBe(current);
  });
});
