// The model that drafts on this phone (F1) and the daily reminder (F21). Both belong to this
// device and are never synced (ADR 009); their rules and defaults are core's.
import {
  DRAFT_VIA,
  DRAFT_VIA_LABELS,
  setDraftVia,
  type DraftVia,
  DRAFT_MODEL_LABELS,
  DRAFT_MODELS,
  getDevicePreferences,
  setDraftModel,
  setReminder,
  type ReminderPreference,
} from '@jade/core';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { allowNotifications, scheduleReminder } from '../../platform/reminder';
import { Button, Field, Segmented, Status } from '../../ui/controls';
import { COLORS, common, SPACING } from '../../ui/theme';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** With the API key, or through the Claude chat by copy and paste (ADR 022). */
export function DraftViaSection({
  value,
  onChange,
}: {
  value: DraftVia;
  onChange: (value: DraftVia) => void;
}) {
  const context = useDatabase();
  return (
    <View style={common.card}>
      <Text style={common.heading}>How Jade asks Claude</Text>
      <Segmented
        legend="Ask Claude with"
        value={value}
        choices={DRAFT_VIA.map((via) => [via, DRAFT_VIA_LABELS[via]] as const)}
        onChange={(via) => {
          onChange(setDraftVia(context, via).draftVia);
        }}
      />
      <Text style={common.muted}>
        {value === 'chat'
          ? 'For each request Jade gives you a prompt to share with the Claude app; you paste the answer back. No API key and no cost beyond your Claude plan. Images are left out.'
          : 'Jade sends each request to the Claude API with your key. You pay Anthropic for what you use.'}
      </Text>
    </View>
  );
}

export function ModelSection() {
  const context = useDatabase();
  const [model, setModel] = useState(() => getDevicePreferences(context).draftModel);
  return (
    <View style={common.card}>
      <Text style={common.heading}>Model</Text>
      <Text style={common.muted}>
        Drafts cards on this phone. Your other devices keep their own.
      </Text>
      <Segmented
        legend="Model for drafting"
        value={model}
        choices={DRAFT_MODELS.map((value) => [value, DRAFT_MODEL_LABELS[value]] as const)}
        onChange={(value) => {
          setModel(setDraftModel(context, value).draftModel);
        }}
      />
    </View>
  );
}

export function ReminderSection() {
  const context = useDatabase();
  const [reminder, setStored] = useState(() => getDevicePreferences(context).reminder);
  const [time, setTime] = useState(reminder.time);
  const [status, setStatus] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (next: ReminderPreference) => {
    setProblem(null);
    setStatus(null);
    if (next.enabled && !(await allowNotifications())) {
      setProblem('Notifications are off for Jade Flashcards. Turn them on in the phone settings.');
      return;
    }
    const saved = setReminder(context, next).reminder;
    setStored(saved);
    setTime(saved.time);
    await scheduleReminder(context);
    setStatus(
      saved.enabled
        ? `Reminder set for ${saved.time} on days with cards to study.`
        : 'Reminder off.',
    );
  };

  return (
    <View style={common.card}>
      <Text style={common.heading}>Daily reminder</Text>
      <View style={styles.row}>
        <Text style={[common.body, styles.grow]}>Remind me when cards are waiting</Text>
        <Switch
          accessibilityLabel="Daily reminder"
          value={reminder.enabled}
          onValueChange={(enabled) => void save({ ...reminder, enabled })}
        />
      </View>
      {reminder.enabled && (
        <View style={styles.row}>
          <View style={styles.grow}>
            <Field
              label="Time"
              placeholder="09:00"
              hint="24-hour clock, for example 09:00 or 18:30."
              value={time}
              maxLength={5}
              keyboardType="numbers-and-punctuation"
              onChangeText={setTime}
            />
          </View>
          <Button
            label="Set"
            disabled={!TIME.test(time) || time === reminder.time}
            onPress={() => void save({ ...reminder, time })}
          />
        </View>
      )}
      {problem !== null && <Text style={styles.problem}>{problem}</Text>}
      {status !== null && <Status>{status}</Status>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  grow: { flex: 1 },
  problem: { color: COLORS.wrong, fontSize: 14 },
});
