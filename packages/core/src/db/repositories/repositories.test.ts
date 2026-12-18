import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { cardSchema, type CardContent } from '../../schema/card';
import { collectionSchema } from '../../schema/collection';
import { DEFAULT_GENERATION_PROFILE } from '../../schema/profile';
import { createTestDatabase } from '../../testing/db';
import { makeCard, makeReviewLog, ulid } from '../../testing/fixtures';
import { RecordNotFoundError } from '../errors';
import { createCards, createSource, deleteCard, getCard, listCards, updateCard } from './cards';
import {
  createCollection,
  deleteCollection,
  getCollection,
  listCollections,
  renameCollection,
  updateGenerationProfile,
} from './collections';
import { addMissingReviewLogs, appendReviewLog, listReviewLogs } from './review-logs';
import { getSetting, setSetting } from './settings';

const deviceId = `dev_${ulid(1)}`;

function content(overrides: Partial<CardContent> = {}): CardContent {
  const { question, options, correctOptionIds, explanation, source, tags } = makeCard(1);
  return { question, options, correctOptionIds, explanation, source, tags, ...overrides };
}

describe('collections', () => {
  it('creates a collection with a ULID id, timestamps and the default profile', () => {
    const { context } = createTestDatabase();
    const collection = createCollection(context, { name: 'Claude Associate' });
    expect(collectionSchema.safeParse(collection).success).toBe(true);
    expect(collection).toMatchObject({
      name: 'Claude Associate',
      generationProfile: DEFAULT_GENERATION_PROFILE,
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T10:00:00.000Z',
      deletedAt: null,
    });
    expect(getCollection(context, collection.id)).toEqual(collection);
  });

  it('rejects a blank name and changes nothing', () => {
    const { context } = createTestDatabase();
    expect(() => createCollection(context, { name: '  ' })).toThrow(z.ZodError);
    const collection = createCollection(context, { name: 'Biology' });
    expect(() => renameCollection(context, collection.id, '')).toThrow(z.ZodError);
    expect(getCollection(context, collection.id)?.name).toBe('Biology');
  });

  it('sets updatedAt on every write, moving forward even when the clock does not', () => {
    const { context, clock } = createTestDatabase();
    const created = createCollection(context, { name: 'Biology' });
    const renamed = renameCollection(context, created.id, 'Cell biology');
    expect(renamed.updatedAt).toBe('2026-12-18T10:00:00.001Z');
    expect(renamed.createdAt).toBe(created.createdAt);

    clock.advance(60_000);
    const profiled = updateGenerationProfile(context, created.id, {
      ...DEFAULT_GENERATION_PROFILE,
      difficulty: 'hard',
    });
    expect(profiled.updatedAt).toBe('2026-12-18T10:01:00.000Z');
    expect(getCollection(context, created.id)).toEqual(profiled);

    // A clock that went backwards must not produce an older updatedAt.
    clock.set('2026-12-18T09:00:00.000Z');
    expect(renameCollection(context, created.id, 'Cells').updatedAt).toBe(
      '2026-12-18T10:01:00.001Z',
    );
  });

  it('lists collections by name and leaves deleted ones out', () => {
    const { context } = createTestDatabase();
    const zoology = createCollection(context, { name: 'Zoology' });
    const anatomy = createCollection(context, { name: 'Anatomy' });
    expect(listCollections(context).map((item) => item.name)).toEqual(['Anatomy', 'Zoology']);
    deleteCollection(context, zoology.id);
    expect(listCollections(context)).toEqual([anatomy]);
  });

  it('deletes by marking the collection and its cards, never by removing rows', () => {
    const { context, clock, sqlite } = createTestDatabase();
    const collection = createCollection(context, { name: 'Biology' });
    const [card] = createCards(context, collection.id, [content()]);
    clock.advance(5000);
    deleteCollection(context, collection.id);

    expect(getCollection(context, collection.id)).toBeNull();
    expect(listCards(context, collection.id)).toEqual([]);
    expect(card && getCard(context, card.id)).toBeNull();
    const rows = (table: string) =>
      sqlite.prepare(`SELECT deleted_at, updated_at FROM ${table}`).all() as {
        deleted_at: string;
        updated_at: string;
      }[];
    expect(rows('collections')).toEqual([
      { deleted_at: '2026-12-18T10:00:05.000Z', updated_at: '2026-12-18T10:00:05.000Z' },
    ]);
    expect(rows('cards')).toEqual([
      { deleted_at: '2026-12-18T10:00:05.000Z', updated_at: '2026-12-18T10:00:05.000Z' },
    ]);
    expect(() => {
      renameCollection(context, collection.id, 'Again');
    }).toThrow(RecordNotFoundError);
  });
});

