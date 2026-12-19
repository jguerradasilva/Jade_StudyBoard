import { describe, expect, it } from 'vitest';

import { createCards, listCards } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { createTestDatabase } from '../testing/db';
import { createFakeClaudeApi, makeResponse } from '../testing/fake-claude';
import { createDrafter } from './drafting';
import { addContrastCard, explainWrongAnswer } from './tutor';

const SOURCE = {
  url: 'https://course.example/caching',
  section: 'Lifetime',
  excerpt: 'A cache entry lives for five minutes and each read renews it.',
};

function setup(answers: ReturnType<typeof makeResponse>[], key: string | null = 'sk-ant-test') {
  const { context } = createTestDatabase();
  const collection = createCollection(context, { name: 'Caching' });
  const [card] = createCards(context, collection.id, [
    {
      question: 'How long does a cache entry live?',
      options: [
        { id: 'a', text: 'Five minutes, renewed by each read' },
        { id: 'b', text: 'One hour, fixed' },
        { id: 'c', text: 'Until the next request' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Each read starts the five minutes again.',
      source: SOURCE,
      tags: ['caching'],
    },
  ]);
  if (!card) throw new Error('no card');
  const fake = createFakeClaudeApi(answers);
  const drafter = createDrafter({
    context,
    readKey: () => Promise.resolve(key),
    createClaudeApi: () => fake.api,
  });
  return { context, collection, card, fake, drafter };
}

const contrast = {
  question: 'What happens to a cache entry when it is read?',
  options: [
    { id: 'a', text: 'Its five minutes start again' },
    { id: 'b', text: 'It is removed at once' },
    { id: 'c', text: 'It is kept for one hour' },
  ],
  correctOptionIds: ['a'],
  explanation: 'A read renews the lifetime of the entry.',
  tags: ['Caching'],
};

const tutorAnswer = (cards: unknown[]) =>
  makeResponse({
    text: JSON.stringify({
      explanation: '  An entry is not fixed at one hour: each read renews its five minutes. ',
      contrastCards: cards,
    }),
  });

describe('tutor', () => {
  it('explains a wrong answer and offers a contrast card from the same source', async () => {
    const { context, card, fake, drafter, collection } = setup([tutorAnswer([contrast])]);
    const answer = await explainWrongAnswer(context, drafter, {
      cardId: card.id,
      chosenOptionIds: ['b'],
    });
    expect(answer).toMatchObject({
      ok: true,
      explanation: 'An entry is not fixed at one hour: each read renews its five minutes.',
      contrast: { question: contrast.question, source: SOURCE, tags: ['caching'] },
    });
    const request = fake.requests[0];
    expect(JSON.stringify(request?.system)).toContain('<generation_profile>');
    expect(JSON.stringify(request?.messages)).toContain('The user chose:\\n- One hour, fixed');
    expect(request?.output_config.effort).toBe('low');

    // Nothing is saved until the user adds it.
    expect(listCards(context, collection.id)).toHaveLength(1);
    if (!answer.ok || !answer.contrast) throw new Error('no contrast');
    const added = addContrastCard(context, { cardId: card.id, contrast: answer.contrast });
    expect(added).toMatchObject({ collectionId: collection.id, source: SOURCE });
    expect(listCards(context, collection.id)).toHaveLength(2);
  });

  it('leaves out a contrast card that breaks a rule, and keeps the explanation', async () => {
    const broken = { ...contrast, options: contrast.options.slice(0, 2) };
    const { context, card, drafter } = setup([tutorAnswer([broken])]);
    expect(
      await explainWrongAnswer(context, drafter, { cardId: card.id, chosenOptionIds: ['c'] }),
    ).toMatchObject({ ok: true, contrast: null });
  });

  it('needs a chosen option and a key, and reports an answer that is not the asked JSON', async () => {
    const none = setup([]);
    expect(
      await explainWrongAnswer(none.context, none.drafter, {
        cardId: none.card.id,
        chosenOptionIds: ['z'],
      }),
    ).toMatchObject({ ok: false, kind: 'no-cards' });
    const noKey = setup([], null);
    expect(
      await explainWrongAnswer(noKey.context, noKey.drafter, {
        cardId: noKey.card.id,
        chosenOptionIds: ['b'],
      }),
    ).toMatchObject({ ok: false, kind: 'missing-key' });
    const bad = setup([makeResponse({ text: '{"explanation":""}' })]);
    expect(
      await explainWrongAnswer(bad.context, bad.drafter, {
        cardId: bad.card.id,
        chosenOptionIds: ['b'],
      }),
    ).toMatchObject({ ok: false, kind: 'invalid-response' });
  });
});
