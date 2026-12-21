// The contract between the renderer and the main process. The renderer can make exactly these
// calls and nothing else: it has no access to the database, to the file system, to the API key or
// to the Claude API. Each call is checked again in the main process (see src/main/ipc.ts).
import type {
  BoardToday,
  CalendarEvent,
  CalendarMonth,
  CaptureSummary,
  Card,
  CardEditResult,
  ClaudeErrorKind,
  CollectionCardsView,
  DraftCard,
  ExamSettings,
  ExamSetupCollection,
  ExamState,
  ExamSummary,
  EventForm,
  EventFormErrors,
  FsrsState,
  GenerationProfile,
  MediaSide,
  NoteColor,
  NotebookPage,
  PageSummary,
  PlaylistResult,
  PomodoroSettings,
  PomodoroState,
  Provider,
  Rating,
  ReviewState,
  SavedPlaylist,
  StickyNote,
  Stroke,
  StudyStats,
  CollectionReadiness,
  SyncStatus,
  TutorAnswer,
  WorkspaceSummary,
} from '@jade/core';

import type {
  CaptureBrowserState,
  CaptureOutcome,
  CaptureRunResult,
  CollectionDetails,
  DraftCreateResult,
  DraftOptions,
  DraftRequest,
  MusicPaneState,
  NavigateResult,
  PasteResult,
  ScreenshotMode,
  ViewBounds,
  WebPaneName,
} from './capture';
import type {
  DecideInput,
  DraftEditResult,
  DraftsState,
  EditDraftInput,
  QualityCheckOutcome,
  RegenerateResult,
  SaveDraftsResult,
} from './drafts';

import type {
  CourseOutlineResult,
  CourseSaveResult,
  CoursePageStartInput,
  CoursePageStartResult,
  CourseStartInput,
  CourseStartResult,
  CourseView,
} from './course';

export interface ExamSetupView {
  collections: ExamSetupCollection[];
  /** Newest first. */
  history: ExamSummary[];
  /** The simulation in progress or just finished, after a reload of the window. */
  current: ExamState | null;
}

export type ExamAction =
  | { type: 'select'; optionId: string }
  | { type: 'flag' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'goTo'; index: number }
  | { type: 'overview'; open: boolean }
  /** The clock of the window says the time is over. */
  | { type: 'tick' }
  | { type: 'finish' };

export interface CardListInput {
  collectionId: string;
  /** Words to find in questions, options and tags. Empty: no search. */
  query: string;
  state: FsrsState | null;
  /** A `sourceKey` of the list. Null: every source. */
  sourceKey: string | null;
  /** Only the cards whose page changed since they were saved (MVP 3). */
  sourceChanged: boolean;
}

export type ExportResult =
  | { saved: false }
  | {
      saved: true;
      fileName: string;
      cardCount: number;
      reviewCount: number;
      /** The media files the cards name (ADR 030). With any, the file is a zip package. */
      mediaCount: number;
      /** How many of them are not on this computer, so the package went without them. */
      missingMedia: number;
    };

/** What became of a change to the media of a card (ADR 030). */
export type CardMediaResult =
  | { status: 'cancelled' }
  /** `message` says why, in words for the user. */
  | { status: 'refused'; message: string }
  | { status: 'saved'; card: Card };

/** `issues` are sentences, one per problem, naming the card where there is one. */
export type ImportResult =
  | { status: 'cancelled' }
  | { status: 'refused'; issues: string[] }
  | {
      status: 'imported';
      collectionId: string;
      name: string;
      cardCount: number;
      reviewCount: number;
      /** The media files the imported cards name, and how many of them did not come. */
      mediaCount: number;
      missingMedia: number;
    };

/** `issues` says, in words, which rule of a profile the edit broke. */
export type ProfileSaveResult =
  { ok: true; collection: CollectionDetails } | { ok: false; issues: string[] };

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
}

export interface CreatedCollection {
  id: string;
  name: string;
}

