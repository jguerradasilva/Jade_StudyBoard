import { describe, expect, it } from 'vitest';

import { createCards, deleteCard, listCards } from '../db/repositories/cards';
import { createCollection, getCollection, listCollections } from '../db/repositories/collections';
import { listReviewLogs } from '../db/repositories/review-logs';
import { getCardSchedule, rateCard } from '../scheduling/reviews';
import type { CardContent } from '../schema/card';
import { parseExportJson } from '../schema/export';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import {
  exportCollection,
  fileSlug,
  importCollection,
  MAX_IMPORT_FILE_BYTES,
} from './collection-transfer';

function content(question: string): CardContent {
  return {
    question,
    options: [
      { id: 'a', text: 'Tools' },
      { id: 'b', text: 'System prompt' },
    ],
    correctOptionIds: ['a'],
    explanation: 'Tools are rendered first.',
    source: { url: 'https://course.example/lesson-4', section: 'Caching', excerpt: 'Tools.' },
    tags: ['caching', 'Washington, D.C.'],
  };
}

const PROFILE = {
  ...DEFAULT_GENERATION_PROFILE,
  styleInstructions: 'Scenario questions.',
  referenceQuestions: ['What is billed for a cache read?'],
  questionLanguage: 'pt-BR',
  difficulty: 'hard' as const,
};

/** A collection with three cards, one deleted and one reviewed twice. */
function setup() {
  const test = createTestDatabase();
  const collection = createCollection(test.context, {
    name: 'Claude Associate',
    generationProfile: PROFILE,
  });
  const cards = createCards(test.context, collection.id, [
    content('First?'),
    content('Second?'),
    content('Gone?'),
  ]);
  const [first, , gone] = cards;
  if (!first || !gone) throw new Error('expected cards');
  deleteCard(test.context, gone.id);
  rateCard(test.context, { cardId: first.id, rating: 'Good', deviceId });
  test.clock.advance(3 * 24 * 60 * 60 * 1000);
  rateCard(test.context, { cardId: first.id, rating: 'Hard', deviceId });
  return { ...test, collection, first };
}

describe('collection export', () => {
  it('writes the profile and the live cards, without the schedule unless asked', () => {
    const { context, collection } = setup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    expect(exported.fileName).toBe('claude-associate-2026-12-21.json');
    expect(exported).toMatchObject({ cardCount: 2, reviewCount: 0 });
    const parsed = parseExportJson(exported.text);
    if (!parsed.ok) throw new Error('expected a valid file');
    expect(parsed.file.collection.generationProfile).toEqual(PROFILE);
    expect(parsed.file.cards.map((card) => card.question)).toEqual(['First?', 'Second?']);
    expect(parsed.file.includesScheduling).toBe(false);
    expect(parsed.file).not.toHaveProperty('reviewLogs');
  });

  it('carries the reviews and a snapshot of the schedule when asked', () => {
    const { context, collection, first } = setup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: true,
    });
    expect(exported.reviewCount).toBe(2);
    const parsed = parseExportJson(exported.text);
    if (!parsed.ok) throw new Error('expected a valid file');
    expect(parsed.file.reviewLogs?.map((log) => log.rating)).toEqual(['Good', 'Hard']);
    expect(parsed.file.scheduling).toEqual([
      {
        cardId: first.id,
        fsrs: expect.objectContaining({
          state: getCardSchedule(context, first.id)?.state,
        }) as unknown,
      },
    ]);
  });

  it('refuses a collection that does not exist', () => {
    const { context } = setup();
    expect(() =>
      exportCollection(context, { collectionId: 'col_missing', includeScheduling: false }),
    ).toThrow(/collections/);
  });

  it('names the file after the collection', () => {
    expect(fileSlug('Claude Associate')).toBe('claude-associate');
    expect(fileSlug('Revisão: Módulo 2 / Caching!')).toBe('revisao-modulo-2-caching');
    expect(fileSlug('日本語 テスト')).toBe('日本語-テスト');
    expect(fileSlug('***')).toBe('collection');
  });
});

