import { describe, expect, it } from 'vitest';

import { captureFromText } from '../capture/capture';
import { createCards, deleteCard, listCards, updateCard } from '../db/repositories/cards';
import { createCollection, deleteCollection } from '../db/repositories/collections';
import {
  addDrafts,
  getCapture,
  listCapturesWithDrafts,
  listDrafts,
  saveCapture,
} from '../db/repositories/drafts';
import { listReviewLogs } from '../db/repositories/review-logs';
import * as tables from '../db/schema';
import type { RandomSource } from '../ports';
import { endOfLocalDay } from '../scheduling/day';
import { rateCard } from '../scheduling/reviews';
import type { CardContent, DraftCard } from '../schema/card';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import { createDraftTriage } from './draft-triage';
import { describeInterval } from './interval';
import { createReviewSession, type ReviewPhase, type ReviewState } from './review-session';
import { shuffled } from './shuffle';
import { createStore } from './store';
import { getWorkspaceSummary } from './workspace';
import { setLocale } from '../i18n/locale';

/** Random bytes from a fixed seed, so a test sees the same shuffles every time. */
function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return {
    bytes(length) {
      const out = new Uint8Array(length);
      for (let index = 0; index < length; index += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        out[index] = state >>> 24;
      }
      return out;
    },
  };
}

const OPTIONS = [
  { id: 'a', text: 'Tools' },
  { id: 'b', text: 'Messages' },
  { id: 'c', text: 'The system prompt' },
  { id: 'd', text: 'The model name' },
];

function content(question: string): CardContent {
  return {
    question,
    options: OPTIONS,
    correctOptionIds: ['a'],
    explanation: 'Tools are rendered first, then the system prompt, then the messages.',
    source: { url: 'https://course.example/lesson', section: 'Caching', excerpt: 'Tools first.' },
    tags: ['caching'],
  };
}

describe('shuffled', () => {
  it('returns a new order and leaves the list as it was', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const result = shuffled(items, seededRandom(7));
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([...result].sort()).toEqual(items);
    expect(shuffled(items, seededRandom(7))).toEqual(result);
  });

  it('gives every order of a short list about equally often', () => {
    const random = seededRandom(42);
    const counts = new Map<string, number>();
    const rounds = 6000;
    for (let round = 0; round < rounds; round += 1) {
      const key = shuffled(['a', 'b', 'c'], random).join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(rounds / 6 - 150);
      expect(count).toBeLessThan(rounds / 6 + 150);
    }
  });

  it('handles the empty list and the list of one', () => {
    expect(shuffled([], seededRandom(1))).toEqual([]);
    expect(shuffled(['only'], seededRandom(1))).toEqual(['only']);
  });
});

describe('describeInterval', () => {
  it.each([
    ['2026-12-18T10:00:30.000Z', '<1m'],
    ['2026-12-18T10:10:00.000Z', '10m'],
    ['2026-12-18T12:00:00.000Z', '2h'],
    ['2026-12-21T10:00:00.000Z', '3d'],
    ['2027-02-18T10:00:00.000Z', '2mo'],
    ['2028-06-18T10:00:00.000Z', '1.5y'],
    ['2026-12-17T10:00:00.000Z', '<1m'],
  ])('from 10:00 on 18 Dec 2026 to %s is %s', (to, label) => {
    expect(describeInterval('2026-12-18T10:00:00.000Z', to)).toBe(label);
  });
});

describe('createStore', () => {
  it('tells listeners about each change until they unsubscribe', () => {
    const store = createStore(1);
    const seen: number[] = [];
    const stop = store.subscribe((value) => seen.push(value));
    store.set(2);
    stop();
    store.set(3);
    expect(seen).toEqual([2]);
    expect(store.getState()).toBe(3);
  });
});

function reviewSetup(questions: string[], seed = 3) {
  const { context, clock } = createTestDatabase();
  const collection = createCollection(context, { name: 'Claude Associate' });
  const cards = createCards(context, collection.id, questions.map(content));
  const session = createReviewSession({
    context,
    random: seededRandom(seed),
    deviceId,
    dayEnd: () => endOfLocalDay(clock.now(), 0),
  });
  const phases: ReviewPhase[] = [];
  session.subscribe((state) => phases.push(state.phase));
  return { context, clock, collection, cards, session, phases };
}

