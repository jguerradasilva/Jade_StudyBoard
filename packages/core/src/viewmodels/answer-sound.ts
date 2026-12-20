// The two short sounds of a review (ADR 033): one for a right answer, one for a wrong one. They
// are made here, from a few sine notes, so both apps play the very same sounds and the app
// ships no audio file of anyone else's. Each app only hands the bytes to its player.
import type { ReviewState } from './review-session';

export type AnswerSound = 'correct' | 'wrong';

/** Samples a second. Enough for notes this low, and small: each sound is a few kilobytes. */
export const ANSWER_SOUND_SAMPLE_RATE = 22_050;

interface Note {
  /** Hertz. */
  frequency: number;
  /** Seconds from the start of the sound. */
  start: number;
  /** Seconds the note sounds, its fade included. */
  length: number;
  /** Loudest point of the note, from 0 to 1 of full scale. */
  peak: number;
}

const ATTACK_SECONDS = 0.012;
/** The share of a note, at its end, over which it fades to silence. */
const RELEASE_SHARE = 0.45;

/**
 * Right: two soft notes going up (E5, then A5). Wrong: two lower notes going down (E4, then
 * C4), quieter than the right ones: it tells, it does not scold.
 */
const NOTES: Record<AnswerSound, readonly Note[]> = {
  correct: [
    { frequency: 659.25, start: 0, length: 0.14, peak: 0.2 },
    { frequency: 880, start: 0.1, length: 0.22, peak: 0.2 },
  ],
  wrong: [
    { frequency: 329.63, start: 0, length: 0.16, peak: 0.15 },
    { frequency: 261.63, start: 0.13, length: 0.24, peak: 0.15 },
  ],
};

/** How loud a note is at `time` seconds into it, from 0 to 1: a quick rise, then a slow fall. */
function envelope(time: number, length: number): number {
  if (time < 0 || time >= length) return 0;
  const rise = Math.min(1, time / ATTACK_SECONDS);
  const releaseStart = length * (1 - RELEASE_SHARE);
  const fall = time <= releaseStart ? 1 : (length - time) / (length - releaseStart);
  // A decay under the whole note keeps it soft: a plucked sound, not a beep.
  return rise * fall * Math.exp(-3 * (time / length));
}

/** The samples of a sound, each from -1 to 1. */
export function answerSoundSamples(kind: AnswerSound): Float32Array {
  const notes = NOTES[kind];
  const seconds = Math.max(...notes.map((note) => note.start + note.length));
  const samples = new Float32Array(Math.ceil(seconds * ANSWER_SOUND_SAMPLE_RATE));
  for (const note of notes) {
    const first = Math.floor(note.start * ANSWER_SOUND_SAMPLE_RATE);
    const count = Math.floor(note.length * ANSWER_SOUND_SAMPLE_RATE);
    for (let index = 0; index < count && first + index < samples.length; index += 1) {
      const time = index / ANSWER_SOUND_SAMPLE_RATE;
      const wave = Math.sin(2 * Math.PI * note.frequency * time);
      samples[first + index] =
        (samples[first + index] ?? 0) + note.peak * envelope(time, note.length) * wave;
    }
  }
  return samples;
}

/** A sound as a WAV file: one channel, 16 bits a sample. What both apps play. */
export function answerSoundWav(kind: AnswerSound): Uint8Array {
  const samples = answerSoundSamples(kind);
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, ANSWER_SOUND_SAMPLE_RATE, true);
  view.setUint32(28, ANSWER_SOUND_SAMPLE_RATE * 2, true); // bytes a second
  view.setUint16(32, 2, true); // bytes a sample frame
  view.setUint16(34, 16, true); // bits a sample
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + index * 2, Math.round(clamped * 32_767), true);
  });
  return bytes;
}

/**
 * The sound a step of a review calls for, or null. A sound marks the moment an answer is
 * checked, going from the question to its answer: not the answer shown without a choice (there
 * is nothing to be right or wrong about), and not a checked answer the screen draws again or
 * comes back to.
 */
export function answerSoundFor(
  before: Pick<ReviewState, 'phase'> | null,
  after: Pick<ReviewState, 'phase' | 'wasCorrect'>,
): AnswerSound | null {
  if (before?.phase !== 'question') return null;
  if (after.phase !== 'answered' || after.wasCorrect === null) return null;
  return after.wasCorrect ? 'correct' : 'wrong';
}
