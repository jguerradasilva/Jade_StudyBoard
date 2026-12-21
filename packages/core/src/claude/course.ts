// The two requests of a course run (MVP 6, ADR 034): the questions a course already has, as
// cards, and the style of those questions, as a generation profile.
import { z } from 'zod';

import type { CapturedPage } from '../capture/capture';
import type { CancelSignal } from '../ports';
import { draftCardSchema, type DraftCard } from '../schema/card';
import { LIMITS } from '../schema/common';
import {
  DIFFICULTIES,
  EXPLANATION_LENGTHS,
  generationProfileSchema,
  QUESTION_STYLES,
  type GenerationProfile,
} from '../schema/profile';
import type { ClaudeApi, MessageRequest, MessageResponse, MessageUsage } from './api';
import { cardRuleProblems, normalizeForSearch } from './check';
import { DEFAULT_DRAFT_MODEL } from './draft';
import { ClaudeError } from './errors';
import {
  buildCourseQuestionsContent,
  buildCourseQuestionsSystem,
  buildCourseStyleContent,
  buildCourseStyleSystem,
  COURSE_QUESTIONS_JSON_SCHEMA,
  COURSE_QUESTIONS_PROMPT_VERSION,
  COURSE_STYLE_JSON_SCHEMA,
  COURSE_STYLE_PROMPT_VERSION,
  coursePageText,
  type CourseQuestionCounts,
} from './prompts/course-v1';

/** Sizes of the requests of a course run. */
export const COURSE_REQUEST_LIMITS = {
  /** Text of the question pages sent in one request. A longer page is cut to this. */
  questionBatchChars: 60_000,
  /** Questions shown to the style request. */
  maxStyleQuestions: 40,
  maxStyleInstructionsLength: 1_500,
} as const;

/** A question a course page holds, as a draft card. */
export interface CourseQuestion {
  /** Index, from 0, of its page among the pages given. */
  page: number;
  card: DraftCard;
  /** False when the page does not show the answer: the answer is the model's own. */
  answerShown: boolean;
  /** False when the quoted excerpt is not in the text of its page. */
  excerptFound: boolean;
}

export interface CourseQuestionsInput {
  /** The question pages of one batch (see `batchQuestionPages`). */
  pages: readonly CapturedPage[];
  /** The generation profile of the collection. It goes in every request (F4). */
  profile: GenerationProfile;
  model?: string;
  signal?: CancelSignal;
}

export interface CourseQuestionsResult {
  promptVersion: string;
  model: string;
  questions: CourseQuestion[];
  /** Questions of the answer that failed a check and were left out. */
  rejectedCount: number;
  usage: MessageUsage;
}

/**
 * Groups question pages, by index, so each group fits one request. A page longer than a request
 * goes alone and is cut when it is sent.
 */
export function batchQuestionPages(
  pages: readonly CapturedPage[],
  maxChars: number = COURSE_REQUEST_LIMITS.questionBatchChars,
): number[][] {
  const batches: number[][] = [];
  let current: number[] = [];
  let size = 0;
  pages.forEach((page, index) => {
    const length = coursePageText(page, maxChars).length;
    if (current.length > 0 && size + length > maxChars) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(index);
    size += length;
  });
  if (current.length > 0) batches.push(current);
  return batches;
}

function pageTextsOf(pages: readonly CapturedPage[]): string[] {
  return pages.map((page) => coursePageText(page, COURSE_REQUEST_LIMITS.questionBatchChars));
}

export function buildCourseQuestionsRequest(input: CourseQuestionsInput): MessageRequest {
  const profile = generationProfileSchema.parse(input.profile);
  return {
    model: input.model ?? DEFAULT_DRAFT_MODEL,
    max_tokens: 48_000,
    system: buildCourseQuestionsSystem(profile),
    messages: [{ role: 'user', content: buildCourseQuestionsContent(pageTextsOf(input.pages)) }],
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: COURSE_QUESTIONS_JSON_SCHEMA },
    },
    fallbacks: 'default',
  };
}

/** The JSON of an answer, or a `ClaudeError` for an answer that cannot be used. */
function jsonOf(response: MessageResponse): unknown {
  if (response.stopReason === 'refusal') {
    throw new ClaudeError('refusal', { refusalCategory: response.refusalCategory ?? undefined });
  }
  if (response.stopReason === 'max_tokens') throw new ClaudeError('truncated');
  try {
    return JSON.parse(response.text);
  } catch {
    throw new ClaudeError('invalid-response');
  }
}

const questionsAnswerSchema = z.object({ questions: z.array(z.looseObject({})) });
const questionExtrasSchema = z.object({ page: z.number().int(), answerShown: z.boolean() });

/**
 * Reads the questions of the given pages. Each is checked as a draft card, except for the
 * number of options and of right answers, which are the question's own. Throws a `ClaudeError`
 * when there is no usable answer.
 */
