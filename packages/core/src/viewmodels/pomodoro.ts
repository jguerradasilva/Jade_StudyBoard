// The Pomodoro timer (MVP 4, ADR 025): focus periods with short breaks between them and a long
// break after a few. It counts against a deadline, not against ticks, so a timer that was not
// looked at (a closed laptop, a phone in a pocket) still ends on time. Only a focus period that
// ran to its end is recorded, as a study log (ADR 026); the lengths are a choice of this device.
import { z } from 'zod';

import type { DbContext } from '../db/database';
import { getSetting, setSetting } from '../db/repositories/settings';
import { appendStudyLog, listStudyLogs } from '../db/repositories/study';
import { coreMessages } from '../i18n/index';
import { localDateOf } from '../scheduling/day';
import { STUDY_LIMITS } from '../schema/study';
import { createStore, type ReadableStore } from './store';

export const POMODORO_PHASES = ['focus', 'shortBreak', 'longBreak'] as const;
export type PomodoroPhase = (typeof POMODORO_PHASES)[number];

export interface PomodoroSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  /** Focus periods before the long break. */
  roundsBeforeLongBreak: number;
}

export const POMODORO_DEFAULTS: PomodoroSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  roundsBeforeLongBreak: 4,
};

export const POMODORO_LIMITS = {
  focusMinutes: { min: 1, max: STUDY_LIMITS.maxPomodoroMinutes },
  shortBreakMinutes: { min: 1, max: 60 },
  longBreakMinutes: { min: 1, max: 120 },
  roundsBeforeLongBreak: { min: 2, max: 12 },
} as const satisfies Record<keyof PomodoroSettings, { min: number; max: number }>;

const within = (limits: { min: number; max: number }) =>
  z.number().int().min(limits.min).max(limits.max);

export const pomodoroSettingsSchema = z.strictObject({
  focusMinutes: within(POMODORO_LIMITS.focusMinutes),
  shortBreakMinutes: within(POMODORO_LIMITS.shortBreakMinutes),
  longBreakMinutes: within(POMODORO_LIMITS.longBreakMinutes),
  roundsBeforeLongBreak: within(POMODORO_LIMITS.roundsBeforeLongBreak),
});

const KEY_SETTINGS = 'device.pomodoro';
const MINUTE_MS = 60_000;

export function getPomodoroSettings(context: DbContext): PomodoroSettings {
  return getSetting(context, KEY_SETTINGS, pomodoroSettingsSchema) ?? POMODORO_DEFAULTS;
}

/** The lengths as typed in a form. */
export type PomodoroLengthsForm = Record<keyof PomodoroSettings, string>;

export const POMODORO_FIELDS = [
  'focusMinutes',
  'shortBreakMinutes',
  'longBreakMinutes',
  'roundsBeforeLongBreak',
] as const satisfies readonly (keyof PomodoroSettings)[];

export function pomodoroLengthsForm(settings: PomodoroSettings): PomodoroLengthsForm {
  return {
    focusMinutes: String(settings.focusMinutes),
    shortBreakMinutes: String(settings.shortBreakMinutes),
    longBreakMinutes: String(settings.longBreakMinutes),
    roundsBeforeLongBreak: String(settings.roundsBeforeLongBreak),
  };
}

/** The lengths a form holds, or its first field that is not a whole number within the limits. */
export function readPomodoroLengths(
  form: PomodoroLengthsForm,
):
  | { ok: true; settings: PomodoroSettings }
  | { ok: false; field: keyof PomodoroSettings; min: number; max: number } {
  const settings = { ...POMODORO_DEFAULTS };
  for (const field of POMODORO_FIELDS) {
    const text = form[field].trim();
    const value = /^\d{1,4}$/.test(text) ? Number.parseInt(text, 10) : Number.NaN;
    const { min, max } = POMODORO_LIMITS[field];
    if (!(value >= min && value <= max)) return { ok: false, field, min, max };
    settings[field] = value;
  }
  return { ok: true, settings };
}

export interface PomodoroState {
  phase: PomodoroPhase;
  status: 'idle' | 'running' | 'paused';
  /** Whole seconds left of the phase, rounded up: a phase with time left never shows 0. */
  remainingSeconds: number;
  totalSeconds: number;
  /** When the running phase ends. Null unless it is running. */
  deadline: string | null;
  /** The focus period of the round that is running or comes next, from 1. */
  round: number;
  settings: PomodoroSettings;
  /** Focus periods that ran to their end today, on any device, and their minutes. */
  finishedToday: number;
  focusMinutesToday: number;
  /** Goes up each time a phase runs to its end, with `lastFinished` naming it. */
  finishedCount: number;
  lastFinished: PomodoroPhase | null;
}

export interface PomodoroTimer extends ReadableStore<PomodoroState> {
  // Properties, not methods: a screen hands them to its buttons as they are.
  /** Starts the phase, or goes on after a pause. */
  start: () => void;
  pause: () => void;
  /** Back to the full length of the phase, stopped. */
  reset: () => void;
  /** On to the next phase, stopped. A focus period that is skipped is not recorded. */
  skip: () => void;
  /**
   * Brings the state up to now. The app calls it about once a second while a phase runs, and
   * when it comes back to the front. A phase whose time has passed ends here.
   */
  tick: () => void;
  /** New lengths: now for a phase that has not started, from the next phase otherwise. */
  saveSettings: (settings: PomodoroSettings) => void;
  /** Counts today's focus periods again, after a sync brought some from another device. */
  refresh: () => void;
}

