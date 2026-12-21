// The drafts screen (F11), without any screen: the drafts of one capture, the decision on each,
// editing, and saving the kept ones to the collection in one action.
import { toPlainText } from '../capture/linearize';
import { normalizeForSearch } from '../claude/check';
import type { DbContext } from '../db/database';
import {
  addDrafts,
  deleteCapture,
  getCapture,
  listDrafts,
  saveKeptDrafts,
  setDraftDecision,
  updateDraft,
  type DraftDecision,
  type StoredDraft,
} from '../db/repositories/drafts';
import { listCards } from '../db/repositories/cards';
import { draftCardSchema, type Card, type DraftCard } from '../schema/card';
import { indexCards, type SimilarCard } from './duplicates';
import { describeIssues } from './issues';
import { createStore, type ReadableStore } from './store';
import { coreMessages } from '../i18n/index';

export interface TriageDraft extends StoredDraft {
  /** False when the quoted excerpt is not in the captured text: worth a look before keeping. */
  excerptFound: boolean;
  /** A saved card of the collection that asks almost the same thing, or another draft of this set. */
  similarTo: SimilarCard | null;
}

export type TriageStatus =
  /** Drafts are waiting for decisions. */
  | 'open'
  /** The kept drafts were saved as cards and the capture is gone. */
  | 'saved'
  /** The capture and its drafts were dropped. */
  | 'discarded'
  /** There is no such capture (any more). */
  | 'missing';

export interface DraftTriageState {
  status: TriageStatus;
  captureId: string;
  collectionId: string | null;
  title: string;
  url: string | null;
  drafts: TriageDraft[];
  keptCount: number;
  undecidedCount: number;
  discardedCount: number;
  /** True when at least one draft is kept. */
  canSave: boolean;
  /** The cards made by `save`. */
  savedCards: Card[];
}

export type EditResult = { ok: true } | { ok: false; issues: string[] };

export interface DraftTriage extends ReadableStore<DraftTriageState> {
  keep(draftId: string): void;
  discard(draftId: string): void;
  /** Back to undecided. */
  reset(draftId: string): void;
  /** Keeps every draft that is still undecided. */
  keepAllUndecided(): void;
  /**
   * Keeps the undecided drafts nothing objected to (`isClearDraft`). The others stay undecided,
   * for the user to look at (ADR 034).
   */
  keepAllClear(): void;
  /** Replaces the content of a draft. An undecided draft that is edited becomes kept. */
  edit(draftId: string, card: DraftCard): EditResult;
  /** Replaces all drafts with new ones from the same capture (F20). */
  replaceAll(cards: readonly DraftCard[]): void;
  /** Saves the kept drafts to the collection and closes the capture (F11). */
  save(): Card[];
  /**
   * Saves the kept drafts and leaves the undecided ones waiting. The capture stays open while
   * any is left (ADR 034).
   */
  saveKept(): Card[];
  /** Drops the capture and all its drafts. */
  discardAll(): void;
}

/**
 * True for an undecided draft nothing objected to: the quality check did not call it weak, its
 * excerpt is in the page, and no saved card or earlier draft asks almost the same thing. A draft
 * that was never checked counts as clear.
 */
export function isClearDraft(
  draft: Pick<TriageDraft, 'decision' | 'quality' | 'excerptFound' | 'similarTo'>,
): boolean {
  return (
    draft.decision === 'undecided' &&
    draft.quality?.verdict !== 'weak' &&
    draft.excerptFound &&
    draft.similarTo === null
  );
}

function closer(a: SimilarCard | null, b: SimilarCard | null): SimilarCard | null {
  if (a === null) return b;
  if (b === null) return a;
  return b.similarity > a.similarity ? b : a;
}

