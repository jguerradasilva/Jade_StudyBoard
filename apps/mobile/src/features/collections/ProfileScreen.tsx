// The generation profile of a collection (screen 07, F3): what is sent with every draft request
// for it. The choices and the rules are core's: a save that breaks a rule comes back with the
// reason, and leaving with changes not saved asks first.
import {
  choicesOf,
  DIFFICULTY_LABELS,
  editGenerationProfile,
  EXPLANATION_LENGTH_LABELS,
  getCollection,
  languageChoices,
  LIMITS,
  QUESTION_LENGTH_LABELS,
  QUESTION_STYLE_LABELS,
  tidyProfile,
  type GenerationProfile,
} from '@jade/core';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { Message } from '../../ui/Message';
import { Button, Field, Issues, Segmented, Status } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { useConfirmLeave } from '../../ui/useConfirmLeave';

const OPTION_COUNTS = Array.from(
  { length: LIMITS.maxOptions - LIMITS.minOptions + 1 },
  (_, index) => [LIMITS.minOptions + index, String(LIMITS.minOptions + index)] as const,
);

export function ProfileScreen() {
  const context = useDatabase();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [stored, setStored] = useState(() => getCollection(context, id));
  const [form, setForm] = useState<GenerationProfile | null>(
    () => stored?.generationProfile ?? null,
  );
  const [issues, setIssues] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const dirty =
    stored !== null &&
    form !== null &&
    JSON.stringify(form) !== JSON.stringify(stored.generationProfile);
  useConfirmLeave(dirty, 'profile');

  if (stored === null || form === null) {
    return <Message title="This collection is gone" body="It was deleted. Go back to the list." />;
  }

  const change = (next: GenerationProfile) => {
    setForm(next);
    setSaved(false);
  };

  const save = () => {
    const result = editGenerationProfile(context, stored.id, tidyProfile(form));
    if (!result.ok) {
      setIssues(result.issues);
      return;
    }
    setIssues([]);
    setStored(result.collection);
    setForm(result.collection.generationProfile);
    setSaved(true);
  };

  return (
    <View style={common.screen}>
      <Stack.Screen options={{ title: 'Generation profile' }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <Text style={common.muted}>Sent with every draft request for {stored.name}.</Text>

        <Field
          label="Question style"
          multiline
          placeholder="For example: scenario questions, one paragraph of context, only one clearly correct option."
          value={form.styleInstructions}
          onChangeText={(styleInstructions) => {
            change({ ...form, styleInstructions });
          }}
        />

        <Field
          label="Exam domains · one per line"
          multiline
          placeholder="As the exam guide names them. Each drafted card is tagged with its domain."
          // Kept as typed, blank lines included; the save tidies it.
          value={(form.examDomains ?? []).join('\n')}
          onChangeText={(text) => {
            change({ ...form, examDomains: text.split('\n') });
          }}
        />

        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <Text style={styles.label}>Reference questions · {form.referenceQuestions.length}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a reference question"
              onPress={() => {
                change({ ...form, referenceQuestions: [...form.referenceQuestions, ''] });
              }}
              style={styles.textButton}
            >
              <Text style={styles.link}>+ Add</Text>
            </Pressable>
          </View>
          {form.referenceQuestions.map((question, index) => (
            // The position is the identity: entries have no id and may repeat while typing.
            <View key={index} style={styles.reference}>
              <Field
                label={`Reference question ${String(index + 1)}`}
                multiline
                value={question}
                onChangeText={(text) => {
                  change({
                    ...form,
                    referenceQuestions: form.referenceQuestions.map((entry, at) =>
                      at === index ? text : entry,
                    ),
                  });
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove reference question ${String(index + 1)}`}
                onPress={() => {
                  change({
                    ...form,
                    referenceQuestions: form.referenceQuestions.filter((_, at) => at !== index),
                  });
                }}
                style={styles.textButton}
              >
                <Text style={styles.remove}>Remove</Text>
              </Pressable>
            </View>
          ))}
          <View style={styles.warning}>
            <Text style={common.body}>
              ⚠ Public practice questions or your own only. Never real exam questions.
            </Text>
          </View>
        </View>

        <Segmented
          legend="Question language"
          value={form.questionLanguage}
          choices={languageChoices(form.questionLanguage)}
          onChange={(questionLanguage) => {
            change({ ...form, questionLanguage });
          }}
        />
        <Segmented
          legend="Default options"
          value={form.defaultOptionsPerCard}
          choices={OPTION_COUNTS}
          onChange={(defaultOptionsPerCard) => {
            change({ ...form, defaultOptionsPerCard });
          }}
        />
        <Segmented
          legend="Kind of question"
          value={form.questionStyle ?? 'direct'}
          choices={choicesOf(QUESTION_STYLE_LABELS)}
          onChange={(questionStyle) => {
            change({ ...form, questionStyle });
          }}
        />
        <Segmented
          legend="Question length"
          value={form.questionLength}
          choices={choicesOf(QUESTION_LENGTH_LABELS)}
          onChange={(questionLength) => {
            change({ ...form, questionLength });
          }}
        />
        <Segmented
          legend="Difficulty"
          value={form.difficulty}
          choices={choicesOf(DIFFICULTY_LABELS)}
          onChange={(difficulty) => {
            change({ ...form, difficulty });
          }}
        />
        <Segmented
          legend="Explanation"
          value={form.explanationLength}
          choices={choicesOf(EXPLANATION_LENGTH_LABELS)}
          onChange={(explanationLength) => {
            change({ ...form, explanationLength });
          }}
        />

        <Issues title="This profile cannot be saved as it is:" issues={issues} />
        {saved && <Status>Profile saved.</Status>}
        <View style={styles.row}>
          <Button
            label="Save profile"
            kind="primary"
            disabled={!dirty}
            style={styles.grow}
            onPress={save}
          />
          {dirty && (
            <Button
              label="Revert"
              style={styles.grow}
              onPress={() => {
                setForm(stored.generationProfile);
                setIssues([]);
              }}
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.small },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  textButton: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', alignSelf: 'flex-end' },
  link: { color: COLORS.primary, fontSize: 15, fontWeight: '600' },
  remove: { color: COLORS.wrong, fontSize: 14 },
  reference: { gap: 0 },
  warning: {
    padding: SPACING.small,
    borderRadius: RADII.small,
    backgroundColor: COLORS.warningSurface,
  },
  row: { flexDirection: 'row', gap: SPACING.small },
  grow: { flex: 1 },
});
