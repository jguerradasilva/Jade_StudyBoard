// The Pomodoro timer while the app is open (ADR 025): the timer of core lives in the main
// process, so it keeps counting whatever the window shows, minimized included. This file moves
// it forward once a second while a phase runs, tells the window about every change and asks
// for a system notification when a phase ends. No Electron in this file.
import { pomodoroNotice, type PomodoroState, type PomodoroTimer } from '@jade/core';

export const POMODORO_TICK_MS = 1000;

export interface PomodoroRunner {
  start: () => void;
  stop: () => void;
}

export function createPomodoroRunner(services: {
  timer: PomodoroTimer;
  notify: (notice: { title: string; body: string }) => void;
  onState: (state: PomodoroState) => void;
  reportError: (what: string, error: unknown) => void;
}): PomodoroRunner {
  const { timer } = services;
  let interval: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  let finished = timer.getState().finishedCount;

  const tick = () => {
    try {
      timer.tick();
    } catch (error) {
      services.reportError('moving the Pomodoro timer', error);
    }
  };
  const follow = (state: PomodoroState) => {
    if (state.status === 'running' && !interval) interval = setInterval(tick, POMODORO_TICK_MS);
    if (state.status !== 'running' && interval) {
      clearInterval(interval);
      interval = null;
    }
    if (state.finishedCount > finished && state.lastFinished) {
      services.notify(pomodoroNotice(state.lastFinished));
    }
    finished = state.finishedCount;
    services.onState(state);
  };

  return {
    start: () => {
      unsubscribe ??= timer.subscribe(follow);
    },
    stop: () => {
      unsubscribe?.();
      unsubscribe = null;
      if (interval) clearInterval(interval);
      interval = null;
    },
  };
}
