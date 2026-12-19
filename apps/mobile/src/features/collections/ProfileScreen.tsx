// The generation profile of a collection (screen 07, F3): what is sent with every draft request
// for it. The choices and the rules are core's: a save that breaks a rule comes back with the
// reason, and leaving with changes not saved asks first.
import {
  choicesOf,
  editGenerationProfile,
  getCollection,
  languageChoices,
  LIMITS,
  profileLabels,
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
import { useT } from '../../i18n';

const OPTION_COUNTS = Array.from(
  { length: LIMITS.maxOptions - LIMITS.minOptions + 1 },
  (_, index) => [LIMITS.minOptions + index, String(LIMITS.minOptions + index)] as const,
);

export function ProfileScreen() {
  const context = useDatabase();
  const say = useT();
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
    return <Message title={say.collections.goneTitle} body={say.collections.goneBody} />;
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
      <Stack.Screen options={{ title: say.nav.profile }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <Text style={common.muted}>{say.profile.lead(stored.name)}</Text>

        <Field
          label={say.profile.style}
          multiline
          placeholder={say.profile.stylePlaceholder}
          value={form.styleInstructions}
          onChangeText={(styleInstructions) => {
            change({ ...form, styleInstructions });
          }}
        />

        <Field
          label={say.profile.domains}
          multiline
          placeholder={say.profile.domainsPlaceholder}
          // Kept as typed, blank lines included; the save tidies it.
          value={(form.examDomains ?? []).join('\n')}
          onChangeText={(text) => {
            change({ ...form, examDomains: text.split('\n') });
          }}
        />

        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <Text style={styles.label}>
              {say.profile.references(form.referenceQuestions.length)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={say.profile.addReference}
              onPress={() => {
                change({ ...form, referenceQuestions: [...form.referenceQuestions, ''] });
              }}
              style={styles.textButton}
            >
              <Text style={styles.link}>{say.profile.add}</Text>
            </Pressable>
          </View>
          {form.referenceQuestions.map((question, index) => (
            // The position is the identity: entries have no id and may repeat while typing.
            <View key={index} style={styles.reference}>
              <Field
                label={say.profile.reference(index + 1)}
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
                accessibilityLabel={say.profile.removeReference(index + 1)}
                onPress={() => {
                  change({
                    ...form,
                    referenceQuestions: form.referenceQuestions.filter((_, at) => at !== index),
                  });
                }}
                style={styles.textButton}
              >
                <Text style={styles.remove}>{say.profile.remove}</Text>
              </Pressable>
            </View>
          ))}
          <View style={styles.warning}>
            <Text style={common.body}>{say.profile.referenceWarning}</Text>
          </View>
        </View>

        <Segmented
          legend={say.profile.questionLanguage}
          value={form.questionLanguage}
          choices={languageChoices(form.questionLanguage)}
          onChange={(questionLanguage) => {
            change({ ...form, questionLanguage });
          }}
        />
        <Segmented
          legend={say.profile.defaultOptions}
          value={form.defaultOptionsPerCard}
          choices={OPTION_COUNTS}
          onChange={(defaultOptionsPerCard) => {
            change({ ...form, defaultOptionsPerCard });
          }}
        />
        <Segmented
          legend={say.profile.kind}
          value={form.questionStyle ?? 'direct'}
          choices={choicesOf(profileLabels().questionStyle)}
          onChange={(questionStyle) => {
            change({ ...form, questionStyle });
          }}
        />
        <Segmented
          legend={say.profile.length}
          value={form.questionLength}
          choices={choicesOf(profileLabels().questionLength)}
          onChange={(questionLength) => {
            change({ ...form, questionLength });
          }}
        />
        <Segmented
          legend={say.profile.difficulty}
          value={form.difficulty}
          choices={choicesOf(profileLabels().difficulty)}
          onChange={(difficulty) => {
            change({ ...form, difficulty });
          }}
        />
        <Segmented
          legend={say.profile.explanation}
          value={form.explanationLength}
          choices={choicesOf(profileLabels().explanationLength)}
          onChange={(explanationLength) => {
            change({ ...form, explanationLength });
          }}
        />

        <Issues title={say.profile.cannotSave} issues={issues} />
        {saved && <Status>{say.profile.saved}</Status>}
        <View style={styles.row}>
          <Button
            label={say.profile.save}
            kind="primary"
            disabled={!dirty}
            style={styles.grow}
            onPress={save}
          />
          {dirty && (
            <Button
              label={say.profile.revert}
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
  link: { color: COLORS.accentText, fontSize: 15, fontWeight: '600' },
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
