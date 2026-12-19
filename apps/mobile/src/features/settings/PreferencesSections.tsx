// The model that drafts on this phone (F1) and the daily reminder (F21). Both belong to this
// device and are never synced (ADR 009); their rules and defaults are core's.
import {
  DRAFT_VIA,
  LOCALE_NAMES,
  LOCALES,
  setLanguage,
  setLocale,
  type Locale,
  draftViaLabels,
  setDraftVia,
  type DraftVia,
  DRAFT_MODEL_LABELS,
  DRAFT_MODELS,
  getDevicePreferences,
  interfaceLanguage,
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
import { systemLanguageTag, useT } from '../../i18n';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The language of the app (ADR 023): the phone's, or one chosen here, for this device only. */
export function LanguageSection() {
  const context = useDatabase();
  const text = useT();
  const [language, setChoice] = useState<Locale | 'system'>(
    () => getDevicePreferences(context).language ?? 'system',
  );
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.language.title}</Text>
      <Segmented
        legend={text.language.legend}
        value={language}
        choices={[
          ['system', text.language.followSystem] as const,
          ...LOCALES.map((locale) => [locale, LOCALE_NAMES[locale]] as const),
        ]}
        onChange={(choice) => {
          const chosen = choice === 'system' ? null : choice;
          setLanguage(context, chosen);
          setChoice(choice);
          setLocale(interfaceLanguage(context, systemLanguageTag()));
        }}
      />
      <Text style={common.muted}>{text.language.hint}</Text>
    </View>
  );
}

/** With the API key, or through the Claude chat by copy and paste (ADR 022). */
export function DraftViaSection({
  value,
  onChange,
}: {
  value: DraftVia;
  onChange: (value: DraftVia) => void;
}) {
  const context = useDatabase();
  const text = useT();
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.viaTitle}</Text>
      <Segmented
        legend={text.settings.viaLegend}
        value={value}
        choices={DRAFT_VIA.map((via) => [via, draftViaLabels()[via]] as const)}
        onChange={(via) => {
          onChange(setDraftVia(context, via).draftVia);
        }}
      />
      <Text style={common.muted}>
        {value === 'chat' ? text.settings.viaChat : text.settings.viaApi}
      </Text>
    </View>
  );
}

export function ModelSection() {
  const context = useDatabase();
  const [model, setModel] = useState(() => getDevicePreferences(context).draftModel);
  const text = useT();
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.modelTitle}</Text>
      <Text style={common.muted}>{text.settings.modelLead}</Text>
      <Segmented
        legend={text.settings.modelLegend}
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
  const text = useT();
  const [time, setTime] = useState(reminder.time);
  const [status, setStatus] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (next: ReminderPreference) => {
    setProblem(null);
    setStatus(null);
    if (next.enabled && !(await allowNotifications())) {
      setProblem(text.settings.notificationsOff);
      return;
    }
    const saved = setReminder(context, next).reminder;
    setStored(saved);
    setTime(saved.time);
    await scheduleReminder(context);
    setStatus(saved.enabled ? text.settings.reminderOn(saved.time) : text.settings.reminderOff);
  };

  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.reminderTitle}</Text>
      <View style={styles.row}>
        <Text style={[common.body, styles.grow]}>{text.settings.reminderSwitch}</Text>
        <Switch
          accessibilityLabel={text.settings.reminderTitle}
          value={reminder.enabled}
          onValueChange={(enabled) => void save({ ...reminder, enabled })}
        />
      </View>
      {reminder.enabled && (
        <View style={styles.row}>
          <View style={styles.grow}>
            <Field
              label={text.settings.reminderTime}
              placeholder="09:00"
              hint={text.settings.reminderHint}
              value={time}
              maxLength={5}
              keyboardType="numbers-and-punctuation"
              onChangeText={setTime}
            />
          </View>
          <Button
            label={text.settings.reminderSet}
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