describe('cards', () => {
  it('saves several cards in one action and reads them back as the card schema', () => {
    const { context } = createTestDatabase();
    const collection = createCollection(context, { name: 'Biology' });
    const source = createSource(context, { url: 'https://example.com/lesson', title: 'Lesson' });
    const saved = createCards(
      context,
      collection.id,
      [
        content(),
        content({ question: 'Second question?', source: { url: null, section: '', excerpt: '' } }),
      ],
      { sourceId: source.id },
    );
    expect(saved).toHaveLength(2);
    for (const card of saved) expect(cardSchema.safeParse(card).success).toBe(true);
    expect(listCards(context, collection.id)).toEqual(saved);
    expect(saved[0]?.source).toEqual(content().source);
    expect(saved[1]?.source.url).toBeNull();
  });

  it('saves nothing when one card is invalid or the collection does not exist', () => {
    const { context } = createTestDatabase();
    const collection = createCollection(context, { name: 'Biology' });
    expect(() =>
      createCards(context, collection.id, [content(), content({ correctOptionIds: ['z'] })]),
    ).toThrow(z.ZodError);
    expect(listCards(context, collection.id)).toEqual([]);
    expect(() => createCards(context, `col_${ulid(99)}`, [content()])).toThrow(RecordNotFoundError);
  });

  it('edits a card and moves updatedAt forward', () => {
    const { context, clock } = createTestDatabase();
    const collection = createCollection(context, { name: 'Biology' });
    const [card] = createCards(context, collection.id, [content()]);
    if (!card) throw new Error('card was not created');
    clock.advance(1000);
    const edited = updateCard(context, card.id, content({ explanation: 'A better explanation.' }));
    expect(edited.explanation).toBe('A better explanation.');
    expect(edited.updatedAt).toBe('2026-12-18T10:00:01.000Z');
    expect(edited.createdAt).toBe(card.createdAt);
    expect(getCard(context, card.id)).toEqual(edited);
    expect(() => updateCard(context, card.id, content({ options: [] }))).toThrow(z.ZodError);
    expect(getCard(context, card.id)).toEqual(edited);
  });

  it('deletes a card by setting deletedAt and keeps its review logs', () => {
    const { context, sqlite } = createTestDatabase();
    const collection = createCollection(context, { name: 'Biology' });
    const [card] = createCards(context, collection.id, [content()]);
    if (!card) throw new Error('card was not created');
    appendReviewLog(context, { cardId: card.id, rating: 'Good', deviceId });
    deleteCard(context, card.id);
    expect(getCard(context, card.id)).toBeNull();
    expect(listCards(context, collection.id)).toEqual([]);
    expect(sqlite.prepare('SELECT count(*) AS n FROM cards').get()).toEqual({ n: 1 });
    expect(listReviewLogs(context, card.id)).toHaveLength(1);
    expect(() => {
      deleteCard(context, card.id);
    }).toThrow(RecordNotFoundError);
  });
});

