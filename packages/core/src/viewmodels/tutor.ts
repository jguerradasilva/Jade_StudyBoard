// The tutor in the review (MVP 2), without any screen: after a wrong answer, why the chosen option
// is wrong, and a contrast card the user may add to the collection. Both apps call these.
import { eq } from 'drizzle-orm';

import { askTutor } from '../claude/tutor';
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { createCards, getCard } from '../db/repositories/cards';
import { getCollection } from '../db/repositories/collections';
import { cards } from '../db/schema';
import type { Card, CardContent } from '../schema/card';
import type { DraftFailure, Drafter } from './drafting';
import { coreMessages } from '../i18n/index';

export type TutorAnswer =
  | {
      ok: true;
      explanation: string;
      /** A card that tests the difference, offered and not saved. Null when there is none. */
      contrast: CardContent | null;
    }
  | DraftFailure;

/**
 * Asks why the chosen options of a card are wrong. One request with the user's key, with the
 * generation profile of the card's collection.
 */
export async function explainWrongAnswer(
  context: DbContext,
  drafter: Drafter,
  input: { cardId: string; chosenOptionIds: readonly string[] },
): Promise<TutorAnswer> {
  const card = getCard(context, input.cardId);
  if (!card) throw new RecordNotFoundError('cards', input.cardId);
  const collection = getCollection(context, card.collectionId);
  if (!collection) throw new RecordNotFoundError('collections', card.collectionId);
  const chosen = input.chosenOptionIds.filter((id) =>
    card.options.some((option) => option.id === id),
  );
  if (chosen.length === 0) {
    return { ok: false, kind: 'no-cards', message: coreMessages().drafting.chooseAnswerFirst };
  }
  const run = await drafter.ask((api, { signal, model }) =>
    askTutor(api, {
      card,
      chosenOptionIds: chosen,
      // The generation profile of the collection goes in every request (F4).
      profile: collection.generationProfile,
      model,
      signal,
    }),
  );
  if (!run.ok) return run;
  return { ok: true, explanation: run.result.explanation, contrast: run.result.contrast };
}

/** Adds the contrast card the user approved to the collection of the card it came from. */
export function addContrastCard(
  context: DbContext,
  input: { cardId: string; contrast: CardContent },
): Card {
  const original = getCard(context, input.cardId);
  if (!original) throw new RecordNotFoundError('cards', input.cardId);
  // The same stored source as the card it contrasts with.
  const sourceId =
    context.db
      .select({ sourceId: cards.sourceId })
      .from(cards)
      .where(eq(cards.id, original.id))
      .get()?.sourceId ?? null;
  const [added] = createCards(context, original.collectionId, [input.contrast], {
    ...(sourceId === null ? {} : { sourceId }),
  });
  if (!added) throw new Error('The contrast card was not added.');
  return added;
}
