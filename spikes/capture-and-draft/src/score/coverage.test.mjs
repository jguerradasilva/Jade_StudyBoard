import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureFromPastedText } from '../shared/linearize.mjs';
import { normalize, parseChecklist, scoreCoverage } from './coverage.mjs';

test('normalize ignores case, punctuation and spacing', () => {
  assert.equal(normalize('  “Caching”,   it’s FAST!  '), 'caching it s fast');
});

test('parseChecklist reads comments and the [back] prefix', () => {
  const list = parseChecklist('# comment\n\nFirst sentence.\n[back] Second sentence.\n');
  assert.deepEqual(list, [
    { text: 'First sentence.', back: false },
    { text: 'Second sentence.', back: true },
  ]);
});

test('scoreCoverage finds exact, fuzzy and missing sentences', () => {
  const capture = captureFromPastedText(
    'The cache stores a prefix of the prompt for five minutes.\n\n' +
      'A cache read costs a fraction of the normal input price and is reported in usage.',
  );
  capture.frames[0].result.blocks[1].hidden = true;
  capture.frames[0].result.blocks[1].hiddenReason = 'backface';
  const score = scoreCoverage(
    capture,
    parseChecklist(
      [
        'the cache stores a prefix of the prompt',
        '[back] A cache read costs a fraction of the normal input price',
        'A cache read costs a fraction of the normal input price and is always reported in usage.',
        'This sentence is not in the page at all.',
      ].join('\n'),
    ),
  );
  assert.deepEqual(
    score.lines.map((line) => line.status),
    ['exact', 'exact', 'missing', 'missing'],
  );
  assert.equal(score.found, 2);
  assert.equal(score.backFound, 1);
  assert.equal(score.backFlaggedHidden, 1);
});

test('a sentence split across blocks still counts', () => {
  const capture = captureFromPastedText('Prompt caching is\n\na prefix match.');
  const score = scoreCoverage(capture, parseChecklist('Prompt caching is a prefix match.'));
  assert.equal(score.lines[0].status, 'exact');
  assert.equal(score.lines[0].hidden, null);
});
