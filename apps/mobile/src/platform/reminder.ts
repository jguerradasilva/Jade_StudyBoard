// The daily reminder (F21) as a local notification. The app cannot check the cards while it is
// closed, so it schedules the next reminder ahead with the count core plans, and schedules it
// again each time it opens or goes to the background. Nothing leaves the phone.
import { planReminder, type DbContext } from '@jade/core';
import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';

const CHANNEL = 'daily-review';
const IDENTIFIER = 'daily-review';

/** Asks for permission to post notifications. True when the phone allows them. */
export async function allowNotifications(): Promise<boolean> {
  await setNotificationChannelAsync(CHANNEL, {
    name: 'Daily review',
    importance: AndroidImportance.DEFAULT,
  });
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  return (await requestPermissionsAsync()).granted;
}

/** Replaces the scheduled reminder with the one core plans now, if any and if allowed. */
export async function scheduleReminder(context: DbContext): Promise<void> {
  await cancelScheduledNotificationAsync(IDENTIFIER);
  const planned = planReminder(context);
  if (planned === null) return;
  if (!(await getPermissionsAsync()).granted) return;
  await scheduleNotificationAsync({
    identifier: IDENTIFIER,
    content: { title: planned.title, body: planned.body },
    trigger: { type: SchedulableTriggerInputTypes.DATE, date: planned.at, channelId: CHANNEL },
  });
}
