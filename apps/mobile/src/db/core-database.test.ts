import { createCollection, listCollections, tables } from '@jade/core';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';

import { prepareDatabase } from './core-database';

// The phone opens its file with expo-sqlite; any synchronous Drizzle SQLite database takes the
// same path through core, so better-sqlite3 stands in for it here.
const random = { bytes: (length: number) => new Uint8Array(length).fill(7) };

describe('prepareDatabase', () => {
  it('migrates a new database once and gives a context that writes', () => {
    const sqlite = new Database(':memory:');
    const db = drizzle(sqlite, { schema: tables });
    const first = prepareDatabase(db, random);
    expect(first.migrated.length).toBeGreaterThan(0);
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);

    const collection = createCollection(first.context, { name: 'Biology' });
    expect(collection.id).toMatch(/^col_[0-7][0-9A-HJKMNP-TV-Z]{25}$/);

    const again = prepareDatabase(db, random);
    expect(again.migrated).toEqual([]);
    expect(listCollections(again.context).map((entry) => entry.name)).toEqual(['Biology']);
    sqlite.close();
  });
});
