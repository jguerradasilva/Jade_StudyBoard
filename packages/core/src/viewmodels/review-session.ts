// The review session (F13, F14), without any screen: which card is shown, in which order its
// options appear, what is marked after an answer, and what a rating does. Both apps render this
// state and call these actions, so they behave the same.
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { getCard } from '../db/repositories/cards';
import type { RandomSource } from '../ports';
import { listDueCards, previewRatings, rateCard } from '../scheduling/reviews';
import type { Card, Source } from '../schema/card';
import type { Rating } from '../schema/review';
import { describeInterval } from './interval';
import { shuffled } from './shuffle';
import { createStore, type ReadableStore } from './store';

export type OptionMark =
  /** Not answered yet, or an option that was neither chosen nor correct. */
  | 'none'
  /** A correct option: shown in green after the answer. */
  | 'correct'
  /** The option the user chose, when it is wrong: shown in red. */
  | 'wrong';

export interface ReviewOption {
  id: string;
  text: string;
  mark: OptionMark;
}

export interface RatingChoice {
  rating: Rating;
  /** When the card would come back, as text for the button: "10m", "3d". */
  interval: string;
  due: string;
}

export interface ReviewCard {
  id: string;
  collectionId: string;
  question: string;
  /** In the order to show them: shuffled again every time a card is shown. */
  options: ReviewOption[];
  tags: string[];
}

export type ReviewPhase =
  /** A card is shown and waits for an answer. */
  | 'question'
  /** The answer is marked and the explanation is shown; waits for a rating. */
  | 'answered'
  /** The rating was recorded. The next card, or `done`, follows at once. */
  | 'rated'
  /** Nothing is due. */
  | 'done';

export interface ReviewState {
  phase: ReviewPhase;
  card: ReviewCard | null;
  /** The option the user chose. Null until they answer, and when they asked for the answer. */
  selectedOptionId: string | null;
  /** Whether the chosen option is correct. Null until they answer, and when nothing was chosen. */
  wasCorrect: boolean | null;
  /** Shown after the answer only. */
  explanation: string | null;
  source: Source | null;
  /** The four ratings with what each would do. Empty until the answer. */
  ratings: RatingChoice[];
  /** The last rating given in this session. */
  lastRating: { cardId: string; rating: Rating; due: string } | null;
  /** Cards still due today, the one shown included. */
  remaining: number;
  /** Ratings given in this session. */
  reviewed: number;
}

export interface ReviewSessionOptions {
  context: DbContext;
  /** Where the shuffle gets its randomness. Tests pass a fixed source. */
  random: RandomSource;
  /** The id of this device, recorded on every review log. */
  deviceId: string;
  /** Review one collection only. All collections when left out. */
  collectionId?: string;
  /** The end of the user's day (see `endOfLocalDay`). Asked again for every card. */
  dayEnd: () => Date;
}

export interface ReviewSession extends ReadableStore<ReviewState> {
  /** Answers the card shown. Ignored unless a question is waiting, or for an unknown option. */
  selectOption(optionId: string): void;
  /**
   * Shows the answer without a choice (F28, Space on the desktop): the correct option is marked
   * and the card waits for a rating. Ignored unless a question is waiting.
   */
  reveal(): void;
  /** Rates the card shown (F14). Ignored before the answer. */
  rate(rating: Rating): void;
  /** Looks at the queue again, for example after a sync or after a card was edited. */
  refresh(): void;
}

export function createReviewSession(options: ReviewSessionOptions): ReviewSession {
  const { context, random, deviceId } = options;
  let current: Card | null = null;
  let reviewed = 0;
  let lastRating: ReviewState['lastRating'] = null;

  const queue = () =>
    listDueCards(context, { collectionId: options.collectionId, dayEnd: options.dayEnd() });

  /** The state for a card that was just put on screen, or for an empty queue. */
  function show(skipCardId?: string, firstCardId?: string): ReviewState {
    const due = queue();
    // After a rating, another card goes first when there is one, even if the same card is due.
    // An edited card on screen goes first again.
    const ordered = [
      ...due.filter((entry) => entry.cardId === firstCardId),
      ...due.filter((entry) => entry.cardId !== skipCardId && entry.cardId !== firstCardId),
      ...due.filter((entry) => entry.cardId === skipCardId),
    ];
    current = null;
    for (const entry of ordered) {
      current = getCard(context, entry.cardId);
      if (current) break;
    }
    const base = {
      selectedOptionId: null,
      wasCorrect: null,
      explanation: null,
      source: null,
      ratings: [],
      lastRating,
      reviewed,
    };
    if (!current) return { ...base, phase: 'done', card: null, remaining: 0 };
    return {
      ...base,
      phase: 'question',
      card: {
        id: current.id,
        collectionId: current.collectionId,
        question: current.question,
        options: shuffled(current.options, random).map((option) => ({ ...option, mark: 'none' })),
        tags: current.tags,
      },
      remaining: due.length,
    };
  }

  const store = createStore<ReviewState>(show());

  /** Marks the card shown and moves on to the rating. `optionId` is null when nothing was chosen. */
  function answer(optionId: string | null): void {
    const state = store.getState();
    const card = current;
    if (state.phase !== 'question' || !state.card || !card) return;
    const correct = new Set(card.correctOptionIds);
    const now = context.clock.now();
    let ratings: RatingChoice[];
    try {
      ratings = previewRatings(context, card.id).map((preview) => ({
        rating: preview.rating,
        due: preview.due,
        interval: describeInterval(now, preview.due),
      }));
    } catch (error) {
      // The card was deleted while it was on screen: move on.
      if (!(error instanceof RecordNotFoundError)) throw error;
      store.set(show());
      return;
    }
    store.set({
      ...state,
      phase: 'answered',
      selectedOptionId: optionId,
      wasCorrect: optionId === null ? null : correct.has(optionId),
      explanation: card.explanation,
      source: card.source,
      ratings,
      card: {
        ...state.card,
        // The order stays as it was shown; only the marks change.
        options: state.card.options.map((option) => ({
          ...option,
          mark: correct.has(option.id) ? 'correct' : option.id === optionId ? 'wrong' : 'none',
        })),
      },
    });
  }

  return {
    getState: store.getState,
    subscribe: store.subscribe,

    selectOption(optionId) {
      const state = store.getState();
      if (state.card?.options.some((option) => option.id === optionId)) answer(optionId);
    },

    reveal() {
      answer(null);
    },

    rate(rating) {
      const state = store.getState();
      const card = current;
      if (state.phase !== 'answered' || !card) return;
      try {
        const { schedule } = rateCard(context, { cardId: card.id, rating, deviceId });
        reviewed += 1;
        lastRating = { cardId: card.id, rating, due: schedule.due };
        store.set({ ...state, phase: 'rated', lastRating, reviewed });
      } catch (error) {
        if (!(error instanceof RecordNotFoundError)) throw error;
      }
      store.set(show(card.id));
    },

    refresh() {
      const state = store.getState();
      // A card that is on screen stays there as long as it exists as it was shown. An edited
      // card is shown again, so the answer is graded against what it says now.
      const stored = current ? getCard(context, current.id) : null;
      if (current && state.phase !== 'done' && stored?.updatedAt === current.updatedAt) {
        store.set({ ...state, remaining: queue().length });
        return;
      }
      store.set(show(undefined, state.phase === 'done' ? undefined : stored?.id));
    },
  };
}
