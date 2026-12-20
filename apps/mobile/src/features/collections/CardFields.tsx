// The fields of a card, for the card editor and the drafts: question, options with the correct
// one marked, explanation, source and tags. What they mean is core's card form.
import {
  addOption,
  LIMITS,
  markCorrect,
  removeOption,
  withSeveralAnswers,
  type CardForm,
} from '@jade/core';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Field } from '../../ui/controls';
import { COLORS, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { useT } from '../../i18n';

export function CardFields({
  form,
  several: initialSeveral,
  sourceLink,
  questionMedia,
  explanationMedia,
  change,
}: {
  form: CardForm;
  /** The card had several correct answers when it was opened (F22). */
  several: boolean;
  /** Under the source fields: the way to the page, or why there is none. */
  sourceLink?: ReactNode;
  /** Under the question and under the explanation: the media of a saved card (ADR 030). */
  questionMedia?: ReactNode;
  explanationMedia?: ReactNode;
  change: (form: CardForm) => void;
}) {
  const text = useT().cardEditor;
  const [wantSeveral, setWantSeveral] = useState(initialSeveral);
  const several = wantSeveral || form.correctOptionIds.length > 1;
  return (
    <>
      <Field
        label={text.question}
        multiline
        value={form.question}
        maxLength={LIMITS.maxQuestionLength}
        onChangeText={(question) => {
          change({ ...form, question });
        }}
      />
      {questionMedia}

      <View style={styles.section}>
        <Text style={styles.label}>{text.options(several, LIMITS.maxOptions)}</Text>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: several }}
          onPress={() => {
            setWantSeveral(!several);
            change(withSeveralAnswers(form, !several));
          }}
          style={styles.toggle}
        >
          <View style={[styles.box, several && styles.markOn]}>
            <Text style={[styles.markText, several && styles.markTextOn]}>
              {several ? '✓' : ''}
            </Text>
          </View>
          <Text style={styles.toggleText}>{text.several}</Text>
        </Pressable>
        {form.options.map((option, index) => {
          const correct = form.correctOptionIds.includes(option.id);
          return (
            <View key={option.id} style={styles.option}>
              <Pressable
                accessibilityRole={several ? 'checkbox' : 'radio'}
                accessibilityLabel={text.optionCorrect(index + 1)}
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
                  label={text.option(index + 1)}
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
                accessibilityLabel={text.removeOption(index + 1)}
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
          label={text.addOption}
          disabled={form.options.length >= LIMITS.maxOptions}
          onPress={() => {
            change(addOption(form));
          }}
        />
      </View>

      <Field
        label={text.explanation}
        multiline
        value={form.explanation}
        maxLength={LIMITS.maxExplanationLength}
        onChangeText={(explanation) => {
          change({ ...form, explanation });
        }}
      />
      {explanationMedia}

      <View style={styles.section}>
        <Field
          label={text.excerpt}
          multiline
          value={form.excerpt}
          maxLength={LIMITS.maxExcerptLength}
          onChangeText={(excerpt) => {
            change({ ...form, excerpt });
          }}
        />
        <Field
          label={text.section}
          value={form.section}
          maxLength={LIMITS.maxSectionLength}
          onChangeText={(section) => {
            change({ ...form, section });
          }}
        />
        {sourceLink}
      </View>

      <Field
        label={text.tags}
        placeholder="caching, pricing"
        hint={text.tagsHint}
        value={form.tags}
        autoCapitalize="none"
        onChangeText={(tags) => {
          change({ ...form, tags });
        }}
      />
    </>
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
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    minHeight: MIN_TOUCH_TARGET,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: RADII.small,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleText: { fontSize: 15, color: COLORS.text },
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
  grow: { flex: 1 },
});
