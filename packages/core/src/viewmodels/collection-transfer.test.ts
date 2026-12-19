import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { createCards, deleteCard, listCards, setCardMedia } from '../db/repositories/cards';
import { createCollection, getCollection, listCollections } from '../db/repositories/collections';
import { listReviewLogs } from '../db/repositories/review-logs';
import { attachMediaFile, createMemoryMediaStore } from '../media/files';
import { writeCollectionPackage } from '../media/package';
import { getCardSchedule, rateCard } from '../scheduling/reviews';
import type { CardContent } from '../schema/card';
import { parseExportJson } from '../schema/export';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import { createSink, deviceId, makeMediaBytes, sourceOf } from '../testing/fixtures';
import {
  exportCollection,
  fileSlug,
  importCollection,
  importCollectionFile,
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
    expect(importCollection(context, '{"schemaVersion": 3}')).toMatchObject({
      ok: false,
      issues: [expect.stringContaining('format 3') as unknown],
    });
    expect(importCollection(context, ' '.repeat(MAX_IMPORT_FILE_BYTES + 1))).toMatchObject({
      ok: false,
      issues: ['File: is larger than 20 MB.'],
    });
  });
});

describe('collection transfer with media (ADR 030)', () => {
  const LINK = { kind: 'link' as const, url: 'https://youtu.be/dQw4w9WgXcQ' };

  /** A collection of three cards: one with a file and a link, one with the same file, one bare. */
  async function mediaSetup() {
    const test = createTestDatabase();
    const store = createMemoryMediaStore();
    const collection = createCollection(test.context, { name: 'Listening' });
    const [first, second] = createCards(test.context, collection.id, [
      content('First?'),
      content('Second?'),
      content('Third?'),
    ]);
    if (!first || !second) throw new Error('expected cards');
    const bytes = makeMediaBytes('mp3', 1, 400);
    const attached = await attachMediaFile(store, { name: 'word.mp3', bytes });
    if (!attached.ok) throw new Error(attached.message);
    setCardMedia(test.context, first.id, 'question', attached.media);
    setCardMedia(test.context, first.id, 'explanation', LINK);
    setCardMedia(test.context, second.id, 'explanation', attached.media);
    return { ...test, store, collection, file: attached.media, bytes };
  }

  async function packageOf(
    exported: ReturnType<typeof exportCollection>,
    store: ReturnType<typeof createMemoryMediaStore>,
  ) {
    const out = createSink();
    await writeCollectionPackage({
      text: exported.text,
      files: exported.mediaFiles,
      store,
      sink: out.sink,
    });
    return out.bytes();
  }

  it('exports format 1 as before while no card has media', () => {
    const { context, collection } = setup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    expect(exported.mediaFiles).toEqual([]);
    expect(exported.fileName).toMatch(/\.json$/);
    const file = JSON.parse(exported.text) as { schemaVersion: number; cards: object[] };
    expect(file.schemaVersion).toBe(1);
    expect(file.cards.every((card) => !('media' in card))).toBe(true);
  });

  it('exports a package when a card has a file: format 2, each file once', async () => {
    const { context, collection, file } = await mediaSetup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    expect(exported.fileName).toBe('listening-2026-12-18.zip');
    expect(exported.mediaFiles).toEqual([file]);
    const parsed = parseExportJson(exported.text);
    if (!parsed.ok) throw new Error('expected a valid file');
    expect(parsed.file.schemaVersion).toBe(2);
    expect(parsed.file.cards.map((card) => card.media)).toEqual([
      { question: file, explanation: LINK },
      { question: null, explanation: file },
      undefined,
    ]);
  });

  it('exports plain JSON, format 2, when the cards only have links', () => {
    const { context, collection } = setup();
    const [card] = listCards(context, collection.id);
    if (!card) throw new Error('expected a card');
    setCardMedia(context, card.id, 'question', LINK);
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    expect(exported.fileName).toMatch(/\.json$/);
    expect(exported.mediaFiles).toEqual([]);
    expect((JSON.parse(exported.text) as { schemaVersion: number }).schemaVersion).toBe(2);
  });

  it('brings the cards and their media to another device', async () => {
    const { context, collection, store, file, bytes } = await mediaSetup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    const other = createTestDatabase({ randomStart: 5_000_000 });
    const otherStore = createMemoryMediaStore();
    const result = await importCollectionFile(other.context, {
      source: sourceOf(await packageOf(exported, store)),
      store: otherStore,
    });
    if (!result.ok) throw new Error(result.issues.join('; '));
    expect(result).toMatchObject({ cardCount: 3, mediaFiles: [file], missingMedia: 0 });
    expect(listCards(other.context, result.collectionId).map((card) => card.media)).toEqual([
      { question: file, explanation: LINK },
      { question: null, explanation: file },
      { question: null, explanation: null },
    ]);
    expect(await otherStore.read(file)).toEqual(bytes);
  });

  it('imports the cards and counts the media that did not come', async () => {
    const { context, collection, file } = await mediaSetup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    // Only the JSON of the package: someone unpacked it and picked collection.json.
    const other = createTestDatabase({ randomStart: 5_000_000 });
    const otherStore = createMemoryMediaStore();
    const result = await importCollectionFile(other.context, {
      source: sourceOf(new TextEncoder().encode(exported.text)),
      store: otherStore,
    });
    if (!result.ok) throw new Error(result.issues.join('; '));
    expect(result).toMatchObject({ cardCount: 3, missingMedia: 1 });
    expect(listCards(other.context, result.collectionId)[0]?.media.question).toEqual(file);
    expect(otherStore.size()).toBe(0);

    // The same on a device that has the file already: nothing is missing.
    const third = createTestDatabase({ randomStart: 9_000_000 });
    const thirdStore = createMemoryMediaStore();
    await attachMediaFile(thirdStore, { name: 'same.mp3', bytes: makeMediaBytes('mp3', 1, 400) });
    expect(
      await importCollectionFile(third.context, {
        source: sourceOf(new TextEncoder().encode(exported.text)),
        store: thirdStore,
      }),
    ).toMatchObject({ ok: true, missingMedia: 0 });
  });

  it('stores nothing from a package whose collection has a problem', async () => {
    const { context, collection, store } = await mediaSetup();
    const exported = exportCollection(context, {
      collectionId: collection.id,
      includeScheduling: false,
    });
    const broken = { ...exported, text: exported.text.replace('"First?"', '""') };
    const other = createTestDatabase({ randomStart: 5_000_000 });
    const otherStore = createMemoryMediaStore();
    const result = await importCollectionFile(other.context, {
      source: sourceOf(await packageOf(broken, store)),
      store: otherStore,
    });
    expect(result.ok).toBe(false);
    expect(listCollections(other.context)).toEqual([]);
    expect(otherStore.size()).toBe(0);
  });

  it('refuses a JSON file that is too large and a zip that is not a package', async () => {
    const { context } = setup();
    const store = createMemoryMediaStore();
    const large = await importCollectionFile(context, {
      source: {
        size: MAX_IMPORT_FILE_BYTES + 1,
        read: (_offset, length) => Promise.resolve(new Uint8Array(length).fill(0x20)),
      },
      store,
    });
    expect(large).toMatchObject({ ok: false });
    const other = await importCollectionFile(context, {
      source: sourceOf(zipSync({ 'notes.txt': new TextEncoder().encode('x') })),
      store,
    });
    if (other.ok) throw new Error('accepted');
    expect(other.issues[0]).toMatch(/no collection\.json/);
  });
});
