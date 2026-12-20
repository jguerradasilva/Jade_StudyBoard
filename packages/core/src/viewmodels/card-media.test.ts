import { describe, expect, it } from 'vitest';

import { createCards, getCard, updateCard } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { attachMediaFile, createMemoryMediaStore } from '../media/files';
import { endOfLocalDay } from '../scheduling/day';
import type { CardContent } from '../schema/card';
import type { MediaLink } from '../schema/media';
import { createTestDatabase, createTestRandom } from '../testing/db';
import { deviceId, makeMediaBytes } from '../testing/fixtures';
import { attachCardMedia, describeBytes, mediaPlayerOf, saveCardMedia } from './card-media';
import { createExamSession } from './exam';
import { createReviewSession } from './review-session';

const LINK: MediaLink = { kind: 'link', url: 'https://youtu.be/dQw4w9WgXcQ?t=30' };

function content(question: string): CardContent {
  return {
    question,
    options: [
      { id: 'a', text: 'Hear' },
      { id: 'b', text: 'Here' },
    ],
    correctOptionIds: ['a'],
    explanation: 'The verb.',
    source: { url: null, section: '', excerpt: '' },
    tags: [],
  };
}

async function setup() {
  const test = createTestDatabase();
  const store = createMemoryMediaStore();
  const collection = createCollection(test.context, { name: 'Listening' });
  const [card] = createCards(test.context, collection.id, [content('Which word is said?')]);
  if (!card) throw new Error('the card was not created');
  const attached = await attachMediaFile(store, {
    name: 'word.mp3',
    bytes: makeMediaBytes('mp3', 1, 2048),
  });
  if (!attached.ok) throw new Error(attached.message);
  return { ...test, store, collection, card, file: attached.media };
}

describe('saveCardMedia', () => {
  it('sets the media of each side, and takes it away again', async () => {
    const { context, clock, store, card, file } = await setup();
    clock.advance(1000);
    const first = await saveCardMedia(context, store, {
      cardId: card.id,
      side: 'question',
      media: file,
    });
    if (!first.ok) throw new Error(first.message);
    expect(first.card.media).toEqual({ question: file, explanation: null });
    // A change of media is a change of the card: the sync carries it.
    expect(first.card.updatedAt > card.updatedAt).toBe(true);

    await saveCardMedia(context, store, { cardId: card.id, side: 'explanation', media: LINK });
    expect(getCard(context, card.id)?.media).toEqual({ question: file, explanation: LINK });

    await saveCardMedia(context, store, { cardId: card.id, side: 'question', media: null });
    expect(getCard(context, card.id)?.media).toEqual({ question: null, explanation: LINK });
  });

  it('refuses a file the app does not hold, a link it cannot play and a card that is gone', async () => {
    const { context, store, card, file } = await setup();
    const messageOf = async (input: Parameters<typeof saveCardMedia>[2]) => {
      const result = await saveCardMedia(context, store, input);
      return result.ok ? null : result.message;
    };
    expect(
      await messageOf({
        cardId: card.id,
        side: 'question',
        media: { ...file, sha256: 'cd'.repeat(32) },
      }),
    ).toMatch(/Pick it again/);
    expect(
      await messageOf({
        cardId: card.id,
        side: 'question',
        media: { kind: 'link', url: 'https://example.com/lesson' },
      }),
    ).toMatch(/YouTube address/);
    expect(await messageOf({ cardId: 'card_missing', side: 'question', media: LINK })).toMatch(
      /does not exist/,
    );
    expect(getCard(context, card.id)?.media).toEqual({ question: null, explanation: null });
  });

  it('stays when the text of the card is edited', async () => {
    const { context, store, card, file } = await setup();
    await saveCardMedia(context, store, { cardId: card.id, side: 'question', media: file });
    const edited = updateCard(context, card.id, content('Which word do you hear?'));
    expect(edited.media.question).toEqual(file);
    expect(getCard(context, card.id)).toMatchObject({
      question: 'Which word do you hear?',
      media: { question: file, explanation: null },
    });
  });
});

