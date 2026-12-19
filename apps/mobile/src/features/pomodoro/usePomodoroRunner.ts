import { pomodoroNotice } from '@jade/core';
import { useEffect } from 'react';
import { Alert, AppState } from 'react-native';

import { useAppData } from '../../db/DatabaseProvider';
import { notifyDataChanged, onDataChanged } from '../../db/changes';
import { t } from '../../i18n';
import { cancelPomodoroNotice, schedulePomodoroNotice } from '../../platform/pomodoro';

const TICK_MS = 1000;

/**
 * Keeps the Pomodoro timer moving while the app is open, whatever screen is on show: a tick a
 * second while a phase runs, and one when the app comes back to the front. The end of a phase
 * is said on screen when the app is in front, and by a scheduled notification when it is not.
 */
export function usePomodoroRunner(): void {
  const { pomodoro } = useAppData();
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    let finished = pomodoro.getState().finishedCount;
    let deadline = pomodoro.getState().deadline;
    /** False while catching up after the app was away: the notification already said it. */
    let announce = true;

    const follow = () => {
      const state = pomodoro.getState();
      if (state.status === 'running' && !interval) {
        interval = setInterval(() => {
          pomodoro.tick();
        }, TICK_MS);
      }
      if (state.status !== 'running' && interval) {
        clearInterval(interval);
        interval = null;
      }
      if (state.deadline !== deadline) {
        deadline = state.deadline;
        // A failure only means no notification; the screen still shows the end.
        if (state.deadline === null) cancelPomodoroNotice().catch(() => undefined);
        else {
          schedulePomodoroNotice(new Date(state.deadline), pomodoroNotice(state.phase)).catch(
            () => undefined,
          );
        }
      }
      const ended = state.finishedCount > finished;
      finished = state.finishedCount;
      if (ended) {
        if (state.lastFinished && announce) {
          const notice = pomodoroNotice(state.lastFinished);
          Alert.alert(notice.title, notice.body, [{ text: t().pomodoro.ok }]);
        }
        // A focus period was logged: the Board and the calendar on show count it.
        notifyDataChanged();
      }
    };

    const stop = pomodoro.subscribe(follow);
    follow();
    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      announce = false;
      pomodoro.tick();
      announce = true;
    });
    // A sync may have brought focus periods of another device.
    const stopData = onDataChanged(() => {
      pomodoro.refresh();
    });
    return () => {
      stop();
      stopData();
      appState.remove();
      if (interval) clearInterval(interval);
    };
  }, [pomodoro]);
}
