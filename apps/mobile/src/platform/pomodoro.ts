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

interface Notice {
  title: string;
  body: string;
}

/** What the app last asked for: a notice at a moment, or none. */
let wanted: { at: Date; notice: Notice } | null = null;
let queue: Promise<void> = Promise.resolve();

/**
 * Brings the phone to what was last asked for. One at a time: each step waits on the phone
 * more than once, and a cancel that overtook a schedule would leave the old notice in place.
 */
function settle(): Promise<void> {
  const step = queue.then(async () => {
    // Read here, not when asked: a step that waited its turn applies the latest wish.
    const target = wanted;
    await cancelScheduledNotificationAsync(IDENTIFIER);
    if (!target) return;
    if (!(await getPermissionsAsync()).granted) return;
    await scheduleNotificationAsync({
      identifier: IDENTIFIER,
      content: { title: target.notice.title, body: target.notice.body },
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: target.at, channelId: CHANNEL },
    });
  });
  // A failed step does not stop the ones after it.
  queue = step.catch(() => undefined);
  return step;
}

/** Schedules the notice for the end of the running phase, in place of any earlier one. */
export function schedulePomodoroNotice(at: Date, notice: Notice): Promise<void> {
  wanted = { at, notice };
  return settle();
}

export function cancelPomodoroNotice(): Promise<void> {
  wanted = null;
  return settle();
}