/** What to tell the user when a phase ends, in the active language. */
export function pomodoroNotice(phase: PomodoroPhase): { title: string; body: string } {
  return coreMessages().study.pomodoro.finished[phase];
}

export function createPomodoroTimer(options: {
  context: DbContext;
  deviceId: string;
  /** Has the meaning of `Date.prototype.getTimezoneOffset`. Without it, the device's zone. */
  timezoneOffsetMinutes?: number;
}): PomodoroTimer {
  const { context, deviceId, timezoneOffsetMinutes } = options;
  let settings = getPomodoroSettings(context);
  let phase: PomodoroPhase = 'focus';
  let status: PomodoroState['status'] = 'idle';
  /** Length of the phase as it was when it started: a change of settings waits for the next. */
  let lengthMs = settings.focusMinutes * MINUTE_MS;
  /** Time left while the phase is not running. */
  let leftMs = lengthMs;
  let deadline: Date | null = null;
  /** Focus periods finished since the last long break. */
  let focusDone = 0;
  let finishedCount = 0;
  let lastFinished: PomodoroPhase | null = null;
  let today = { date: '', finished: 0, minutes: 0 };

  const now = () => context.clock.now();
  const lengthOf = (which: PomodoroPhase) =>
    (which === 'focus'
      ? settings.focusMinutes
      : which === 'shortBreak'
        ? settings.shortBreakMinutes
        : settings.longBreakMinutes) * MINUTE_MS;

  function countToday(): void {
    const date = localDateOf(now(), timezoneOffsetMinutes);
    let finished = 0;
    let minutes = 0;
    for (const log of listStudyLogs(context, 'pomodoro')) {
      if (localDateOf(new Date(log.at), timezoneOffsetMinutes) !== date) continue;
      finished += 1;
      minutes += log.data.minutes;
    }
    today = { date, finished, minutes };
  }

  function snapshot(): PomodoroState {
    const left = deadline ? Math.max(0, deadline.getTime() - now().getTime()) : leftMs;
    return {
      phase,
      status,
      remainingSeconds: Math.ceil(left / 1000),
      totalSeconds: Math.round(lengthMs / 1000),
      deadline: deadline?.toISOString() ?? null,
      round: Math.min(focusDone + 1, settings.roundsBeforeLongBreak),
      settings,
      finishedToday: today.finished,
      focusMinutesToday: today.minutes,
      finishedCount,
      lastFinished,
    };
  }

  function enter(next: PomodoroPhase): void {
    phase = next;
    status = 'idle';
    lengthMs = lengthOf(next);
    leftMs = lengthMs;
    deadline = null;
  }

  /** The phase after this one. Leaving a long break starts a new round. */
  function advance(countFocus: boolean): void {
    if (phase === 'focus') {
      if (countFocus) focusDone += 1;
      enter(focusDone >= settings.roundsBeforeLongBreak ? 'longBreak' : 'shortBreak');
      return;
    }
    if (phase === 'longBreak') focusDone = 0;
    enter('focus');
  }

  /** Ends the running phase if its time has passed, and says whether it did. */
  function settle(): boolean {
    if (status !== 'running' || !deadline || now().getTime() < deadline.getTime()) return false;
    const ended = phase;
    if (ended === 'focus') {
      appendStudyLog(context, {
        kind: 'pomodoro',
        data: { minutes: Math.round(lengthMs / MINUTE_MS), collectionId: null },
        deviceId,
        // The moment the period ended, even when the app only noticed later.
        at: deadline.toISOString(),
      });
    }
    advance(true);
    finishedCount += 1;
    lastFinished = ended;
    countToday();
    return true;
  }

  countToday();
  const store = createStore<PomodoroState>(snapshot());
  const publish = () => {
    if (localDateOf(now(), timezoneOffsetMinutes) !== today.date) countToday();
    store.set(snapshot());
  };

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    start() {
      settle();
      if (status !== 'running') {
        deadline = new Date(now().getTime() + leftMs);
        status = 'running';
      }
      publish();
    },
    pause() {
      settle();
      if (status === 'running' && deadline) {
        leftMs = deadline.getTime() - now().getTime();
        deadline = null;
        status = 'paused';
      }
      publish();
    },
    reset() {
      settle();
      enter(phase);
      publish();
    },
    skip() {
      // A phase that had just ended is already behind: there is nothing left to skip.
      if (!settle()) advance(false);
      publish();
    },
    tick() {
      settle();
      publish();
    },
    saveSettings(next) {
      settings = pomodoroSettingsSchema.parse(next);
      setSetting(context, KEY_SETTINGS, settings);
      settle();
      if (status === 'idle') enter(phase);
      publish();
    },
    refresh() {
      settle();
      countToday();
      publish();
    },
  };
}
