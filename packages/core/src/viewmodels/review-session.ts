// The review session (F13, F14), without any screen: which card is shown, in which order its
// options appear, what is marked after an answer, and what a rating does. Both apps render this
// state and call these actions, so they behave the same.
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { getCard } from '../db/repositories/cards';
import type { RandomSource } from '../ports';
import { listDueCards, previewRatings, rateCard } from '../scheduling/reviews';
import type { Card, Source } from '../schema/card';
import type { Media } from '../schema/media';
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
  /** What plays with the question (ADR 030), or null. */
  media: Media | null;
  /** In the order to show them: shuffled again every time a card is shown. */
  options: ReviewOption[];
  tags: string[];
  /**
   * How many options are correct (F22). With more than one, a choice selects or unselects an
   * option, and `check` answers once that many are selected.
   */
  answerCount: number;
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
  /**
   * The options the user chose, in the order chosen. While a question with several answers
   * waits, the ones selected so far. Empty when they asked for the answer.
   */
  selectedOptionIds: string[];
  /**
   * Whether the choice is right: every correct option chosen and nothing else. Null until they
   * answer, and when nothing was chosen.
   */
  wasCorrect: boolean | null;
  /** Shown after the answer only. */
  explanation: string | null;
  /** What plays with the explanation (ADR 030). Null until the answer, like the explanation. */
  explanationMedia: Media | null;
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
  /**
   * Answers the card shown, or with several answers, selects or unselects the option (never more
   * than the card's answer count). Ignored unless a question is waiting, or for an unknown option.
   */
  selectOption(optionId: string): void;
  /** Answers a card with several answers once as many options are selected. Ignored otherwise. */
  check(): void;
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
      selectedOptionIds: [],
      wasCorrect: null,
      explanation: null,
      explanationMedia: null,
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
        media: current.media.question,
        options: shuffled(current.options, random).map((option) => ({ ...option, mark: 'none' })),
        tags: current.tags,
        answerCount: current.correctOptionIds.length,
      },
      remaining: due.length,
    };
  }

  const store = createStore<ReviewState>(show());
  /** When the shown card was answered: its intervals are described from then (ADR 023). */
  let answeredAt = context.clock.now();

  /** Marks the card shown and moves on to the rating. `chosen` is empty when nothing was chosen. */
  function answer(chosen: readonly string[]): void {
    const state = store.getState();
    const card = current;
    if (state.phase !== 'question' || !state.card || !card) return;
    const correct = new Set(card.correctOptionIds);
    const now = context.clock.now();
    answeredAt = now;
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
      selectedOptionIds: [...chosen],
      wasCorrect:
        chosen.length === 0
          ? null
          : chosen.length === correct.size && chosen.every((id) => correct.has(id)),
      explanation: card.explanation,
      explanationMedia: card.media.explanation,
      source: card.source,
      ratings,
      card: {
        ...state.card,
        // The order stays as it was shown; only the marks change.
        options: state.card.options.map((option) => ({
          ...option,
          mark: correct.has(option.id) ? 'correct' : chosen.includes(option.id) ? 'wrong' : 'none',
        })),
      },
    });
  }

  return {
    getState: store.getState,
    subscribe: store.subscribe,

    selectOption(optionId) {
      const state = store.getState();
      const card = state.card;
      if (state.phase !== 'question' || !card) return;
      if (!card.options.some((option) => option.id === optionId)) return;
      if (card.answerCount <= 1) {
        answer([optionId]);
        return;
      }
      const selected = state.selectedOptionIds;
      if (selected.includes(optionId)) {
        store.set({ ...state, selectedOptionIds: selected.filter((id) => id !== optionId) });
      } else if (selected.length < card.answerCount) {
        store.set({ ...state, selectedOptionIds: [...selected, optionId] });
      }
    },

    check() {
      const state = store.getState();
      if (state.phase !== 'question' || !state.card || state.card.answerCount <= 1) return;
      if (state.selectedOptionIds.length !== state.card.answerCount) return;
      answer(state.selectedOptionIds);
    },

    reveal() {
      answer([]);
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
        // The intervals are words of the active language: describe them again, as it may have
        // changed while the card was on screen.
        store.set({
          ...state,
          remaining: queue().length,
          ratings: state.ratings.map((choice) => ({
            ...choice,
            interval: describeInterval(answeredAt, choice.due),
          })),
        });
        return;
      }
      store.set(show(undefined, state.phase === 'done' ? undefined : stored?.id));
    },
  };
}
