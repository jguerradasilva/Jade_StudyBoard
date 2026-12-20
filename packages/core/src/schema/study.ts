// The study records of MVP 4 (ADR 026): what the tools around the cards store. Two families:
// items the user edits (last writer wins in a merge) and logs of what happened (they only grow).
import { z } from 'zod';

import { nonBlankString, timestampSchema } from './common';
import { musicLinkOf } from './music';
import {
  cardIdSchema,
  collectionIdSchema,
  deviceIdSchema,
  studyItemIdSchema,
  studyLogIdSchema,
} from './ids';

/** Sanity limits: they bound a record, and so the sync file. */
export const STUDY_LIMITS = {
  maxNoteLength: 2000,
  maxTitleLength: 200,
  maxEventNotesLength: 2000,
  maxPageTextLength: 50_000,
  maxStrokesPerPage: 1500,
  maxPointsPerStroke: 2000,
  /** Width of the sheet every page is drawn on, in its own units (ADR 026). */
  sheetWidth: 1000,
  /** The sheet grows downwards as the user writes, up to this height. */
  maxSheetHeight: 20_000,
  maxExamQuestions: 200,
  maxExamMinutes: 600,
  maxPomodoroMinutes: 180,
} as const;

export const NOTE_COLORS = ['yellow', 'green', 'blue', 'pink', 'gray'] as const;
export const EVENT_KINDS = ['study', 'exam', 'other'] as const;
export const INK_TOOLS = ['pen', 'highlighter'] as const;
export const INK_COLORS = ['ink', 'red', 'blue', 'green', 'yellow', 'pink'] as const;

/** A calendar day in the user's own time zone, as the user wrote it: `2026-12-31`. */
export const localDateSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, { error: 'must be a date, YYYY-MM-DD' });

/** A time of day on the 24-hour clock: `09:30`. */
export const localTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'must be a time, HH:MM' });

const collectionRef = collectionIdSchema.nullable();

/** A sticky note on the board. */
export const noteDataSchema = z.object({
  text: z.string().max(STUDY_LIMITS.maxNoteLength),
  color: z.enum(NOTE_COLORS),
  /** Position on the board: lower first. Any finite number, so a note can go between two. */
  order: z.number(),
  collectionId: collectionRef,
});

/** A day on the calendar: a study session, an exam date or anything else. */
export const eventDataSchema = z.object({
  title: nonBlankString(STUDY_LIMITS.maxTitleLength),
  date: localDateSchema,
  /** Null for an all-day entry. */
  time: localTimeSchema.nullable(),
  durationMinutes: z.number().int().min(5).max(1440).nullable(),
  kind: z.enum(EVENT_KINDS),
  notes: z.string().max(STUDY_LIMITS.maxEventNotesLength),
  collectionId: collectionRef,
});

/**
 * One line drawn with the pen or the highlighter. `points` is x0, y0, x1, y1, … in units of the
 * sheet, whole numbers, so a page looks the same on every screen.
 */
export const strokeSchema = z.object({
  tool: z.enum(INK_TOOLS),
  color: z.enum(INK_COLORS),
  width: z.number().min(1).max(60),
  points: z
    .array(z.number().int().min(0).max(STUDY_LIMITS.maxSheetHeight))
    .min(2)
    .max(STUDY_LIMITS.maxPointsPerStroke * 2)
    .refine((points) => points.length % 2 === 0, { error: 'must hold x and y for every point' }),
});

/** A page of the notebook: typed text and ink over it. */
export const pageDataSchema = z.object({
  title: nonBlankString(STUDY_LIMITS.maxTitleLength),
  text: z.string().max(STUDY_LIMITS.maxPageTextLength),
  strokes: z.array(strokeSchema).max(STUDY_LIMITS.maxStrokesPerPage),
  order: z.number(),
  collectionId: collectionRef,
});

/**
 * A saved playlist of the study music (ADR 031): a name and an address of YouTube Music or of
 * Spotify, in the form the app builds from it.
 */
