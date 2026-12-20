/** What the work area shows. */
export type View =
  /** `collectionId`: review that collection only. Without it, everything due today. */
  | { name: 'review'; collectionId?: string }
  /** The exam simulation (ADR 027). */
  | { name: 'exam' }
  /** `collectionId`: the collection the new cards are for, already chosen. */
  | { name: 'create'; collectionId?: string }
  | { name: 'drafts' }
  /** The study browser: the lesson and an assistant chat side by side (ADR 024). */
  | { name: 'browser' }
  | { name: 'stats' }
  /** The board of sticky notes (ADR 025). */
  | { name: 'board' }
  /** The notebook: pages of text with ink (ADR 029). */
  | { name: 'notebook' }
  | { name: 'calendar' }
  /** Study music: saved playlists and YouTube Music (ADR 031). */
  | { name: 'music' }
  | { name: 'settings' }
  | { name: 'collection'; collectionId: string };

/** The areas of the suite, one button each on the rail (ADR 025). */
export type Area = 'board' | 'cards' | 'browser' | 'notebook' | 'calendar' | 'music' | 'settings';

export function areaOf(view: View): Area {
  if (
    view.name === 'board' ||
    view.name === 'browser' ||
    view.name === 'notebook' ||
    view.name === 'calendar' ||
    view.name === 'music' ||
    view.name === 'settings'
  ) {
    return view.name;
  }
  return 'cards';
}