export async function extractCourseQuestions(
  api: ClaudeApi,
  input: CourseQuestionsInput,
): Promise<CourseQuestionsResult> {
  if (input.pages.length === 0) throw new ClaudeError('nothing-to-draft');
  const response = await api.createMessage(buildCourseQuestionsRequest(input), {
    signal: input.signal,
  });
  const parsed = questionsAnswerSchema.safeParse(jsonOf(response));
  if (!parsed.success) throw new ClaudeError('invalid-response');

  const searchable = pageTextsOf(input.pages).map(normalizeForSearch);
  const questions: CourseQuestion[] = [];
  let rejectedCount = 0;
  for (const raw of parsed.data.questions) {
    const extras = questionExtrasSchema.safeParse(raw);
    const card = draftCardSchema.safeParse(raw);
    const pageText = extras.success ? searchable[extras.data.page - 1] : undefined;
    if (!extras.success || !card.success || pageText === undefined) {
      rejectedCount += 1;
      continue;
    }
    const problems = cardRuleProblems(card.data, {
      optionsPerCard: card.data.options.length,
      answers: card.data.correctOptionIds.length,
    });
    // A question where every option is right asks nothing.
    if (problems.length > 0 || card.data.correctOptionIds.length >= card.data.options.length) {
      rejectedCount += 1;
      continue;
    }
    const wanted = normalizeForSearch(card.data.source.excerpt);
    questions.push({
      page: extras.data.page - 1,
      answerShown: extras.data.answerShown,
      excerptFound: wanted.length > 0 && pageText.includes(wanted),
      card: {
        question: card.data.question.trim(),
        options: card.data.options.map((option) => ({ id: option.id, text: option.text.trim() })),
        correctOptionIds: card.data.correctOptionIds,
        explanation: card.data.explanation.trim(),
        source: {
          section: card.data.source.section.trim(),
          excerpt: card.data.source.excerpt.trim(),
        },
        tags: [...new Set(card.data.tags.map((tag) => tag.trim().toLowerCase()))].slice(
          0,
          LIMITS.maxTags,
        ),
      },
    });
  }
  return {
    promptVersion: COURSE_QUESTIONS_PROMPT_VERSION,
    model: response.model,
    questions,
    rejectedCount,
    usage: response.usage,
  };
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 1
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return Math.round(value);
}

/** What can be counted in the questions of a course, without a model. */
export function countCourseQuestions(
  questions: readonly Pick<CourseQuestion, 'card'>[],
): CourseQuestionCounts {
  const byOptionCount: Record<string, number> = {};
  for (const { card } of questions) {
    const key = String(card.options.length);
    byOptionCount[key] = (byOptionCount[key] ?? 0) + 1;
  }
  return {
    total: questions.length,
    byOptionCount,
    severalRightAnswers: questions.filter(({ card }) => card.correctOptionIds.length > 1).length,
    medianQuestionWords: median(questions.map(({ card }) => wordCount(card.question))),
  };
}

/** Up to `max` items, spread evenly over the list, in order. */
export function spreadSample<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max) return [...items];
  const picked: T[] = [];
  for (let index = 0; index < max; index += 1) {
    const item = items[Math.floor((index * items.length) / max)];
    if (item !== undefined) picked.push(item);
  }
  return picked;
}

/** A question as a reference question of the profile: its text, then its options. */
export function renderReferenceQuestion(card: DraftCard): string {
  const lines = [
    card.question,
    ...card.options.map(
      (option) =>
        `- ${option.text}${card.correctOptionIds.includes(option.id) ? ' (correct)' : ''}`,
    ),
  ];
  return lines.join('\n').slice(0, LIMITS.maxReferenceQuestionLength);
}

/** The parts of a profile a course run sets from what it counted. */
export function countedProfileFields(
  questions: readonly Pick<CourseQuestion, 'card'>[],
): Pick<
  GenerationProfile,
  'defaultOptionsPerCard' | 'questionLength' | 'referenceQuestions'
> | null {
  if (questions.length === 0) return null;
  const counts = countCourseQuestions(questions);
  // The most common number of options; between two as common, the larger.
  let options: number = LIMITS.minOptions;
  let best = 0;
  for (const [key, count] of Object.entries(counts.byOptionCount)) {
    const value = Number(key);
    if (count > best || (count === best && value > options)) {
      best = count;
      options = value;
    }
  }
  const words = counts.medianQuestionWords;
  return {
    defaultOptionsPerCard: Math.min(LIMITS.maxOptions, Math.max(LIMITS.minOptions, options)),
    questionLength: words <= 22 ? 'short' : words <= 55 ? 'medium' : 'long',
    referenceQuestions: spreadSample(questions, LIMITS.maxReferenceQuestions).map(({ card }) =>
      renderReferenceQuestion(card),
    ),
  };
}

