// Checks on what the model returned. The answer is parsed loosely as a whole, then each card is
// checked strictly on its own, so one bad card does not throw away the others.
import { z } from 'zod';

import { draftCardSchema, type DraftCard } from '../schema/card';
import { LIMITS } from '../schema/common';

const looseCardSchema = z.looseObject({});
const answerSchema = z.object({ cards: z.array(looseCardSchema) });

/** The cards of an answer as unchecked objects, or null when the answer is not the asked JSON. */
export function parseAnswer(text: string): unknown[] | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = answerSchema.safeParse(json);
  return parsed.success ? parsed.data.cards : null;
}

/** Lower case, no accents, punctuation and white space reduced to single spaces. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * For telling two options apart. Symbols are kept, because "C++" and "C#", or "-1" and "1", are
 * different answers; case, spacing and a final full stop are not a difference.
 */
function normalizeForComparison(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/\.$/, '');
}

// "option B", "answer (c)", "alternativa D", "letra A", "choice 2"
const LABELLED =
  /\b(?:options?|answers?|choices?|alternatives?|alternativas?|op[cç][aã]o|op[cç][oõ]es|letras?|letters?)\s+(\(?[a-e1-5]\)?)(?![\p{L}\p{N}])/giu;
const OTHER_REFERENCES = [
  // "the first option", "a segunda alternativa"
  /\b(first|second|third|fourth|fifth|last|primeira|segunda|terceira|quarta|quinta|[uú]ltima)\s+(option|answer|choice|alternative|alternativa|op[cç][aã]o)\b/iu,
  // "(a)" or "B)" used as a label
  /(^|\s)\(?[A-Ea-e]\)(?=\s|$|[.,;:])/u,
];
const ALL_OR_NONE =
  /\b(all|none) of the above\b|\b(todas|nenhuma) das (anteriores|alternativas)\b/iu;

/**
 * True when a text points at an option by its letter or position. The review shuffles the
 * options (F13), so such a text would point at the wrong one.
 */
export function referencesOptionPosition(text: string): boolean {
  for (const match of text.matchAll(LABELLED)) {
    // A bare lowercase letter is almost always a word: "the best answer a team can give".
    if (!/^[a-e]$/.test(match[1] ?? '')) return true;
  }
  return OTHER_REFERENCES.some((pattern) => pattern.test(text)) || ALL_OR_NONE.test(text);
}

/**
 * The rules of the prompt that the schema cannot hold: the number of options and of correct
 * ones, options that differ, no "all of the above", and no option named by its letter or place.
 */
export function cardRuleProblems(
  card: Pick<DraftCard, 'question' | 'options' | 'correctOptionIds' | 'explanation'>,
  rules: { optionsPerCard: number; answers: number },
): string[] {
  const reasons: string[] = [];
  if (card.options.length !== rules.optionsPerCard) {
    reasons.push(
      `expected ${String(rules.optionsPerCard)} options, got ${String(card.options.length)}`,
    );
  }
  if (card.correctOptionIds.length !== rules.answers) {
    reasons.push(
      rules.answers === 1
        ? `expected exactly one correct option, got ${String(card.correctOptionIds.length)}`
        : `expected ${String(rules.answers)} correct options, got ${String(card.correctOptionIds.length)}`,
    );
  }
  const texts = card.options.map((option) => normalizeForComparison(option.text));
  if (new Set(texts).size !== texts.length) reasons.push('two options have the same text');
  if (card.options.some((option) => ALL_OR_NONE.test(option.text))) {
    reasons.push('an option is "all of the above" or "none of the above"');
  }
  if (referencesOptionPosition(card.question)) {
    reasons.push('the question refers to an option by letter or position');
  }
  if (referencesOptionPosition(card.explanation)) {
    reasons.push('the explanation refers to an option by letter or position');
  }
  return reasons;
}

export type CardCheck =
  | {
      ok: true;
      card: DraftCard;
      /** False when the excerpt is not in the captured text. The card is kept and flagged. */
      excerptFound: boolean;
    }
  | { ok: false; reasons: string[] };

/**
 * Checks one drafted card against the card schema and the rules of the prompt.
 * `capturedText` is the page text the model was given.
 */
export function checkDraftCard(
  raw: unknown,
  input: { optionsPerCard: number; capturedText: string },
): CardCheck {
  const parsed = draftCardSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reasons: parsed.error.issues.slice(0, 5).map((issue) => {
        const where = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
        return `${where}${issue.message}`;
      }),
    };
  }
  const card = parsed.data;
  const reasons = cardRuleProblems(card, { optionsPerCard: input.optionsPerCard, answers: 1 });
  if (reasons.length > 0) return { ok: false, reasons };

  const wanted = normalizeForSearch(card.source.excerpt);
  const excerptFound = wanted.length > 0 && normalizeForSearch(input.capturedText).includes(wanted);
  return {
    ok: true,
    card: {
      ...card,
      question: card.question.trim(),
      explanation: card.explanation.trim(),
      options: card.options.map((option) => ({ id: option.id, text: option.text.trim() })),
      tags: [...new Set(card.tags.map((tag) => tag.trim().toLowerCase()))].slice(0, LIMITS.maxTags),
      source: { section: card.source.section.trim(), excerpt: card.source.excerpt.trim() },
    },
    excerptFound,
  };
}