/**
 * What the interface may know about the API key of the provider chosen on this computer. The
 * key itself never crosses the bridge.
 */
export interface ApiKeyStatus {
  /** Whose key this is about (ADR 028). */
  provider: Provider;
  hasKey: boolean;
  /**
   * `vault`: encrypted by the system keychain and kept between runs. `session`: this system has
   * no keychain, so the key is kept in memory until the app closes.
   */
  storage: 'vault' | 'session';
  /** The user chose to set the key up later: the app does not ask again at start-up. */
  setupPostponed: boolean;
  /** How this computer asks Claude: in the chat mode no key is needed (ADR 022). */
  draftVia: 'api' | 'chat';
}

/** The result of checking a key with the API. `kind` says what to offer next. */
export type ApiKeyCheck =
  { ok: true } | { ok: false; kind: ClaudeErrorKind | 'format' | 'missing'; message: string };

/** Pages the app may open in the system browser. The renderer picks a name, never a URL. */
export const EXTERNAL_LINKS = {
  'create-api-key': 'https://console.anthropic.com/settings/keys',
  'create-openai-key': 'https://platform.openai.com/api-keys',
  'create-gemini-key': 'https://aistudio.google.com/apikey',
  /** A new chat with each assistant, for the chat mode (ADR 022). */
  'claude-chat': 'https://claude.ai/new',
  'chatgpt-chat': 'https://chatgpt.com/',
  'gemini-chat': 'https://gemini.google.com/app',
} as const;

export type ExternalLink = keyof typeof EXTERNAL_LINKS;

/** Where the user gets a key of each provider (ADR 028). */
export const KEY_LINKS: Record<Provider, ExternalLink> = {
  anthropic: 'create-api-key',
  openai: 'create-openai-key',
  gemini: 'create-gemini-key',
};

/** Where a new chat with the assistant of each provider starts. */
export const CHAT_LINKS: Record<Provider, ExternalLink> = {
  anthropic: 'claude-chat',
  openai: 'chatgpt-chat',
  gemini: 'gemini-chat',
};

/** Chats the assistant pane of the study browser opens by name (ADR 024). */
export const ASSISTANT_SITES = {
  claude: 'https://claude.ai/new',
  chatgpt: 'https://chatgpt.com/',
  gemini: 'https://gemini.google.com/app',
} as const;

export type AssistantSite = keyof typeof ASSISTANT_SITES;

/** The chat the assistant pane opens for each provider. */
export const PROVIDER_SITES: Record<Provider, AssistantSite> = {
  anthropic: 'claude',
  openai: 'chatgpt',
  gemini: 'gemini',
};

/**
 * How a saved playlist was opened (ADR 031): `here` in the music pane, `outside` in the Spotify
 * app or the system browser.
 */
export type MusicPlayResult =
  { ok: true; where: 'here' | 'outside' } | { ok: false; message: string };

/** A prompt that waits to be carried to a chat (ADR 022), and whose chat it is (ADR 028). */
export interface ChatPrompt {
  id: number;
  text: string;
  leftOutImages: number;
  provider: Provider;
}

/** The models a provider lists for the stored key, or why they could not be listed. */
export type ModelList =
  | { ok: true; models: string[]; suggested: string | null }
  | { ok: false; kind: ClaudeErrorKind | 'missing'; message: string };

export interface ReminderPreference {
  enabled: boolean;
  /** `HH:MM`, 24-hour clock, local time. */
  time: string;
}

