import { describe, expect, it } from 'vitest';

import {
  buildExportFile,
  describeImportIssue,
  ExportContainsApiKeyError,
  EXPORT_SCHEMA_VERSION,
  findApiKeyLikeText,
  parseExportFile,
  parseExportJson,
  serializeExportFile,
  type ExportFile,
} from './export';
import {
  collectionId,
  makeCard,
  makeCollection,
  makeReviewLog,
  makeSchedulingEntry,
  ulid,
} from './fixtures.test-util';

const exportedAt = '2026-12-17T22:00:00.000Z';
// Shaped like a key, and not a real one.
const fakeKey = `sk-ant-api03-${'x'.repeat(40)}`;

function contentOnly(): ExportFile {
  return buildExportFile({
    exportedAt,
    collection: makeCollection(),
    cards: [makeCard(1), makeCard(2, { source: { url: null, section: '', excerpt: '' } })],
  });
}

function withScheduling(): ExportFile {
  return buildExportFile({
    exportedAt,
    collection: makeCollection(),
    cards: [makeCard(1), makeCard(2)],
    scheduling: {
      entries: [makeSchedulingEntry(1), makeSchedulingEntry(2)],
      reviewLogs: [makeReviewLog(1, 1), makeReviewLog(2, 1), makeReviewLog(3, 2)],
    },
  });
}

function issuesOf(input: unknown): string[] {
  const result = parseExportFile(input);
  return result.ok ? [] : result.issues.map(describeImportIssue);
}

describe('export file v1', () => {
  it('has the shape of the brief', () => {
    const file = withScheduling();
    expect(EXPORT_SCHEMA_VERSION).toBe(1);
    expect(Object.keys(file)).toEqual([
      'schemaVersion',
      'exportedAt',
      'includesScheduling',
      'collection',
      'cards',
      'scheduling',
      'reviewLogs',
    ]);
    expect(Object.keys(file.collection)).toEqual(['id', 'name', 'generationProfile']);
    expect(contentOnly()).not.toHaveProperty('scheduling');
    expect(contentOnly()).not.toHaveProperty('reviewLogs');
    expect(contentOnly().includesScheduling).toBe(false);
  });

  it('is lossless through export and import, without scheduling', () => {
    const file = contentOnly();
    const result = parseExportJson(serializeExportFile(file));
    expect(result).toEqual({ ok: true, file });
    expect(result.ok && result.file.cards).toEqual([
      makeCard(1),
      makeCard(2, { source: { url: null, section: '', excerpt: '' } }),
    ]);
  });

  it('is lossless through export and import, with scheduling and review logs', () => {
    const file = withScheduling();
    const result = parseExportJson(serializeExportFile(file));
    expect(result).toEqual({ ok: true, file });
    expect(result.ok && result.file.reviewLogs).toEqual([
      makeReviewLog(1, 1),
      makeReviewLog(2, 1),
      makeReviewLog(3, 2),
    ]);
    // A second round trip gives the same text.
    expect(result.ok && serializeExportFile(result.file)).toBe(serializeExportFile(file));
  });

  it('leaves deleted cards out, with their scheduling and reviews', () => {
    const file = buildExportFile({
      exportedAt,
      collection: makeCollection(),
      cards: [
        { ...makeCard(1), deletedAt: null },
        { ...makeCard(2), deletedAt: '2026-12-17T21:50:00.000Z' },
      ],
      scheduling: {
        entries: [makeSchedulingEntry(1), makeSchedulingEntry(2)],
        reviewLogs: [makeReviewLog(1, 1), makeReviewLog(2, 2)],
      },
    });
    expect(file.cards.map((card) => card.id)).toEqual([`card_${ulid(1)}`]);
    expect(file.cards[0]).not.toHaveProperty('deletedAt');
    expect(file.scheduling).toEqual([makeSchedulingEntry(1)]);
    expect(file.reviewLogs).toEqual([makeReviewLog(1, 1)]);
  });

  it('rejects an invalid import as a whole and names the card and the field', () => {
    const file = contentOnly();
    const broken = {
      ...file,
      cards: file.cards.map((card, cardIndex) =>
        cardIndex === 1
          ? {
              ...card,
              options: card.options.map((option, index) =>
                index === 2 ? { ...option, text: '' } : option,
              ),
              correctOptionIds: ['z'],
            }
          : card,
      ),
    };
    const result = parseExportFile(broken);
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('file');
    expect(result.ok ? [] : result.issues).toEqual([
      { path: 'cards[1].options[2].text', cardIndex: 1, message: 'must not be blank' },
      {
        path: 'cards[1].correctOptionIds[0]',
        cardIndex: 1,
        message: '"z" is not the id of an option',
      },
    ]);
    expect(issuesOf(broken)[0]).toBe('Card 2 (cards[1].options[2].text): must not be blank');
  });

  it('reports problems outside the cards without a card number', () => {
    const file = contentOnly();
    expect(issuesOf({ ...file, collection: { ...file.collection, name: '' } })).toEqual([
      'collection.name: must not be blank',
    ]);
    expect(issuesOf('not an object')[0]).toMatch(/^File: /);
    expect(parseExportJson('{ not json')).toEqual({
      ok: false,
      issues: [{ path: '', cardIndex: null, message: 'is not valid JSON' }],
    });
  });

  it('refuses a file written in a newer format', () => {
    expect(issuesOf({ ...contentOnly(), schemaVersion: 2 })).toEqual([
      'schemaVersion: this file uses export format 2, and this version of the app reads format 1',
    ]);
    expect(parseExportFile({ ...contentOnly(), schemaVersion: '1' }).ok).toBe(false);
  });

  it('checks references between the parts of the file', () => {
    const file = withScheduling();
    expect(issuesOf({ ...file, cards: [file.cards[0], file.cards[0]] })).toContain(
      'Card 2 (cards[1].id): this card id is used more than once',
    );
    expect(
      issuesOf({
        ...file,
        cards: [{ ...file.cards[0], collectionId: `col_${ulid(9)}` }, file.cards[1]],
      }),
    ).toEqual([
      'Card 1 (cards[0].collectionId): does not match the id of the collection in the file',
    ]);
    expect(
      issuesOf({ ...file, scheduling: [makeSchedulingEntry(1), makeSchedulingEntry(7)] }),
    ).toEqual(['scheduling[1].cardId: refers to a card that is not in the file']);
    expect(issuesOf({ ...file, reviewLogs: [makeReviewLog(1, 1), makeReviewLog(1, 2)] })).toEqual([
      'reviewLogs[1].id: this review id is used more than once',
    ]);
    expect(issuesOf({ ...file, reviewLogs: [makeReviewLog(1, 8)] })).toEqual([
      'reviewLogs[0].cardId: refers to a card that is not in the file',
    ]);
  });

  it('keeps includesScheduling and the scheduling blocks consistent', () => {
    const { scheduling, reviewLogs, ...content } = withScheduling();
    expect(issuesOf({ ...content, scheduling })).toEqual([
      'reviewLogs: is required when includesScheduling is true',
    ]);
    expect(issuesOf({ ...content, includesScheduling: false, reviewLogs })).toEqual([
      'reviewLogs: must be left out when includesScheduling is false',
    ]);
  });

  it('drops fields the format does not define', () => {
    const file = contentOnly();
    const result = parseExportFile({
      ...file,
      note: 'added by hand',
      cards: file.cards.map((card) => ({ ...card, color: 'red' })),
    });
    expect(result).toEqual({ ok: true, file });
  });
});