describe('attachCardMedia', () => {
  it('keeps a picked file and sets it on the card', async () => {
    const { context, store, card } = await setup();
    const bytes = makeMediaBytes('wav', 7, 4096);
    const result = await attachCardMedia(context, store, {
      cardId: card.id,
      side: 'explanation',
      picked: { ok: true, name: 'said.wav', bytes },
    });
    expect(result.ok).toBe(true);
    const media = getCard(context, card.id)?.media.explanation;
    expect(media).toMatchObject({ kind: 'file', format: 'wav', name: 'said.wav', bytes: 4096 });
    if (media?.kind !== 'file') throw new Error('the file was not set');
    expect(await store.has(media)).toBe(true);
  });

  it('says why a file is not kept, and leaves the card as it was', async () => {
    const { context, store, card } = await setup();
    const before = store.size();
    const tooLarge = await attachCardMedia(context, store, {
      cardId: card.id,
      side: 'question',
      picked: { ok: false, reason: 'too-large' },
    });
    expect(tooLarge.ok).toBe(false);
    expect(tooLarge.ok ? '' : tooLarge.message).toContain('50 MB');
    const notMedia = await attachCardMedia(context, store, {
      cardId: card.id,
      side: 'question',
      picked: { ok: true, name: 'notes.mp3', bytes: new TextEncoder().encode('just some text') },
    });
    expect(notMedia.ok).toBe(false);
    expect(store.size()).toBe(before);
    expect(getCard(context, card.id)?.media.question).toBeNull();
  });
});

describe('media in a review and in an exam', () => {
  it('plays the question media with the question, and the other only after the answer', async () => {
    const { context, clock, store, card, file } = await setup();
    await saveCardMedia(context, store, { cardId: card.id, side: 'question', media: file });
    await saveCardMedia(context, store, { cardId: card.id, side: 'explanation', media: LINK });

    const session = createReviewSession({
      context,
      random: createTestRandom(),
      deviceId,
      dayEnd: () => endOfLocalDay(clock.now(), 0),
    });
    expect(session.getState().card?.media).toEqual(file);
    expect(session.getState().explanationMedia).toBeNull();
    session.selectOption('a');
    expect(session.getState().phase).toBe('answered');
    expect(session.getState().explanationMedia).toEqual(LINK);
  });

  it('shows the same in a simulation and in its result', async () => {
    const { context, store, collection, card, file } = await setup();
    await saveCardMedia(context, store, { cardId: card.id, side: 'question', media: file });
    await saveCardMedia(context, store, { cardId: card.id, side: 'explanation', media: LINK });

    const session = createExamSession({
      context,
      random: createTestRandom(),
      deviceId,
      settings: {
        collectionIds: [collection.id],
        questionCount: 5,
        timeLimitMinutes: null,
        passPercent: 70,
      },
    });
    const [question] = session.getState().questions;
    expect(question?.media).toEqual(file);
    expect(question).not.toHaveProperty('explanationMedia');
    session.finish();
    expect(session.getState().result?.questions[0]).toMatchObject({
      media: file,
      explanationMedia: LINK,
    });
  });
});

describe('mediaPlayerOf', () => {
  it('describes a file of the app, a YouTube video and a file on the web', async () => {
    const { file } = await setup();
    expect(mediaPlayerOf(file)).toEqual({
      kind: 'file',
      type: 'audio',
      fileName: `${file.sha256}.mp3`,
      label: 'word.mp3',
      size: '2 KB',
    });
    expect(mediaPlayerOf(LINK)).toEqual({
      kind: 'youtube',
      videoId: 'dQw4w9WgXcQ',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&start=30',
      url: LINK.url,
    });
    expect(mediaPlayerOf({ kind: 'link', url: 'https://cdn.example/a.webm' })).toEqual({
      kind: 'remote',
      type: 'video',
      url: 'https://cdn.example/a.webm',
    });
  });

  it('writes a size for a person', () => {
    expect(describeBytes(300)).toBe('1 KB');
    expect(describeBytes(840 * 1024)).toBe('840 KB');
    expect(describeBytes(12.44 * 1024 * 1024)).toBe('12.4 MB');
  });
});