export interface PreferencesView {
  /** Who answers on this computer (ADR 028). */
  provider: Provider;
  /** The providers, with the names of the company and of its assistant. */
  providers: { id: Provider; company: string; assistant: string }[];
  /**
   * The model chosen for OpenAI or Gemini, whichever is the provider. Null for Anthropic (its
   * model is `draftModel`) and until the user picked one.
   */
  providerModel: string | null;
  draftModel: string;
  /** How this computer asks Claude (ADR 022). */
  draftVia: 'api' | 'chat';
  /** The ways to ask Claude, with their labels. */
  vias: { id: 'api' | 'chat'; label: string }[];
  /** The tested models, the default first. */
  models: { id: string; label: string }[];
  reminder: ReminderPreference;
  /** A short sound marks a right and a wrong answer in a review (ADR 033). */
  answerSounds: boolean;
  /** The interface language chosen on this computer, or null to follow the system (ADR 023). */
  language: 'en' | 'pt-BR' | null;
  /** The interface language in use. */
  locale: 'en' | 'pt-BR';
  /** The interface languages, each named in itself. */
  languages: { id: 'en' | 'pt-BR'; label: string }[];
}

/** The sync folder of this computer, the last sync and the devices that took part (F25). */
export type SyncView = SyncStatus & { running: boolean };