export function createDraftTriage(options: { context: DbContext; captureId: string }): DraftTriage {
  const { context, captureId } = options;
  const capture = getCapture(context, captureId);
  const pageText = capture ? normalizeForSearch(toPlainText(capture.payload)) : '';

  const withFlags = (drafts: readonly StoredDraft[]): TriageDraft[] => {
    // The saved cards of the collection, then the drafts before each draft: a draft is compared
    // with what is already there and with the drafts above it, never with itself.
    const savedIndex = indexCards(capture ? listCards(context, capture.collectionId) : []);
    return drafts.map((draft, index) => {
      const wanted = normalizeForSearch(draft.card.source.excerpt);
      const earlier = drafts
        .slice(0, index)
        .filter((other) => other.decision !== 'discard')
        .map((other) => ({ ...other.card, id: other.id }));
      // The label goes on the match only: in the index it would change the words compared.
      const draftMatch = indexCards(earlier).closest(draft.card);
      return {
        ...draft,
        excerptFound: wanted.length > 0 && pageText.includes(wanted),
        similarTo: closer(
          savedIndex.closest(draft.card),
          draftMatch && { ...draftMatch, question: `${draftMatch.question} (draft)` },
        ),
      };
    });
  };

  function build(
    status: TriageStatus,
    drafts: readonly StoredDraft[],
    savedCards: Card[] = [],
  ): DraftTriageState {
    const count = (decision: DraftDecision) =>
      drafts.filter((draft) => draft.decision === decision).length;
    const keptCount = count('keep');
    return {
      status,
      captureId,
      collectionId: capture?.collectionId ?? null,
      title: capture?.title ?? '',
      url: capture?.url ?? null,
      drafts: withFlags(drafts),
      keptCount,
      undecidedCount: count('undecided'),
      discardedCount: count('discard'),
      canSave: status === 'open' && keptCount > 0,
      savedCards,
    };
  }

  const store = createStore<DraftTriageState>(
    capture ? build('open', listDrafts(context, captureId)) : build('missing', []),
  );
  const isOpen = () => store.getState().status === 'open';
  const reload = () => {
    store.set(build('open', listDrafts(context, captureId)));
  };
  const owns = (draftId: string) => store.getState().drafts.some((draft) => draft.id === draftId);

  function decide(draftId: string, decision: DraftDecision): void {
    if (!isOpen() || !owns(draftId)) return;
    setDraftDecision(context, draftId, decision);
    reload();
  }

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    keep: (draftId) => {
      decide(draftId, 'keep');
    },
    discard: (draftId) => {
      decide(draftId, 'discard');
    },
    reset: (draftId) => {
      decide(draftId, 'undecided');
    },

    keepAllUndecided() {
      if (!isOpen()) return;
      context.db.transaction((tx) => {
        const inner = { ...context, db: tx };
        for (const draft of store.getState().drafts) {
          if (draft.decision === 'undecided') setDraftDecision(inner, draft.id, 'keep');
        }
      });
      reload();
    },

    keepAllClear() {
      if (!isOpen()) return;
      context.db.transaction((tx) => {
        const inner = { ...context, db: tx };
        for (const draft of store.getState().drafts) {
          if (isClearDraft(draft)) setDraftDecision(inner, draft.id, 'keep');
        }
      });
      reload();
    },

    edit(draftId, card) {
      const draft = store.getState().drafts.find((entry) => entry.id === draftId);
      if (!isOpen() || !draft) return { ok: false, issues: [coreMessages().drafting.draftClosed] };
      const parsed = draftCardSchema.safeParse(card);
      if (!parsed.success) {
        return { ok: false, issues: describeIssues(parsed.error) };
      }
      context.db.transaction((tx) => {
        const inner = { ...context, db: tx };
        updateDraft(inner, draftId, parsed.data);
        if (draft.decision === 'undecided') setDraftDecision(inner, draftId, 'keep');
      });
      reload();
      return { ok: true };
    },

    replaceAll(cards) {
      if (!isOpen()) return;
      addDrafts(context, captureId, cards, { replace: true });
      reload();
    },

    save() {
      if (!store.getState().canSave) return [];
      const saved = saveKeptDrafts(context, captureId);
      store.set(build('saved', [], saved));
      return saved;
    },

    saveKept() {
      if (!store.getState().canSave) return [];
      const saved = saveKeptDrafts(context, captureId, { leaveUndecided: true });
      const left = listDrafts(context, captureId);
      store.set(left.length > 0 ? build('open', left, saved) : build('saved', [], saved));
      return saved;
    },

    discardAll() {
      if (!isOpen()) return;
      deleteCapture(context, captureId);
      store.set(build('discarded', []));
    },
  };
}
