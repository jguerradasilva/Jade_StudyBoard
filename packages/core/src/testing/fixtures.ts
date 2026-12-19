// Sample records for tests. Not exported from the package, and outside the platform boundary check.
import type { ExportCard } from '../schema/card';
import type { ZipSource } from '../media/zip';
import type { ExportCollection } from '../schema/collection';
import type { MediaFormat } from '../schema/media';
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

const MEDIA_HEADS: Record<MediaFormat, number[]> = {
  // Box size, "ftyp", brand.
  mp4: [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d],
  m4a: [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20],
  webm: [0x1a, 0x45, 0xdf, 0xa3, 1, 0, 0, 0, 0, 0, 0, 0x1f],
  mp3: [0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0],
  ogg: [0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0],
  wav: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45],
};

/**
 * Bytes that start as a file of the format does. Nothing plays them: they are for the checks
 * that read the first bytes. `seed` makes two files of one format differ.
 */
export function makeMediaBytes(format: MediaFormat, seed = 1, length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(MEDIA_HEADS[format]);
  for (let index = 12; index < length; index += 1) bytes[index] = (seed * 31 + index * 7) & 0xff;
  return bytes;
}

/** A file held in memory, read by ranges as the apps read a picked file. */
export function sourceOf(bytes: Uint8Array): ZipSource {
  return {
    size: bytes.length,
    read: (offset, length) => Promise.resolve(bytes.subarray(offset, offset + length)),
  };
}

/** Collects what a writer sends to its sink. */
export function createSink(): {
  sink: (chunk: Uint8Array) => Promise<void>;
  bytes: () => Uint8Array;
} {
  const chunks: Uint8Array[] = [];
  return {
    sink: (chunk) => {
      chunks.push(chunk.slice());
      return Promise.resolve();
    },
    bytes: () => {
      const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.length;
      }
      return out;
    },
  };
}