export interface IpcContract {
  'app:info': { input: null; output: AppInfo };
  'workspace:summary': { input: null; output: WorkspaceSummary };
  'collections:create': { input: { name: string }; output: CreatedCollection };
  'collections:get': { input: { id: string }; output: CollectionDetails };
  'apiKey:status': { input: null; output: ApiKeyStatus };
  /** Checks the key with the API and stores it only when the API accepts it. */
  'apiKey:save': { input: { key: string }; output: ApiKeyCheck };
  /** Checks the stored key with the API. */
  'apiKey:test': { input: null; output: ApiKeyCheck };
  'apiKey:postponeSetup': { input: null; output: null };
  'preferences:get': { input: null; output: PreferencesView };
  /** Only a model from the tested list. */
  'preferences:setModel': { input: { model: string }; output: PreferencesView };
  'preferences:setReminder': { input: ReminderPreference; output: PreferencesView };
  'preferences:setAnswerSounds': { input: { enabled: boolean }; output: PreferencesView };
  'preferences:setDraftVia': { input: { via: 'api' | 'chat' }; output: PreferencesView };
  'preferences:setProvider': { input: { provider: Provider }; output: PreferencesView };
  /** Asks the provider which models the stored key can use. Costs no tokens. */
  'preferences:listModels': { input: null; output: ModelList };
  /** A model of OpenAI or Gemini, whichever is the provider, as the provider lists it. */
  'preferences:setProviderModel': { input: { model: string }; output: PreferencesView };
  /** Null follows the system language. The main process switches its own texts too. */
  'preferences:setLanguage': {
    input: { language: 'en' | 'pt-BR' | null };
    output: PreferencesView;
  };
  /**
   * The answer the user pasted from the Claude chat, for the prompt on show (ADR 022). Refused
   * with a message, the prompt kept, when it is not the asked JSON.
   */
  'chat:answer': { input: { text: string }; output: { ok: true } | { ok: false; message: string } };
  /** The prompt waiting for the Claude chat now, for a window that opens while one waits. */
  'chat:pending': { input: null; output: ChatPrompt | null };
  /** Puts a text on the system clipboard: the prompt for the Claude chat. */
  'clipboard:write': { input: { text: string }; output: null };
  /** Study statistics of one collection, or of all with null (MVP 2). */
  'stats:get': { input: { collectionId: string | null }; output: StudyStats };
  /** Readiness and coverage by the exam domains of the collection's profile (MVP 3). */
  'stats:readiness': { input: { collectionId: string }; output: CollectionReadiness };
  'sync:status': { input: null; output: SyncView };
  /** Syncs with the folder now. A call while a sync runs waits for that one. */
  'sync:now': { input: null; output: SyncView };
  /** Asks for the folder with the system dialog, then syncs with it. Unchanged when cancelled. */
  'sync:chooseFolder': { input: null; output: SyncView };
  /** Stops syncing on this computer. The folder and its files stay as they are. */
  'sync:stop': { input: null; output: SyncView };
  'links:open': { input: { link: ExternalLink }; output: null };
  /** Puts the capture browser in this rectangle of the window (CSS pixels of the app page). */
  'capture:show': { input: { bounds: ViewBounds }; output: null };
  'capture:hide': { input: null; output: null };
  /** Loads what the user typed in the address field, when it is a web address. */
  'capture:navigate': { input: { address: string }; output: NavigateResult };
  'capture:history': {
    input: { action: 'back' | 'forward' | 'reload' | 'stop' };
    output: null;
  };
  'capture:state': { input: null; output: CaptureBrowserState };
  /** The assistant pane of the study browser (ADR 024): placed and navigated, never read. */
  'assistant:show': { input: { bounds: ViewBounds }; output: null };
  'assistant:hide': { input: null; output: null };
  'assistant:navigate': { input: { address: string }; output: NavigateResult };
  'assistant:open': { input: { site: AssistantSite }; output: null };
  'assistant:history': {
    input: { action: 'back' | 'forward' | 'reload' | 'stop' };
    output: null;
  };
  'assistant:state': { input: null; output: CaptureBrowserState };
  /**
   * Hands the page of a pane to the system browser (ADR 032). The address is the pane's own, as
   * the main process holds it; from a page of Google's sign-in it is the page before it.
   */
  'web:openOutside': { input: { pane: WebPaneName }; output: { opened: boolean } };
  /** Study music (ADR 031): the saved playlists of YouTube Music and Spotify. */
  'music:list': { input: null; output: SavedPlaylist[] };
  /** Saves the address the user pasted, under `title` or, when blank, under what it is. */
  'music:save': { input: { address: string; title: string }; output: PlaylistResult };
  'music:remove': { input: { id: string }; output: { removed: boolean } };
  /**
   * Plays a saved entry: one of YouTube Music in the music pane, one of Spotify in the Spotify
   * app or, without it, in the system browser. `id` null: YouTube Music from its start page.
   */
  'music:play': { input: { id: string | null }; output: MusicPlayResult };
  /** Opens a saved entry outside the app, whatever its service. */
  'music:openOutside': { input: { id: string }; output: MusicPlayResult };
  /** The music pane: placed like the panes of the study browser, and never read. */
  'music:show': { input: { bounds: ViewBounds }; output: null };
  /** Takes the pane off the window. Its page stays open, so the music plays on. */
  'music:hide': { input: null; output: null };
  'music:history': {
    input: { action: 'back' | 'forward' | 'reload' | 'stop' };
    output: null;
  };
  'music:state': { input: null; output: MusicPaneState };
  /** Closes the page of the pane: the music stops, the sign-in stays. */
  'music:stop': { input: null; output: null };
  /**
   * Captures the page on show. Refused with `consent-needed` until the user has confirmed the
   * site (F23). The capture waits in the main process until it is kept or discarded.
   */
  'capture:run': { input: { screenshot: ScreenshotMode }; output: CaptureRunResult };
  /** The user confirms the site they were asked about. False when the page changed meanwhile. */
  'capture:confirmConsent': { input: { domain: string }; output: { confirmed: boolean } };
  /**
   * Lists the pages of the course on show in the capture browser (ADR 034). Refused with
   * `consent-needed` until the user has confirmed the site, as a capture is.
   */
  'course:outline': { input: null; output: CourseOutlineResult };
  /** Starts a run over pages of the outline read last. `course:changed` says how it goes. */
  'course:start': { input: CourseStartInput; output: CourseStartResult };
  /** Starts a run about the page on show alone: it is read as it stands, nothing is loaded. */
  'course:readPage': { input: CoursePageStartInput; output: CoursePageStartResult };
  'course:stop': { input: null; output: CourseView };
  'course:state': { input: null; output: CourseView };
  /** Saves the drafts of the run no check objected to; the others stay as drafts. */
  'course:saveClear': { input: null; output: CourseSaveResult };
  /** Puts back the generation profile the run replaced. */
  'course:restoreProfile': { input: null; output: { restored: boolean; view: CourseView } };
  /** Forgets the run that ended, so another can be set up. Its drafts stay. */
  'course:clear': { input: null; output: CourseView };
  'capture:discard': { input: { pendingId: string }; output: null };
  /**
   * The parts of the waiting capture described again, in the active language (ADR 023). Null when
   * that capture is no longer waiting.
   */
  'capture:parts': { input: { pendingId: string }; output: CaptureOutcome['parts'] | null };
  /** Makes a capture from text the user pasted (F8). Their own text: no site to confirm. */
  'capture:paste': { input: { text: string }; output: PasteResult };
  /** A small picture of an image part or of the screenshot of the waiting capture. */
  'capture:preview': {
    input: { pendingId: string; partId: string };
    output: { dataUrl: string | null };
  };
  /**
   * Drafts cards from the kept parts of the waiting capture with the collection's generation
   * profile (F4, F9, F10). The API key is read and used in the main process. On success the
   * capture and its drafts are stored and the capture stops waiting.
   */
  'drafts:create': { input: DraftRequest; output: DraftCreateResult };
  'drafts:options': { input: null; output: DraftOptions };
  /** Stops the draft request that is running, if any. */
  'drafts:cancel': { input: null; output: null };
  /** The captures that have drafts waiting, newest first. */
  'drafts:list': { input: null; output: CaptureSummary[] };
  'drafts:open': { input: { captureId: string }; output: DraftsState };
  'drafts:decide': { input: DecideInput; output: DraftsState };
  /** Replaces the content of a draft. An undecided draft that is edited becomes kept. */
  'drafts:edit': { input: EditDraftInput; output: DraftEditResult };
  /**
   * Saves every draft that was not discarded to the collection, in one action (F11), and closes
   * the capture.
   */
  'drafts:save': { input: { captureId: string }; output: SaveDraftsResult };
  /** Drops the capture and all its drafts. */
  'drafts:discardAll': { input: { captureId: string }; output: null };
  /**
   * Asks Claude to judge the drafts of a capture that are not discarded (MVP 2). One request with
   * the user's key; each draft gets a verdict, and nothing is kept or discarded.
   */
  'drafts:checkQuality': { input: { captureId: string }; output: QualityCheckOutcome };
  /** Drafts again from the same capture and replaces all its drafts (F20, with F19's adjustment). */
  'drafts:regenerate': {
    input: { captureId: string; adjustment: string };
    output: RegenerateResult;
  };
  'collections:rename': { input: { id: string; name: string }; output: CollectionDetails };
  /** Deletes the collection and its cards (F2), and drops the drafts that were waiting for it. */
  'collections:delete': { input: { id: string }; output: null };
  'collections:updateProfile': {
    input: { id: string; profile: GenerationProfile };
    output: ProfileSaveResult;
  };
  /**
   * Writes the collection as a file where the user chooses (F17): JSON, or a zip package with
   * the JSON and the media files when cards have some (ADR 030). With `includeScheduling`, the
   * review history goes too. The API key is never part of it.
   */
  'collections:export': {
    input: { id: string; includeScheduling: boolean };
    output: ExportResult;
  };
  /** Reads an export file the user chooses, JSON or package, as a new collection (F17, ADR 008). */
  'collections:import': { input: null; output: ImportResult };
  /** The cards of a collection with their schedule, after the search and the filters (F15, F16). */
  'cards:list': { input: CardListInput; output: CollectionCardsView };
  /** Replaces what a saved card says (F16). The address of its source is not part of an edit. */
  'cards:update': { input: { cardId: string; content: DraftCard }; output: CardEditResult };
  'cards:delete': { input: { cardId: string }; output: null };
  /**
   * Asks for a video or audio file and puts it on the question or the explanation of a saved
   * card (ADR 030). The renderer never sees the path or the bytes.
   */
  'cards:attachMedia': { input: { cardId: string; side: MediaSide }; output: CardMediaResult };
  /** Puts a link on a card: a YouTube video or a media file on the web. */
  'cards:setMediaLink': {
    input: { cardId: string; side: MediaSide; url: string };
    output: CardMediaResult;
  };
  'cards:removeMedia': { input: { cardId: string; side: MediaSide }; output: CardMediaResult };
  /**
   * Plays a media link in the player window, which is apart from the app (ADR 030). Only an
   * address a card could hold is played.
   */
  'media:play': { input: { url: string }; output: { opened: boolean } };
  /** Opens a media link in the system browser. */
  'media:openInBrowser': { input: { url: string }; output: { opened: boolean } };
  /** Closes the player window, if it is open. */
  'media:stop': { input: null; output: null };
  /** The user checked a card whose page changed: its alert goes (MVP 3). */
  'cards:dismissSourceAlert': { input: { cardId: string }; output: null };
  /** Opens the page a card came from in the system browser. The address is the stored one. */
  'cards:openSource': { input: { cardId: string }; output: { opened: boolean } };
  /**
   * Starts a review of the cards due today, in one collection or (null) in all of them, and
   * gives the first card. The session lives in the main process; a new start replaces it.
   */
  'review:start': { input: { collectionId: string | null }; output: ReviewState };
  /** Answers the card on show (F13). The state then carries the marks and the explanation. */
  'review:answer': { input: { optionId: string }; output: ReviewState };
  /** Answers a card with several answers (F22) once as many options are selected. */
  'review:check': { input: null; output: ReviewState };
  /** Shows the answer without a choice (F28). */
  'review:reveal': { input: null; output: ReviewState };
  /** Rates the card on show (F14) and gives the next one. */
  'review:rate': { input: { rating: Rating }; output: ReviewState };
  /**
   * Opens the page the card on show came from in the system browser, once it was answered. The
   * address is the stored one: the interface cannot name another.
   */
  'review:openSource': { input: null; output: { opened: boolean } };
  /**
   * Asks the tutor why the answer to the card on show is wrong (MVP 2): one request with the
   * user's key. Only after a wrong answer. The contrast card it offers stays in the main process.
   */
  'review:tutor': { input: null; output: TutorAnswer };
  /** Adds the contrast card the tutor offered for the card on show to its collection. */
  'review:addContrast': { input: null; output: { added: boolean } };
  /**
   * What the exam simulation can be made of (ADR 027), the finished simulations, and the one
   * that is running, if any: the session lives in the main process.
   */
  'exam:setup': { input: null; output: ExamSetupView };
  /** Starts a simulation. Null when the chosen collections have no cards. */
  'exam:start': { input: ExamSettings; output: ExamState | null };
  /** One action on the running simulation. Null when none is running. */
  'exam:act': { input: ExamAction; output: ExamState | null };
  /** Drops the simulation: one that is running leaves no result. */
  'exam:close': { input: null; output: null };
  /** The Pomodoro timer (ADR 025). It runs in the main process, whatever the window shows. */
  'pomodoro:state': { input: null; output: PomodoroState };
  'pomodoro:act': { input: { type: PomodoroAction }; output: PomodoroState };
  /** New lengths, kept on this computer. */
  'pomodoro:saveSettings': { input: PomodoroSettings; output: PomodoroState };
  /** The sticky notes of the board, first to last. Every change answers with the new board. */
  /** The work of the day, for the first screen (ADR 025). */
  'board:today': { input: null; output: BoardToday };
  'notes:list': { input: null; output: StickyNote[] };
  /** A new note, placed first. `id` is the note that was made. */
  'notes:create': { input: { color: NoteColor }; output: { id: string; notes: StickyNote[] } };
  'notes:update': {
    input: { id: string; text?: string; color?: NoteColor };
    output: StickyNote[];
  };
  /** `toIndex`: the place among the other notes, from 0. */
  'notes:move': { input: { id: string; toIndex: number }; output: StickyNote[] };
  'notes:delete': { input: { id: string }; output: StickyNote[] };
  /** A month of the calendar with what each day holds. Null: the month that contains today. */
  'calendar:month': { input: { year: number; month: number } | null; output: CalendarMonth };
  /** Adds an entry (`id` null) or changes one. The form is checked in the main process. */
  'calendar:saveEvent': {
    input: { id: string | null; form: EventForm };
    output: { ok: true; event: CalendarEvent } | { ok: false; errors: EventFormErrors };
  };
  'calendar:deleteEvent': { input: { id: string }; output: null };
  /** The pages of the notebook, first to last (ADR 029). */
  'notebook:list': { input: null; output: PageSummary[] };
  /** A page with its text and ink. Null when it is gone. */
  'notebook:get': { input: { id: string }; output: NotebookPage | null };
  /** A new empty page, placed last. */
  'notebook:create': { input: null; output: { page: NotebookPage; pages: PageSummary[] } };
  /** Saves what changed: the title, the text or the ink. */
  'notebook:save': {
    input: { id: string; title?: string; text?: string; strokes?: Stroke[] };
    output: { page: NotebookPage; pages: PageSummary[] };
  };
  'notebook:delete': { input: { id: string }; output: PageSummary[] };
}