describe('collection import', () => {
  it('makes a new collection with new ids, and the schedule follows from the reviews', () => {
    const { context, collection, first } = setup();
    const text = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: true,
    }).text;

    const imported = importCollection(context, text);
    if (!imported.ok) throw new Error(imported.issues.join('\n'));
    expect(imported).toMatchObject({
      name: 'Claude Associate (imported)',
      cardCount: 2,
      reviewCount: 2,
    });
    expect(imported.collectionId).not.toBe(collection.id);
    expect(getCollection(context, imported.collectionId)?.generationProfile).toEqual(PROFILE);

    const copies = listCards(context, imported.collectionId);
    expect(copies.map((card) => card.question)).toEqual(['First?', 'Second?']);
    expect(copies.every((card) => card.id !== first.id)).toBe(true);
    // A tag with a comma travels as it is.
    expect(copies[0]?.tags).toEqual(['caching', 'Washington, D.C.']);
    const copy = copies[0];
    if (!copy) throw new Error('expected a card');
    const logs = listReviewLogs(context, copy.id);
    expect(logs.map((log) => [log.rating, log.deviceId])).toEqual([
      ['Good', deviceId],
      ['Hard', deviceId],
    ]);
    expect(logs.map((log) => log.reviewedAt)).toEqual(
      listReviewLogs(context, first.id).map((log) => log.reviewedAt),
    );
    expect(getCardSchedule(context, copy.id)).toEqual(getCardSchedule(context, first.id));
    // The original is untouched.
    expect(listCards(context, collection.id)).toHaveLength(2);
  });

  it('keeps the replay order of reviews made at the same instant', () => {
    const { context, collection } = setup();
    const file = JSON.parse(
      exportCollection(context, { collectionId: collection.id, includeScheduling: true }).text,
    ) as { reviewLogs: { id: string; reviewedAt: string; rating: string }[] };
    const [good, hard] = file.reviewLogs;
    if (!good || !hard) throw new Error('expected two reviews');
    // Two devices rated the card at the same millisecond: the id decides the order.
    hard.reviewedAt = good.reviewedAt;

    // Ids made in the same millisecond come in any order; here, the worst one.
    let counter = 1000;
    const shuffledIds = {
      ...context,
      ids: {
        next: (kind: Parameters<typeof context.ids.next>[0]) => {
          const id = context.ids.next(kind);
          if (kind !== 'reviewLog') return id;
          // Same time part, a random part that goes down.
          return id.slice(0, -16) + String(counter--).padStart(16, '0');
        },
      },
    };
    const imported = importCollection(shuffledIds, JSON.stringify(file));
    if (!imported.ok) throw new Error(imported.issues.join('\n'));
    const copy = listCards(context, imported.collectionId)[0];
    if (!copy) throw new Error('expected a card');
    expect(listReviewLogs(context, copy.id).map((log) => log.rating)).toEqual(['Good', 'Hard']);
  });

  it('imports the same file twice as two collections', () => {
    const { context, collection } = setup();
    const { text } = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    importCollection(context, text);
    importCollection(context, text);
    expect(listCollections(context).map((entry) => entry.name)).toEqual([
      'Claude Associate',
      'Claude Associate (imported 2)',
      'Claude Associate (imported)',
    ]);
  });

  it('keeps the name of the file when no collection has it, on another device', () => {
    const { context, collection } = setup();
    const { text } = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: true,
    });
    const other = createTestDatabase();
    const imported = importCollection(other.context, text);
    expect(imported).toMatchObject({ ok: true, name: 'Claude Associate', cardCount: 2 });
  });

  it('stores nothing from a file with a problem, and names every card that has one', () => {
    const { context, collection } = setup();
    const { text } = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    const file = JSON.parse(text) as {
      cards: { options: unknown[]; correctOptionIds: string[] }[];
    };
    const [one, two] = file.cards;
    if (!one || !two) throw new Error('expected cards');
    one.options = [];
    two.correctOptionIds = ['z'];
    const before = listCollections(context).length;

    const result = importCollection(context, JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.some((issue) => issue.startsWith('Card 1 (cards[0].options)'))).toBe(true);
    expect(
      result.issues.some((issue) => issue.startsWith('Card 2 (cards[1].correctOptionIds')),
    ).toBe(true);
    expect(listCollections(context)).toHaveLength(before);
  });

  it('refuses text that is not an export file, and a file that is too large', () => {
    const { context } = setup();
    expect(importCollection(context, 'not json')).toMatchObject({ ok: false });
    expect(importCollection(context, '{"schemaVersion": 2}')).toMatchObject({
      ok: false,
      issues: [expect.stringContaining('format 2') as unknown],
    });
    expect(importCollection(context, ' '.repeat(MAX_IMPORT_FILE_BYTES + 1))).toMatchObject({
      ok: false,
      issues: ['File: is larger than 20 MB.'],
    });
  });
});