const shown = (state: ReviewState) => state.card?.options.map((option) => option.id) ?? [];

describe('review session', () => {
  it('shows a question with shuffled options and nothing that gives the answer away', () => {
    const { session, context, cards } = reviewSetup(['What is cached first?']);
    const state = session.getState();
    expect(state.phase).toBe('question');
    expect(state.card?.question).toBe('What is cached first?');
    expect([...shown(state)].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(state.card?.options.every((option) => option.mark === 'none')).toBe(true);
    expect(state).toMatchObject({
      selectedOptionIds: [],
      wasCorrect: null,
      explanation: null,
      source: null,
      ratings: [],
      remaining: 1,
      reviewed: 0,
    });
    // The stored order is untouched.
    expect(listCards(context, cards[0]?.collectionId ?? '')[0]?.options).toEqual(OPTIONS);
  });

  it('shuffles again every time a card is shown', () => {
    const orders = new Set<string>();
    const { session } = reviewSetup(['What is cached first?'], 11);
    for (let round = 0; round < 12; round += 1) {
      orders.add(shown(session.getState()).join(''));
      session.selectOption('a');
      // Again brings the same card back at once, because it is the only one.
      session.rate('Again');
      expect(session.getState().phase).toBe('question');
    }
    expect(orders.size).toBeGreaterThan(3);
  });

  it('marks a wrong answer in red and the correct option in green, and shows the explanation', () => {
    const { session } = reviewSetup(['What is cached first?']);
    const before = shown(session.getState());
    session.selectOption('c');
    const state = session.getState();
    expect(state.phase).toBe('answered');
    expect(state.selectedOptionIds).toEqual(['c']);
    expect(state.wasCorrect).toBe(false);
    expect(shown(state)).toEqual(before);
    const marks = Object.fromEntries(
      state.card?.options.map((option) => [option.id, option.mark]) ?? [],
    );
    expect(marks).toEqual({ a: 'correct', b: 'none', c: 'wrong', d: 'none' });
    expect(state.explanation).toContain('Tools are rendered first');
    expect(state.source).toEqual({
      url: 'https://course.example/lesson',
      section: 'Caching',
      excerpt: 'Tools first.',
    });
    expect(state.ratings.map((choice) => choice.rating)).toEqual(['Again', 'Hard', 'Good', 'Easy']);
    expect(state.ratings.map((choice) => choice.interval)).toEqual(['1m', '6m', '10m', '8d']);
  });

  it('marks a correct answer in green only', () => {
    const { session } = reviewSetup(['What is cached first?']);
    session.selectOption('a');
    const state = session.getState();
    expect(state.wasCorrect).toBe(true);
    expect(state.card?.options.filter((option) => option.mark !== 'none')).toEqual([
      { id: 'a', text: 'Tools', mark: 'correct' },
    ]);
  });

  it('shows the answer without a choice: only the correct option is marked, then it can be rated', () => {
    const { session, context, cards } = reviewSetup(['What is cached first?']);
    const before = shown(session.getState());
    session.reveal();
    const state = session.getState();
    expect(state).toMatchObject({ phase: 'answered', selectedOptionIds: [], wasCorrect: null });
    expect(shown(state)).toEqual(before);
    expect(state.card?.options.filter((option) => option.mark !== 'none')).toEqual([
      { id: 'a', text: 'Tools', mark: 'correct' },
    ]);
    expect(state.explanation).toContain('Tools are rendered first');
    expect(state.ratings).toHaveLength(4);
    // A second request, or a choice after the answer is on show, changes nothing.
    session.reveal();
    session.selectOption('c');
    expect(session.getState()).toEqual(state);
    session.rate('Again');
    expect(listReviewLogs(context, cards[0]?.id ?? '')).toHaveLength(1);
  });

  it('ignores a second answer, an unknown option and a rating before the answer', () => {
    const { session, context, cards, phases } = reviewSetup(['What is cached first?']);
    session.rate('Good');
    session.selectOption('z');
    expect(session.getState().phase).toBe('question');
    session.selectOption('b');
    session.selectOption('a');
    expect(session.getState()).toMatchObject({ selectedOptionIds: ['b'], wasCorrect: false });
    expect(phases).toEqual(['answered']);
    expect(listReviewLogs(context, cards[0]?.id ?? '')).toEqual([]);
  });

  it('takes a question with two answers as a selection, then checks it (F22)', () => {
    const { session, context, cards } = reviewSetup(['Which two are cached?']);
    const card = cards[0];
    if (!card) throw new Error('no card');
    updateCard(context, card.id, {
      ...content('Which two are cached?'),
      correctOptionIds: ['a', 'c'],
    });
    session.refresh();
    expect(session.getState().card?.answerCount).toBe(2);
    session.check();
    session.selectOption('a');
    session.selectOption('b');
    session.selectOption('d');
    expect(session.getState()).toMatchObject({ phase: 'question', selectedOptionIds: ['a', 'b'] });
    session.selectOption('b');
    session.selectOption('c');
    session.check();
    let state = session.getState();
    expect(state).toMatchObject({
      phase: 'answered',
      selectedOptionIds: ['a', 'c'],
      wasCorrect: true,
    });

    session.rate('Good');
    // One right and one wrong is not correct; both right options are marked.
    updateCard(context, card.id, {
      ...content('Which two are cached?'),
      correctOptionIds: ['a', 'c'],
    });
    session.refresh();
    session.selectOption('a');
    session.selectOption('b');
    session.check();
    state = session.getState();
    expect(state.wasCorrect).toBe(false);
    const marks = Object.fromEntries(state.card?.options.map((o) => [o.id, o.mark]) ?? []);
    expect(marks).toEqual({ a: 'correct', b: 'wrong', c: 'correct', d: 'none' });
  });

  it('records the rating, passes through "rated" and moves to the next card, then to done', () => {
    const { session, context, cards, phases } = reviewSetup(['First?', 'Second?']);
    expect(session.getState().remaining).toBe(2);
    const firstId = session.getState().card?.id ?? '';
    session.selectOption('a');
    session.rate('Easy');
    expect(phases).toEqual(['answered', 'rated', 'question']);
    let state = session.getState();
    expect(state.card?.id).not.toBe(firstId);
    expect(state).toMatchObject({ phase: 'question', reviewed: 1, remaining: 1 });
    expect(state.lastRating).toMatchObject({ cardId: firstId, rating: 'Easy' });
    expect(listReviewLogs(context, firstId)).toMatchObject([{ rating: 'Easy', deviceId }]);

    session.selectOption('b');
    session.rate('Easy');
    state = session.getState();
    expect(state).toMatchObject({ phase: 'done', card: null, remaining: 0, reviewed: 2 });
    expect(phases.slice(-2)).toEqual(['rated', 'done']);
    expect(cards.flatMap((card) => listReviewLogs(context, card.id))).toHaveLength(2);
  });

  it('shows another card before one that was just rated Again', () => {
    const { session } = reviewSetup(['First?', 'Second?']);
    const firstId = session.getState().card?.id;
    session.selectOption('b');
    session.rate('Again');
    expect(session.getState().card?.id).not.toBe(firstId);
    expect(session.getState().remaining).toBe(2);
  });

  it('starts done when nothing is due, and only reviews the collection it was given', () => {
    const { context, clock } = createTestDatabase();
    const first = createCollection(context, { name: 'One' });
    const second = createCollection(context, { name: 'Two' });
    createCards(context, second.id, [content('In the other collection?')]);
    const session = createReviewSession({
      context,
      random: seededRandom(1),
      deviceId,
      collectionId: first.id,
      dayEnd: () => endOfLocalDay(clock.now(), 0),
    });
    expect(session.getState()).toMatchObject({ phase: 'done', card: null, remaining: 0 });
    createCards(context, first.id, [content('Added later?')]);
    session.refresh();
    expect(session.getState().card?.question).toBe('Added later?');
  });

  it('describes the intervals again in the language active when it refreshes', () => {
    const { session, clock } = reviewSetup(['First?']);
    session.reveal();
    const english = session.getState().ratings.map((choice) => choice.interval);
    try {
      setLocale('pt-BR');
      session.refresh();
      const state = session.getState();
      expect(state.phase).toBe('answered');
      expect(state.ratings.map((choice) => choice.interval)).toEqual(
        state.ratings.map((choice) => describeInterval(clock.now(), choice.due)),
      );
      expect(state.ratings.map((choice) => choice.interval)).not.toEqual(english);
    } finally {
      setLocale('en');
    }
    session.refresh();
    expect(session.getState().ratings.map((choice) => choice.interval)).toEqual(english);
  });

  it('moves on when the card on screen is deleted, and shows it again when it is edited', () => {
    const { session, context } = reviewSetup(['First?', 'Second?']);
    const firstId = session.getState().card?.id ?? '';
    session.refresh();
    expect(session.getState().card?.id).toBe(firstId);
    session.selectOption('a');
    updateCard(context, firstId, content('First, edited?'));
    session.refresh();
    expect(session.getState()).toMatchObject({
      phase: 'question',
      selectedOptionIds: [],
      card: { id: firstId, question: 'First, edited?' },
    });

    session.selectOption('a');
    deleteCard(context, firstId);
    session.rate('Good');
    const state = session.getState();
    expect(state.phase).toBe('question');
    expect(state.card?.id).not.toBe(firstId);
    expect(state.reviewed).toBe(0);
    expect(listReviewLogs(context, firstId)).toEqual([]);
  });
});

const NOTES = [
  'A review log records the rating you gave and the time.',
  'Rating a card Again sends it back to a short relearning step.',
].join('\n\n');

function draft(question: string, excerpt: string): DraftCard {
  return {
    question,
    options: OPTIONS.slice(0, 3),
    correctOptionIds: ['a'],
    explanation: 'Each log keeps the rating that was given and when.',
    source: { section: 'Notes', excerpt },
    tags: ['review logs'],
  };
}

function triageSetup() {
  const { context } = createTestDatabase();
  const collection = createCollection(context, { name: 'Claude Associate' });
  const captured = captureFromText({ text: NOTES, capturedAt: '2026-12-18T09:00:00.000Z' });
  if (!captured.ok) throw new Error(captured.error);
  const capture = saveCapture(context, { collectionId: collection.id, capture: captured.capture });
  const stored = addDrafts(context, capture.id, [
    draft('What does a review log record?', 'A review log records the rating you gave'),
    draft('What does Again do?', 'Rating a card Again sends it back'),
    draft('What is desired retention?', 'This sentence is not in the notes.'),
  ]);
  const triage = createDraftTriage({ context, captureId: capture.id });
  return { context, collection, capture, stored, triage };
}

describe('draft triage', () => {
  it('lists the drafts of a capture, undecided, and flags an excerpt that is not in the page', () => {
    const { triage, capture, collection, context } = triageSetup();
    const state = triage.getState();
    expect(state).toMatchObject({
      status: 'open',
      captureId: capture.id,
      collectionId: collection.id,
      title: 'Pasted text',
      url: null,
      keptCount: 0,
      undecidedCount: 3,
      discardedCount: 0,
      canSave: false,
    });
    expect(state.drafts.map((entry) => entry.excerptFound)).toEqual([true, true, false]);
    expect(state.drafts.map((entry) => entry.position)).toEqual([0, 1, 2]);
    expect(listCapturesWithDrafts(context)).toMatchObject([{ id: capture.id, draftCount: 3 }]);
  });

  it('points a draft at a saved card or an earlier draft that asks almost the same', () => {
    const { context, collection, capture } = triageSetup();
    const logDraft = draft('What does a review log record?', 'A review log records the rating');
    const [saved] = createCards(context, collection.id, [
      { ...logDraft, source: { ...logDraft.source, url: null } },
    ]);
    addDrafts(context, capture.id, [
      draft('What does Again do?', 'Rating a card Again sends it back'),
    ]);
    const state = createDraftTriage({ context, captureId: capture.id }).getState();
    expect(state.drafts.map((entry) => entry.similarTo?.cardId ?? null)).toEqual([
      saved?.id,
      null,
      null,
      state.drafts[1]?.id,
    ]);
  });

  it('scores an earlier draft like a saved card, and labels it only in the match', () => {
    const { context, capture } = triageSetup();
    addDrafts(context, capture.id, [
      draft('What controls cache expiration?', 'Rating a card Again sends it back'),
      draft('What controls cache lifetime?', 'Rating a card Again sends it back'),
    ]);
    const state = createDraftTriage({ context, captureId: capture.id }).getState();
    const last = state.drafts.at(-1)?.similarTo;
    expect(last?.cardId).toBe(state.drafts.at(-2)?.id);
    expect(last?.question).toBe('What controls cache expiration? (draft)');
  });

  it('keeps, discards and resets a draft, and remembers it', () => {
    const { triage, stored, context, capture } = triageSetup();
    const [first, second, third] = stored.map((entry) => entry.id);
    triage.keep(first ?? '');
    triage.discard(second ?? '');
    triage.keep(third ?? '');
    triage.reset(third ?? '');
    triage.keep('draft_unknown');
    expect(triage.getState()).toMatchObject({
      keptCount: 1,
      undecidedCount: 1,
      discardedCount: 1,
      canSave: true,
    });
    // A new view of the same capture, as after closing and opening the app.
    const reopened = createDraftTriage({ context, captureId: capture.id });
    expect(reopened.getState().drafts.map((entry) => entry.decision)).toEqual([
      'keep',
      'discard',
      'undecided',
    ]);
    triage.keepAllUndecided();
    expect(triage.getState().drafts.map((entry) => entry.decision)).toEqual([
      'keep',
      'discard',
      'keep',
    ]);
  });

  it('edits a draft, keeps it, and checks the excerpt again', () => {
    const { triage, stored } = triageSetup();
    const third = stored[2]?.id ?? '';
    const edited = draft('What does Easy do?', 'sends it back to a short relearning step');
    expect(triage.edit(third, edited)).toEqual({ ok: true });
    expect(triage.getState().drafts[2]).toMatchObject({
      decision: 'keep',
      excerptFound: true,
      card: { question: 'What does Easy do?' },
    });

    const invalid = triage.edit(third, { ...edited, question: ' ', correctOptionIds: ['z'] });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.issues).toEqual([
        'question: must not be blank',
        'correctOptionIds.0: "z" is not the id of an option',
      ]);
    }
    expect(triage.getState().drafts[2]?.card.question).toBe('What does Easy do?');
    expect(triage.edit('draft_unknown', edited).ok).toBe(false);
  });

  it('saves the kept drafts as cards in one action and closes the capture', () => {
    const { triage, stored, context, collection, capture } = triageSetup();
    expect(triage.save()).toEqual([]);
    triage.keep(stored[1]?.id ?? '');
    triage.keep(stored[0]?.id ?? '');
    triage.discard(stored[2]?.id ?? '');
    const seen: string[] = [];
    triage.subscribe((state) => seen.push(state.status));

    const saved = triage.save();
    expect(saved.map((card) => card.question)).toEqual([
      'What does a review log record?',
      'What does Again do?',
    ]);
    expect(saved[0]).toMatchObject({
      collectionId: collection.id,
      source: { url: null, section: 'Notes', excerpt: 'A review log records the rating you gave' },
      deletedAt: null,
    });
    expect(listCards(context, collection.id).map((card) => card.id)).toEqual(
      saved.map((card) => card.id),
    );
    expect(seen).toEqual(['saved']);
    expect(triage.getState()).toMatchObject({ status: 'saved', drafts: [], canSave: false });
    expect(triage.getState().savedCards).toEqual(saved);
    expect(getCapture(context, capture.id)).toBeNull();
    expect(listDrafts(context, capture.id)).toEqual([]);
    expect(context.db.select().from(tables.sources).all()).toMatchObject([
      { url: null, title: 'Pasted text', readAt: '2026-12-18T09:00:00.000Z' },
    ]);

    // Nothing more can be done with a closed capture.
    triage.keep(stored[2]?.id ?? '');
    expect(triage.save()).toEqual([]);
    expect(listCards(context, collection.id)).toHaveLength(2);
    expect(createDraftTriage({ context, captureId: capture.id }).getState().status).toBe('missing');
  });

  it('saves nothing when saving fails part of the way', () => {
    const { triage, stored, context, collection, capture } = triageSetup();
    triage.keepAllUndecided();
    // The collection is deleted while the drafts are open.
    context.db.update(tables.collections).set({ deletedAt: '2026-12-18T11:00:00.000Z' }).run();
    expect(() => triage.save()).toThrow();
    expect(context.db.select().from(tables.cards).all()).toEqual([]);
    expect(context.db.select().from(tables.sources).all()).toEqual([]);
    expect(listDrafts(context, capture.id)).toHaveLength(stored.length);
    expect(collection.id).toBe(triage.getState().collectionId);
  });

  it('replaces all drafts with new ones from the same capture (F20)', () => {
    const { triage, stored } = triageSetup();
    triage.keep(stored[0]?.id ?? '');
    triage.replaceAll([draft('A new question?', 'A review log records')]);
    const state = triage.getState();
    expect(state.drafts.map((entry) => entry.card.question)).toEqual(['A new question?']);
    expect(state).toMatchObject({ keptCount: 0, undecidedCount: 1, canSave: false });
  });

  it('drops the capture and its drafts without saving a card', () => {
    const { triage, context, collection, capture } = triageSetup();
    triage.keepAllUndecided();
    triage.discardAll();
    expect(triage.getState()).toMatchObject({ status: 'discarded', drafts: [], canSave: false });
    expect(getCapture(context, capture.id)).toBeNull();
    expect(listCards(context, collection.id)).toEqual([]);
    expect(listCapturesWithDrafts(context)).toEqual([]);
  });
});

