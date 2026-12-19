import { describe, expect, it } from 'vitest';

import { captureFromText } from '../capture/capture';
import { createCollection, deleteCollection } from '../db/repositories/collections';
import {
  listCapturesWithDrafts,
  listDrafts,
  setDraftDecision,
  updateDraft,
} from '../db/repositories/drafts';
import { ClaudeError } from '../claude/errors';
import { createTestDatabase } from '../testing/db';
import { createFakeClaudeApi, makeResponse } from '../testing/fake-claude';
import { createChatRelayQueue } from './chat-relay';
import { checkCaptureQuality, createDrafter, draftFromCapture, regenerateDrafts } from './drafting';
import { setDraftVia, setProvider, setProviderModel } from './preferences';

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

/** Each provider has a key of its own in the vault. */
const suffix = (provider: string) => (provider === 'anthropic' ? '' : `-${provider}`);

function setup(
  answers: (ReturnType<typeof makeResponse> | Error)[],
  key: string | null = 'sk-ant-test',
) {
  const { context } = createTestDatabase();
  const collection = createCollection(context, { name: 'Memory' });
  const fake = createFakeClaudeApi(answers);
  const keys: string[] = [];
  const providers: string[] = [];
  const drafter = createDrafter({
    context,
    readKey: (provider) => Promise.resolve(key === null ? null : `${key}${suffix(provider)}`),
    createClaudeApi: (apiKey, provider) => {
      keys.push(apiKey);
      providers.push(provider);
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
  return { context, collection, fake, keys, providers, drafter, job };
}

describe('draftFromCapture', () => {
  it('asks the provider chosen on this device, with its key and its model (ADR 028)', async () => {
    const { context, drafter, job, keys, providers, fake } = setup([
      answer('What does a log keep?'),
      answer('What does a log keep?'),
    ]);
    setProvider(context, 'openai');
    // The key is there, but no model was picked from the list yet.
    const early = await draftFromCapture(context, drafter, job);
    expect(early).toMatchObject({ ok: false, kind: 'missing-key' });
    if (!early.ok) expect(early.message).toContain('OpenAI');
    expect(fake.requests).toHaveLength(0);

    setProviderModel(context, 'openai', 'gpt-5.2');
    expect(await draftFromCapture(context, drafter, job)).toMatchObject({ ok: true });
    expect(keys).toEqual(['sk-ant-test-openai']);
    expect(providers).toEqual(['openai']);
    expect(fake.requests[0]?.model).toBe('gpt-5.2');
    // The generation profile goes to every provider (F4).
    expect(JSON.stringify(fake.requests[0]?.system)).toContain('<generation_profile>');

    setProvider(context, 'anthropic');
    expect(await draftFromCapture(context, drafter, job)).toMatchObject({ ok: true });
    expect(providers).toEqual(['openai', 'anthropic']);
    expect(fake.requests[1]?.model).toBe('claude-sonnet-5-5');
  });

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

describe('the chat mode (ADR 022)', () => {
  function chatSetup() {
    const test = setup([], null);
    const queue = createChatRelayQueue();
    const drafter = createDrafter({
      context: test.context,
      readKey: () => Promise.reject(new Error('the key is not read in the chat mode')),
      createClaudeApi: () => test.fake.api,
      chat: queue,
    });
    return { ...test, queue, drafter };
  }

  it('drafts from the answer pasted back, without a key', async () => {
    const test = chatSetup();
    setDraftVia(test.context, 'chat');
    const running = draftFromCapture(test.context, test.drafter, test.job);
    await Promise.resolve();
    await Promise.resolve();
    const pending = test.queue.getState().pending;
    expect(pending?.text).toContain('<generation_profile>');
    expect(test.queue.answer(JSON.stringify({ cards: [card('What does a log keep?')] }))).toEqual({
      ok: true,
    });
    const result = await running;
    expect(result).toMatchObject({ ok: true, draftCount: 1 });
    if (result.ok) expect(listDrafts(test.context, result.captureId)).toHaveLength(1);
    expect(test.fake.requests).toHaveLength(0);
  });

  it('ends as cancelled when the drafter is cancelled', async () => {
    const test = chatSetup();
    setDraftVia(test.context, 'chat');
    const running = draftFromCapture(test.context, test.drafter, test.job);
    await Promise.resolve();
    await Promise.resolve();
    test.drafter.cancel();
    await expect(running).resolves.toMatchObject({ ok: false, kind: 'cancelled' });
    expect(listCapturesWithDrafts(test.context)).toHaveLength(0);
  });

  it('leaves images out, so a capture of images alone has nothing to draft from', async () => {
    const test = chatSetup();
    setDraftVia(test.context, 'chat');
    const captured = captureFromText({ text: 'Short.', capturedAt: '2026-12-19T09:00:00.000Z' });
    if (!captured.ok) throw new Error(captured.error);
    const result = await draftFromCapture(test.context, test.drafter, {
      ...test.job,
      capture: captured.capture,
      images: [{ id: 1, mediaType: 'image/png', base64: 'AAAA' }],
    });
    expect(result).toMatchObject({ ok: false, kind: 'nothing-to-draft' });
    expect(test.queue.getState().pending).toBeNull();
  });

  it('uses the API key while the device is not set to the chat', async () => {
    const test = setup([makeResponse({ text: JSON.stringify({ cards: [card('Why?')] }) })]);
    const queue = createChatRelayQueue();
    const drafter = createDrafter({
      context: test.context,
      readKey: () => Promise.resolve('sk-ant-test'),
      createClaudeApi: () => test.fake.api,
      chat: queue,
    });
    await expect(draftFromCapture(test.context, drafter, test.job)).resolves.toMatchObject({
      ok: true,
    });
    expect(test.fake.requests).toHaveLength(1);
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

const reviews = (...entries: { number: number; verdict: 'ok' | 'weak'; problems: string[] }[]) =>
  makeResponse({ text: JSON.stringify({ reviews: entries }) });

describe('checkCaptureQuality', () => {
  async function drafted(extra: ReturnType<typeof makeResponse>[]) {
    const test = setup([answer('What does a log keep?', 'What does Again do?'), ...extra]);
    const result = await draftFromCapture(test.context, test.drafter, test.job);
    if (!result.ok) throw new Error(result.message);
    return { ...test, captureId: result.captureId };
  }

  it('stores a verdict with each draft, with the profile as the system instruction', async () => {
    const { context, drafter, captureId, fake } = await drafted([
      reviews(
        { number: 2, verdict: 'weak', problems: ['  Two options   are both right. '] },
        { number: 1, verdict: 'ok', problems: [] },
      ),
    ]);
    expect(await checkCaptureQuality(context, drafter, captureId)).toEqual({
      ok: true,
      checkedCount: 2,
      weakCount: 1,
    });
    expect(listDrafts(context, captureId).map((draft) => draft.quality)).toEqual([
      { verdict: 'ok', problems: [], promptVersion: 'q1' },
      { verdict: 'weak', problems: ['Two options are both right.'], promptVersion: 'q1' },
    ]);
    const request = fake.requests[1];
    expect(JSON.stringify(request?.system)).toContain('<generation_profile>');
    expect(JSON.stringify(request?.messages)).toContain('What does Again do?');
    expect(request?.output_config.effort).toBe('low');

    // An edit drops the verdict: it was about the draft as it was.
    const first = listDrafts(context, captureId)[0];
    if (!first) throw new Error('no draft');
    expect(
      updateDraft(context, first.id, { ...first.card, question: 'What is in a log?' }).quality,
    ).toBeNull();
  });

  it('leaves out discarded drafts, and a weak verdict with no reason counts as fine', async () => {
    const { context, drafter, captureId, fake } = await drafted([
      reviews(
        { number: 1, verdict: 'weak', problems: [' '] },
        { number: 7, verdict: 'weak', problems: ['x'] },
      ),
    ]);
    const [first, second] = listDrafts(context, captureId);
    if (!first || !second) throw new Error('two drafts');
    setDraftDecision(context, first.id, 'discard');
    expect(await checkCaptureQuality(context, drafter, captureId)).toEqual({
      ok: true,
      checkedCount: 1,
      weakCount: 0,
    });
    expect(JSON.stringify(fake.requests[1]?.messages)).not.toContain('What does a log keep?');
    expect(listDrafts(context, captureId).map((draft) => draft.quality?.verdict ?? null)).toEqual([
      null,
      'ok',
    ]);
  });

  it('reports an answer that is not the asked JSON, and stores nothing', async () => {
    const { context, drafter, captureId } = await drafted([makeResponse({ text: 'not json' })]);
    expect(await checkCaptureQuality(context, drafter, captureId)).toMatchObject({
      ok: false,
      kind: 'invalid-response',
    });
    expect(listDrafts(context, captureId).every((draft) => draft.quality === null)).toBe(true);
  });
});
