// The Pomodoro timer (MVP 4, ADR 025): the clock, its controls and the lengths. The timer is
// core's (`createPomodoroTimer`, the one the desktop uses) and belongs to the app, not to this
// screen: it keeps counting when the user leaves.
import {
  coreMessages,
  formatClock,
  POMODORO_FIELDS,
  pomodoroLengthsForm,
  readPomodoroLengths,
  type PomodoroSettings,
} from '@jade/core';
import { useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAppData } from '../../db/DatabaseProvider';
import { useT } from '../../i18n';
import { allowPomodoroNotice } from '../../platform/pomodoro';
import { Button, Field, Status } from '../../ui/controls';
import { COLORS, common, RADII, SPACING } from '../../ui/theme';

export function PomodoroScreen() {
  const text = useT();
  const m = text.pomodoro;
  const { pomodoro } = useAppData();
  const state = useSyncExternalStore(pomodoro.subscribe, pomodoro.getState);
  const [form, setForm] = useState(() => pomodoroLengthsForm(state.settings));
  const [note, setNote] = useState<{ kind: 'saved' | 'problem'; text: string } | null>(null);

  const phases = coreMessages().study.pomodoro.phases;
  const clock = formatClock(state.remainingSeconds);
  const done = state.totalSeconds === 0 ? 0 : 1 - state.remainingSeconds / state.totalSeconds;
  const labels: Record<keyof PomodoroSettings, string> = {
    focusMinutes: m.focusMinutes,
    shortBreakMinutes: m.shortBreakMinutes,
    longBreakMinutes: m.longBreakMinutes,
    roundsBeforeLongBreak: m.rounds,
  };

  const start = () => {
    // The first start asks for notifications, so the end of a phase is heard with the app away.
    // Allowed or not, the timer starts once the question is answered.
    void allowPomodoroNotice()
      .catch(() => false)
      .then(() => {
        pomodoro.start();
      });
  };
  const save = () => {
    const read = readPomodoroLengths(form);
    if (!read.ok) {
      setNote({ kind: 'problem', text: m.outOfRange(labels[read.field], read.min, read.max) });
      return;
    }
    pomodoro.saveSettings(read.settings);
    setNote({ kind: 'saved', text: m.saved });
  };

  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[common.card, styles.timer]}>
        <View style={styles.head}>
          <Text style={[styles.phase, state.phase !== 'focus' && styles.phaseBreak]}>
            {phases[state.phase]}
          </Text>
          <Text style={common.muted}>
            {m.round(state.round, state.settings.roundsBeforeLongBreak)}
          </Text>
        </View>
        <Text
          style={styles.clock}
          accessibilityRole="timer"
          accessibilityLabel={m.clockLabel(phases[state.phase], clock, m.status[state.status])}
        >
          {clock}
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${String(Math.round(done * 100))}%` }]} />
        </View>
        <View style={styles.actions}>
          {state.status === 'running' ? (
            <Button label={m.pause} kind="primary" style={styles.action} onPress={pomodoro.pause} />
          ) : (
            <Button
              label={state.status === 'paused' ? m.resume : m.start}
              kind="primary"
              style={styles.action}
              onPress={start}
            />
          )}
          <Button label={m.skip} style={styles.action} onPress={pomodoro.skip} />
          <Button label={m.reset} style={styles.action} onPress={pomodoro.reset} />
        </View>
        <Status>{m.today(state.finishedToday, state.focusMinutesToday)}</Status>
      </View>

      <View style={common.card}>
        <Text style={common.heading}>{m.lengths}</Text>
        {POMODORO_FIELDS.map((field) => (
          <Field
            key={field}
            label={labels[field]}
            keyboardType="number-pad"
            maxLength={3}
            value={form[field]}
            onChangeText={(value) => {
              setForm({ ...form, [field]: value });
              setNote(null);
            }}
          />
        ))}
        {note?.kind === 'problem' && (
          <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {note.text}
          </Text>
        )}
        {note?.kind === 'saved' && <Status>{note.text}</Status>}
        <Button label={m.save} onPress={save} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  timer: { alignItems: 'stretch', gap: SPACING.medium },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  phase: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.selectedText,
    backgroundColor: COLORS.selected,
  },
  phaseBreak: { color: COLORS.text, backgroundColor: COLORS.choiceSurface },
  clock: {
    fontSize: 72,
    fontWeight: '600',
    color: COLORS.text,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: COLORS.border,
  },
  fill: { height: 6, backgroundColor: COLORS.primary },
  actions: { flexDirection: 'row', gap: SPACING.small },
  action: { flex: 1, paddingHorizontal: SPACING.small },
  problem: {
    fontSize: 14,
    color: COLORS.wrong,
    backgroundColor: COLORS.wrongSurface,
    borderRadius: RADII.small,
    padding: SPACING.small,
  },
});
