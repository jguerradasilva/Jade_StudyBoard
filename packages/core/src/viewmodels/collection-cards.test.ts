import { describe, expect, it } from 'vitest';

import { captureFromText } from '../capture/capture';
import { createCards, deleteCard, getCard } from '../db/repositories/cards';
import { addDrafts, listCapturesWithDrafts, saveCapture } from '../db/repositories/drafts';
import { createCollection, deleteCollection, getCollection } from '../db/repositories/collections';
import { endOfLocalDay } from '../scheduling/day';
import { rateCard } from '../scheduling/reviews';
import type { CardContent } from '../schema/card';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import {
  describeNextReview,
  describeSourceUrl,
  editCard,
  editGenerationProfile,
  filterCollectionCards,
  getCollectionCards,
  removeCollection,
} from './collection-cards';

function content(question: string, changes: Partial<CardContent> = {}): CardContent {
  return {
    question,
    options: [
      { id: 'a', text: 'Tools' },
      { id: 'b', text: 'System prompt' },
      { id: 'c', text: 'Messages' },
    ],
    correctOptionIds: ['a'],
    explanation: 'Tools are rendered first.',
    source: { url: 'https://www.course.example/lesson-4/', section: 'Caching', excerpt: 'Tools.' },
    tags: ['caching'],
    ...changes,
  };
}

function setup() {
  const { context, clock } = createTestDatabase();
  const collection = createCollection(context, { name: 'Claude Associate' });
  const cards = createCards(context, collection.id, [
    content('What is rendered first?'),
    content('Qual é a duração padrão?', {
      options: [
        { id: 'a', text: 'Cinco minutos' },
        { id: 'b', text: 'Uma hora' },
      ],
      tags: ['revisão'],
      source: { url: null, section: '', excerpt: '' },
    }),
    content('When does a cache entry expire?', {
      source: { url: 'https://docs.example/pricing', section: 'Pricing', excerpt: 'Reads.' },
      tags: ['pricing', 'caching'],
    }),
  ]);
  const dayEnd = () => endOfLocalDay(clock.now(), 0);
  const view = (filter = {}) => {
    const result = getCollectionCards(context, {
      collectionId: collection.id,
      dayEnd: dayEnd(),
      filter,
    });
    if (!result) throw new Error('expected the collection');
    return result;
  };
  const questions = (filter = {}) => view(filter).cards.map((entry) => entry.card.question);
  return { context, clock, collection, cards, view, questions, dayEnd };
}

describe('describeNextReview', () => {
  const dayEnd = new Date('2026-12-19T00:00:00.000Z');

  it('counts in days of the user, not in 24-hour steps from now', () => {
    expect(describeNextReview(null, dayEnd)).toBe('Today');
    expect(describeNextReview('2026-12-18T10:10:00.000Z', dayEnd)).toBe('Today');
    expect(describeNextReview('2026-12-18T23:59:59.999Z', dayEnd)).toBe('Today');
    expect(describeNextReview('2026-12-19T00:00:00.000Z', dayEnd)).toBe('Tomorrow');
    expect(describeNextReview('2026-12-19T23:00:00.000Z', dayEnd)).toBe('Tomorrow');
    expect(describeNextReview('2026-12-20T00:00:00.000Z', dayEnd)).toBe('In 2 days');
    expect(describeNextReview('2027-01-17T09:00:00.000Z', dayEnd)).toBe('In 30 days');
    expect(describeNextReview('2027-03-19T09:00:00.000Z', dayEnd)).toBe('In 3 months');
    expect(describeNextReview('2027-12-20T09:00:00.000Z', dayEnd)).toBe('In 1 year');
    expect(describeNextReview('2028-06-20T09:00:00.000Z', dayEnd)).toBe('In 1.5 years');
  });
});

describe('describeSourceUrl', () => {
  it('names the page, and pasted text', () => {
    expect(describeSourceUrl('https://www.course.example/lesson-4/?tab=2#top')).toBe(
      'course.example/lesson-4',
    );
    expect(describeSourceUrl('https://docs.example/')).toBe('docs.example');
    expect(describeSourceUrl(null)).toBe('Pasted text');
    expect(describeSourceUrl('not an address')).toBe('not an address');
  });
});

