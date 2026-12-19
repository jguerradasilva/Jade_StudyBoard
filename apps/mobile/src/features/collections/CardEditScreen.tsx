// The editor of a saved card (screen 09, F12, F16): question, options with the correct one
// marked, explanation, source and tags, delete and save. The form and the rules of a card are
// core's: a save that breaks a rule comes back with the reason, and the card stays as it was.
import {
  addOption,
  contentOf,
  deleteCard,
  editCard,
  endOfLocalDay,
  formOf,
  getCollectionCards,
  LIMITS,
  markCorrect,
  removeOption,
  type CardForm,
  type CollectionCard,
  type DbContext,
} from '@jade/core';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { Message } from '../../ui/Message';
import { Button, Field, Issues, Status } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { useConfirmLeave } from '../../ui/useConfirmLeave';

function findCard(context: DbContext, collectionId: string, cardId: string): CollectionCard | null {
  const view = getCollectionCards(context, {
    collectionId,
    dayEnd: endOfLocalDay(context.clock.now()),
  });
  return view?.cards.find((entry) => entry.card.id === cardId) ?? null;
}

export function CardEditScreen() {
  const context = useDatabase();
  const { id, cardId } = useLocalSearchParams<{ id: string; cardId: string }>();
  const [entry, setEntry] = useState(() => findCard(context, id, cardId));
  const [form, setForm] = useState<CardForm | null>(() => (entry ? formOf(entry) : null));
  const [issues, setIssues] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const dirty =
    !leaving &&
    entry !== null &&
    form !== null &&
    JSON.stringify(form) !== JSON.stringify(formOf(entry));
  useConfirmLeave(dirty, 'card');
  // Leaves once the deletion turned the question off, so it is not asked about a deleted card.
  useEffect(() => {
    if (leaving) router.back();
  }, [leaving]);

  if (entry === null || form === null) {
    return <Message title="This card is gone" body="It was deleted. Go back to the collection." />;
  }

  // A card with several correct answers keeps check boxes; the usual card has one.
  const several = entry.card.correctOptionIds.length > 1;
  const url = entry.card.source.url;

  const change = (next: CardForm) => {
    setForm(next);
    setSaved(false);
  };

  const save = () => {
    const result = editCard(context, entry.card.id, contentOf(form, entry.card.tags));
    if (!result.ok) {
      setIssues(result.issues);
      return;
    }
    const next = findCard(context, id, cardId);
    setIssues([]);
    setEntry(next);
    if (next) setForm(formOf(next));
    setSaved(true);
  };

  const remove = () => {
    deleteCard(context, entry.card.id);
    setLeaving(true);
  };

  return (
    <View style={common.screen}>
      <Stack.Screen options={{ title: 'Edit card' }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <Text style={common.muted}>
          {entry.state === 'New' ? 'Not reviewed yet' : `Next review: ${entry.nextReview}`}
        </Text>

        <Field
          label="Question"
          multiline
          value={form.question}
          maxLength={LIMITS.maxQuestionLength}
          onChangeText={(question) => {
            change({ ...form, question });
          }}
        />

        <View style={styles.section}>
          <Text style={styles.label}>
            Options · mark the correct {several ? 'ones' : 'one'} (max {LIMITS.maxOptions})
          </Text>
          {form.options.map((option, index) => {
            const correct = form.correctOptionIds.includes(option.id);
            return (
              <View key={option.id} style={styles.option}>
                <Pressable
                  accessibilityRole={several ? 'checkbox' : 'radio'}
                  accessibilityLabel={`Option ${String(index + 1)} is correct`}
                  accessibilityState={{ checked: correct }}
                  onPress={() => {
                    change(markCorrect(form, option.id, !correct, several));
                  }}
                  style={[styles.mark, correct && styles.markOn]}
                >
                  <Text style={[styles.markText, correct && styles.markTextOn]}>
                    {correct ? '✓' : ''}
                  </Text>
                </Pressable>
                <View style={styles.grow}>
                  <Field
                    label={`Option ${String(index + 1)}`}
                    value={option.text}
                    maxLength={LIMITS.maxOptionLength}
                    multiline
                    onChangeText={(text) => {
                      change({
                        ...form,
                        options: form.options.map((value) =>
                          value.id === option.id ? { ...value, text } : value,
                        ),
                      });
                    }}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove option ${String(index + 1)}`}
                  accessibilityState={{ disabled: form.options.length <= LIMITS.minOptions }}
                  disabled={form.options.length <= LIMITS.minOptions}
                  onPress={() => {
                    change(removeOption(form, option.id));
                  }}
                  style={styles.removeOption}
                >
                  <Text
                    style={[
                      styles.removeText,
                      form.options.length <= LIMITS.minOptions && styles.off,
                    ]}
                  >
                    ✕
                  </Text>
                </Pressable>
              </View>
            );
          })}
          <Button
            label="+ Add option"
            disabled={form.options.length >= LIMITS.maxOptions}
            onPress={() => {
              change(addOption(form));
            }}
          />
        </View>

        <Field
          label="Explanation"
          multiline
          value={form.explanation}
          maxLength={LIMITS.maxExplanationLength}
          onChangeText={(explanation) => {
            change({ ...form, explanation });
          }}
        />

        <View style={styles.section}>
          <Field
            label="Source excerpt"
            multiline
            value={form.excerpt}
            maxLength={LIMITS.maxExcerptLength}
            onChangeText={(excerpt) => {
              change({ ...form, excerpt });
            }}
          />
          <Field
            label="Section of the page"
            value={form.section}
            maxLength={LIMITS.maxSectionLength}
            onChangeText={(section) => {
              change({ ...form, section });
            }}
          />
          {url === null ? (
            <Text style={common.muted}>From pasted text: there is no page to open.</Text>
          ) : (
            <Pressable
              accessibilityRole="link"
              // Only http and https addresses are stored (core's schema).
              onPress={() => void Linking.openURL(url)}
              style={styles.textButton}
            >
              <Text style={styles.link}>Open page</Text>
            </Pressable>
          )}
        </View>

        <Field
          label="Tags"
          placeholder="caching, pricing"
          hint="Separate tags with commas."
          value={form.tags}
          autoCapitalize="none"
          onChangeText={(tags) => {
            change({ ...form, tags });
          }}
        />

        <Issues title="This card cannot be saved as it is:" issues={issues} />
        {saved && <Status>Card saved.</Status>}

        {confirmingDelete ? (
          <View style={common.card} accessibilityRole="alert">
            <Text style={common.body}>Delete this card? Its review history stops counting.</Text>
            <View style={styles.row}>
              <Button label="Delete card" kind="danger" style={styles.grow} onPress={remove} />
              <Button
                label="Cancel"
                style={styles.grow}
                onPress={() => {
                  setConfirmingDelete(false);
                }}
              />
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            <Button
              label="Delete"
              kind="danger"
              style={styles.grow}
              onPress={() => {
                setConfirmingDelete(true);
              }}
            />
            {dirty && (
              <Button
                label="Revert"
                style={styles.grow}
                onPress={() => {
                  setForm(formOf(entry));
                  setIssues([]);
                }}
              />
            )}
            <Button
              label="Save"
              kind="primary"
              disabled={!dirty}
              style={styles.grow}
              onPress={save}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.small },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  option: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.small },
  mark: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: RADII.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  markOn: { backgroundColor: COLORS.correct, borderColor: COLORS.correct },
  markText: { fontSize: 18, color: COLORS.text },
  markTextOn: { color: COLORS.onPrimary },
  removeOption: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: { fontSize: 18, color: COLORS.muted },
  off: { opacity: 0.4 },
  textButton: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  link: { color: COLORS.primary, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', gap: SPACING.small },
  grow: { flex: 1 },
});
