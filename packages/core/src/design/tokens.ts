// The visual language of docs/prototype/README.md, as values both apps read. The desktop app
// turns them into CSS variables; the Android app uses them in its style sheets.
// Importable on its own as `@jade/core/design`, without the rest of core.

export const COLORS = {
  background: '#F6F6F3',
  surface: '#FFFFFF',
  border: '#E3E3DE',
  text: '#15171C',
  muted: '#5B616E',
  /** Primary actions. */
  primary: '#1F5FD1',
  /** A primary action under the pointer or the finger. Not in the prototype: `primary`, darker. */
  primaryPressed: '#1A52B6',
  /** Text and icons on `primary`. */
  onPrimary: '#FFFFFF',
  /** The selected navigation item. */
  selected: '#E8EFFC',
  selectedText: '#174AA6',
  /** The brand mark. */
  brand: '#0F7B6C',
  /** Always with a check icon and the word "Correct": colour is never the only signal. */
  correct: '#00A86B',
  correctSurface: '#EDF7F3',
  /** Always with an X icon and the words "Your answer". */
  wrong: '#B42318',
  wrongSurface: '#FDF1F0',
  warning: '#B45309',
  warningSurface: '#FDF6E9',
  /** Behind a dialog. Not in the prototype: `text` at 35% opacity. */
  scrim: '#15171C59',
} as const;

export type ColorToken = keyof typeof COLORS;

/** Corner radii, in density-independent pixels. */
export const RADII = { small: 8, medium: 12, large: 16 } as const;

/** Used when the device has it; each app falls back to the system font. */
export const FONT_FAMILY = 'Inter';

/** Android only: the smallest touch target, in density-independent pixels. */
export const MIN_TOUCH_TARGET = 44;
