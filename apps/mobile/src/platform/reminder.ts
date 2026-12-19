// The daily reminder (F21) as local notifications. The app cannot check the cards while it is
// closed, so it schedules a week of reminders ahead with the counts core plans, and plans them
// again each time it opens or goes to the background. Nothing leaves the phone.
import { planReminders, REMINDER_DAYS_AHEAD, type DbContext } from '@jade/core';
import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { t } from '../i18n';

const CHANNEL = 'daily-review';
const identifier = (day: number) => `daily-review-${String(day)}`;
/** Earlier versions scheduled one reminder under this name. */
const OLD_IDENTIFIER = 'daily-review';

/** Asks for permission to post notifications. True when the phone allows them. */
export async function allowNotifications(): Promise<boolean> {
  await setNotificationChannelAsync(CHANNEL, {
    name: t().settings.reminderChannel,
    importance: AndroidImportance.DEFAULT,
  });
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  return (await requestPermissionsAsync()).granted;
}

/** Replaces the scheduled reminders with the ones core plans now, if any and if allowed. */
export async function scheduleReminder(context: DbContext): Promise<void> {
  await cancelScheduledNotificationAsync(OLD_IDENTIFIER);
  for (let day = 0; day < REMINDER_DAYS_AHEAD; day += 1) {
    await cancelScheduledNotificationAsync(identifier(day));
  }
  const planned = planReminders(context);
  if (planned.length === 0) return;
  if (!(await getPermissionsAsync()).granted) return;
  for (const [day, reminder] of planned.entries()) {
    await scheduleNotificationAsync({
      identifier: identifier(day),
      content: { title: reminder.title, body: reminder.body },
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: reminder.at, channelId: CHANNEL },
    });
  }
}