describe('the API key and exports', () => {
  it('never copies a field that is not part of the format', () => {
    const collection = { ...makeCollection(), apiKey: fakeKey };
    const profile = { ...collection.generationProfile, anthropicApiKey: fakeKey };
    const file = buildExportFile({
      exportedAt,
      collection: { ...collection, generationProfile: profile },
      cards: [{ ...makeCard(1), apiKey: fakeKey } as ReturnType<typeof makeCard>],
      scheduling: {
        entries: [makeSchedulingEntry(1)],
        reviewLogs: [
          { ...makeReviewLog(1, 1), apiKey: fakeKey } as ReturnType<typeof makeReviewLog>,
        ],
      },
    });
    const text = serializeExportFile(file);
    expect(text).not.toContain('sk-ant-');
    expect(text).not.toMatch(/api.?key/i);
  });

  it('refuses to export text that looks like an API key', () => {
    const build = () =>
      buildExportFile({
        exportedAt,
        collection: makeCollection(),
        cards: [makeCard(1), makeCard(2, { explanation: `My key is ${fakeKey}` })],
      });
    expect(build).toThrow(ExportContainsApiKeyError);
    expect(build).toThrow(/cards\[1\]\.explanation/);
  });

  it('refuses to serialize a file that holds key-shaped text, however it was made', () => {
    const file = contentOnly();
    const [first, ...rest] = file.cards;
    const edited = { ...file, cards: [{ ...first, explanation: `My key is ${fakeKey}` }, ...rest] };
    // An import accepts the text: it is the user's own file.
    const parsed = parseExportFile(edited);
    expect(parsed.ok).toBe(true);
    expect(() => parsed.ok && serializeExportFile(parsed.file)).toThrow(ExportContainsApiKeyError);
    expect(() => parsed.ok && serializeExportFile(parsed.file)).toThrow(/cards\[0\]\.explanation/);
  });

  it('finds key-like text anywhere and ignores ordinary text', () => {
    expect(findApiKeyLikeText({ a: [{ b: `x ${fakeKey} y` }] })).toBe('a[0].b');
    expect(
      findApiKeyLikeText({ a: 'Keys start with sk-ant- and are kept in the system vault.' }),
    ).toBeNull();
    expect(findApiKeyLikeText(contentOnly())).toBeNull();
  });

  it('builds only valid files', () => {
    expect(() =>
      buildExportFile({
        exportedAt,
        collection: makeCollection(),
        cards: [makeCard(1, { collectionId: `col_${ulid(5)}` })],
      }),
    ).toThrow();
    expect(collectionId).toBe(makeCollection().id);
  });
});
