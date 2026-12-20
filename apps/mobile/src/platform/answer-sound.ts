// Plays the two sounds of a review on the phone (ADR 033). The sounds are core's, the same as
// on the desktop: each is written once to the cache of the app as a small WAV file and played
// from there. A review never waits for a sound and never fails because of one.
import { answerSoundWav, type AnswerSound } from '@jade/core';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';

const KINDS: readonly AnswerSound[] = ['correct', 'wrong'];
const players = new Map<AnswerSound, AudioPlayer>();
let modeSet = false;

function playerOf(kind: AnswerSound): AudioPlayer {
  const ready = players.get(kind);
  if (ready) return ready;
  const folder = new Directory(Paths.cache, 'sounds');
  if (!folder.exists) folder.create({ intermediates: true });
  const file = new File(folder, `answer-${kind}.wav`);
  // Written again on each run: a file left by an older version of the app is replaced.
  if (file.exists) file.delete();
  file.create();
  // A few kilobytes, written before the player opens the file.
  file.writeSync(answerSoundWav(kind));
  const player = createAudioPlayer({ uri: file.uri });
  players.set(kind, player);
  return player;
}

function setMode(): void {
  if (modeSet) return;
  modeSet = true;
  // Next to whatever else plays: music the user is studying to is not paused or lowered.
  void setAudioModeAsync({ interruptionMode: 'mixWithOthers' }).catch(() => undefined);
}

/** Gets both sounds ready, so the first answer does not wait for a file to be written. */
export function prepareAnswerSounds(): void {
  try {
    setMode();
    for (const kind of KINDS) playerOf(kind);
  } catch {
    // No sound on this phone; the review goes on without.
  }
}

export function playAnswerSound(kind: AnswerSound): void {
  try {
    setMode();
    const player = playerOf(kind);
    // A player that has played stays at its end: back to the start, then play.
    void player.seekTo(0).catch(() => undefined);
    player.play();
  } catch {
    // No sound on this phone; the review goes on without.
  }
}
