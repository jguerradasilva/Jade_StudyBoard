// The texts the core gives the screens, in English (ADR 023). `CoreMessages` is this shape: every
// other language must give every entry.
import type { ClaudeErrorKind } from '../claude/errors';
import type {
  DIFFICULTIES,
  EXPLANATION_LENGTHS,
  QUESTION_LENGTHS,
  QUESTION_STYLES,
} from '../schema/profile';
import type { EVENT_KINDS, INK_COLORS, INK_TOOLS, NOTE_COLORS } from '../schema/study';
import type { INK_SIZES } from '../viewmodels/ink';
import type { POMODORO_PHASES } from '../viewmodels/pomodoro';

type Labels<Values extends readonly string[]> = Record<Values[number], string>;

export const coreEn = {
  claudeErrors: {
    'invalid-key': 'The API key was not accepted. Check the key in Settings.',
    permission: 'This API key is not allowed to do that. Check the key and the model in Settings.',
    billing: 'The Anthropic account has no credit left. Add credit in the Anthropic Console.',
    'rate-limit': 'The API rate limit was reached. Wait a moment and try again.',
    unavailable: 'The Claude API is not available right now. Try again in a moment.',
    network: 'Could not reach the Claude API. Check the internet connection.',
    timeout: 'The request took too long and was stopped. Try again, or ask for fewer cards.',
    cancelled: 'The request was cancelled.',
    'bad-request': 'The Claude API did not accept the request.',
    refusal: 'The model declined to draft cards from this content.',
    truncated: 'The answer was cut off before it was complete. Ask for fewer cards.',
    'invalid-response': 'The answer could not be read as cards. Try again.',
    'nothing-to-draft':
      'The capture has almost no text and no images, so there is nothing to draft from.',
  } satisfies Record<ClaudeErrorKind, string> as Record<ClaudeErrorKind, string>,
  /** The same failures for the other providers (ADR 028). `api` is who gives the key. */
  apiErrors: {
    'invalid-key': (api: string) =>
      `The ${api} API key was not accepted. Check the key in Settings.`,
    permission: (api: string) =>
      `This ${api} API key is not allowed to do that. Check the key and the model in Settings.`,
    billing: (api: string) =>
      `The ${api} account has no credit or quota left. Check its billing page.`,
    'rate-limit': (api: string) =>
      `The rate limit of the ${api} API was reached. Wait a moment and try again.`,
    unavailable: (api: string) =>
      `The ${api} API is not available right now. Try again in a moment.`,
    network: (api: string) => `Could not reach the ${api} API. Check the internet connection.`,
    timeout: () => 'The request took too long and was stopped. Try again, or ask for fewer cards.',
    cancelled: () => 'The request was cancelled.',
    'bad-request': (api: string) => `The ${api} API did not accept the request.`,
    refusal: () => 'The model declined to draft cards from this content.',
    truncated: () => 'The answer was cut off before it was complete. Ask for fewer cards.',
    'invalid-response': () => 'The answer could not be read as cards. Try again.',
    'nothing-to-draft': () =>
      'The capture has almost no text and no images, so there is nothing to draft from.',
  } satisfies Record<ClaudeErrorKind, (api: string) => string> as Record<
    ClaudeErrorKind,
    (api: string) => string
  >,
  drafting: {
    busy: 'A draft request is already running.',
    noKeyFor: (api: string, assistant: string) =>
      `Add your ${api} API key in Settings, or choose the ${assistant} chat there.`,
    noModelFor: (api: string) => `Choose a model for ${api} in Settings.`,
    noUsableCards: 'The answer had no usable cards. Try again.',
    noDraftsToCheck: 'There are no drafts to check.',
    draftClosed: 'This draft is no longer open.',
    chatUnreadable: (assistant: string) =>
      `This is not the answer that was asked for. Copy the whole reply of ${assistant}, with its JSON code block, and paste it again.`,
    noPromptWaiting: 'No prompt is waiting for an answer.',
    chooseAnswerFirst: 'Choose an answer first.',
  },
  interval: (parts: { unit: 'lt-minute' | 'm' | 'h' | 'd' | 'mo' | 'y'; value: string }): string =>
    parts.unit === 'lt-minute' ? '<1m' : `${parts.value}${parts.unit}`,
  nextReview: {
    today: 'Today',
    tomorrow: 'Tomorrow',
    inDays: (days: number) => `In ${String(days)} days`,
    inMonths: (months: number) => `In ${String(months)} months`,
    inYears: (years: string, one: boolean) => (one ? 'In 1 year' : `In ${years} years`),
  },
  pastedText: 'Pasted text',
  sharedText: 'Shared text',
  cardGone: 'This card does not exist any more.',
  collectionGone: 'This collection does not exist any more.',
  reminder: {
    title: 'Time to review',
    body: (n: number) => `${String(n)} ${n === 1 ? 'card is' : 'cards are'} waiting for you today.`,
  },
  sync: {
    unknownTime: 'at an unknown time',
    justNow: 'just now',
    minutesAgo: (n: number) => `${String(n)} min ago`,
    hoursAgo: (n: number) => `${String(n)} h ago`,
    onDay: (day: string) => `on ${day}`,
    notSetUp: 'Sync is not set up',
    running: 'Syncing…',
    notYet: 'Not synced yet',
    failed: 'Sync failed: see Settings',
    synced: (when: string) => `Synced ${when}`,
    problems: {
      'not-json': 'The sync file of this device is damaged, so nothing was synced or written.',
      'newer-version':
        'The sync file was written by a newer version of Jade StudyBoard. Update the app on this device to sync.',
      invalid: 'The sync file of this device is not valid, so nothing was synced or written.',
      'contains-api-key':
        'Something in your collections looks like an API key, so the sync file was not written.',
    },
    received: (what: string) => `Received ${what}.`,
    sent: (what: string) => `Sent ${what}.`,
    inSync: 'Everything was already in sync.',
    skipped: (n: number, names: string) =>
      `${String(n)} ${n === 1 ? 'file was' : 'files were'} skipped: ${names}.`,
    mediaReceived: (n: number) => `Received ${String(n)} media ${n === 1 ? 'file' : 'files'}.`,
    mediaSent: (n: number) => `Sent ${String(n)} media ${n === 1 ? 'file' : 'files'}.`,
    mediaWaiting: (n: number) =>
      n === 1
        ? '1 media file of the cards is not in the folder yet.'
        : `${String(n)} media files of the cards are not in the folder yet.`,
    mediaFailed: 'The media files could not be copied this time.',
    kinds: {
      collections: ['collection', 'collections'],
      sources: ['source', 'sources'],
      cards: ['card', 'cards'],
      reviewLogs: ['review', 'reviews'],
      devices: ['device', 'devices'],
      studyItems: ['study note', 'study notes'],
      studyLogs: ['study session', 'study sessions'],
    } as Record<
      'collections' | 'sources' | 'cards' | 'reviewLogs' | 'devices' | 'studyItems' | 'studyLogs',
      [string, string]
    >,
  },
  profile: {
    // Records, so that the compiler asks for a label when the schema gains a value.
    // Records, so that the compiler asks for a label when the schema gains a value.
    questionLength: { short: 'Short', medium: 'Medium', long: 'Long' } as Labels<
      typeof QUESTION_LENGTHS
    >,
    questionStyle: { direct: 'Direct', scenario: 'Scenario', mixed: 'Mixed' } as Labels<
      typeof QUESTION_STYLES
    >,
    difficulty: { foundational: 'Foundational', exam: 'Exam', hard: 'Hard' } as Labels<
      typeof DIFFICULTIES
    >,
    explanationLength: { short: 'Short', detailed: 'Detailed' } as Labels<
      typeof EXPLANATION_LENGTHS
    >,
    languages: {
      en: 'English',
      'pt-BR': 'Portuguese (Brazil)',
      'pt-PT': 'Portuguese (Portugal)',
      es: 'Spanish',
      fr: 'French',
      de: 'German',
      it: 'Italian',
      ja: 'Japanese',
    } as Record<string, string>,
  },
  draftVia: {
    api: (company: string) => `${company} API key`,
    chat: (assistant: string) => `${assistant} chat (copy and paste)`,
  },
  importIssue: {
    file: 'File',
    card: (n: number, where: string, message: string) => `Card ${String(n)} (${where}): ${message}`,
    tooLarge: (mb: number) => `File: is larger than ${String(mb)} MB.`,
    notJson: 'is not valid JSON',
    otherFormat: (version: number, read: number) =>
      `this file uses export format ${String(version)}, and this version of the app reads format ${String(read)}`,
  },
  music: {
    notAccepted:
      'Use an address of YouTube Music, of a YouTube video or playlist, or of Spotify (a playlist, an album, a track, an artist or a podcast).',
    limit: (n: number) => `There are ${String(n)} saved playlists already. Remove one first.`,
    gone: 'This playlist is not saved any more.',
    services: { youtubeMusic: 'YouTube Music', spotify: 'Spotify' },
    kinds: {
      playlist: 'playlist',
      album: 'album',
      track: 'track',
      artist: 'artist',
      podcast: 'podcast',
      episode: 'episode',
      page: 'page',
    },
    untitled: (service: string, kind: string) => `${service} ${kind}`,
  },
  media: {
    linkNotAccepted:
      'Use a YouTube address, or an https address that ends in .mp4, .webm, .mp3, .m4a, .ogg or .wav.',
    fileTooLarge: (mb: number) =>
      `The file is larger than ${String(mb)} MB. For a longer video, use a link.`,
    fileEmpty: 'The file is empty.',
    fileNotMedia:
      'This is not a video or audio file the app can use. Use mp4, webm, mp3, m4a, ogg or wav.',
    fileMismatch: (format: string) =>
      `The file does not hold what its name says (.${format}). Check the file, or save it again in that format.`,
    fileGone: 'The file is not in the app any more. Pick it again.',
    packageNotZip: 'File: is not a package of the app (a zip file with collection.json in it).',
    packageNoCollection: 'File: the package has no collection.json.',
    packageTooLarge: 'The package would be larger than 4 GB. Export fewer cards, or use links.',
  },
  robots: {
    allowed: (rule: string) =>
      `The site's robots.txt allows automated reading of this page (${rule}).`,
    disallowed: (rule: string) =>
      `The site's robots.txt asks automated readers not to read this page (${rule}).`,
    noRule: "The site's robots.txt has no rule for this page.",
    unreachable: "The site's robots.txt could not be read.",
  },
  validation: {
    blank: 'must not be blank',
    httpAddress: 'must be an http or https address',
    languageTag: 'must be a language tag such as "en" or "pt-BR"',
  },
  course: {
    busy: 'A course run is already going.',
    noPages: 'Tick at least one page of the course.',
    tooManyPages: (max: number) =>
      `A run reads at most ${String(max)} pages. Untick some and run the rest afterwards.`,
    otherSite: 'A run only reads pages of the site of the course.',
    needsConsent: 'Confirm first that you may use the content of this site for personal study.',
    stopped: 'The run was stopped.',
    leftSite: (title: string) =>
      `"${title}" ended on another site, which usually means the course asked to sign in. Sign in in the browser and start the run again.`,
    didNotLoad: 'The page did not load.',
    littleText: 'Almost no text on this page: nothing to draft from.',
    noQuestions: 'No multiple-choice question was found on this page.',
    answerNotShown: 'The page does not show the answer: check it before keeping.',
    styleNotDescribed:
      'The style could not be described; the profile got only what was counted in the questions.',
  },
  capture: {
    pageText: 'Page text',
    text: 'Text',
    words: (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'word' : 'words'}`,
    hiddenBlocks: (n: number) =>
      `${String(n)} ${n === 1 ? 'block' : 'blocks'} · flip cards, tabs, closed panels`,
    drawing: 'drawing',
    imageKind: 'image',
    hiddenFlag: 'hidden',
    wholePage: (n: number) => `whole page · ${String(n)} ${n === 1 ? 'part' : 'parts'}`,
    visibleArea: 'visible area',
    navigation: (n: number) => `${String(n)} ${n === 1 ? 'block' : 'blocks'} · navigation`,
    paste: {
      tooLong: 'the text is too long',
      tooManyParagraphs: 'the text has too many paragraphs',
      noText: 'there is no text to read',
      unreadable: 'the text could not be read',
    },
    pageCut: 'The page is very long: the end of it was not read.',
    frameCut: 'An embedded frame is very long: the end of it was not read.',
    hidden: 'Hidden content',
    embedded: 'Embedded content',
    image: (id: number) => `Image ${String(id)}`,
    screenshot: 'Screenshot',
    menus: 'Menus and footer',
  },
  study: {
    pomodoro: {
      phases: { focus: 'Focus', shortBreak: 'Short break', longBreak: 'Long break' } as Labels<
        typeof POMODORO_PHASES
      >,
      finished: {
        focus: { title: 'Focus period finished', body: 'Time for a break.' },
        shortBreak: { title: 'The break is over', body: 'Ready for the next focus period?' },
        longBreak: { title: 'The long break is over', body: 'Ready for a new round?' },
      } as Record<(typeof POMODORO_PHASES)[number], { title: string; body: string }>,
    },
    noteColors: {
      yellow: 'Yellow',
      green: 'Green',
      blue: 'Blue',
      pink: 'Pink',
      gray: 'Gray',
    } as Labels<typeof NOTE_COLORS>,
    eventKinds: { study: 'Study session', exam: 'Exam', other: 'Other' } as Labels<
      typeof EVENT_KINDS
    >,
    eventForm: {
      titleRequired: 'Give the entry a title.',
      titleTooLong: 'The title is too long.',
      dateInvalid: 'Choose a date.',
      timeInvalid: 'Use a time such as 09:30.',
      durationInvalid: 'Use a length from 5 minutes to 24 hours.',
      durationNeedsTime: 'Set a start time to give the entry a length.',
      notesTooLong: 'The notes are too long.',
    },
    noteGone: 'This note does not exist any more.',
    eventGone: 'This calendar entry does not exist any more.',
    untitledPage: 'Untitled page',
    pageGone: 'This page does not exist any more.',
    inkTools: { pen: 'Pen', highlighter: 'Highlighter' } as Labels<typeof INK_TOOLS>,
    inkColors: {
      ink: 'Black',
      red: 'Red',
      blue: 'Blue',
      green: 'Green',
      yellow: 'Yellow',
      pink: 'Pink',
    } as Labels<typeof INK_COLORS>,
    inkSizes: { fine: 'Fine', medium: 'Medium', thick: 'Thick' } as Labels<typeof INK_SIZES>,
  },
};

export type CoreMessages = typeof coreEn;
