import type { ReviewState } from '@jade/core';
import { describe, expect, it } from 'vitest';

import {
  chooseText,
  dueText,
  markLabel,
  optionAccessibilityLabel,
  optionLetter,
  outcomeText,
  progressOf,
  sourceText,
} from './present';

function answered(wasCorrect: boolean | null): ReviewState {
  return {
    phase: 'answered',
    card: {
      id: 'card_1',
      collectionId: 'col_1',
      question: 'Which protocol?',
      media: null,
      options: [
        { id: 'a', text: 'OpenAPI', mark: 'none' },
        { id: 'b', text: 'Agent SDK', mark: wasCorrect === false ? 'wrong' : 'none' },
        { id: 'c', text: 'MCP', mark: 'correct' },
      ],
      tags: [],
      answerCount: 1,
    },
    selectedOptionIds: wasCorrect === null ? [] : wasCorrect ? ['c'] : ['b'],
    wasCorrect,
    explanation: 'MCP is the open standard.',
    explanationMedia: null,
    source: null,
    ratings: [],
    lastRating: null,
    remaining: 3,
    reviewed: 1,
  };
}

describe('review presentation', () => {
  it('names options by letter and marks them with words, not colour only', () => {
    expect([0, 1, 4].map(optionLetter)).toEqual(['A', 'B', 'E']);
    expect(markLabel('correct')).toBe('Correct');
    expect(markLabel('wrong')).toBe('Your answer');
    expect(markLabel('none')).toBeNull();
    expect(optionAccessibilityLabel(1, 'Agent SDK', 'wrong')).toBe('B. Agent SDK. Your answer');
    expect(optionAccessibilityLabel(0, 'OpenAPI', 'none')).toBe('A. OpenAPI');
  });

  it('says the outcome in words', () => {
    expect(outcomeText(answered(true))).toBe('Correct.');
    expect(outcomeText(answered(false))).toBe('Not correct. The correct answer: MCP.');
    expect(outcomeText(answered(null))).toBe('The correct answer: MCP.');
    expect(outcomeText({ ...answered(true), phase: 'question' })).toBe('');
  });

  it('counts the session', () => {
    expect(dueText({ reviewed: 12, remaining: 26 })).toBe('12 / 38 due');
    expect(progressOf({ reviewed: 1, remaining: 3 })).toBe(0.25);
    expect(progressOf({ reviewed: 0, remaining: 0 })).toBe(1);
  });

  it('shows where the card came from', () => {
    expect(sourceText(null)).toBeNull();
    expect(sourceText({ url: null, section: ' ' })).toBeNull();
    expect(sourceText({ url: null, section: 'Pasted notes' })).toBe('Source · Pasted notes');
    expect(sourceText({ url: 'https://course.example/l4', section: 'Lesson 4' })).toBe(
      'Source · Lesson 4 · course.example',
    );
    expect(sourceText({ url: 'https://course.example/l4', section: '' })).toBe(
      'Source · course.example',
    );
  });

  it('asks for as many options as a question has answers (F22)', () => {
    expect(chooseText(1, 0)).toBeNull();
    expect(chooseText(2, 1)).toBe('Choose 2. 1 selected.');
    const state = answered(false);
    const card = state.card;
    if (!card) throw new Error('no card');
    const two = {
      ...state,
      card: {
        ...card,
        answerCount: 2,
        options: card.options.map((option) =>
          option.id === 'a' ? { ...option, mark: 'correct' as const } : option,
        ),
      },
    };
    expect(outcomeText(two)).toBe('Not correct. The correct answers: OpenAPI; MCP.');
  });
});
