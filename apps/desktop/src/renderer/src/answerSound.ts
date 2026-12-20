// Plays the two sounds of a review (ADR 033). The samples come from core, the same on both
// apps; here they only go to the sound output of the page.
import { ANSWER_SOUND_SAMPLE_RATE, answerSoundSamples, type AnswerSound } from '@jade/core';

let output: AudioContext | null = null;
const buffers = new Map<AnswerSound, AudioBuffer>();

export function playAnswerSound(kind: AnswerSound): void {
  try {
    output ??= new AudioContext();
    let buffer = buffers.get(kind);
    if (!buffer) {
      const samples = answerSoundSamples(kind);
      buffer = output.createBuffer(1, samples.length, ANSWER_SOUND_SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);
      buffers.set(kind, buffer);
    }
    const source = output.createBufferSource();
    source.buffer = buffer;
    source.connect(output.destination);
    source.start();
  } catch {
    // A computer without sound output: the review goes on without its sounds.
  }
}
