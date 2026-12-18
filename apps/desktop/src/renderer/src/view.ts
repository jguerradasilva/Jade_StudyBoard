/** What the work area shows. */
export type View =
  | { name: 'review' }
  | { name: 'create' }
  | { name: 'drafts' }
  | { name: 'settings' }
  | { name: 'collection'; collectionId: string };