export const POMODORO_ACTIONS = ['start', 'pause', 'reset', 'skip'] as const;
export type PomodoroAction = (typeof POMODORO_ACTIONS)[number];

export type IpcChannel = keyof IpcContract;
export type IpcInput<C extends IpcChannel> = IpcContract[C]['input'];
export type IpcOutput<C extends IpcChannel> = IpcContract[C]['output'];

// A record, not a list, so that the compiler refuses a contract entry that is missing here.
const CHANNELS: Record<IpcChannel, true> = {
  'app:info': true,
  'workspace:summary': true,
  'collections:create': true,
  'collections:get': true,
  'apiKey:status': true,
  'apiKey:save': true,
  'apiKey:test': true,
  'apiKey:postponeSetup': true,
  'preferences:get': true,
  'preferences:setModel': true,
  'preferences:setReminder': true,
  'preferences:setAnswerSounds': true,
  'preferences:setDraftVia': true,
  'preferences:setProvider': true,
  'preferences:listModels': true,
  'preferences:setProviderModel': true,
  'preferences:setLanguage': true,
  'chat:answer': true,
  'chat:pending': true,
  'clipboard:write': true,
  'stats:get': true,
  'stats:readiness': true,
  'sync:status': true,
  'sync:now': true,
  'sync:chooseFolder': true,
  'sync:stop': true,
  'links:open': true,
  'capture:show': true,
  'capture:hide': true,
  'capture:navigate': true,
  'capture:history': true,
  'capture:state': true,
  'assistant:show': true,
  'assistant:hide': true,
  'assistant:navigate': true,
  'assistant:open': true,
  'assistant:history': true,
  'assistant:state': true,
  'web:openOutside': true,
  'music:list': true,
  'music:save': true,
  'music:remove': true,
  'music:play': true,
  'music:openOutside': true,
  'music:show': true,
  'music:hide': true,
  'music:history': true,
  'music:state': true,
  'music:stop': true,
  'capture:run': true,
  'capture:confirmConsent': true,
  'course:outline': true,
  'course:start': true,
  'course:readPage': true,
  'course:stop': true,
  'course:state': true,
  'course:saveClear': true,
  'course:restoreProfile': true,
  'course:clear': true,
  'capture:discard': true,
  'capture:parts': true,
  'capture:paste': true,
  'capture:preview': true,
  'drafts:options': true,
  'drafts:create': true,
  'drafts:cancel': true,
  'drafts:list': true,
  'drafts:open': true,
  'drafts:decide': true,
  'drafts:edit': true,
  'drafts:save': true,
  'drafts:discardAll': true,
  'drafts:checkQuality': true,
  'drafts:regenerate': true,
  'collections:rename': true,
  'collections:delete': true,
  'collections:updateProfile': true,
  'collections:export': true,
  'collections:import': true,
  'cards:list': true,
  'cards:update': true,
  'cards:delete': true,
  'cards:attachMedia': true,
  'cards:setMediaLink': true,
  'cards:removeMedia': true,
  'media:play': true,
  'media:openInBrowser': true,
  'media:stop': true,
  'cards:dismissSourceAlert': true,
  'cards:openSource': true,
  'review:start': true,
  'review:answer': true,
  'review:check': true,
  'review:reveal': true,
  'review:rate': true,
  'review:openSource': true,
  'review:tutor': true,
  'review:addContrast': true,
  'exam:setup': true,
  'exam:start': true,
  'exam:act': true,
  'exam:close': true,
  'pomodoro:state': true,
  'pomodoro:act': true,
  'pomodoro:saveSettings': true,
  'board:today': true,
  'notes:list': true,
  'notes:create': true,
  'notes:update': true,
  'notes:move': true,
  'notes:delete': true,
  'calendar:month': true,
  'calendar:saveEvent': true,
  'calendar:deleteEvent': true,
  'notebook:list': true,
  'notebook:get': true,
  'notebook:create': true,
  'notebook:save': true,
  'notebook:delete': true,
};

