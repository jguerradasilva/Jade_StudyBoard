// The ink of a notebook page (MVP 4, ADR 029): what the pen, the highlighter and the eraser do
// to the strokes of a page. Everything is in units of the sheet (ADR 026), so both apps draw
// the same page; they only turn pointer positions into sheet units and strokes into paths.
import { STUDY_LIMITS, type InkColor, type InkTool, type Stroke } from '../schema/study';

export interface InkPoint {
  x: number;
  y: number;
}

/**
 * The sheet a page is written on. The text is set in these units too, so the ink stays over
 * the line it was drawn on whatever the width of the screen.
 */
export const SHEET = {
  width: STUDY_LIMITS.sheetWidth,
  /** An empty page is about as tall as a sheet of paper. */
  minHeight: 1400,
  maxHeight: STUDY_LIMITS.maxSheetHeight,
  /** Free room kept under the lowest ink, so there is always somewhere to go on writing. */
  room: 500,
  padding: 48,
  fontSize: 24,
  lineHeight: 36,
} as const;

export const INK_SIZES = ['fine', 'medium', 'thick'] as const;
export type InkSize = (typeof INK_SIZES)[number];

/** The width of a line, in sheet units, for each tool and size. */
export const INK_WIDTHS: Record<InkTool, Record<InkSize, number>> = {
  pen: { fine: 3, medium: 6, thick: 10 },
  highlighter: { fine: 18, medium: 28, thick: 40 },
};

/** The highlighter lets the text under it show. */
export const HIGHLIGHTER_OPACITY = 0.4;

/** How far from the pointer the eraser reaches, in sheet units. */
export const ERASER_RADIUS = 14;

/** Points closer than this to the line between their neighbours are left out of a stroke. */
const SIMPLIFY_TOLERANCE = 1.2;
/** How many steps back the undo button remembers. */
const MAX_UNDO = 50;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Distance from `p` to the segment from `a` to `b`, squared. */
function segmentDistanceSquared(p: InkPoint, a: InkPoint, b: InkPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length, 0, 1);
  const x = a.x + along * dx - p.x;
  const y = a.y + along * dy - p.y;
  return x * x + y * y;
}

/** Ramer-Douglas-Peucker without recursion: a long stroke must not exhaust the stack. */
function simplify(points: InkPoint[], tolerance: number): InkPoint[] {
  if (points.length <= 2) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const limit = tolerance * tolerance;
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span;
    const a = points[from];
    const b = points[to];
    if (!a || !b) continue;
    let far = -1;
    let farthest = limit;
    for (let index = from + 1; index < to; index += 1) {
      const point = points[index];
      if (!point) continue;
      const distance = segmentDistanceSquared(point, a, b);
      if (distance > farthest) {
        farthest = distance;
        far = index;
      }
    }
    if (far === -1) continue;
    keep[far] = true;
    spans.push([from, far], [far, to]);
  }
  return points.filter((_, index) => keep[index]);
}

/** The points of a stroke as pairs. */
export function strokePoints(stroke: Stroke): InkPoint[] {
  const points: InkPoint[] = [];
  for (let index = 0; index + 1 < stroke.points.length; index += 2) {
    const x = stroke.points[index];
    const y = stroke.points[index + 1];
    if (x !== undefined && y !== undefined) points.push({ x, y });
  }
  return points;
}

/**
 * Turns the path the pointer took into a stroke to store: on the sheet, in whole units, without
 * the points a straight run does not need. Null when there is nothing to draw.
 */
export function makeStroke(
  tool: InkTool,
  color: InkColor,
  size: InkSize,
  path: readonly InkPoint[],
): Stroke | null {
  const onSheet: InkPoint[] = [];
  for (const point of path) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const next = {
      x: Math.round(clamp(point.x, 0, SHEET.width)),
      y: Math.round(clamp(point.y, 0, SHEET.maxHeight)),
    };
    const last = onSheet[onSheet.length - 1];
    if (last && last.x === next.x && last.y === next.y) continue;
    onSheet.push(next);
  }
  if (onSheet.length === 0) return null;
  let tolerance = SIMPLIFY_TOLERANCE;
  let points = simplify(onSheet, tolerance);
  // A stroke that is still too long for a record loses detail until it fits.
  while (points.length > STUDY_LIMITS.maxPointsPerStroke) {
    tolerance *= 2;
    points = simplify(onSheet, tolerance);
  }
  return {
    tool,
    color,
    width: INK_WIDTHS[tool][size],
    points: points.flatMap((point) => [point.x, point.y]),
  };
}

