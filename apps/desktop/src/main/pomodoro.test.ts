import { createPomodoroTimer, type PomodoroState } from '@jade/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openDatabase, type OpenDatabase } from './database';
import { createPomodoroRunner } from './pomodoro';

let database: OpenDatabase | null = null;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-18T10:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
  database?.close();
  database = null;
});

function running() {
  database = openDatabase(':memory:');
  const timer = createPomodoroTimer({
    context: database.context,
    deviceId: 'dev_01JF0000000000000000000001',
  });
  const notices: { title: string; body: string }[] = [];
  const states: PomodoroState[] = [];
  const runner = createPomodoroRunner({
    timer,
    notify: (notice) => notices.push(notice),
    onState: (state) => states.push(state),
    reportError: (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
  });
  runner.start();
  return { timer, runner, notices, states };
}

describe('Pomodoro runner', () => {
  it('moves a running phase forward every second and notifies when it ends', () => {
    const { timer, notices, states } = running();
    timer.start();
    vi.advanceTimersByTime(3000);
    expect(states.at(-1)).toMatchObject({ status: 'running', remainingSeconds: 25 * 60 - 3 });
    expect(notices).toEqual([]);

    vi.advanceTimersByTime(25 * 60_000);
    expect(states.at(-1)).toMatchObject({ phase: 'shortBreak', status: 'idle', finishedToday: 1 });
    expect(notices).toEqual([{ title: 'Focus period finished', body: 'Time for a break.' }]);

    // A stopped timer is left alone: no state is sent while nothing moves.
    const sent = states.length;
    vi.advanceTimersByTime(60_000);
    expect(states).toHaveLength(sent);
  });

  it('stops moving on a pause and after it is stopped', () => {
    const { timer, runner, states } = running();
    timer.start();
    vi.advanceTimersByTime(2000);
    timer.pause();
    const paused = states.length;
    vi.advanceTimersByTime(10_000);
    expect(states).toHaveLength(paused);

    timer.start();
    runner.stop();
    const stopped = states.length;
    vi.advanceTimersByTime(10_000);
    expect(states).toHaveLength(stopped);
  });
});
