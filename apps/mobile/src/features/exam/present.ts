// What the exam screens say, worked out from core's state. No React Native here, so it is tested
// in Node.
import {
  STUDY_LIMITS,
  suggestedExamMinutes,
  type ExamQuestionResult,
  type ExamSettings,
} from '@jade/core';

import { t } from '../../i18n';

export interface ExamForm {
  collectionIds: readonly string[];
  /** As typed. */
  questions: string;
  /** As typed; null follows the suggestion for the number of questions. */
  minutes: string | null;
  limited: boolean;
  /** As typed; empty for no pass mark. */
  passMark: string;
}

export interface ExamFormView {
  /** The most questions the chosen collections give. */
  most: number;
  /** The minutes shown in the field. */
  minutesText: string;
  /** What a start would ask for, or null while the form cannot start. */
  settings: ExamSettings | null;
  /** The line next to the start button. */
  summary: string;
}

function whole(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  return Number.parseInt(trimmed, 10);
}

/** Reads the set-up form: a count above the cards is lowered, anything else wrong blocks it. */
export function readExamForm(
  form: ExamForm,
  collections: readonly { id: string; cards: number }[],
): ExamFormView {
  const text = t().exam;
  const chosen = collections.filter((collection) => form.collectionIds.includes(collection.id));
  const available = chosen.reduce((total, collection) => total + collection.cards, 0);
  const most = Math.min(available, STUDY_LIMITS.maxExamQuestions);
  const wanted = whole(form.questions);
  const count = wanted === null || wanted < 1 ? null : Math.min(wanted, Math.max(most, 1));
  const minutesText = form.minutes ?? String(suggestedExamMinutes(count ?? 1));
  const minutes = whole(minutesText);
  const pass = form.passMark.trim() === '' ? null : whole(form.passMark);

  const timeOk =
    !form.limited || (minutes !== null && minutes >= 1 && minutes <= STUDY_LIMITS.maxExamMinutes);
  const passOk = form.passMark.trim() === '' || (pass !== null && pass >= 1 && pass <= 100);
  if (available === 0) return { most, minutesText, settings: null, summary: text.chooseCollection };
  if (count === null || !timeOk || !passOk) {
    return { most, minutesText, settings: null, summary: text.checkNumbers };
  }
  const timeLimitMinutes = form.limited ? minutes : null;
  return {
    most,
    minutesText,
    settings: {
      collectionIds: chosen.map((collection) => collection.id),
      questionCount: count,
      timeLimitMinutes,
      passPercent: pass,
    },
    summary: text.summary(count, timeLimitMinutes),
  };
}

export function statusOf(question: ExamQuestionResult): 'correct' | 'wrong' | 'blank' {
  if (question.correct) return 'correct';
  return question.answered ? 'wrong' : 'blank';
}

export function percentOf(part: number, whole_: number): number {
  return whole_ === 0 ? 0 : Math.round((part / whole_) * 100);
}
