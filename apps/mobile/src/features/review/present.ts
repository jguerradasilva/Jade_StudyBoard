// What the review screen says, worked out from core's state. No React Native here, so it is
// tested in Node.
import type { OptionMark, ReviewState } from '@jade/core';

/** "A", "B", … for the option at `index`. */
export function optionLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

/** The word next to a marked option: colour is never the only signal. */
export function markLabel(mark: OptionMark): string | null {
  if (mark === 'correct') return 'Correct';
  if (mark === 'wrong') return 'Your answer';
  return null;
}

/** What a screen reader hears about an option. */
export function optionAccessibilityLabel(index: number, text: string, mark: OptionMark): string {
  const label = markLabel(mark);
  return `${optionLetter(index)}. ${text}${label === null ? '' : `. ${label}`}`;
}

/** What happened, in words, for someone who does not see the colours. */
export function outcomeText(state: ReviewState): string {
  if (state.phase !== 'answered' || !state.card) return '';
  const correctOptions = state.card.options.filter((option) => option.mark === 'correct');
  const correct = correctOptions.map((option) => option.text).join('; ');
  const answerWord = correctOptions.length > 1 ? 'answers' : 'answer';
  if (state.wasCorrect === true) return 'Correct.';
  if (state.wasCorrect === false) return `Not correct. The correct ${answerWord}: ${correct}.`;
  return `The correct ${answerWord}: ${correct}.`;
}

/** "Choose 2." under a question with several answers (F22), with how many are selected. */
export function chooseText(answerCount: number, selected: number): string | null {
  if (answerCount <= 1) return null;
  return `Choose ${String(answerCount)}. ${String(selected)} selected.`;
}

/** Share of today's session done, from 0 to 1. */
export function progressOf(state: Pick<ReviewState, 'reviewed' | 'remaining'>): number {
  const total = state.reviewed + state.remaining;
  return total === 0 ? 1 : state.reviewed / total;
}

/** "12 / 38 due" in the header: cards rated in this session over the session's total. */
export function dueText(state: Pick<ReviewState, 'reviewed' | 'remaining'>): string {
  return `${String(state.reviewed)} / ${String(state.reviewed + state.remaining)} due`;
}

/** The source line under the explanation, or null when there is nothing to show. */
export function sourceText(source: { url: string | null; section: string } | null): string | null {
  if (!source) return null;
  const section = source.section.trim();
  if (source.url === null) return section === '' ? null : `Source · ${section}`;
  let host = source.url;
  try {
    host = new URL(source.url).hostname;
  } catch {
    // Shown as it is stored.
  }
  return section === '' ? `Source · ${host}` : `Source · ${section} · ${host}`;
}
