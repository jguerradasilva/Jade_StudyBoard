import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCollection, DatabaseTooNewError, listCollections } from '@jade/core';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from './database';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'jade-db-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('openDatabase', () => {
  it('creates the file with the current schema, and applies each migration once', () => {
    const file = join(directory, 'jade.db');

    const first = openDatabase(file);
    expect(first.migrated.length).toBeGreaterThan(0);
    createCollection(first.context, { name: 'Claude Associate' });
    first.close();

    const second = openDatabase(file);
    expect(second.migrated).toEqual([]);
    expect(listCollections(second.context).map((entry) => entry.name)).toEqual([
      'Claude Associate',
    ]);
    second.close();
  });

  it('turns on foreign keys and write-ahead logging', () => {
    const { context, close } = openDatabase(join(directory, 'jade.db'));
    expect(context.db.all(sql`PRAGMA foreign_keys`)).toEqual([{ foreign_keys: 1 }]);
    expect(context.db.all(sql`PRAGMA journal_mode`)).toEqual([{ journal_mode: 'wal' }]);
    close();
  });

  it('gives ids of the right kind from real randomness', () => {
    const { context, close } = openDatabase(':memory:');
    const ids = new Set(Array.from({ length: 50 }, () => context.ids.next('card')));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^card_[0-9A-HJKMNP-TV-Z]{26}$/);
    close();
  });

  it('refuses a database written by a newer version and leaves the file usable', () => {
    const file = join(directory, 'jade.db');
    const first = openDatabase(file);
    first.context.db.run(
      sql`INSERT INTO schema_migrations (tag, applied_at) VALUES ('9999_future', '2030-01-01T00:00:00.000Z')`,
    );
    first.close();

    expect(() => openDatabase(file)).toThrow(DatabaseTooNewError);
    // The failed open released the file: it can be removed (afterEach) and opened again.
    expect(() => openDatabase(file)).toThrow(DatabaseTooNewError);
  });
});
