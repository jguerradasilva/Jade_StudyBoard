import { describe, expect, it } from 'vitest';

import { STUDY_LIMITS, strokeSchema, type Stroke } from '../schema/study';
import {
  canDraw,
  changeInk,
  eraseAlong,
  eraseAt,
  inkBottom,
  inkHistory,
  makeStroke,
  redoInk,
  SHEET,
  sheetHeight,
  strokePath,
  strokePoints,
  undoInk,
} from './ink';

function line(from: [number, number], to: [number, number], width = 6): Stroke {
  return { tool: 'pen', color: 'ink', width, points: [...from, ...to] };
}

describe('makeStroke', () => {
  it('stores whole sheet units and the width of the tool and size', () => {
    const stroke = makeStroke('highlighter', 'yellow', 'medium', [
      { x: 10.4, y: 20.6 },
      { x: 300.2, y: 21.1 },
    ]);
    expect(stroke).toEqual({
      tool: 'highlighter',
      color: 'yellow',
      width: 28,
      points: [10, 21, 300, 21],
    });
  });

  it('keeps the stroke on the sheet', () => {
    const stroke = makeStroke('pen', 'ink', 'fine', [
      { x: -50, y: -3 },
      { x: 5000, y: 90_000 },
    ]);
    expect(stroke?.points).toEqual([0, 0, SHEET.width, SHEET.maxHeight]);
  });

  it('drops the points a straight run does not need, and keeps the corners', () => {
    const path = [];
    for (let x = 0; x <= 400; x += 2) path.push({ x, y: 100 });
    for (let y = 100; y <= 500; y += 2) path.push({ x: 400, y });
    const stroke = makeStroke('pen', 'blue', 'medium', path);
    expect(stroke?.points).toEqual([0, 100, 400, 100, 400, 500]);
  });

  it('makes a dot of a tap, and nothing of an empty or unreadable path', () => {
    expect(makeStroke('pen', 'ink', 'thick', [{ x: 5, y: 5 }])?.points).toEqual([5, 5]);
    expect(
      makeStroke('pen', 'ink', 'thick', [
        { x: 5.2, y: 5.1 },
        { x: 4.9, y: 5.3 },
      ])?.points,
    ).toEqual([5, 5]);
    expect(makeStroke('pen', 'ink', 'fine', [])).toBeNull();
    expect(makeStroke('pen', 'ink', 'fine', [{ x: Number.NaN, y: 4 }])).toBeNull();
  });

  it('always fits the schema of a stroke, however long the scribble', () => {
    const path = [];
    // A zigzag where every point is a corner.
    for (let step = 0; step < 6000; step += 1) {
      path.push({ x: (step * 7) % 1000, y: step % 2 === 0 ? 0 : 900 + (step % 50) });
    }
    const stroke = makeStroke('pen', 'red', 'fine', path);
    expect(stroke).not.toBeNull();
    expect(strokeSchema.safeParse(stroke).success).toBe(true);
    expect((stroke?.points.length ?? 0) / 2).toBeLessThanOrEqual(STUDY_LIMITS.maxPointsPerStroke);
  });
});

describe('eraseAt', () => {
  const strokes = [line([100, 100], [300, 100]), line([100, 400], [300, 400])];

  it('takes the whole stroke the eraser touches', () => {
    expect(eraseAt(strokes, { x: 200, y: 108 })).toEqual([strokes[1]]);
  });

  it('reaches as far as its radius and half the width of the line', () => {
    const wide = [line([100, 100], [300, 100], 40)];
    expect(eraseAt(wide, { x: 200, y: 130 }, 12)).toEqual([]);
    expect(eraseAt(wide, { x: 200, y: 140 }, 12)).toBe(wide);
  });

  it('does not reach past the ends of a line, and erases a dot', () => {
    expect(eraseAt(strokes, { x: 340, y: 100 })).toBe(strokes);
    const dot: Stroke[] = [{ tool: 'pen', color: 'ink', width: 6, points: [50, 50] }];
    expect(eraseAt(dot, { x: 55, y: 55 })).toEqual([]);
  });

  it('gives the same list back when nothing was touched', () => {
    expect(eraseAt(strokes, { x: 900, y: 900 })).toBe(strokes);
  });
});

