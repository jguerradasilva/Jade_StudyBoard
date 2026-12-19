// The daily reminder (F21) while the app is open: once a minute, core says whether a reminder is
// due, and the app shows it as a system notification. No Electron in this file.
import { takeDueReminder, type DbContext, type DueReminder } from '@jade/core';

export const REMINDER_CHECK_MS = 60_000;

export interface ReminderTimer {
  /** Checks now, then every `REMINDER_CHECK_MS`. */
  start: () => void;
  stop: () => void;
}

export function createReminderTimer(services: {
  context: DbContext;
  notify: (reminder: DueReminder) => void;
  reportError: (what: string, error: unknown) => void;
}): ReminderTimer {
  let timer: ReturnType<typeof setInterval> | null = null;
  const check = () => {
    try {
      const reminder = takeDueReminder(services.context);
      if (reminder) services.notify(reminder);
    } catch (error) {
      services.reportError('checking the daily reminder', error);
    }
  };
  return {
    start: () => {
      if (timer) return;
      check();
      timer = setInterval(check, REMINDER_CHECK_MS);
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
