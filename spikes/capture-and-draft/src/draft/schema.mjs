// Two layers, as planned for the core:
// 1. a loose "wire" schema that structured output can enforce (no length or count limits, which
//    the API does not enforce), and
// 2. strict checks per card, so one bad card does not throw away the whole response.
import { z } from 'zod';
import { normalize } from '../score/coverage.mjs';

export const profileSchema = z.strictObject({
  styleInstructions: z.string().min(1),
  referenceQuestions: z.array(z.string()).default([]),
  questionLanguage: z.string().min(2),
  questionLength: z.enum(['short', 'medium', 'long']),
  difficulty: z.string().min(1),
  explanationLength: z.enum(['short', 'medium', 'long']),
  defaultOptionsPerCard: z.number().int().min(2).max(5),
});

export const wireCardSchema = z.object({
  question: z.string(),
  options: z.array(z.object({ id: z.string(), text: z.string() })),
  correctOptionIds: z.array(z.string()),
  explanation: z.string(),
  source: z.object({ section: z.string(), excerpt: z.string() }),
  tags: z.array(z.string()),
});

export const wireOutputSchema = z.object({ cards: z.array(wireCardSchema) });

// "option B", "answer (c)", "alternativa D", "letra A", "choice 2"
const LABELLED =
  /\b(?:options?|answers?|choices?|alternatives?|alternativas?|op[cç][aã]o|op[cç][oõ]es|letras?|letters?)\s+(\(?[a-e1-5]\)?)(?![\p{L}\p{N}])/giu;
const OTHER_REFERENCES = [
  // "the first option", "a segunda alternativa"
  /\b(first|second|third|fourth|fifth|last|primeira|segunda|terceira|quarta|quinta|[uú]ltima)\s+(option|answer|choice|alternative|alternativa|op[cç][aã]o)\b/iu,
  // "(a)" or "B)" used as a label
  /(^|\s)\(?[A-Ea-e]\)(?=\s|$|[.,;:])/u,
  /\b(all|none) of the above\b/i,
];

export function referencesOptionPosition(text) {
  for (const match of text.matchAll(LABELLED)) {
    // A bare lowercase letter is almost always a word: "the best answer a team can give".
    if (!/^[a-e]$/.test(match[1])) return true;
  }
  return OTHER_REFERENCES.some((pattern) => pattern.test(text));
}

/**
 * Strict checks for one card. Returns { issues, excerptFound }.
 * `issues` are schema failures; an excerpt that is not in the captured text is reported apart,
 * because the spike measures it as its own number.
 */
export function checkCard(card, { optionsPerCard, capturedText }) {
  const issues = [];
  const text = (value) => (typeof value === 'string' ? value.trim() : '');

  if (!text(card.question)) issues.push('question is empty');
  const options = Array.isArray(card.options) ? card.options : [];
  if (options.length !== optionsPerCard) {
    issues.push(`expected ${String(optionsPerCard)} options, got ${String(options.length)}`);
  }
  if (options.length < 2 || options.length > 5) issues.push('options must have 2 to 5 items');
  const ids = options.map((option) => option.id);
  if (new Set(ids).size !== ids.length) issues.push('option ids are not unique');
  if (ids.some((id) => !/^[a-e]$/.test(id))) issues.push('option ids must be a to e');
  if (options.some((option) => !text(option.text))) issues.push('an option is empty');
  const texts = options.map((option) => normalize(text(option.text)));
  if (new Set(texts).size !== texts.length) issues.push('two options have the same text');

  const correct = Array.isArray(card.correctOptionIds) ? card.correctOptionIds : [];
  if (correct.length !== 1) {
    issues.push(`expected exactly one correct option, got ${String(correct.length)}`);
  }
  if (correct.some((id) => !ids.includes(id))) issues.push('correct option id is not an option');

  if (!text(card.explanation)) issues.push('explanation is empty');
  if (referencesOptionPosition(card.explanation ?? '')) {
    issues.push('explanation refers to an option by letter or position');
  }
  if (referencesOptionPosition(card.question ?? '')) {
    issues.push('question refers to an option by letter or position');
  }
  if (options.some((option) => /\b(all|none) of the above\b/i.test(option.text ?? ''))) {
    issues.push('an option is "all/none of the above"');
  }

  const excerpt = text(card.source?.excerpt);
  if (!excerpt) issues.push('source excerpt is empty');
  if (excerpt.length > 300) issues.push(`source excerpt has ${String(excerpt.length)} characters`);
  const wanted = normalize(excerpt);
  const excerptFound = wanted.length > 0 && normalize(capturedText).includes(wanted);

  if (!Array.isArray(card.tags)) issues.push('tags is not a list');
  return { issues, excerptFound };
}
