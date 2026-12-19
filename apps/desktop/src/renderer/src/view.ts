/** What the work area shows. */
export type View =
  /** `collectionId`: review that collection only. Without it, everything due today. */
  | { name: 'review'; collectionId?: string }
  /** `collectionId`: the collection the new cards are for, already chosen. */
  | { name: 'create'; collectionId?: string }
  | { name: 'drafts' }
  | { name: 'stats' }
  | { name: 'settings' }
  | { name: 'collection'; collectionId: string };
