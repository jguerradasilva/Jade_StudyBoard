import { describe, expect, it } from 'vitest';

import { percentOf, readExamForm, type ExamForm } from './present';

const COLLECTIONS = [
  { id: 'col_a', cards: 12 },
  { id: 'col_b', cards: 300 },
];

const form = (overrides: Partial<ExamForm> = {}): ExamForm => ({
  collectionIds: ['col_a'],
  questions: '20',
  minutes: null,
  limited: true,
  passMark: '70',
  ...overrides,
});

describe('the exam set-up form', () => {
  it('lowers the count to the cards there are and suggests the time for it', () => {
    const view = readExamForm(form(), COLLECTIONS);
    expect(view.most).toBe(12);
    expect(view.minutesText).toBe('20');
    expect(view.settings).toEqual({
      collectionIds: ['col_a'],
      questionCount: 12,
      timeLimitMinutes: 20,
      passPercent: 70,
    });
    expect(view.summary).toBe('12 questions · 20 min');
  });

  it('caps the questions at the limit of a simulation', () => {
    const view = readExamForm(
      form({ collectionIds: ['col_a', 'col_b'], questions: '999' }),
      COLLECTIONS,
    );
    expect(view.most).toBe(200);
    expect(view.settings?.questionCount).toBe(200);
  });

  it('takes no limit and no pass mark', () => {
    const view = readExamForm(form({ limited: false, passMark: ' ', minutes: 'x' }), COLLECTIONS);
    expect(view.settings).toMatchObject({ timeLimitMinutes: null, passPercent: null });
    expect(view.summary).toBe('12 questions · no time limit');
  });

  it('does not start with no cards or with numbers that are not numbers', () => {
    expect(readExamForm(form({ collectionIds: [] }), COLLECTIONS).settings).toBeNull();
    expect(readExamForm(form({ questions: '0' }), COLLECTIONS).settings).toBeNull();
    expect(readExamForm(form({ questions: '2.5' }), COLLECTIONS).settings).toBeNull();
    expect(readExamForm(form({ minutes: '0' }), COLLECTIONS).settings).toBeNull();
    expect(readExamForm(form({ minutes: '601' }), COLLECTIONS).settings).toBeNull();
    expect(readExamForm(form({ passMark: '101' }), COLLECTIONS).settings).toBeNull();
    expect(readExamForm(form({ collectionIds: [] }), COLLECTIONS).summary).toBe(
      'Choose at least one collection with cards.',
    );
  });

  it('rounds a share to a whole percent', () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(0, 0)).toBe(0);
  });
});