describe('collection cards', () => {
  it('lists the cards with their state, when they come back and where they came from', () => {
    const { context, clock, cards, view } = setup();
    const [first, , third] = cards;
    rateCard(context, { cardId: first?.id ?? '', rating: 'Easy', deviceId });
    rateCard(context, { cardId: third?.id ?? '', rating: 'Again', deviceId });
    clock.advance(1000);

    const result = view();
    expect(result).toMatchObject({ cardCount: 3, dueTodayCount: 2 });
    expect(
      result.cards.map((entry) => [
        entry.card.question,
        entry.state,
        entry.nextReview,
        entry.dueToday,
      ]),
    ).toEqual([
      ['What is rendered first?', 'Review', 'In 8 days', false],
      ['Qual é a duração padrão?', 'New', 'Today', true],
      ['When does a cache entry expire?', 'Learning', 'Today', true],
    ]);
    expect(result.cards.map((entry) => entry.due === null)).toEqual([false, true, false]);
    expect(result.sources).toEqual([
      {
        key: 'https://www.course.example/lesson-4/',
        label: 'course.example/lesson-4',
        cardCount: 1,
      },
      { key: 'https://docs.example/pricing', label: 'docs.example/pricing', cardCount: 1 },
      { key: '', label: 'Pasted text', cardCount: 1 },
    ]);
  });

  it('searches questions, options and tags, without minding case or accents', () => {
    const { questions } = setup();
    expect(questions({ query: 'RENDERED' })).toEqual(['What is rendered first?']);
    expect(questions({ query: 'cinco' })).toEqual(['Qual é a duração padrão?']);
    expect(questions({ query: 'revisao' })).toEqual(['Qual é a duração padrão?']);
    expect(questions({ query: 'duracao padrao' })).toEqual(['Qual é a duração padrão?']);
    // Every word has to be there, in any order and in any of the three places.
    expect(questions({ query: 'pricing expire' })).toEqual(['When does a cache entry expire?']);
    expect(questions({ query: 'pricing rendered' })).toEqual([]);
    // The explanation and the excerpt are not searched.
    expect(questions({ query: 'Reads' })).toEqual([]);
    expect(questions({ query: '   ' })).toHaveLength(3);
  });

  it('filters by state and by source, together with the search, and keeps the totals', () => {
    const { context, cards, view, questions } = setup();
    rateCard(context, { cardId: cards[0]?.id ?? '', rating: 'Easy', deviceId });
    expect(questions({ state: 'New' })).toEqual([
      'Qual é a duração padrão?',
      'When does a cache entry expire?',
    ]);
    expect(questions({ state: 'Review' })).toEqual(['What is rendered first?']);
    expect(questions({ state: 'Relearning' })).toEqual([]);
    expect(questions({ sourceKey: '' })).toEqual(['Qual é a duração padrão?']);
    expect(questions({ sourceKey: 'https://docs.example/pricing', query: 'cache' })).toEqual([
      'When does a cache entry expire?',
    ]);
    expect(questions({ sourceKey: 'https://docs.example/pricing', state: 'Review' })).toEqual([]);
    const filtered = view({ query: 'nothing matches this' });
    expect(filtered).toMatchObject({ cardCount: 3, dueTodayCount: 2, cards: [] });
    expect(filtered.sources).toHaveLength(3);
    expect(filterCollectionCards(view().cards, {})).toHaveLength(3);
  });

  it('leaves deleted cards out and knows nothing of a deleted collection', () => {
    const { context, collection, cards, view } = setup();
    deleteCard(context, cards[1]?.id ?? '');
    expect(view()).toMatchObject({ cardCount: 2, dueTodayCount: 2 });
    expect(view().sources.map((source) => source.label)).not.toContain('Pasted text');
    deleteCollection(context, collection.id);
    expect(
      getCollectionCards(context, { collectionId: collection.id, dayEnd: new Date() }),
    ).toBeNull();
    expect(
      getCollectionCards(context, { collectionId: 'col_missing', dayEnd: new Date() }),
    ).toBeNull();
  });
});

