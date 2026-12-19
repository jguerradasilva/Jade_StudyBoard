import { describe, expect, it } from 'vitest';

import { listStudyLogs } from '../db/repositories/study';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import {
  createPomodoroTimer,
  getPomodoroSettings,
  POMODORO_DEFAULTS,
  pomodoroLengthsForm,
  pomodoroNotice,
  readPomodoroLengths,
  type PomodoroSettings,
} from './pomodoro';

const MINUTE = 60_000;
const UTC = 0;

function timer(settings?: Partial<PomodoroSettings>) {
  const test = createTestDatabase();
  const pomodoro = createPomodoroTimer({
    context: test.context,
    deviceId,
    timezoneOffsetMinutes: UTC,
  });
  if (settings) pomodoro.saveSettings({ ...POMODORO_DEFAULTS, ...settings });
  /** Runs the phase on show to its end. */
  const finish = () => {
    pomodoro.start();
    test.clock.advance(pomodoro.getState().remainingSeconds * 1000);
    pomodoro.tick();
  };
  return { ...test, pomodoro, finish };
}

describe('Pomodoro timer', () => {
  it('starts stopped, on a focus period of the default length', () => {
    const { pomodoro } = timer();
    expect(pomodoro.getState()).toMatchObject({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 25 * 60,
      totalSeconds: 25 * 60,
      deadline: null,
      round: 1,
      finishedToday: 0,
      focusMinutesToday: 0,
      finishedCount: 0,
      lastFinished: null,
    });
  });

  it('counts against a deadline, and a pause keeps the time left', () => {
    const { pomodoro, clock } = timer();
    pomodoro.start();
    expect(pomodoro.getState()).toMatchObject({ status: 'running' });
    expect(pomodoro.getState().deadline).toBe('2026-12-18T10:25:00.000Z');
    clock.advance(10 * MINUTE + 500);
    pomodoro.tick();
    // 14:59.5 left shows as 15:00: the clock never shows a second that has not passed yet.
    expect(pomodoro.getState().remainingSeconds).toBe(15 * 60);
    pomodoro.pause();
    clock.advance(60 * MINUTE);
    pomodoro.tick();
    expect(pomodoro.getState()).toMatchObject({
      status: 'paused',
      remainingSeconds: 15 * 60,
      deadline: null,
    });
    pomodoro.start();
    expect(pomodoro.getState().deadline).toBe('2026-12-18T11:25:00.000Z');
  });

  it('records a focus period that ran to its end, at the moment it ended', () => {
    const { pomodoro, clock, context } = timer();
    pomodoro.start();
    // The app was not looking for a while: the period still ended on time.
    clock.advance(40 * MINUTE);
    pomodoro.tick();
    expect(pomodoro.getState()).toMatchObject({
      phase: 'shortBreak',
      status: 'idle',
      remainingSeconds: 5 * 60,
      round: 2,
      finishedToday: 1,
      focusMinutesToday: 25,
      finishedCount: 1,
      lastFinished: 'focus',
    });
    expect(listStudyLogs(context, 'pomodoro')).toMatchObject([
      { at: '2026-12-18T10:25:00.000Z', deviceId, data: { minutes: 25, collectionId: null } },
    ]);
  });

  it('gives a long break after the last focus period of a round, then starts over', () => {
    const { pomodoro, finish, context } = timer({ roundsBeforeLongBreak: 2 });
    finish();
    expect(pomodoro.getState()).toMatchObject({ phase: 'shortBreak', round: 2 });
    finish();
    expect(pomodoro.getState()).toMatchObject({
      phase: 'focus',
      round: 2,
      lastFinished: 'shortBreak',
    });
    finish();
    expect(pomodoro.getState()).toMatchObject({ phase: 'longBreak', remainingSeconds: 15 * 60 });
    finish();
    expect(pomodoro.getState()).toMatchObject({
      phase: 'focus',
      round: 1,
      finishedCount: 4,
      lastFinished: 'longBreak',
    });
    // Breaks are not recorded.
    expect(listStudyLogs(context, 'pomodoro')).toHaveLength(2);
  });

  it('does not record a focus period that was skipped or reset', () => {
    const { pomodoro, clock, context } = timer();
    pomodoro.start();
    clock.advance(20 * MINUTE);
    pomodoro.reset();
    expect(pomodoro.getState()).toMatchObject({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 25 * 60,
    });
    pomodoro.start();
    clock.advance(24 * MINUTE);
    pomodoro.skip();
    expect(pomodoro.getState()).toMatchObject({ phase: 'shortBreak', status: 'idle', round: 1 });
    pomodoro.skip();
    expect(pomodoro.getState()).toMatchObject({ phase: 'focus', round: 1, finishedCount: 0 });
    expect(listStudyLogs(context, 'pomodoro')).toEqual([]);
  });

  it('ends a period whose time has passed before it skips', () => {
    const { pomodoro, clock, context } = timer();
    pomodoro.start();
    clock.advance(26 * MINUTE);
    // Skip arrives before any tick: the focus period counts, and the break is still ahead.
    pomodoro.skip();
    expect(pomodoro.getState()).toMatchObject({ phase: 'shortBreak', finishedToday: 1 });
    expect(listStudyLogs(context, 'pomodoro')).toHaveLength(1);
  });

  it('keeps new lengths on this device and applies them to a phase not started yet', () => {
    const { pomodoro, clock, context } = timer();
    pomodoro.saveSettings({ ...POMODORO_DEFAULTS, focusMinutes: 50 });
    expect(pomodoro.getState()).toMatchObject({ remainingSeconds: 50 * 60, totalSeconds: 50 * 60 });
    expect(getPomodoroSettings(context).focusMinutes).toBe(50);

    pomodoro.start();
    clock.advance(10 * MINUTE);
    pomodoro.saveSettings({ ...POMODORO_DEFAULTS, focusMinutes: 30, shortBreakMinutes: 10 });
    // The period that is running keeps its length; the break after it has the new one.
    expect(pomodoro.getState()).toMatchObject({ remainingSeconds: 40 * 60, totalSeconds: 50 * 60 });
    clock.advance(40 * MINUTE);
    pomodoro.tick();
    expect(pomodoro.getState()).toMatchObject({
      phase: 'shortBreak',
      remainingSeconds: 10 * 60,
      focusMinutesToday: 50,
    });
  });

  it('refuses lengths outside the limits', () => {
    const { pomodoro } = timer();
    expect(() => {
      pomodoro.saveSettings({ ...POMODORO_DEFAULTS, focusMinutes: 0 });
    }).toThrow();
    expect(() => {
      pomodoro.saveSettings({ ...POMODORO_DEFAULTS, roundsBeforeLongBreak: 1 });
    }).toThrow();
    expect(pomodoro.getState().settings).toEqual(POMODORO_DEFAULTS);
  });

  it('counts only the focus periods of the local day', () => {
    const { pomodoro, finish, clock } = timer();
    finish();
    expect(pomodoro.getState().finishedToday).toBe(1);
    clock.set('2026-12-19T00:05:00.000Z');
    pomodoro.tick();
    expect(pomodoro.getState()).toMatchObject({ finishedToday: 0, focusMinutesToday: 0 });
  });

  it('tells listeners about every change', () => {
    const { pomodoro } = timer();
    const seen: string[] = [];
    const stop = pomodoro.subscribe((state) => seen.push(state.status));
    pomodoro.start();
    pomodoro.pause();
    stop();
    pomodoro.start();
    expect(seen).toEqual(['running', 'paused']);
  });

  it('reads the lengths typed in a form', () => {
    const form = pomodoroLengthsForm(POMODORO_DEFAULTS);
    expect(form).toEqual({
      focusMinutes: '25',
      shortBreakMinutes: '5',
      longBreakMinutes: '15',
      roundsBeforeLongBreak: '4',
    });
    expect(readPomodoroLengths({ ...form, focusMinutes: ' 50 ' })).toEqual({
      ok: true,
      settings: { ...POMODORO_DEFAULTS, focusMinutes: 50 },
    });
    expect(readPomodoroLengths({ ...form, shortBreakMinutes: '0', longBreakMinutes: '' })).toEqual({
      ok: false,
      field: 'shortBreakMinutes',
      min: 1,
      max: 60,
    });
    for (const wrong of ['', '2.5', '-3', 'ten', '181']) {
      expect(readPomodoroLengths({ ...form, focusMinutes: wrong })).toMatchObject({
        ok: false,
        field: 'focusMinutes',
      });
    }
  });

  it('names what ended, for the notification', () => {
    expect(pomodoroNotice('focus')).toEqual({
      title: 'Focus period finished',
      body: 'Time for a break.',
    });
  });
});