describe('workspace summary', () => {
  it('is empty for a new database', () => {
    const { context, clock } = createTestDatabase();
    expect(getWorkspaceSummary(context, { dayEnd: endOfLocalDay(clock.now(), 0) })).toEqual({
      collections: [],
      reviewCount: 0,
      draftCount: 0,
    });
  });

  it('counts cards, cards of the day and drafts, and leaves deleted records out', () => {
    const { context, collection } = triageSetup();
    const clock = context.clock;
    const dayEnd = () => endOfLocalDay(clock.now(), 0);
    const empty = createCollection(context, { name: 'Anatomy' });
    const gone = createCollection(context, { name: 'Old course' });
    createCards(context, gone.id, [content('Gone?')]);
    deleteCollection(context, gone.id);
    const cards = createCards(context, collection.id, ['One?', 'Two?', 'Three?'].map(content));
    const [first, second, third] = cards;
    if (!first || !second || !third) throw new Error('three cards expected');
    deleteCard(context, third.id);
    // Easy sends the card days ahead: it leaves today. Again keeps it in today's steps.
    rateCard(context, { cardId: first.id, rating: 'Easy', deviceId });

    expect(getWorkspaceSummary(context, { dayEnd: dayEnd() })).toEqual({
      collections: [
        { id: empty.id, name: 'Anatomy', cardCount: 0, dueCount: 0, newCount: 0 },
        { id: collection.id, name: 'Claude Associate', cardCount: 2, dueCount: 0, newCount: 1 },
      ],
      reviewCount: 1,
      draftCount: 3,
    });

    rateCard(context, { cardId: second.id, rating: 'Again', deviceId });
    const summary = getWorkspaceSummary(context, { dayEnd: dayEnd() });
    expect(summary.collections[1]).toMatchObject({ cardCount: 2, dueCount: 1, newCount: 0 });
    expect(summary.reviewCount).toBe(1);
  });
});
