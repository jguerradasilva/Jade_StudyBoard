import { describe, expect, it } from 'vitest';

import { captureFromText } from '../capture/capture';
import { createCollection, deleteCollection } from '../db/repositories/collections';
import { listCapturesWithDrafts, listDrafts } from '../db/repositories/drafts';
import { ClaudeError } from '../claude/errors';
import { createTestDatabase } from '../testing/db';
import { createFakeClaudeApi, makeResponse } from '../testing/fake-claude';
import { createDrafter, draftFromCapture, regenerateDrafts } from './drafting';

const PAGE = [
  'A review log records the rating you gave and the time of the review.',
  'Rating a card Again sends it back to a short relearning step before it returns.',
  'Desired retention is the chance of remembering a card when it comes back for review.',
].join('\n\n');

function card(question: string) {
  return {
    question,
    options: [
      { id: 'a', text: 'The rating and the time' },
      { id: 'b', text: 'Only the card text' },
      { id: 'c', text: 'Nothing at all' },
    ],
    correctOptionIds: ['a'],
    explanation: 'Each log keeps the rating and when it was given.',
    source: { section: 'Notes', excerpt: 'A review log records the rating you gave' },
    tags: ['logs'],
  };
}

const answer = (...questions: string[]) =>
  makeResponse({ text: JSON.stringify({ cards: questions.map(card) }) });

function setup(
  answers: (ReturnType<typeof makeResponse> | Error)[],
  key: string | null = 'sk-ant-test',
) {
  const { context } = createTestDatabase();
  const collection = createCollection(context, { name: 'Memory' });
  const fake = createFakeClaudeApi(answers);
  const keys: string[] = [];
  const drafter = createDrafter({
    context,
    readKey: () => Promise.resolve(key),
    createClaudeApi: (apiKey) => {
      keys.push(apiKey);
      return fake.api;
    },
  });
  const captured = captureFromText({ text: PAGE, capturedAt: '2026-12-19T09:00:00.000Z' });
  if (!captured.ok) throw new Error(captured.error);
  const job = {
    collectionId: collection.id,
    capture: captured.capture,
    images: [],
    screenshots: [],
    includeChrome: false,
    settings: { cardCount: 2, optionsPerCard: 3 },
  };
  return { context, collection, fake, keys, drafter, job };
}

describe('draftFromCapture', () => {
  it('stores the capture and its drafts with the key from the vault', async () => {
    const { context, drafter, job, keys, fake } = setup([answer('What does a log keep?', 'Why?')]);
    const result = await draftFromCapture(context, drafter, job);
    expect(result).toMatchObject({ ok: true, draftCount: 2, rejectedCount: 0 });
    if (!result.ok) return;
    expect(keys).toEqual(['sk-ant-test']);
    expect(listDrafts(context, result.captureId)).toHaveLength(2);
    // The generation profile goes in every request (F4).
    expect(JSON.stringify(fake.requests[0]?.system)).toContain('<generation_profile>');
  });

  it('stores nothing without a key, or when the answer has no usable card', async () => {
    const noKey = setup([], null);
    expect(await draftFromCapture(noKey.context, noKey.drafter, noKey.job)).toMatchObject({
      ok: false,
      kind: 'missing-key',
    });
    const empty = setup([makeResponse({ text: '{"cards":[]}' })]);
    expect(await draftFromCapture(empty.context, empty.drafter, empty.job)).toMatchObject({
      ok: false,
      kind: 'no-cards',
    });
    expect(listCapturesWithDrafts(empty.context)).toEqual([]);
  });

  it('reports a failure of the API by its kind and refuses a second request at once', async () => {
    const test = setup([new ClaudeError('rate-limit')]);
    const first = draftFromCapture(test.context, test.drafter, test.job);
    expect(await draftFromCapture(test.context, test.drafter, test.job)).toMatchObject({
      ok: false,
      kind: 'busy',
    });
    expect(await first).toMatchObject({ ok: false, kind: 'rate-limit' });
  });

  it('throws when the collection is gone', async () => {
    const test = setup([]);
    deleteCollection(test.context, test.collection.id);
    await expect(draftFromCapture(test.context, test.drafter, test.job)).rejects.toThrow();
  });
});

describe('regenerateDrafts', () => {
  it('replaces the drafts with as many new ones, with the adjustment', async () => {
    const test = setup([answer('One?', 'Two?'), answer('Three?', 'Four?')]);
    const created = await draftFromCapture(test.context, test.drafter, test.job);
    if (!created.ok) throw new Error('expected drafts');
    const result = await regenerateDrafts(test.context, test.drafter, {
      captureId: created.captureId,
      adjustment: '  Harder, please. ',
    });
    expect(result).toMatchObject({ ok: true, rejectedCount: 0 });
    expect(listDrafts(test.context, created.captureId).map((draft) => draft.card.question)).toEqual(
      ['Three?', 'Four?'],
    );
    expect(JSON.stringify(test.fake.requests[1])).toContain('Harder, please.');
  });
});