export interface CourseStyleInput {
  courseTitle: string;
  /** The module names of the outline, in order. */
  moduleNames: readonly string[];
  questions: readonly CourseQuestion[];
  /** The generation profile the collection has now. It goes in every request (F4). */
  profile: GenerationProfile;
  model?: string;
  signal?: CancelSignal;
}

/** What the model says about the questions of a course. */
export type DescribedStyle = Pick<
  GenerationProfile,
  'styleInstructions' | 'difficulty' | 'explanationLength' | 'questionLanguage'
> & {
  questionStyle: NonNullable<GenerationProfile['questionStyle']>;
  examDomains: string[];
};

export interface CourseStyleResult {
  promptVersion: string;
  model: string;
  style: DescribedStyle;
  usage: MessageUsage;
}

export function buildCourseStyleRequest(input: CourseStyleInput): MessageRequest {
  const profile = generationProfileSchema.parse(input.profile);
  return {
    model: input.model ?? DEFAULT_DRAFT_MODEL,
    max_tokens: 8_000,
    system: buildCourseStyleSystem(profile),
    messages: [
      {
        role: 'user',
        content: buildCourseStyleContent({
          courseTitle: input.courseTitle,
          moduleNames: input.moduleNames.slice(0, 60),
          counts: countCourseQuestions(input.questions),
          sample: spreadSample(input.questions, COURSE_REQUEST_LIMITS.maxStyleQuestions),
        }),
      },
    ],
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: COURSE_STYLE_JSON_SCHEMA },
    },
    fallbacks: 'default',
  };
}

const styleAnswerSchema = z.object({
  styleInstructions: z.string(),
  questionStyle: z.enum(QUESTION_STYLES),
  difficulty: z.enum(DIFFICULTIES),
  explanationLength: z.enum(EXPLANATION_LENGTHS),
  questionLanguage: z.string(),
  examDomains: z.array(z.string()),
});

/**
 * Describes the questions of a course. Throws a `ClaudeError` when there is no usable answer.
 * The language tag and the domains are tidied here; the caller builds the profile.
 */
export async function describeCourseStyle(
  api: ClaudeApi,
  input: CourseStyleInput,
): Promise<CourseStyleResult> {
  if (input.questions.length === 0) throw new ClaudeError('nothing-to-draft');
  const response = await api.createMessage(buildCourseStyleRequest(input), {
    signal: input.signal,
  });
  const parsed = styleAnswerSchema.safeParse(jsonOf(response));
  if (!parsed.success) throw new ClaudeError('invalid-response');
  const answer = parsed.data;
  const instructions = answer.styleInstructions.trim();
  if (instructions === '') throw new ClaudeError('invalid-response');

  const language = generationProfileSchema.shape.questionLanguage.safeParse(
    answer.questionLanguage.trim(),
  );
  const domains: string[] = [];
  for (const name of answer.examDomains) {
    const domain = name.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxTagLength).trim();
    if (domain !== '' && !domains.includes(domain) && domains.length < LIMITS.maxExamDomains) {
      domains.push(domain);
    }
  }
  return {
    promptVersion: COURSE_STYLE_PROMPT_VERSION,
    model: response.model,
    style: {
      styleInstructions: instructions.slice(0, COURSE_REQUEST_LIMITS.maxStyleInstructionsLength),
      questionStyle: answer.questionStyle,
      difficulty: answer.difficulty,
      explanationLength: answer.explanationLength,
      // A tag the profile would refuse is left as it is in the profile.
      questionLanguage: language.success ? language.data : input.profile.questionLanguage,
      examDomains: domains,
    },
    usage: response.usage,
  };
}

/**
 * The profile of a collection after a course run: what was counted, what the model described
 * (null when that request failed), and the rest of the profile as it was. The exam domains the
 * user already listed are kept.
 */
export function profileFromCourse(input: {
  current: GenerationProfile;
  questions: readonly Pick<CourseQuestion, 'card'>[];
  style: DescribedStyle | null;
}): GenerationProfile {
  const counted = countedProfileFields(input.questions);
  if (counted === null) return input.current;
  const { style } = input;
  const currentDomains = input.current.examDomains ?? [];
  const domains = currentDomains.length > 0 ? currentDomains : (style?.examDomains ?? []);
  const next: GenerationProfile = {
    ...input.current,
    ...counted,
    ...(style
      ? {
          styleInstructions: style.styleInstructions,
          questionStyle: style.questionStyle,
          difficulty: style.difficulty,
          explanationLength: style.explanationLength,
          questionLanguage: style.questionLanguage,
        }
      : {}),
  };
  // A profile without domains has no such field, as one that never had any.
  if (domains.length > 0) next.examDomains = domains;
  else delete next.examDomains;
  return generationProfileSchema.parse(next);
}