describe('eraseAlong', () => {
  it('erases what lies between two positions of a fast drag', () => {
    const strokes = [line([500, 0], [500, 300]), line([900, 0], [900, 300])];
    expect(eraseAt(eraseAt(strokes, { x: 100, y: 150 }), { x: 700, y: 150 })).toBe(strokes);
    expect(eraseAlong(strokes, { x: 100, y: 150 }, { x: 700, y: 150 })).toEqual([strokes[1]]);
    expect(eraseAlong(strokes, { x: 100, y: 600 }, { x: 700, y: 600 })).toBe(strokes);
  });
});

describe('the sheet', () => {
  it('is as tall as a sheet of paper when empty', () => {
    expect(inkBottom([])).toBe(0);
    expect(sheetHeight([])).toBe(SHEET.minHeight);
  });

  it('grows under the lowest ink and under the text, up to its limit', () => {
    const low = [line([10, 10], [10, 2000], 10)];
    expect(inkBottom(low)).toBe(2005);
    expect(sheetHeight(low)).toBe(2005 + SHEET.room);
    expect(sheetHeight(low, 4000.2)).toBe(4001);
    expect(sheetHeight([line([0, 0], [0, SHEET.maxHeight])])).toBe(SHEET.maxHeight);
    // Text is never cut: a very long one goes past where ink can reach.
    expect(sheetHeight([], SHEET.maxHeight + 360)).toBe(SHEET.maxHeight + 360);
  });

  it('stops the pen when the page is full of strokes', () => {
    const one = line([0, 0], [1, 1]);
    expect(canDraw([one])).toBe(true);
    expect(canDraw(new Array<Stroke>(STUDY_LIMITS.maxStrokesPerPage).fill(one))).toBe(false);
  });
});

describe('strokePath', () => {
  it('draws a dot, a line and a rounded run', () => {
    expect(strokePath({ tool: 'pen', color: 'ink', width: 6, points: [5, 7] })).toBe('M5 7l0.1 0');
    expect(strokePath(line([0, 0], [10, 20]))).toBe('M0 0L10 20');
    expect(
      strokePath({ tool: 'pen', color: 'ink', width: 6, points: [0, 0, 10, 0, 10, 15, 30, 15] }),
    ).toBe('M0 0Q10 0 10 7.5Q10 15 20 15L30 15');
  });

  it('reads the points back as pairs', () => {
    expect(strokePoints(line([1, 2], [3, 4]))).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ]);
  });
});

describe('undo and redo', () => {
  const a = [line([0, 0], [1, 1])];
  const b = [...a, line([5, 5], [6, 6])];

  it('takes a step back and gives it again', () => {
    let history = changeInk(changeInk(inkHistory([]), a), b);
    history = undoInk(history);
    expect(history.strokes).toBe(a);
    history = undoInk(history);
    expect(history.strokes).toEqual([]);
    expect(undoInk(history)).toBe(history);
    history = redoInk(redoInk(history));
    expect(history.strokes).toBe(b);
    expect(redoInk(history)).toBe(history);
  });

  it('forgets what was undone once something new is drawn', () => {
    const history = changeInk(undoInk(changeInk(changeInk(inkHistory([]), a), b)), []);
    expect(history.future).toEqual([]);
    expect(undoInk(history).strokes).toBe(a);
  });

  it('does not count an eraser that touched nothing as a step', () => {
    const history = changeInk(inkHistory([]), a);
    expect(changeInk(history, eraseAt(a, { x: 900, y: 900 }))).toBe(history);
  });
});
