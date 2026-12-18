import { describe, expect, it } from 'vitest';

import { cardContentSchema, cardSchema, draftCardSchema, exportCardSchema } from './card';
import { makeCard } from './fixtures.test-util';

function issuesOf(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('card schemas', () => {
  it('accepts the card from the brief', () => {
    expect(exportCardSchema.safeParse(makeCard(1)).success).toBe(true);
    expect(cardSchema.safeParse({ ...makeCard(1), deletedAt: null }).success).toBe(true);
  });

  it('keeps the field order of the brief', () => {
    expect(Object.keys(exportCardSchema.parse(makeCard(1)))).toEqual([
      'id',
      'collectionId',
      'question',
      'options',
      'correctOptionIds',
      'explanation',
      'source',
      'tags',
      'createdAt',
      'updatedAt',
    ]);
  });

  it('requires 2 to 5 options', () => {
    const option = (id: string) => ({ id, text: `Option ${id}` });
    const withOptions = (ids: string[]) =>
      exportCardSchema.safeParse(
        makeCard(1, { options: ids.map(option), correctOptionIds: ['a'] }),
      );
    expect(withOptions(['a']).success).toBe(false);
    expect(withOptions(['a', 'b']).success).toBe(true);
    expect(withOptions(['a', 'b', 'c', 'd', 'e']).success).toBe(true);
    expect(withOptions(['a', 'b', 'c', 'd', 'e', 'f']).success).toBe(false);
  });

  it('requires correctOptionIds to be a non-empty subset of the option ids', () => {
    const withCorrect = (correctOptionIds: string[]) =>
      exportCardSchema.safeParse(makeCard(1, { correctOptionIds }));
    expect(withCorrect([]).success).toBe(false);
    expect(issuesOf(withCorrect(['z']))).toEqual([
      'correctOptionIds.0: "z" is not the id of an option',
    ]);
    expect(issuesOf(withCorrect(['c', 'c']))).toEqual([
      'correctOptionIds.1: "c" is listed more than once',
    ]);
    expect(withCorrect(['a', 'c']).success).toBe(true);
  });

  it('rejects repeated option ids and blank texts', () => {
    const repeated = exportCardSchema.safeParse(
      makeCard(1, {
        options: [
          { id: 'a', text: 'One' },
          { id: 'a', text: 'Two' },
        ],
        correctOptionIds: ['a'],
      }),
    );
    expect(issuesOf(repeated)).toEqual(['options.1.id: option id "a" is used more than once']);
    expect(exportCardSchema.safeParse(makeCard(1, { question: '   ' })).success).toBe(false);
    expect(
      exportCardSchema.safeParse(
        makeCard(1, {
          options: [
            { id: 'a', text: '' },
            { id: 'b', text: 'Two' },
          ],
          correctOptionIds: ['b'],
        }),
      ).success,
    ).toBe(false);
  });

  it('limits the source excerpt to 300 characters', () => {
    const withExcerpt = (length: number) =>
      exportCardSchema.safeParse(
        makeCard(1, { source: { url: null, section: '', excerpt: 'x'.repeat(length) } }),
      );
    expect(withExcerpt(300).success).toBe(true);
    expect(withExcerpt(301).success).toBe(false);
  });

  it('accepts a card from pasted text, which has no URL, and rejects other schemes', () => {
    const source = { section: '', excerpt: 'Pasted sentence.' };
    expect(
      exportCardSchema.safeParse(makeCard(1, { source: { ...source, url: null } })).success,
    ).toBe(true);
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'not a url']) {
      expect(exportCardSchema.safeParse(makeCard(1, { source: { ...source, url } })).success).toBe(
        false,
      );
    }
  });

  it('checks ids and timestamps', () => {
    expect(exportCardSchema.safeParse(makeCard(1, { id: 'card_123' })).success).toBe(false);
    expect(exportCardSchema.safeParse(makeCard(1, { id: makeCard(1).collectionId })).success).toBe(
      false,
    );
    expect(exportCardSchema.safeParse(makeCard(1, { updatedAt: '2026-12-17 21:40' })).success).toBe(
      false,
    );
    expect(
      exportCardSchema.safeParse(makeCard(1, { updatedAt: '2026-12-17T21:40:00Z' })).success,
    ).toBe(true);
  });

  it('does not change the text it validates', () => {
    const card = makeCard(1, { question: '  What is cached first?  ', tags: [' caching '] });
    expect(exportCardSchema.parse(card)).toEqual(card);
  });

  it('validates draft cards, which have no id, timestamps or URL', () => {
    const { question, options, correctOptionIds, explanation, tags, source } = makeCard(1);
    const draft = {
      question,
      options,
      correctOptionIds,
      explanation,
      tags,
      source: { section: source.section, excerpt: source.excerpt },
    };
    expect(draftCardSchema.safeParse(draft).success).toBe(true);
    expect(draftCardSchema.safeParse({ ...draft, explanation: '' }).success).toBe(false);
    expect(
      draftCardSchema.safeParse({ ...draft, source: { section: '', excerpt: ' ' } }).success,
    ).toBe(false);
    expect(draftCardSchema.safeParse({ ...draft, correctOptionIds: ['x'] }).success).toBe(false);
    expect(cardContentSchema.safeParse({ ...draft, source }).success).toBe(true);
  });
});
