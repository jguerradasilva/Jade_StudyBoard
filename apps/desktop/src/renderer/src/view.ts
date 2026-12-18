/** What the work area shows. */
export type View =
  /** `collectionId`: review that collection only. Without it, everything due today. */
  | { name: 'review'; collectionId?: string }
  | { name: 'create' }
  | { name: 'drafts' }
  | { name: 'settings' }
  | { name: 'collection'; collectionId: string };
