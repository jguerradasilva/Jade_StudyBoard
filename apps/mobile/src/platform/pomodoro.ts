// The end of a Pomodoro phase as a local notification, for when the app is not on screen: the
// app cannot count while it is in the background, so it schedules the notice for the moment the
// phase ends and takes it back when the phase is paused, skipped or reset. Nothing leaves the phone.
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

const CHANNEL = 'pomodoro';
const IDENTIFIER = 'pomodoro-end';

/** Asks for permission to post notifications. True when the phone allows them. */
export async function allowPomodoroNotice(): Promise<boolean> {
  await setNotificationChannelAsync(CHANNEL, {
    name: t().pomodoro.channel,
    importance: AndroidImportance.HIGH,
  });
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  return (await requestPermissionsAsync()).granted;
}

/** Schedules the notice for the end of the running phase, in place of any earlier one. */
export async function schedulePomodoroNotice(
  at: Date,
  notice: { title: string; body: string },
): Promise<void> {
  await cancelScheduledNotificationAsync(IDENTIFIER);
  if (!(await getPermissionsAsync()).granted) return;
  await scheduleNotificationAsync({
    identifier: IDENTIFIER,
    content: { title: notice.title, body: notice.body },
    trigger: { type: SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
  });
}

export async function cancelPomodoroNotice(): Promise<void> {
  await cancelScheduledNotificationAsync(IDENTIFIER);
}
