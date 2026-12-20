# 033. Answer sounds in a review

- Status: accepted
- Date: 2026-12-20
- Brief reference: MVP 5, F13 (review), ADR 002 (core boundary), ADR 009 (device preferences),
  ADR 027 (exam simulation), ADR 001 (licences)

## Context

The owner asked for a short sound of approval on a right answer and a short sound on a wrong
one, "without being too aggressive". Neither app made any sound of its own until now, and the
Android app had no library that plays audio.

## Decision

**The sounds are made by core.** Two sounds, each from two sine notes with a soft attack and a
decay: right goes up (E5, then A5), wrong goes down and lower (E4, then C4) and is quieter than
the right one. Each lasts about a third of a second and stays under a quarter of full scale.
`answerSoundSamples` gives the samples and `answerSoundWav` the same sound as a small WAV file
(one channel, 16 bits, 22.05 kHz, a few kilobytes). Making them in code means both apps play
the very same sounds, there is no audio file of anyone else's to license, and nothing is added
to the installers.

**When a sound plays is core's rule too** (`answerSoundFor`): as a review goes from the
question to its checked answer, and the answer was right or wrong. Not when the answer is shown
without a choice, not for a rating, and never in an exam simulation, which gives no feedback
until its report (ADR 027).

**Each app only plays.** The desktop hands the samples to the Web Audio output of its page.
Android writes each WAV file once to the app's cache and plays it with `expo-audio` (MIT, the
version of the Expo SDK in use), without asking for audio focus: music the user is studying to
is neither paused nor lowered. The library's configuration plugin is not used, so the app
declares no microphone permission; the library itself declares `MODIFY_AUDIO_SETTINGS`, which
Android grants without asking. A device with no sound output, or a failure of the player, is
ignored: a review never waits for a sound and never fails because of one.

**A device preference turns them off**: `answerSounds`, on by default, kept with the other
device preferences (ADR 009) and so never synced. Settings has the switch on both apps;
turning it on plays the right-answer sound once. There is no volume setting: the sounds are
quiet by construction and follow the volume of the system.

## Consequences

- How the sounds feel to the ear is **not verified** by the tests, which check their shape
  (length, loudness, pitch going up or down, silence at both ends) and when they play. The
  owner judges them; the notes and loudness are four numbers each in one file of core.
- Android needs a new build to get the audio library; a build made before this change has no
  answer sounds.
- The sounds follow the media volume on Android, also with the ringer silenced, as the sounds
  of other apps do. The switch in Settings is the way to silence them.
- A third sound, or a sound elsewhere (the end of a Pomodoro period, the end of a review),
  would reuse the same pieces. None is planned.
