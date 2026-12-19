import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { scheduleReminder } from '../../platform/reminder';

/**
 * Keeps the scheduled reminder in step with the cards: when the app opens and each time it goes
 * to the background, after the user may have reviewed or added cards.
 */
export function useReminderSchedule(): void {
  const context = useDatabase();
  useEffect(() => {
    const update = () => {
      // A failure only means no reminder this time; the next change tries again.
      scheduleReminder(context).catch(() => undefined);
    };
    update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') update();
    });
    return () => {
      subscription.remove();
    };
  }, [context]);
}
