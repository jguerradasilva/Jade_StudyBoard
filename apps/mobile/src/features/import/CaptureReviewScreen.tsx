// Review capture (screen 05, F7, F9, F10): the parts of the capture to keep or cut, a focus, how
// many cards and how many options, then the draft request. The parts, the selection and the
// request are core's; the drafts are stored with their capture for the triage (F11).
import {
  DEFAULT_CARDS_PER_IMPORT,
  defaultKeptParts,
  draftFromCapture,
  getCollection,
  LIMITS,
  listCaptureParts,
  selectCaptureParts,
} from '@jade/core';
import { Stack, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useAppData } from '../../db/DatabaseProvider';
import { saveScreenshot } from '../../platform/capture-files';
import { Message } from '../../ui/Message';
import { Button, Field, Segmented } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { dropCapture, extrasOf, pendingCapture } from './pending';
import { captureNotes, draftedText, sourceChangedText } from './present';
import { useLocale, useT } from '../../i18n';

const OPTION_COUNTS = Array.from(
  { length: LIMITS.maxOptions - LIMITS.minOptions + 1 },
  (_, index) => [LIMITS.minOptions + index, String(LIMITS.minOptions + index)] as const,
);

export function CaptureReviewScreen() {
  const { context, drafter } = useAppData();
  const text = useT();
  // The labels of the parts are core's words: read again when the language changes.
  const locale = useLocale();
  const [held] = useState(pendingCapture);
  const parts = useMemo(
    () => (held ? listCaptureParts(held.capture, extrasOf(held)) : []),
    [held, locale],
  );
  const collection = held ? getCollection(context, held.collectionId) : null;
  // A screenshot is taken only when the user asked for one: it starts kept.
  const [kept, setKept] = useState(
    () => new Set([...defaultKeptParts(parts), ...(held?.screenshot ? ['screenshot'] : [])]),
  );
  const [focus, setFocus] = useState('');
  const [cardCount, setCardCount] = useState(DEFAULT_CARDS_PER_IMPORT);
  const [options, setOptions] = useState(
    () => collection?.generationProfile.defaultOptionsPerCard ?? 4,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (held === null || collection === null) {
    return <Message title={text.captureReview.goneTitle} body={text.captureReview.goneBody} />;
  }

  const toggle = (id: string, keep: boolean) => {
    const next = new Set(kept);
    if (keep) next.add(id);
    else next.delete(id);
    setKept(next);
  };

  const draft = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const selection = selectCaptureParts(held.capture, kept, extrasOf(held));
      const trimmed = focus.trim();
      const result = await draftFromCapture(context, drafter, {
        collectionId: collection.id,
        capture: selection.capture,
        images: [],
        screenshots:
          selection.includeScreenshot && held.screenshot
            ? [{ mediaType: 'image/jpeg', base64: held.screenshot.base64 }]
            : [],
        includeChrome: selection.includeChrome,
        settings: {
          cardCount,
          optionsPerCard: options,
          ...(trimmed === '' ? {} : { focus: trimmed }),
        },
      });
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      const sentScreenshot = selection.includeScreenshot ? held.screenshot : null;
      if (sentScreenshot) {
        // Regenerate sends it again; without the file it drafts from the text only.
        await saveScreenshot(result.captureId, sentScreenshot.base64).catch(() => undefined);
      }
      dropCapture(held.id);
      router.replace({
        pathname: '/drafts/[captureId]',
        params: { captureId: result.captureId, notice: draftedText(result) },
      });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const notes = captureNotes(held.capture);
  const changed = sourceChangedText(held.sourceChangedCount);
  const nothingKept = parts.every((part) => !kept.has(part.id));

  return (
    <View style={common.screen}>
      <Stack.Screen options={{ title: text.nav.captureReview }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={common.heading} numberOfLines={2}>
            {held.capture.title}
          </Text>
          <Text style={common.muted}>{text.captureReview.goesTo(collection.name)}</Text>
        </View>
        {changed !== null && (
          <Text style={styles.changed} accessibilityLiveRegion="polite">
            {changed}
          </Text>
        )}

        <View style={styles.section}>
          <Text style={styles.label}>{text.captureReview.whatToDraft}</Text>
          {parts.map((part) => (
            <View key={part.id} style={[common.card, styles.part]}>
              <View style={styles.grow}>
                <Text style={common.body}>{part.label}</Text>
                <Text style={common.muted}>{part.detail}</Text>
                {part.preview !== '' && (
                  <Text style={common.muted} numberOfLines={3}>
                    {part.preview}
                  </Text>
                )}
              </View>
              <Switch
                accessibilityLabel={text.captureReview.keep(part.label)}
                value={kept.has(part.id)}
                disabled={busy}
                onValueChange={(keep) => {
                  toggle(part.id, keep);
                }}
              />
            </View>
          ))}
          {notes.map((note) => (
            <Text key={note} style={styles.note}>
              {note}
            </Text>
          ))}
        </View>

        <Field
          label={text.captureReview.focus}
          placeholder={text.captureReview.focusPlaceholder}
          value={focus}
          maxLength={LIMITS.maxFocusLength}
          editable={!busy}
          onChangeText={setFocus}
        />

        <View style={styles.section}>
          <Text style={styles.label}>{text.captureReview.cards}</Text>
          <View style={styles.stepper}>
            <Stepper
              label={text.captureReview.fewer}
              text="−"
              disabled={busy || cardCount <= LIMITS.minCardsPerImport}
              onPress={() => {
                setCardCount(cardCount - 1);
              }}
            />
            <Text style={styles.count} accessibilityLiveRegion="polite">
              {cardCount}
            </Text>
            <Stepper
              label={text.captureReview.more}
              text="+"
              disabled={busy || cardCount >= LIMITS.maxCardsPerImport}
              onPress={() => {
                setCardCount(cardCount + 1);
              }}
            />
          </View>
        </View>
        <Segmented
          legend={text.captureReview.perCard}
          value={options}
          choices={OPTION_COUNTS}
          disabled={busy}
          onChange={setOptions}
        />

        {problem !== null && (
          <Text style={styles.problem} accessibilityLiveRegion="polite">
            {problem}
          </Text>
        )}
        <Button
          label={busy ? text.captureReview.drafting : text.captureReview.draft(cardCount)}
          kind="primary"
          busy={busy}
          disabled={nothingKept}
          onPress={() => void draft()}
        />
        {busy && (
          <Button
            label={text.common.cancel}
            onPress={() => {
              drafter.cancel();
            }}
          />
        )}
      </ScrollView>
    </View>
  );
}

function Stepper({
  label,
  text,
  disabled,
  onPress,
}: {
  label: string;
  text: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.step, disabled && styles.off]}
    >
      <Text style={styles.stepText}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  changed: {
    padding: SPACING.small,
    borderRadius: RADII.small,
    color: COLORS.warning,
    backgroundColor: COLORS.warningSurface,
  },
  section: { gap: SPACING.small },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  part: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  note: { color: COLORS.warning, fontSize: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACING.medium },
  step: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: RADII.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  stepText: { fontSize: 22, color: COLORS.text },
  count: { fontSize: 20, fontWeight: '600', color: COLORS.text, minWidth: 32, textAlign: 'center' },
  off: { opacity: 0.4 },
  problem: { color: COLORS.wrong, fontSize: 14 },
});
