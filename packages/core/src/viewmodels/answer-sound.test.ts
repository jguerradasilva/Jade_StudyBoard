import { describe, expect, it } from 'vitest';

import {
  ANSWER_SOUND_SAMPLE_RATE,
  answerSoundFor,
  answerSoundSamples,
  answerSoundWav,
} from './answer-sound';

const peakOf = (samples: Float32Array) => samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);

/** How often the wave crosses zero a second: goes with its pitch. */
function crossingsPerSecond(samples: Float32Array): number {
  let crossings = 0;
  for (let index = 1; index < samples.length; index += 1) {
    if ((samples[index - 1] ?? 0) < 0 !== (samples[index] ?? 0) < 0) crossings += 1;
  }
  return crossings / (samples.length / ANSWER_SOUND_SAMPLE_RATE);
}

describe('answer sounds (ADR 033)', () => {
  it('makes two short, quiet sounds, the wrong one lower and softer than the right one', () => {
    const correct = answerSoundSamples('correct');
    const wrong = answerSoundSamples('wrong');
    for (const samples of [correct, wrong]) {
      const seconds = samples.length / ANSWER_SOUND_SAMPLE_RATE;
      expect(seconds).toBeGreaterThan(0.2);
      expect(seconds).toBeLessThan(0.45);
      // Far from full scale: the sound sits under whatever else plays.
      expect(peakOf(samples)).toBeLessThan(0.25);
      expect(peakOf(samples)).toBeGreaterThan(0.05);
      // Starts and ends in silence: no click.
      expect(Math.abs(samples[0] ?? 1)).toBeLessThan(0.001);
      expect(Math.abs(samples.at(-1) ?? 1)).toBeLessThan(0.005);
    }
    expect(peakOf(wrong)).toBeLessThan(peakOf(correct));
    expect(crossingsPerSecond(wrong)).toBeLessThan(crossingsPerSecond(correct) / 2);
  });

  it('rises for a right answer and falls for a wrong one', () => {
    const halves = (samples: Float32Array) => {
      const middle = Math.floor(samples.length / 2);
      return [samples.slice(0, middle), samples.slice(middle)] as const;
    };
    const [correctStart, correctEnd] = halves(answerSoundSamples('correct'));
    const [wrongStart, wrongEnd] = halves(answerSoundSamples('wrong'));
    expect(crossingsPerSecond(correctEnd)).toBeGreaterThan(crossingsPerSecond(correctStart));
    expect(crossingsPerSecond(wrongEnd)).toBeLessThan(crossingsPerSecond(wrongStart));
  });

  it('writes each sound as a small WAV file, the same every time', () => {
    for (const kind of ['correct', 'wrong'] as const) {
      const wav = answerSoundWav(kind);
      const view = new DataView(wav.buffer);
      const text = (offset: number) => String.fromCharCode(...wav.subarray(offset, offset + 4));
      expect(text(0)).toBe('RIFF');
      expect(text(8)).toBe('WAVE');
      expect(text(12)).toBe('fmt ');
      expect(text(36)).toBe('data');
      expect(view.getUint32(4, true)).toBe(wav.length - 8);
      expect(view.getUint16(20, true)).toBe(1);
      expect(view.getUint16(22, true)).toBe(1);
      expect(view.getUint32(24, true)).toBe(ANSWER_SOUND_SAMPLE_RATE);
      expect(view.getUint16(34, true)).toBe(16);
      expect(view.getUint32(40, true)).toBe(wav.length - 44);
      expect(wav.length - 44).toBe(answerSoundSamples(kind).length * 2);
      expect(wav.length).toBeLessThan(24_000);
      expect(answerSoundWav(kind)).toEqual(wav);
    }
    expect(answerSoundWav('correct')).not.toEqual(answerSoundWav('wrong'));
  });

  it('plays when an answer is checked, and only then', () => {
    const question = { phase: 'question' } as const;
    expect(answerSoundFor(question, { phase: 'answered', wasCorrect: true })).toBe('correct');
    expect(answerSoundFor(question, { phase: 'answered', wasCorrect: false })).toBe('wrong');
    // The answer shown without a choice is neither right nor wrong.
    expect(answerSoundFor(question, { phase: 'answered', wasCorrect: null })).toBeNull();
    // The same checked answer drawn again, a new question, a rating, the end: silence.
    expect(
      answerSoundFor({ phase: 'answered' }, { phase: 'answered', wasCorrect: true }),
    ).toBeNull();
    expect(answerSoundFor(null, { phase: 'question', wasCorrect: null })).toBeNull();
    expect(answerSoundFor({ phase: 'answered' }, { phase: 'rated', wasCorrect: true })).toBeNull();
    expect(answerSoundFor({ phase: 'rated' }, { phase: 'done', wasCorrect: null })).toBeNull();
    // A screen that opens on an answer already checked stays quiet.
    expect(answerSoundFor(null, { phase: 'answered', wasCorrect: true })).toBeNull();
  });
});
