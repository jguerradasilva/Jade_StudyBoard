// The model that drafts on this phone (F1), the daily reminder (F21) and the answer sounds
// (ADR 033). They belong to this device and are never synced (ADR 009); their rules and
// defaults are core's.
import {
  ClaudeError,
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
  setAnswerSounds,
  setDraftModel,
  setReminder,
  type ReminderPreference,
  PROVIDER_NAMES,
  PROVIDERS,
  setProvider,
  setProviderModel,
  type DevicePreferences,
  type ListedProvider,
  type Provider,
} from '@jade/core';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { listModels } from '../../platform/claude';
import { keyVaultOf } from '../../platform/key-vault';
import { playAnswerSound } from '../../platform/answer-sound';
import { allowNotifications, scheduleReminder } from '../../platform/reminder';
import { Button, Field, Segmented, Status } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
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

/** Who answers on this phone: Claude, ChatGPT or Gemini (ADR 028). */
export function ProviderSection({
  value,
  onChange,
}: {
  value: Provider;
  onChange: (preferences: DevicePreferences) => void;
}) {
  const context = useDatabase();
  const text = useT();
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.providerTitle}</Text>
      <Segmented
        legend={text.settings.providerLegend}
        value={value}
        choices={PROVIDERS.map((id) => [id, PROVIDER_NAMES[id].assistant] as const)}
        onChange={(provider) => {
          onChange(setProvider(context, provider));
        }}
      />
      <Text style={common.muted}>{text.settings.providerLead}</Text>
    </View>
  );
}

/** With the API key, or through the chat of the provider by copy and paste (ADR 022). */
export function DraftViaSection({
  provider,
  value,
  onChange,
}: {
  provider: Provider;
  value: DraftVia;
  onChange: (preferences: DevicePreferences) => void;
}) {
  const context = useDatabase();
  const text = useT();
  const { company, assistant } = PROVIDER_NAMES[provider];
  const labels = draftViaLabels(provider);
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.viaTitle(assistant)}</Text>
      <Segmented
        legend={text.settings.viaLegend(assistant)}
        value={value}
        choices={DRAFT_VIA.map((via) => [via, labels[via]] as const)}
        onChange={(via) => {
          onChange(setDraftVia(context, via));
        }}
      />
      <Text style={common.muted}>
        {value === 'chat' ? text.settings.viaChat(assistant) : text.settings.viaApi(company)}
      </Text>
    </View>
  );
}

/** The model of OpenAI or Gemini, picked from what the provider lists for the key (ADR 028). */
export function ListedModelSection({
  provider,
  model,
  onChange,
}: {
  provider: ListedProvider;
  /** The model in use. Null until one was picked. */
  model: string | null;
  onChange: (preferences: DevicePreferences) => void;
}) {
  const context = useDatabase();
  const text = useT();
  const [models, setModels] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setProblem(null);
    try {
      const key = await keyVaultOf(provider).read();
      if (key === null) {
        setProblem(text.settings.modelNeedsKey);
        return;
      }
      const listed = await listModels(key, provider);
      if (listed.length === 0) setProblem(text.settings.noModels);
      else setModels(listed);
    } catch (error) {
      setProblem(error instanceof ClaudeError ? error.message : text.settings.modelsFailed);
    } finally {
      setLoading(false);
    }
  };

  // A model chosen before and no longer listed stays on show, so the choice is not lost.
  const options = models && model !== null && !models.includes(model) ? [model, ...models] : models;
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.modelTitle}</Text>
      <Text style={common.muted}>
        {text.settings.listedModelLead(PROVIDER_NAMES[provider].company)}
      </Text>
      <Text style={common.body}>
        {model === null ? text.settings.modelNone : text.settings.modelNow(model)}
      </Text>
      {options ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={text.settings.modelLegend}>
          {options.map((id) => (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityState={{ checked: id === model }}
              onPress={() => {
                onChange(setProviderModel(context, provider, id));
              }}
              style={[styles.option, id === model && styles.optionChosen]}
            >
              <Text style={common.body}>{id}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Button
          label={text.settings.chooseModel}
          busy={loading}
          disabled={loading}
          onPress={() => void load()}
        />
      )}
      {problem !== null && (
        <Text style={styles.problem} accessibilityRole="alert">
          {problem}
        </Text>
      )}
      <Text style={common.muted}>{text.settings.modelUntested}</Text>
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

/** The sounds of a right and of a wrong answer in a review (ADR 033), for this phone. */
export function AnswerSoundsSection() {
  const context = useDatabase();
  const [enabled, setEnabled] = useState(() => getDevicePreferences(context).answerSounds);
  const text = useT();
  return (
    <View style={common.card}>
      <Text style={common.heading}>{text.settings.soundsTitle}</Text>
      <View style={styles.row}>
        <Text style={[common.body, styles.grow]}>{text.settings.soundsSwitch}</Text>
        <Switch
          accessibilityLabel={text.settings.soundsTitle}
          value={enabled}
          onValueChange={(next) => {
            setEnabled(setAnswerSounds(context, next).answerSounds);
            // Turning them on plays one, so the user hears what was switched on.
            if (next) playAnswerSound('correct');
          }}
        />
      </View>
      <Text style={common.muted}>{text.settings.soundsHint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  grow: { flex: 1 },
  problem: { color: COLORS.wrong, fontSize: 14 },
  option: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: SPACING.small,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.small,
    marginTop: SPACING.small,
  },
  optionChosen: { borderColor: COLORS.primary, borderWidth: 2 },
});
