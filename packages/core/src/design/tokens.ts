// The visual language of docs/prototype/README.md, as values both apps read. The desktop app
// turns them into CSS variables; the Android app uses them in its style sheets.
// Importable on its own as `@jade/core/design`, without the rest of core.

export const COLORS = {
  background: '#F6F6F3',
  surface: '#FFFFFF',
  border: '#E3E3DE',
  text: '#15171C',
  muted: '#5B616E',
  /** Jade, the brand colour (ADR 025): primary actions, the logo, progress. */
  primary: '#00A86B',
  /** A primary action under the pointer or the finger: `primary`, darker. */
  primaryPressed: '#009660',
  /** Text and icons on `primary`: deep ink, because white on jade is below 4.5:1. */
  onPrimary: '#04261B',
  /** Jade as text, links and focus rings on a light surface: a darker step, 5.4:1 on white. */
  accentText: '#007A4D',
  /** The selected item of a list or a toggle on a light surface. */
  selected: '#E3F5EE',
  selectedText: '#00704A',
  /** The brand mark. */
  brand: '#00A86B',
  /**
   * Inside a card, green means the correct answer and nothing else (ADR 025). An option the
   * user picked before the check is ink on a neutral surface.
   */
  choice: '#15171C',
  choiceSurface: '#ECEEF2',
  /** Always with a check icon and the word "Correct": colour is never the only signal. */
  correct: '#00A86B',
  correctSurface: '#EDF7F3',
  /** Always with an X icon and the words "Your answer". */
  wrong: '#B42318',
  wrongSurface: '#FDF1F0',
  warning: '#B45309',
  warningSurface: '#FDF6E9',
  /** The "Easy" rating, so it does not read as "Good" or as correct. */
  info: '#1F5FD1',
  /** Behind a dialog: `text` at 35% opacity. */
  scrim: '#15171C59',
  /** The frame of the app (ADR 025): a dark neutral rail and side panel around the work. */
  chromeDeep: '#141518',
  chrome: '#1D1F23',
  chromeRaised: '#292C31',
  chromeBorder: '#2F3238',
  onChrome: '#ECEDEF',
  onChromeMuted: '#9BA1AA',
  /** The selected item of the frame: jade at low strength on the dark surface. */
  chromeSelected: '#173A2D',
  onChromeSelected: '#7BE3B9',
  /** An error message on the dark frame. */
  onChromeWrong: '#FF9D94',
  /** The paper of the sticky notes. Ink (`text`) on any of them is above 12:1. */
  noteYellow: '#FFF1A8',
  noteGreen: '#D3F1DF',
  noteBlue: '#D9E9FB',
  notePink: '#FBD9E5',
  noteGray: '#E8EAEE',
  /** The paper of a notebook page and the ink of its pens (ADR 029). Black ink is `text`. */
  paper: '#FFFFFF',
  inkRed: '#D92D20',
  inkBlue: '#1F5FD1',
  inkGreen: '#00A86B',
  inkYellow: '#F5C400',
  inkPink: '#E0468A',
} as const;

export type ColorToken = keyof typeof COLORS;

/** The paper of each colour a sticky note can have (ADR 026). */
export const NOTE_PAPER = {
  yellow: 'noteYellow',
  green: 'noteGreen',
  blue: 'noteBlue',
  pink: 'notePink',
  gray: 'noteGray',
} as const satisfies Record<string, ColorToken>;

/** The colour of each ink a notebook page can hold (ADR 029). */
export const INK_PAINT = {
  ink: 'text',
  red: 'inkRed',
  blue: 'inkBlue',
  green: 'inkGreen',
  yellow: 'inkYellow',
  pink: 'inkPink',
} as const satisfies Record<string, ColorToken>;

/** Corner radii, in density-independent pixels. */
export const RADII = { small: 8, medium: 12, large: 16 } as const;

/** Used when the device has it; each app falls back to the system font. */
export const FONT_FAMILY = 'Inter';

/** Android only: the smallest touch target, in density-independent pixels. */
export const MIN_TOUCH_TARGET = 44;