/** False when the page holds as many strokes as a record may: the pen stops drawing. */
export function canDraw(strokes: readonly Stroke[]): boolean {
  return strokes.length < STUDY_LIMITS.maxStrokesPerPage;
}

function touches(stroke: Stroke, at: InkPoint, radius: number): boolean {
  const reach = radius + stroke.width / 2;
  const limit = reach * reach;
  const points = strokePoints(stroke);
  const first = points[0];
  if (!first) return false;
  if (points.length === 1) return segmentDistanceSquared(at, first, first) <= limit;
  for (let index = 0; index + 1 < points.length; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (a && b && segmentDistanceSquared(at, a, b) <= limit) return true;
  }
  return false;
}

/**
 * The strokes without those the eraser touches at a point: the eraser takes whole strokes. The
 * same list comes back when nothing was touched, so the caller can tell.
 */
export function eraseAt(strokes: Stroke[], at: InkPoint, radius: number = ERASER_RADIUS): Stroke[] {
  const left = strokes.filter((stroke) => !touches(stroke, at, radius));
  return left.length === strokes.length ? strokes : left;
}

/**
 * The eraser dragged from one point to another: it erases on the way too, so a fast drag does
 * not jump over a stroke between two positions of the pointer.
 */
export function eraseAlong(
  strokes: Stroke[],
  from: InkPoint,
  to: InkPoint,
  radius: number = ERASER_RADIUS,
): Stroke[] {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / radius));
  let left = strokes;
  for (let step = 1; step <= steps && left.length > 0; step += 1) {
    const along = step / steps;
    left = eraseAt(
      left,
      { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along },
      radius,
    );
  }
  return left;
}

/** The lowest point any stroke reaches, with the half width of its line. 0 for no ink. */
export function inkBottom(strokes: readonly Stroke[]): number {
  let bottom = 0;
  for (const stroke of strokes) {
    for (let index = 1; index < stroke.points.length; index += 2) {
      const y = stroke.points[index];
      if (y !== undefined) bottom = Math.max(bottom, y + stroke.width / 2);
    }
  }
  return bottom;
}

/**
 * How tall the sheet is, in its units: it grows under the lowest ink and under the text.
 * `textHeight` is how tall the app measured the text to be, in sheet units; text is never cut,
 * so a very long one makes the sheet taller than ink can reach.
 */
export function sheetHeight(strokes: readonly Stroke[], textHeight = 0): number {
  const ink = strokes.length === 0 ? 0 : Math.min(inkBottom(strokes) + SHEET.room, SHEET.maxHeight);
  return Math.ceil(Math.max(SHEET.minHeight, ink, textHeight));
}

function format(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/**
 * The stroke as SVG path data, in sheet units. Corners are rounded through the middle of each
 * segment, so handwriting does not look like a chain of straight lines.
 */
export function strokePath(stroke: Stroke): string {
  const points = strokePoints(stroke);
  const first = points[0];
  if (!first) return '';
  const start = `M${format(first.x)} ${format(first.y)}`;
  const second = points[1];
  // A dot: a line too short to see, which the round cap turns into a circle.
  if (!second) return `${start}l0.1 0`;
  const parts = [start];
  for (let index = 1; index + 1 < points.length; index += 1) {
    const point = points[index];
    const next = points[index + 1];
    if (!point || !next) continue;
    parts.push(
      `Q${format(point.x)} ${format(point.y)} ${format((point.x + next.x) / 2)} ${format((point.y + next.y) / 2)}`,
    );
  }
  const last = points[points.length - 1] ?? second;
  parts.push(`L${format(last.x)} ${format(last.y)}`);
  return parts.join('');
}

/** The ink of a page while it is edited, with the steps the user can take back. */
export interface InkHistory {
  strokes: Stroke[];
  past: Stroke[][];
  future: Stroke[][];
}

export function inkHistory(strokes: Stroke[]): InkHistory {
  return { strokes, past: [], future: [] };
}

/** A new state of the ink, after a stroke was drawn or erased. Nothing changes for the same list. */
export function changeInk(history: InkHistory, strokes: Stroke[]): InkHistory {
  if (strokes === history.strokes) return history;
  return { strokes, past: [...history.past, history.strokes].slice(-MAX_UNDO), future: [] };
}

export function undoInk(history: InkHistory): InkHistory {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    strokes: previous,
    past: history.past.slice(0, -1),
    future: [history.strokes, ...history.future],
  };
}

export function redoInk(history: InkHistory): InkHistory {
  const next = history.future[0];
  if (!next) return history;
  return {
    strokes: next,
    past: [...history.past, history.strokes],
    future: history.future.slice(1),
  };
}
