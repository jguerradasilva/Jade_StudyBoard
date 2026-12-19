// Near-duplicate cards (MVP 2), found without AI: two cards that ask almost the same question
// with almost the same answer. Words are compared as sets (Jaccard similarity), after dropping
// accents, case, punctuation and the most common short words of English and Portuguese.
import { normalizeForSearch } from '../claude/check';
import type { DraftCard } from '../schema/card';

/** From this share of shared words on, two cards are shown as similar. */
export const SIMILARITY_THRESHOLD = 0.6;

const STOP_WORDS = new Set(
  (
    'a an the of to in on at for by with and or is are was were be it its this that which what ' +
    'how why when who does do did can should would will from as into than then o os as um uma ' +
    'de da do das dos em no na nos nas para por com e ou que qual quais é são se ao'
  ).split(' '),
);

/** The words that carry the meaning of a card: its question and its correct answers. */
export function cardWords(
  card: Pick<DraftCard, 'question' | 'options' | 'correctOptionIds'>,
): Set<string> {
  const correct = card.options
    .filter((option) => card.correctOptionIds.includes(option.id))
    .map((option) => option.text);
  const words = normalizeForSearch([card.question, ...correct].join(' '))
    .split(' ')
    .filter((word) => word.length > 0 && !STOP_WORDS.has(word));
  return new Set(words);
}

/** Shared words over all words of the two sets: 0 for nothing in common, 1 for the same words. */
export function similarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

export interface SimilarCard {
  cardId: string;
  question: string;
  /** Between `SIMILARITY_THRESHOLD` and 1. */
  similarity: number;
}

export interface CardIndex {
  /** The most similar card of the index, when it is similar enough. */
  closest: (
    card: Pick<DraftCard, 'question' | 'options' | 'correctOptionIds'>,
    exceptId?: string,
  ) => SimilarCard | null;
}

export function indexCards(
  cards: readonly (Pick<DraftCard, 'question' | 'options' | 'correctOptionIds'> & { id: string })[],
): CardIndex {
  const entries = cards.map((card) => ({
    id: card.id,
    question: card.question,
    words: cardWords(card),
  }));
  return {
    closest: (card, exceptId) => {
      const words = cardWords(card);
      let best: SimilarCard | null = null;
      for (const entry of entries) {
        if (entry.id === exceptId) continue;
        const score = similarity(words, entry.words);
        if (score >= SIMILARITY_THRESHOLD && (best === null || score > best.similarity)) {
          best = { cardId: entry.id, question: entry.question, similarity: score };
        }
      }
      return best;
    },
  };
}
