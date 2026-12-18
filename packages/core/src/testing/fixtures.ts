// Sample records for tests. Not exported from the package, and outside the platform boundary check.
import type { ExportCard } from '../schema/card';
import type { ExportCollection } from '../schema/collection';
import type { ReviewLog, SchedulingEntry } from '../schema/review';

/** A valid ULID body that differs per number. */
export function ulid(number: number): string {
  return `01JF${String(number).padStart(22, '0')}`;
}

export const collectionId = `col_${ulid(1)}`;
export const deviceId = `dev_${ulid(1)}`;

export function makeCollection(overrides: Partial<ExportCollection> = {}): ExportCollection {
  return {
    id: collectionId,
    name: 'Claude Associate',
    generationProfile: {
      styleInstructions: 'Scenario-based questions in the style of the official practice exam.',
      referenceQuestions: ['A team repeats a long system prompt. Which change lowers the cost?'],
      questionLanguage: 'en',
      questionLength: 'medium',
      difficulty: 'exam',
      explanationLength: 'short',
      defaultOptionsPerCard: 4,
    },
    ...overrides,
  };
}

export function makeCard(number: number, overrides: Partial<ExportCard> = {}): ExportCard {
  return {
    id: `card_${ulid(number)}`,
    collectionId,
    question: 'Which open protocol lets Claude connect to external tools and data sources?',
    options: [
      { id: 'a', text: 'OpenAPI function schemas' },
      { id: 'b', text: 'Claude Agent SDK' },
      { id: 'c', text: 'Model Context Protocol (MCP)' },
      { id: 'd', text: 'Prompt caching' },
    ],
    correctOptionIds: ['c'],
    explanation: 'MCP is the open standard for tool and data connections.',
    source: {
      url: 'https://example.com/lesson',
      section: 'Overview',
      excerpt: 'MCP is an open standard for connecting assistants to tools and data.',
    },
    tags: ['mcp'],
    createdAt: '2026-12-17T21:40:00.000Z',
    updatedAt: '2026-12-17T21:40:00.000Z',
    ...overrides,
  };
}

export function makeSchedulingEntry(number: number): SchedulingEntry {
  return {
    cardId: `card_${ulid(number)}`,
    fsrs: {
      due: '2026-12-20T21:55:00.000Z',
      stability: 3.17,
      difficulty: 5.28,
      state: 'Review',
      reps: 1,
      lapses: 0,
    },
  };
}

export function makeReviewLog(number: number, cardNumber: number): ReviewLog {
  return {
    id: `rev_${ulid(number)}`,
    cardId: `card_${ulid(cardNumber)}`,
    rating: 'Good',
    reviewedAt: '2026-12-17T21:55:00.000Z',
    deviceId,
  };
}