describe('review logs', () => {
  function setup() {
    const test = createTestDatabase();
    const collection = createCollection(test.context, { name: 'Biology' });
    const [card] = createCards(test.context, collection.id, [content()]);
    if (!card) throw new Error('card was not created');
    return { ...test, card };
  }

  it('appends logs with the device id and lists them in replay order', () => {
    const { context, clock, card } = setup();
    const first = appendReviewLog(context, { cardId: card.id, rating: 'Again', deviceId });
    clock.advance(600_000);
    const second = appendReviewLog(context, { cardId: card.id, rating: 'Good', deviceId });
    expect(first).toMatchObject({
      rating: 'Again',
      deviceId,
      reviewedAt: '2026-12-18T10:00:00.000Z',
    });
    expect(listReviewLogs(context, card.id)).toEqual([first, second]);
  });

  it('cannot be updated or deleted, even with raw SQL', () => {
    const { context, card } = setup();
    appendReviewLog(context, { cardId: card.id, rating: 'Good', deviceId });
    // Drizzle wraps the driver error, so the reason is in `cause`.
    const reasonOf = (run: () => unknown): string => {
      try {
        run();
      } catch (error) {
        return error instanceof Error ? `${error.message} ${String(error.cause)}` : String(error);
      }
      return 'no error';
    };
    expect(reasonOf(() => context.db.run(sql`UPDATE review_logs SET rating = 'Easy'`))).toMatch(
      /append-only/,
    );
    expect(reasonOf(() => context.db.run(sql`DELETE FROM review_logs`))).toMatch(/append-only/);
    expect(listReviewLogs(context, card.id).map((log) => log.rating)).toEqual(['Good']);
  });

  it('stores review times in one form, so text order is time order', () => {
    const { context, card } = setup();
    const whole = appendReviewLog(context, {
      cardId: card.id,
      rating: 'Good',
      deviceId,
      reviewedAt: '2026-12-18T10:00:00Z',
    });
    addMissingReviewLogs(context, [
      { ...makeReviewLog(7, 1), cardId: card.id, reviewedAt: '2026-12-18T10:00:00.1Z' },
    ]);
    expect(whole.reviewedAt).toBe('2026-12-18T10:00:00.000Z');
    expect(listReviewLogs(context, card.id).map((log) => log.reviewedAt)).toEqual([
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:00:00.100Z',
    ]);
  });

  it('refuses a log for a card that does not exist', () => {
    const { context } = setup();
    expect(() =>
      appendReviewLog(context, { cardId: `card_${ulid(77)}`, rating: 'Good', deviceId }),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      appendReviewLog(context, { cardId: 'not-an-id', rating: 'Good', deviceId }),
    ).toThrow(z.ZodError);
  });

  it('adds only the logs that are missing, so a merge can run any number of times', () => {
    const { context, card } = setup();
    const own = appendReviewLog(context, { cardId: card.id, rating: 'Hard', deviceId });
    const incoming = [
      { ...makeReviewLog(1, 1), cardId: card.id },
      { ...makeReviewLog(2, 1), cardId: card.id, reviewedAt: '2026-12-18T11:00:00.000Z' },
      own,
    ];
    expect(addMissingReviewLogs(context, incoming)).toEqual([incoming[0]?.id, incoming[1]?.id]);
    expect(addMissingReviewLogs(context, incoming)).toEqual([]);
    expect(listReviewLogs(context, card.id)).toHaveLength(3);
  });
});

describe('settings', () => {
  it('stores a value per key and validates it on read', () => {
    const { context, clock, sqlite } = createTestDatabase();
    const schema = z.object({ retention: z.number() });
    expect(getSetting(context, 'fsrs', schema)).toBeNull();
    setSetting(context, 'fsrs', { retention: 0.9 });
    clock.advance(1000);
    setSetting(context, 'fsrs', { retention: 0.85 });
    expect(getSetting(context, 'fsrs', schema)).toEqual({ retention: 0.85 });
    expect(getSetting(context, 'fsrs', z.string())).toBeNull();
    expect(sqlite.prepare('SELECT key, updated_at FROM settings').all()).toEqual([
      { key: 'fsrs', updated_at: '2026-12-18T10:00:01.000Z' },
    ]);
  });

  it('gives a later write a later updatedAt even when the clock stands still or goes back', () => {
    const { context, clock, sqlite } = createTestDatabase();
    const updatedAt = () =>
      sqlite.prepare('SELECT updated_at FROM settings WHERE key = ?').pluck().get('fsrs');
    setSetting(context, 'fsrs', 1);
    setSetting(context, 'fsrs', 2);
    expect(updatedAt()).toBe('2026-12-18T10:00:00.001Z');
    clock.set('2026-12-18T09:00:00.000Z');
    setSetting(context, 'fsrs', 3);
    expect(updatedAt()).toBe('2026-12-18T10:00:00.002Z');
  });
});