describe('editCard', () => {
  it('stores a valid edit and bumps updatedAt', () => {
    const { context, clock, cards } = setup();
    const card = cards[0];
    if (!card) throw new Error('expected a card');
    clock.advance(5000);
    const result = editCard(context, card.id, content('What is rendered second?', { tags: [] }));
    expect(result).toMatchObject({
      ok: true,
      card: { id: card.id, question: 'What is rendered second?' },
    });
    const stored = getCard(context, card.id);
    expect(stored).toMatchObject({ question: 'What is rendered second?', tags: [] });
    expect((stored?.updatedAt ?? '') > card.updatedAt).toBe(true);
    expect(stored?.createdAt).toBe(card.createdAt);
  });

  it('says in words which rule an edit broke, and changes nothing', () => {
    const { context, cards } = setup();
    const card = cards[0];
    if (!card) throw new Error('expected a card');
    const result = editCard(
      context,
      card.id,
      content('  ', { options: [{ id: 'a', text: 'Only one' }], correctOptionIds: ['z'] }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual(
      expect.arrayContaining([
        'question: must not be blank',
        expect.stringMatching(/^options: /),
        'correctOptionIds.0: "z" is not the id of an option',
      ]),
    );
    expect(getCard(context, card.id)).toEqual(card);
  });

  it('keeps the page address the card came from', () => {
    const { context, cards } = setup();
    const card = cards[0];
    if (!card) throw new Error('expected a card');
    const edit = content('Moved?', {
      source: { url: 'https://elsewhere.example/', section: 'New', excerpt: 'New.' },
    });
    expect(editCard(context, card.id, edit)).toMatchObject({ ok: true });
    expect(getCard(context, card.id)?.source).toEqual({
      url: card.source.url,
      section: 'New',
      excerpt: 'New.',
    });
  });

  it('refuses a card that was deleted', () => {
    const { context, cards } = setup();
    deleteCard(context, cards[0]?.id ?? '');
    expect(editCard(context, cards[0]?.id ?? '', content('Again?'))).toEqual({
      ok: false,
      issues: ['This card does not exist any more.'],
    });
  });
});

describe('editGenerationProfile', () => {
  it('stores a valid profile and reports a broken one in words', () => {
    const { context, collection } = setup();
    const profile = {
      ...DEFAULT_GENERATION_PROFILE,
      styleInstructions: 'Scenario questions. One best answer.',
      referenceQuestions: ['A public practice question.'],
      questionLanguage: 'pt-BR',
      defaultOptionsPerCard: 5,
    };
    expect(editGenerationProfile(context, collection.id, profile)).toMatchObject({
      ok: true,
      collection: { generationProfile: profile },
    });
    expect(getCollection(context, collection.id)?.generationProfile).toEqual(profile);

    const broken = editGenerationProfile(context, collection.id, {
      ...profile,
      questionLanguage: 'Portuguese',
      referenceQuestions: [' '],
      defaultOptionsPerCard: 9,
    });
    expect(broken.ok).toBe(false);
    if (broken.ok) return;
    expect(broken.issues).toEqual(
      expect.arrayContaining([
        'questionLanguage: must be a language tag such as "en" or "pt-BR"',
        'referenceQuestions.0: must not be blank',
        expect.stringMatching(/^defaultOptionsPerCard: /),
      ]),
    );
    expect(getCollection(context, collection.id)?.generationProfile).toEqual(profile);
    expect(editGenerationProfile(context, 'col_missing', profile)).toEqual({
      ok: false,
      issues: ['This collection does not exist any more.'],
    });
  });
});

describe('removeCollection', () => {
  it('deletes the collection and the captures whose drafts were waiting for it', () => {
    const { context, collection } = setup();
    const other = createCollection(context, { name: 'Other' });
    const captured = captureFromText({
      text: 'Tools are rendered first.',
      capturedAt: '2026-12-18T09:00:00.000Z',
    });
    if (!captured.ok) throw new Error(captured.error);
    const draft = { ...content('Drafted?'), source: { section: 'S', excerpt: 'Tools.' } };
    const mine = saveCapture(context, { collectionId: collection.id, capture: captured.capture });
    const theirs = saveCapture(context, { collectionId: other.id, capture: captured.capture });
    addDrafts(context, mine.id, [draft]);
    addDrafts(context, theirs.id, [draft]);

    expect(removeCollection(context, collection.id)).toEqual([mine.id]);
    expect(getCollection(context, collection.id)).toBeNull();
    expect(listCapturesWithDrafts(context).map((capture) => capture.id)).toEqual([theirs.id]);
  });
});
