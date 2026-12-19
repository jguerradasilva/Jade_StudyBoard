# 029. Notebook pages: text and ink on one sheet

- Status: accepted
- Date: 2026-12-19
- Brief reference: MVP 4 (ADR 025); ADR 002, ADR 026

## Context

ADR 025 puts a notebook in the suite: pages of text with a pen, a highlighter and an eraser,
"the basics of a note-taking app". ADR 026 already stores a page as a study item with a title,
a text and strokes on a 1000-unit-wide sheet. What is left to decide is how text and ink sit
together, what the tools do, and how each app draws.

## Decision

**One sheet for text and ink.** A page is a sheet 1000 units wide (ADR 026). The text is set in
the same units as the ink: 24-unit type, 36-unit lines, a 48-unit margin. Each app scales the
whole sheet to its width, so a line of ink stays over the words it marks at any window size and
on the phone. The sheet starts 1400 units tall and grows under the text and under the lowest
ink, with 500 units of free room; ink stops at 20,000 units, text is never cut.

**The rules are in core** (`viewmodels/ink.ts`, `viewmodels/notebook.ts`), the same for both
apps:

- **Tools.** Text, pen, highlighter, eraser. Pen and highlighter have six colours and three
  widths each, and each remembers its own. The highlighter is drawn at 40% strength.
- **A stroke** is the path the pointer took, kept on the sheet, in whole units, without the
  points a straight run does not need (Ramer-Douglas-Peucker, 1.2 units; more for a stroke that
  would pass 2000 points). Corners are rounded when it is drawn, not when it is stored.
- **The eraser takes whole strokes**, the ones it touches along the drag. Erasing part of a
  stroke would mean splitting records; this is the simpler rule, and undo covers a mistake.
- **Undo and redo** cover the ink of the open page, 50 steps, until the page is closed. The
  text fields keep the undo of the system.
- **Saving.** A page is saved a moment after the last change and when it is left. Only what
  changed is written, and an unchanged page keeps its `updatedAt`, so opening a page never wins
  a merge.
- **Limits.** 1500 strokes a page, as ADR 026 set. At the limit the pen stops and the app says
  to add a page.

**Drawing.** The desktop draws the ink as SVG over a text area, sized with CSS container units.
Android draws it with `react-native-svg` (MIT, the version Expo SDK 58 names) over a text
input, and reads the finger with the gesture responder of React Native. With a drawing tool
chosen, one finger draws and two fingers scroll.

## Alternatives

- **Free canvas, text boxes placed anywhere.** Closer to a full note-taking app, and far more
  to build and to sync. Not what "the basics" asks for.
- **Ink stored as an image.** Smaller code, but it cannot be erased by stroke, does not scale,
  and two devices could not merge it even in principle.
- **A web view on Android holding the desktop editor.** One implementation, but the text input,
  the keyboard and the accessibility of the phone would all go through a bridge.
- **Rich text (bold, lists, headings).** Left out: the page is plain text plus ink.

## Consequences

- `react-native-svg` is a new native module: the Android app needs a new build before the
  notebook works on a device.
- The sheet has the same line height everywhere, but each system has its own font, so a long
  paragraph can wrap at a different word on the phone than on the desktop. Ink drawn over the
  third line of a paragraph is still over the third line, possibly over other words. Text
  written with its own line breaks (lists, short notes) is not affected.
- A page is one record and merges as a whole (ADR 026): ink added on one device and text
  edited on another between two syncs keeps only the later save.
- No pressure sensitivity, no shapes, no lasso, no images on a page.
- Android scrolling with two fingers while drawing has not been tried on a device yet.
