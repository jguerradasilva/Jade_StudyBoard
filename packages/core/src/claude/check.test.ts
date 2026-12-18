import { describe, expect, it } from 'vitest';

import { checkDraftCard, normalizeForSearch, parseAnswer, referencesOptionPosition } from './check';

const PAGE =
  'A cache entry lives for five minutes and is refreshed on every read. Cache writes cost more than normal input tokens.';

function rawCard(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    question: 'How long does a cache entry live by default?',
    options: [
      { id: 'a', text: 'Five minutes' },
      { id: 'b', text: 'One hour' },
      { id: 'c', text: 'One day' },
      { id: 'd', text: 'Until the prompt changes' },
    ],
    correctOptionIds: ['a'],
    explanation: 'An entry lasts five minutes and each read starts that time again.',
    source: {
      section: 'Flip cards',
      excerpt: 'A cache entry lives for five minutes and is refreshed on every read.',
    },
    tags: ['prompt caching'],
    ...overrides,
  };
}

const check = (raw: unknown, optionsPerCard = 4) =>
  checkDraftCard(raw, { optionsPerCard, capturedText: PAGE });

describe('parseAnswer', () => {
  it('returns the cards of a well-formed answer without checking them', () => {
    expect(parseAnswer('{"cards":[{"question":"q"},{}]}')).toEqual([{ question: 'q' }, {}]);
    expect(parseAnswer('{"cards":[]}')).toEqual([]);
  });

  it('returns null for anything else', () => {
    expect(parseAnswer('Here are your cards: {"cards":[]}')).toBeNull();
    expect(parseAnswer('{"cards":"none"}')).toBeNull();
    expect(parseAnswer('{"cards":[1]}')).toBeNull();
    expect(parseAnswer('[]')).toBeNull();
    expect(parseAnswer('')).toBeNull();
  });
});

describe('referencesOptionPosition', () => {
  it.each([
    'Option B is correct because it is cheaper.',
    'The answer (c) follows from the text.',
    'See choice 2.',
    'A alternativa D está errada.',
    'A letra A descreve o cache.',
    'A segunda alternativa confunde leitura com escrita.',
    'The first option mixes up reads and writes.',
    'B) is the only one that mentions reads.',
    'It is (a).',
    'None of the above applies here.',
    'Todas das anteriores.',
  ])('flags %j', (text) => {
    expect(referencesOptionPosition(text)).toBe(true);
  });

  it.each([
    'What is the best answer a team can give?',
    'Which option caching strategy is cheaper?',
    'Vitamin D and plan B are not option labels.',
    'A team sends the same system prompt with every request.',
    'Qual alternativa descreve o cache?',
    'The function f(a) returns a value.',
  ])('accepts %j', (text) => {
    expect(referencesOptionPosition(text)).toBe(false);
  });
});

describe('checkDraftCard', () => {
  it('accepts a good card and tidies it', () => {
    const result = check(
      rawCard({
        question: '  How long does a cache entry live by default?  ',
        tags: ['Prompt Caching', 'prompt caching', ' TTL '],
      }),
    );
    expect(result).toMatchObject({
      ok: true,
      excerptFound: true,
      card: {
        question: 'How long does a cache entry live by default?',
        tags: ['prompt caching', 'ttl'],
        correctOptionIds: ['a'],
      },
    });
  });

  it('finds an excerpt that differs only in case, accents, punctuation or spacing', () => {
    expect(normalizeForSearch('  Café — “Reads”,\n writes! ')).toBe('cafe reads writes');
    const result = check(
      rawCard({
        source: { section: '', excerpt: 'a cache entry lives for FIVE minutes, and is refreshed' },
      }),
    );
    expect(result).toMatchObject({ ok: true, excerptFound: true });
  });

  it('keeps a card whose excerpt is not in the page, flagged', () => {
    const result = check(
      rawCard({ source: { section: '', excerpt: 'A cache entry lives for one hour.' } }),
    );
    expect(result).toMatchObject({ ok: true, excerptFound: false });
  });

  it('rejects a card that does not follow the card schema, saying where', () => {
    const result = check(rawCard({ question: '   ', correctOptionIds: ['z'] }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reasons.some((reason) => reason.startsWith('question: '))).toBe(true);
      expect(result.reasons.some((reason) => reason.startsWith('correctOptionIds'))).toBe(true);
    }
    const empty = check({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.reasons.length).toBeLessThanOrEqual(5);
  });

  it('rejects the wrong number of options', () => {
    expect(check(rawCard(), 5)).toEqual({ ok: false, reasons: ['expected 5 options, got 4'] });
  });

  it('rejects more than one correct option', () => {
    expect(check(rawCard({ correctOptionIds: ['a', 'b'] }))).toEqual({
      ok: false,
      reasons: ['expected exactly one correct option, got 2'],
    });
  });

  it('rejects options with the same text', () => {
    const options = [
      { id: 'a', text: 'Five minutes' },
      { id: 'b', text: 'five  minutes.' },
      { id: 'c', text: 'One day' },
      { id: 'd', text: 'One hour' },
    ];
    expect(check(rawCard({ options }))).toEqual({
      ok: false,
      reasons: ['two options have the same text'],
    });
  });

  it('tells options apart by their symbols', () => {
    const options = [
      { id: 'a', text: 'C++' },
      { id: 'b', text: 'C#' },
      { id: 'c', text: '-1' },
      { id: 'd', text: '1' },
    ];
    expect(check(rawCard({ options }))).toMatchObject({ ok: true });
  });

  it('rejects "all of the above" and references to an option by letter', () => {
    const options = [
      { id: 'a', text: 'Five minutes' },
      { id: 'b', text: 'One hour' },
      { id: 'c', text: 'One day' },
      { id: 'd', text: 'All of the above' },
    ];
    expect(
      check(rawCard({ options, explanation: 'Option A is right: the entry lasts five minutes.' })),
    ).toEqual({
      ok: false,
      reasons: [
        'an option is "all of the above" or "none of the above"',
        'the explanation refers to an option by letter or position',
      ],
    });
    expect(check(rawCard({ question: 'Which is true, apart from choice 3?' }))).toMatchObject({
      ok: false,
      reasons: ['the question refers to an option by letter or position'],
    });
  });
});
