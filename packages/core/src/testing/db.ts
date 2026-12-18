// An in-memory database for tests, with a clock and a source of randomness that tests control.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import { configureConnection, type DbContext } from '../db/database';
import { createIdFactory } from '../db/ids';
import { migrate } from '../db/migrate';
import * as schema from '../db/schema';
import type { Clock, RandomSource } from '../ports';

export interface TestClock extends Clock {
  /** Moves the clock forward. */
  advance(ms: number): void;
  set(iso: string): void;
}

export function createTestClock(start = '2026-12-18T10:00:00.000Z'): TestClock {
  let time = new Date(start).getTime();
  return {
    now: () => new Date(time),
    advance: (ms) => {
      time += ms;
    },
    set: (iso) => {
      time = new Date(iso).getTime();
    },
  };
}

/** Not random at all: a counter, so ids differ and tests are repeatable. */
export function createTestRandom(): RandomSource {
  let counter = 0;
  return {
    bytes(length) {
      counter += 1;
      const out = new Uint8Array(length);
      let rest = counter;
      for (let index = length - 1; index >= 0 && rest > 0; index -= 1) {
        out[index] = rest % 256;
        rest = Math.floor(rest / 256);
      }
      return out;
    },
  };
}

export function createTestDatabase() {
  const sqlite = new Database(':memory:');
  const db = drizzle(sqlite, { schema });
  configureConnection(db);
  const clock = createTestClock();
  const context: DbContext = { db, clock, ids: createIdFactory(clock, createTestRandom()) };
  migrate(db, clock);
  return { context, clock, sqlite };
}