export const IPC_CHANNELS = Object.keys(CHANNELS) as IpcChannel[];

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === 'string' && Object.hasOwn(CHANNELS, value);
}

/**
 * - `invalid-input`: the call did not match the contract, or a value broke a rule; `message` can
 *   be shown to the user.
 * - `not-found`: the record does not exist any more.
 * - `forbidden`: the call did not come from the window of the app.
 * - `internal`: anything else. The details stay in the main process.
 */
export type IpcFailureCode = 'invalid-input' | 'not-found' | 'forbidden' | 'internal';

export type IpcResult<Value> =
  { ok: true; value: Value } | { ok: false; code: IpcFailureCode; message: string };

/** What the main process tells the app window without being asked. */
export interface IpcEvents {
  'capture:stateChanged': CaptureBrowserState;
  'assistant:stateChanged': CaptureBrowserState;
  'music:stateChanged': MusicPaneState;
  /** The user clicked the daily reminder (F21). */
  'reminder:clicked': null;
  /** A sync ran: the data may have changed. */
  'sync:changed': SyncView;
  /** A prompt waits to be copied to the Claude chat, or none does any more (ADR 022). */
  'chat:prompt': ChatPrompt | null;
  /** The Pomodoro timer moved: a second passed, a phase ended, the user acted. */
  'pomodoro:changed': PomodoroState;
  /** A course run moved on: a page was read, a request ended, the run stopped (ADR 034). */
  'course:changed': CourseView;
}

export type IpcEvent = keyof IpcEvents;

const EVENTS: Record<IpcEvent, true> = {
  'capture:stateChanged': true,
  'assistant:stateChanged': true,
  'music:stateChanged': true,
  'reminder:clicked': true,
  'sync:changed': true,
  'chat:prompt': true,
  'pomodoro:changed': true,
  'course:changed': true,
};

export function isIpcEvent(value: unknown): value is IpcEvent {
  return typeof value === 'string' && Object.hasOwn(EVENTS, value);
}

/** What the preload script puts on `window.jade`. */
export interface JadeBridge {
  invoke: <C extends IpcChannel>(
    channel: C,
    input: IpcInput<C>,
  ) => Promise<IpcResult<IpcOutput<C>>>;
  /** Listens to an event of the main process. Returns the function that stops listening. */
  on: <E extends IpcEvent>(event: E, listener: (payload: IpcEvents[E]) => void) => () => void;
}

export const BRIDGE_KEY = 'jade';
