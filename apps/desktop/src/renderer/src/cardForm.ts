// The working copy of the card editor, and its way from and to the content of a card.
import type { CollectionCard, DraftCard } from '@jade/core';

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
  const { card } = entry;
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
