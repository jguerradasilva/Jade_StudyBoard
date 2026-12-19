// Reference cases for the drafting prompt: a captured page, a profile, import settings, and what
// must hold for the cards that come back. Used offline by reference.test.ts and, with a real key,
// by record.live.test.ts.
import type { DraftSettings, GenerationProfile } from '../../../schema/profile';

export interface ReferenceCase {
  name: string;
  /** File in pages/. */
  page: string;
  profile: GenerationProfile;
  settings: DraftSettings;
  expected: {
    /** The page supports at least this many cards. */
    minCards: number;
    /** At least this share of the cards quote an excerpt found in the page. */
    minExcerptsFound: number;
    /** Text that must be on the answer side of at least one card: content that was hidden. */
    usesHiddenContent?: RegExp;
    /** Every card's first tag is one of the profile's exam domains. */
    tagsDomains?: boolean;
  };
}

export const REFERENCE_CASES: ReferenceCase[] = [
  {
    name: 'lesson',
    page: 'lesson.json',
    profile: {
      styleInstructions:
        'Scenario-based questions in the style of a certification exam. One clearly best answer.',
      referenceQuestions: [
        'A team sends the same long system prompt with every request. Which change lowers the cost the most?',
      ],
      questionLanguage: 'en',
      questionLength: 'medium',
      difficulty: 'exam',
      explanationLength: 'short',
      defaultOptionsPerCard: 4,
      examDomains: ['Prompt caching and cost', 'Tool use and agents'],
      questionStyle: 'scenario',
    },
    settings: { cardCount: 3, optionsPerCard: 4 },
    expected: {
      minCards: 3,
      minExcerptsFound: 1,
      usesHiddenContent: /five minutes/i,
      tagsDomains: true,
    },
  },
  {
    name: 'pasted-notes',
    page: 'pasted-notes.json',
    profile: {
      styleInstructions: '',
      referenceQuestions: [],
      questionLanguage: 'pt-BR',
      questionLength: 'short',
      difficulty: 'foundational',
      explanationLength: 'detailed',
      defaultOptionsPerCard: 3,
    },
    settings: { cardCount: 2, optionsPerCard: 3, focus: 'review logs and ratings' },
    expected: { minCards: 2, minExcerptsFound: 1 },
  },
];
