import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCard, referencesOptionPosition, wireOutputSchema } from './schema.mjs';

const captured =
  'Prompt caching stores a prefix of the request. A cache entry lives for five minutes and is refreshed on every read.';

function card(overrides = {}) {
  return {
    question: 'A team repeats a long system prompt. How long does a cache entry live?',
    options: [
      { id: 'a', text: 'Five minutes, refreshed on every read' },
      { id: 'b', text: 'One hour, fixed' },
      { id: 'c', text: 'Until the next deployment' },
      { id: 'd', text: 'Twenty-four hours, refreshed daily' },
    ],
    correctOptionIds: ['a'],
    explanation: 'The entry lives for five minutes and each read refreshes it.',
    source: { section: 'Basics', excerpt: 'A cache entry lives for five minutes' },
    tags: ['caching'],
    ...overrides,
  };
}

const check = (value) => checkCard(value, { optionsPerCard: 4, capturedText: captured });

test('a good card passes and its excerpt is found', () => {
  assert.deepEqual(check(card()), { issues: [], excerptFound: true });
  assert.equal(wireOutputSchema.safeParse({ cards: [card()] }).success, true);
});

test('excerpt matching ignores case, punctuation and spacing', () => {
  const result = check(
    card({ source: { section: '', excerpt: 'a cache entry  lives for FIVE minutes,' } }),
  );
  assert.equal(result.excerptFound, true);
});

test('a paraphrased excerpt is reported apart from schema issues', () => {
  const result = check(
    card({ source: { section: '', excerpt: 'Entries expire after 5 minutes' } }),
  );
  assert.deepEqual(result, { issues: [], excerptFound: false });
});

test('structural problems are reported', () => {
  const issues = (overrides) => check(card(overrides)).issues.join(' | ');
  assert.match(issues({ options: card().options.slice(0, 3) }), /expected 4 options, got 3/);
  assert.match(issues({ correctOptionIds: ['a', 'b'] }), /exactly one correct option/);
  assert.match(issues({ correctOptionIds: ['e'] }), /not an option/);
  assert.match(
    issues({ options: card().options.map((option) => ({ ...option, id: 'a' })) }),
    /not unique/,
  );
  assert.match(issues({ source: { section: '', excerpt: 'x'.repeat(301) } }), /301 characters/);
  assert.match(
    issues({ explanation: 'Option A is right because it matches.' }),
    /letter or position/,
  );
  assert.match(
    issues({
      options: [...card().options.slice(0, 3), { id: 'd', text: 'All of the above' }],
    }),
    /all\/none of the above/,
  );
});

test('references to an option by letter or position are detected', () => {
  for (const text of [
    'Option B is wrong.',
    'The correct answer is (c).',
    'See alternative D.',
    'The first option ignores the TTL.',
    'A alternativa C está errada.',
    'Letra A, porque o cache expira.',
    'None of the above applies.',
  ]) {
    assert.equal(referencesOptionPosition(text), true, text);
  }
  for (const text of [
    'The best answer a team can give is to cache the prefix.',
    'A cache read costs a tenth of the input price.',
    'Plan B (fallback) is slower.',
    'Uma opção e outra não se misturam.',
    'The function f(a) returns a prefix.',
  ]) {
    assert.equal(referencesOptionPosition(text), false, text);
  }
});