export const playlistDataSchema = z.object({
  title: nonBlankString(STUDY_LIMITS.maxTitleLength),
  url: z
    .string()
    .max(300)
    .refine((url) => musicLinkOf(url)?.url === url, {
      error: 'must be a YouTube Music or Spotify address',
    }),
});

const itemBase = {
  id: studyItemIdSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
};

export const studyItemSchema = z.discriminatedUnion('kind', [
  z.object({ ...itemBase, kind: z.literal('note'), data: noteDataSchema }),
  z.object({ ...itemBase, kind: z.literal('event'), data: eventDataSchema }),
  z.object({ ...itemBase, kind: z.literal('page'), data: pageDataSchema }),
  z.object({ ...itemBase, kind: z.literal('playlist'), data: playlistDataSchema }),
]);

/** A focus period of the Pomodoro timer that ran to its end. `at` of the log is when it ended. */
export const pomodoroDataSchema = z.object({
  minutes: z.number().int().min(1).max(STUDY_LIMITS.maxPomodoroMinutes),
  collectionId: collectionRef,
});

/** What the user did with one question of an exam simulation. */
export const examAnswerSchema = z.object({
  cardId: cardIdSchema,
  /** Option ids as they are on the card. Empty when the question was left blank. */
  chosen: z.array(z.string().max(40)).max(10),
  correct: z.boolean(),
  /** The exam domain of the card at the time (ADR 015), or null. */
  domain: z.string().max(200).nullable(),
});

/** A finished exam simulation (ADR 027). `at` of the log is when it ended. */
export const examDataSchema = z.object({
  startedAt: timestampSchema,
  collectionIds: z.array(collectionIdSchema).min(1).max(100),
  /** Null when the simulation had no time limit. */
  timeLimitMinutes: z.number().int().min(1).max(STUDY_LIMITS.maxExamMinutes).nullable(),
  /** The share of right answers that passes, from 1 to 100. Null when no mark was set. */
  passPercent: z.number().int().min(1).max(100).nullable(),
  /** `time`: the clock ran out. `user`: the user ended it. */
  endedBy: z.enum(['user', 'time']),
  answers: z.array(examAnswerSchema).min(1).max(STUDY_LIMITS.maxExamQuestions),
});

const logBase = { id: studyLogIdSchema, at: timestampSchema, deviceId: deviceIdSchema };

export const studyLogSchema = z.discriminatedUnion('kind', [
  z.object({ ...logBase, kind: z.literal('pomodoro'), data: pomodoroDataSchema }),
  z.object({ ...logBase, kind: z.literal('exam'), data: examDataSchema }),
]);

export const STUDY_ITEM_KINDS = ['note', 'event', 'page', 'playlist'] as const;
export const STUDY_LOG_KINDS = ['pomodoro', 'exam'] as const;

export type StudyItemKind = (typeof STUDY_ITEM_KINDS)[number];
export type StudyLogKind = (typeof STUDY_LOG_KINDS)[number];
export type StudyItem = z.infer<typeof studyItemSchema>;
export type StudyLog = z.infer<typeof studyLogSchema>;
export type StudyItemOf<K extends StudyItemKind> = Extract<StudyItem, { kind: K }>;
export type StudyLogOf<K extends StudyLogKind> = Extract<StudyLog, { kind: K }>;
export type NoteData = z.infer<typeof noteDataSchema>;
export type EventData = z.infer<typeof eventDataSchema>;
export type PageData = z.infer<typeof pageDataSchema>;
export type Stroke = z.infer<typeof strokeSchema>;
export type NoteColor = (typeof NOTE_COLORS)[number];
export type EventKind = (typeof EVENT_KINDS)[number];
export type InkTool = (typeof INK_TOOLS)[number];
export type InkColor = (typeof INK_COLORS)[number];
export type PomodoroData = z.infer<typeof pomodoroDataSchema>;
export type ExamData = z.infer<typeof examDataSchema>;
export type ExamAnswer = z.infer<typeof examAnswerSchema>;
