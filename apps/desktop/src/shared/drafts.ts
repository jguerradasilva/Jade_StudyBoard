// What the Drafts screen (D2) sees: the captures that have drafts waiting and, for one of them,
// its drafts with the decision on each.
import type { DraftCard, DraftDecision, DraftTriageState } from '@jade/core';

import type { DraftFailureKind } from './capture';

/** The drafts of one capture. Built by core's draft triage view model in the main process. */
export type DraftsState = Omit<DraftTriageState, 'savedCards'>;

export interface DecideInput {
  captureId: string;
  draftId: string;
  decision: DraftDecision;
}

export interface EditDraftInput {
  captureId: string;
  draftId: string;
  card: DraftCard;
}

/** `issues` says, in words, which rule of a card the edit broke. */
export type DraftEditResult = { ok: true; state: DraftsState } | { ok: false; issues: string[] };

export interface SaveDraftsResult {
  /** Cards added to the collection. */
  savedCount: number;
  collectionId: string | null;
}

/** What the quality check (MVP 2) did. The verdicts are in `state`, on each draft. */
export type QualityCheckOutcome =
  | { ok: true; state: DraftsState; checkedCount: number; weakCount: number }
  | { ok: false; kind: DraftFailureKind; message: string };

export type RegenerateResult =
  | { ok: true; state: DraftsState; rejectedCount: number; fallbackUsed: boolean }
  | { ok: false; kind: DraftFailureKind; message: string };
