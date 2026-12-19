// The working copy of the card editor (F16), and its way from and to the content of a card. Both
// apps edit a card through it.
import type { DraftCard } from '../schema/card';
import type { CollectionCard } from './collection-cards';

/** The working copy of the editor. Tags are text while they are typed: "caching, pricing". */
export interface CardForm {
  question: string;
  options: { id: string; text: string }[];
  correctOptionIds: string[];
  explanation: string;
  section: string;
  excerpt: string;
  tags: string;
}

export function formOf(entry: CollectionCard): CardForm {
  return formOfCard(entry.card);
}

/** The working copy for the content of a card or of a draft. */
export function formOfCard(card: DraftCard): CardForm {
  return {
    question: card.question,
    options: card.options.map((option) => ({ id: option.id, text: option.text })),
    correctOptionIds: [...card.correctOptionIds],
    explanation: card.explanation,
    section: card.source.section,
    excerpt: card.source.excerpt,
    tags: card.tags.join(', '),
  };
}

/**
 * What the form says, as the content of a card. Tags that were not touched are sent as they are
 * stored: a tag may contain a comma, which the text field cannot tell from a separator.
 */
export function contentOf(form: CardForm, stored: readonly string[]): DraftCard {
  return {
    question: form.question.trim(),
    options: form.options.map((option) => ({ id: option.id, text: option.text.trim() })),
    correctOptionIds: form.correctOptionIds,
    explanation: form.explanation.trim(),
    source: { section: form.section.trim(), excerpt: form.excerpt.trim() },
    tags:
      form.tags === stored.join(', ')
        ? [...stored]
        : [
            ...new Set(
              form.tags
                .split(',')
                .map((tag) => tag.trim())
                .filter((tag) => tag !== ''),
            ),
          ],
  };
}

/** An id no option of the card has: the first free letter, as the drafts use them. */
export function freeOptionId(options: readonly { id: string }[]): string {
  const taken = new Set(options.map((option) => option.id));
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    if (!taken.has(letter)) return letter;
  }
  return `o${String(options.length + 1)}`;
}

/**
 * Marks an option as correct or not. A card with one correct answer moves the mark; a card with
 * several (`several`) adds or takes it away.
 */
export function markCorrect(
  form: CardForm,
  optionId: string,
  correct: boolean,
  several: boolean,
): CardForm {
  if (!several) return correct ? { ...form, correctOptionIds: [optionId] } : form;
  const others = form.correctOptionIds.filter((value) => value !== optionId);
  return { ...form, correctOptionIds: correct ? [...others, optionId] : others };
}

/**
 * Switches between one correct answer and several (F22). Back to one keeps the first that was
 * marked.
 */
export function withSeveralAnswers<Form extends { correctOptionIds: string[] }>(
  form: Form,
  several: boolean,
): Form {
  if (several || form.correctOptionIds.length <= 1) return form;
  return { ...form, correctOptionIds: form.correctOptionIds.slice(0, 1) };
}

/** The form with one more, empty option. */
export function addOption(form: CardForm): CardForm {
  return { ...form, options: [...form.options, { id: freeOptionId(form.options), text: '' }] };
}

/** The form without an option, and without its mark. */
export function removeOption(form: CardForm, optionId: string): CardForm {
  return {
    ...form,
    options: form.options.filter((value) => value.id !== optionId),
    correctOptionIds: form.correctOptionIds.filter((value) => value !== optionId),
  };
}
