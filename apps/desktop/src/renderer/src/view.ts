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
  | { name: 'settings' }
  | { name: 'collection'; collectionId: string };

/** The areas of the suite, one button each on the rail (ADR 025). */
export type Area = 'cards' | 'browser' | 'settings';

export function areaOf(view: View): Area {
  if (view.name === 'browser' || view.name === 'settings') return view.name;
  return 'cards';
}
