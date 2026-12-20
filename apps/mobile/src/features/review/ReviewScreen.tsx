// Review is the home screen of the Focus layout (screen 02, F13, F14, F15). The session, the
// shuffle and the schedule are core's (`createReviewSession`, the same view model the desktop
// uses); this screen renders its state and calls its actions. Everything is local: it works
// offline.
import {
  addContrastCard,
  answerSoundFor,
  createReviewSession,
  endOfLocalDay,
  explainWrongAnswer,
  getDevicePreferences,
  type CardContent,
  type Rating,
  type ReviewOption,
  type ReviewState,
} from '@jade/core';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppData } from '../../db/DatabaseProvider';
import { readSummary } from '../../db/today';
import { useCoreQuery } from '../../db/useCoreQuery';
import { playAnswerSound, prepareAnswerSounds } from '../../platform/answer-sound';
import { systemRandom } from '../../platform/random';
import { Button, Status } from '../../ui/controls';
import { HeaderSettings } from '../../ui/ScreenHeader';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import {
  chooseText,
  dueText,
  markLabel,
  optionAccessibilityLabel,
  optionLetter,
  outcomeText,
  progressOf,
  sourceText,
} from './present';
import { useT } from '../../i18n';
import { MediaBlock } from '../media/CardMedia';

const RATING_COLORS: Record<Rating, string> = {
  Again: COLORS.wrong,
  Hard: COLORS.warning,
  Good: COLORS.correct,
  Easy: COLORS.info,
};

export function ReviewScreen() {
  const { context, deviceId, drafter } = useAppData();
  const insets = useSafeAreaInsets();
  const text = useT();
  const { value: summary, refresh: refreshSummary } = useCoreQuery(readSummary);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);

  // "Review now" on a collection opens this screen for it; `at` tells a second press apart.
  const params = useLocalSearchParams<{ collection?: string; at?: string }>();
  useEffect(() => {
    if (params.collection !== undefined) setCollectionId(params.collection);
  }, [params.collection, params.at]);

  const session = useMemo(
    () =>
      createReviewSession({
        context,
        random: systemRandom,
        deviceId,
        ...(collectionId === null ? {} : { collectionId }),
        dayEnd: () => endOfLocalDay(context.clock.now()),
      }),
    [context, deviceId, collectionId],
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);

  // A short sound marks a right and a wrong answer (ADR 033), unless Settings turned it off.
  const before = useRef<ReviewState | null>(null);
  useEffect(() => {
    if (getDevicePreferences(context).answerSounds) prepareAnswerSounds();
  }, [context]);
  useEffect(() => {
    const sound = answerSoundFor(before.current, state);
    before.current = state;
    if (sound !== null && getDevicePreferences(context).answerSounds) playAnswerSound(sound);
  }, [state, context]);

  // Cards added or edited on another screen show when the user comes back.
  useFocusEffect(
    useCallback(() => {
      session.refresh();
    }, [session]),
  );

  const scopeName =
    collectionId === null
      ? text.review.allCollections
      : (summary.collections.find((entry) => entry.id === collectionId)?.name ??
        text.review.collection);

  const rate = (rating: Rating) => {
    session.rate(rating);
    refreshSummary();
  };

  return (
    <View style={common.screen}>
      <View style={[styles.header, { paddingTop: insets.top + SPACING.small }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.review.scopeLabel(scopeName)}
          onPress={() => {
            setChoosing(true);
          }}
          style={styles.scope}
        >
          <Text style={styles.scopeLabel}>{text.review.collection}</Text>
          <Text style={styles.scopeName} numberOfLines={1}>
            {scopeName} ▾
          </Text>
        </Pressable>
        <Text style={styles.due}>{dueText(state)}</Text>
        <HeaderSettings />
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(progressOf(state) * 100) }}
      >
        <View style={[styles.fill, { width: `${String(progressOf(state) * 100)}%` }]} />
      </View>

      {state.phase === 'done' || !state.card ? (
        <Done reviewed={state.reviewed} hasCollections={summary.collections.length > 0} />
      ) : (
        <>
          {/* A new card starts at the top; the answer of the same card keeps the scroll. */}
          <ScrollView key={state.card.id} contentContainerStyle={common.content}>
            <CardView
              state={state}
              onSelect={(optionId) => {
                session.selectOption(optionId);
              }}
            />
            {state.phase === 'answered' && state.wasCorrect === false && (
              <TutorPanel
                ask={() =>
                  explainWrongAnswer(context, drafter, {
                    cardId: state.card?.id ?? '',
                    chosenOptionIds: state.selectedOptionIds,
                  })
                }
                add={(contrast) => {
                  addContrastCard(context, { cardId: state.card?.id ?? '', contrast });
                  refreshSummary();
                }}
                onCancel={() => {
                  drafter.cancel();
                }}
              />
            )}
          </ScrollView>
          <View style={[styles.actions, { paddingBottom: SPACING.small }]}>
            {state.phase === 'question' ? (
              <View style={styles.ratings}>
                {state.card.answerCount > 1 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: state.selectedOptionIds.length !== state.card.answerCount,
                    }}
                    disabled={state.selectedOptionIds.length !== state.card.answerCount}
                    onPress={() => {
                      session.check();
                    }}
                    style={({ pressed }) => [
                      styles.reveal,
                      styles.grow,
                      styles.check,
                      state.selectedOptionIds.length !== state.card?.answerCount &&
                        styles.checkWaiting,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.revealText, styles.checkText]}>{text.review.check}</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    session.reveal();
                  }}
                  style={({ pressed }) => [styles.reveal, styles.grow, pressed && styles.pressed]}
                >
                  <Text style={styles.revealText}>{text.review.show}</Text>
                </Pressable>
              </View>
            ) : (
              <View
                style={styles.ratings}
                accessibilityRole="radiogroup"
                accessibilityLabel={text.review.ratingsGroup}
              >
                {state.ratings.map((choice) => (
                  <Pressable
                    key={choice.rating}
                    accessibilityRole="button"
                    accessibilityLabel={text.review.ratingLabel(
                      text.review.ratings[choice.rating],
                      choice.interval,
                    )}
                    onPress={() => {
                      rate(choice.rating);
                    }}
                    style={({ pressed }) => [styles.rating, pressed && styles.pressed]}
                  >
                    <Text style={[styles.ratingName, { color: RATING_COLORS[choice.rating] }]}>
                      {text.review.ratings[choice.rating]}
                    </Text>
                    <Text style={styles.ratingInterval}>{choice.interval}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </>
      )}

      <ScopePicker
        visible={choosing}
        current={collectionId}
        collections={summary.collections}
        onClose={() => {
          setChoosing(false);
        }}
        onChoose={(id) => {
          setChoosing(false);
          setCollectionId(id);
        }}
      />
    </View>
  );
}

function CardView({ state, onSelect }: { state: ReviewState; onSelect: (id: string) => void }) {
  const card = state.card;
  if (!card) return null;
  const answered = state.phase === 'answered';
  const source = sourceText(state.source);
  const url = state.source?.url ?? null;
  return (
    <View style={common.card}>
      {card.tags.length > 0 && (
        <View style={styles.tags}>
          {card.tags.slice(0, 3).map((tag) => (
            <Text key={tag} style={styles.tag}>
              {tag}
            </Text>
          ))}
        </View>
      )}
      <Text style={styles.question} accessibilityRole="header">
        {card.question}
      </Text>
      {card.media !== null && <MediaBlock media={card.media} />}
      {!answered && chooseText(card.answerCount, state.selectedOptionIds.length) !== null && (
        <Text style={styles.choose} accessibilityLiveRegion="polite">
          {chooseText(card.answerCount, state.selectedOptionIds.length)}
        </Text>
      )}
      <View style={styles.options}>
        {card.options.map((option, index) => (
          <OptionButton
            key={option.id}
            option={option}
            index={index}
            disabled={answered}
            chosen={!answered && state.selectedOptionIds.includes(option.id)}
            several={card.answerCount > 1}
            onPress={() => {
              onSelect(option.id);
            }}
          />
        ))}
      </View>
      {answered && (
        <View style={styles.explanation}>
          <Text style={styles.outcome} accessibilityLiveRegion="polite">
            {outcomeText(state)}
          </Text>
          {state.explanation !== null && <Text style={common.body}>{state.explanation}</Text>}
          {state.explanationMedia !== null && <MediaBlock media={state.explanationMedia} />}
          {source !== null &&
            (url === null ? (
              <Text style={common.muted}>{source}</Text>
            ) : (
              <Pressable
                accessibilityRole="link"
                onPress={() => {
                  // Only http and https addresses are stored (core's schema).
                  void Linking.openURL(url);
                }}
              >
                <Text style={styles.link}>{source}</Text>
              </Pressable>
            ))}
        </View>
      )}
    </View>
  );
}

type TutorStep =
  | { step: 'idle' }
  | { step: 'asking' }
  | { step: 'failed'; message: string }
  | { step: 'answered'; explanation: string; contrast: CardContent | null; added: boolean };

/**
 * After a wrong answer (MVP 2): asks the tutor why, on request only, since it is a request with the
 * user's key. The contrast card is only offered: it is added when the user says so.
 */
function TutorPanel({
  ask,
  add,
  onCancel,
}: {
  ask: () => ReturnType<typeof explainWrongAnswer>;
  add: (contrast: CardContent) => void;
  onCancel: () => void;
}) {
  const text = useT();
  const [tutor, setTutor] = useState<TutorStep>({ step: 'idle' });

  const run = async () => {
    setTutor({ step: 'asking' });
    try {
      const result = await ask();
      if (result.ok) {
        setTutor({
          step: 'answered',
          explanation: result.explanation,
          contrast: result.contrast,
          added: false,
        });
      } else {
        setTutor(
          result.kind === 'cancelled'
            ? { step: 'idle' }
            : { step: 'failed', message: result.message },
        );
      }
    } catch (error) {
      setTutor({ step: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  };

  if (tutor.step !== 'answered') {
    return (
      <View style={[common.card, styles.tutor]}>
        {tutor.step === 'failed' && (
          <Text style={styles.problem} accessibilityLiveRegion="polite">
            {tutor.message}
          </Text>
        )}
        <Button
          label={tutor.step === 'asking' ? text.review.tutorAsking : text.review.tutorAsk}
          kind="secondary"
          busy={tutor.step === 'asking'}
          onPress={() => void run()}
        />
        {tutor.step === 'asking' && (
          <Button label={text.common.cancel} kind="secondary" onPress={onCancel} />
        )}
      </View>
    );
  }

  const contrast = tutor.contrast;
  return (
    <View style={[common.card, styles.tutor]} accessibilityLabel={text.review.tutor}>
      <Text style={common.heading}>{text.review.tutor}</Text>
      <Text style={common.body} accessibilityLiveRegion="polite">
        {tutor.explanation}
      </Text>
      {contrast !== null && (
        <View style={styles.contrast}>
          <Text style={common.muted}>{text.review.contrast}</Text>
          <Text style={styles.contrastQuestion}>{contrast.question}</Text>
          {contrast.options.map((option, index) => (
            <Text key={option.id} style={common.body}>
              {optionLetter(index)}. {option.text}
              {contrast.correctOptionIds.includes(option.id) ? ' ✓' : ''}
            </Text>
          ))}
          {tutor.added ? (
            <Status>{text.review.added}</Status>
          ) : (
            <Button
              label={text.review.addCard}
              onPress={() => {
                try {
                  add(contrast);
                  setTutor({ ...tutor, added: true });
                } catch (error) {
                  setTutor({
                    step: 'failed',
                    message: error instanceof Error ? error.message : String(error),
                  });
                }
              }}
            />
          )}
        </View>
      )}
    </View>
  );
}

function OptionButton({
  option,
  index,
  disabled,
  chosen,
  several,
  onPress,
}: {
  option: ReviewOption;
  index: number;
  disabled: boolean;
  /** Selected for a question with several answers, before the check. */
  chosen: boolean;
  several: boolean;
  onPress: () => void;
}) {
  const label = markLabel(option.mark);
  const marked: StyleProp<ViewStyle> =
    option.mark === 'correct' ? styles.correct : option.mark === 'wrong' ? styles.wrong : null;
  // Green marks the correct option (border, surface, check); its text stays black.
  const color = option.mark === 'wrong' ? COLORS.wrong : COLORS.text;
  return (
    <Pressable
      accessibilityLabel={optionAccessibilityLabel(index, option.text, option.mark)}
      accessibilityRole={several ? 'checkbox' : 'button'}
      accessibilityState={several ? { disabled, checked: chosen } : { disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        chosen && styles.chosen,
        marked,
        pressed && styles.optionPressed,
      ]}
    >
      <Text style={[styles.optionText, { color }]}>
        {optionLetter(index)}. {option.text}
      </Text>
      {label !== null && (
        <Text style={[styles.markLabel, { color }]}>
          <Text style={option.mark === 'correct' ? styles.correctMark : null}>
            {option.mark === 'correct' ? '✓ ' : '✕ '}
          </Text>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function Done({ reviewed, hasCollections }: { reviewed: number; hasCollections: boolean }) {
  const text = useT();
  return (
    <View style={common.content}>
      <View style={common.card}>
        <Text style={common.heading} accessibilityRole="header">
          {reviewed > 0 ? text.review.doneTitle : text.review.nothingTitle}
        </Text>
        <Text style={common.muted}>
          {reviewed > 0
            ? text.review.reviewed(reviewed)
            : hasCollections
              ? text.review.waitingHint
              : text.review.startHint}
        </Text>
      </View>
    </View>
  );
}

function ScopePicker({
  visible,
  current,
  collections,
  onClose,
  onChoose,
}: {
  visible: boolean;
  current: string | null;
  collections: readonly { id: string; name: string; dueCount: number; newCount: number }[];
  onClose: () => void;
  onChoose: (id: string | null) => void;
}) {
  const text = useT();
  const entries = [
    { id: null, name: text.review.allCollections, count: null },
    ...collections.map((entry) => ({
      id: entry.id,
      name: entry.name,
      count: entry.dueCount + entry.newCount,
    })),
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={text.common.close}>
        {/* Touches on the sheet stay on the sheet: only the backdrop closes it. */}
        <View style={[common.card, styles.sheet]} onStartShouldSetResponder={() => true}>
          <Text style={common.heading} accessibilityRole="header">
            {text.review.pickerTitle}
          </Text>
          <ScrollView>
            {entries.map((entry) => (
              <Pressable
                key={entry.id ?? 'all'}
                accessibilityRole="radio"
                accessibilityState={{ checked: entry.id === current }}
                onPress={() => {
                  onChoose(entry.id);
                }}
                style={({ pressed }) => [
                  styles.scopeEntry,
                  entry.id === current && styles.scopeEntrySelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={common.body}>{entry.name}</Text>
                {entry.count !== null && <Text style={common.muted}>{String(entry.count)}</Text>}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tutor: { gap: SPACING.small, marginTop: SPACING.medium },
  contrast: {
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.small,
  },
  contrastQuestion: { fontSize: 16, fontWeight: '600', color: COLORS.text },
  problem: { color: COLORS.wrong },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    paddingHorizontal: SPACING.medium,
    paddingBottom: SPACING.small,
  },
  scope: { flex: 1, minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  scopeLabel: { fontSize: 13, color: COLORS.muted },
  scopeName: { fontSize: 20, fontWeight: '600', color: COLORS.text },
  due: { fontSize: 14, color: COLORS.muted },
  track: {
    height: 6,
    marginHorizontal: SPACING.medium,
    borderRadius: 3,
    backgroundColor: COLORS.border,
    overflow: 'hidden',
  },
  fill: { height: 6, backgroundColor: COLORS.primary },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  tag: {
    fontSize: 13,
    color: COLORS.muted,
    backgroundColor: COLORS.background,
    borderRadius: RADII.small,
    paddingHorizontal: SPACING.small,
    paddingVertical: 2,
  },
  question: { fontSize: 20, fontWeight: '600', color: COLORS.text, lineHeight: 27 },
  options: { gap: SPACING.small },
  option: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.medium,
    paddingHorizontal: SPACING.medium,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
  },
  optionPressed: { backgroundColor: COLORS.selected },
  correct: { borderColor: COLORS.correct, backgroundColor: COLORS.correctSurface },
  correctMark: { color: COLORS.correct },
  wrong: { borderColor: COLORS.wrong, backgroundColor: COLORS.wrongSurface },
  optionText: { flex: 1, fontSize: 16, lineHeight: 22 },
  markLabel: { fontSize: 13, fontWeight: '600' },
  explanation: {
    gap: SPACING.small,
    backgroundColor: COLORS.background,
    borderRadius: RADII.medium,
    padding: SPACING.medium,
  },
  outcome: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  link: { fontSize: 14, color: COLORS.accentText, textDecorationLine: 'underline' },
  actions: { paddingHorizontal: SPACING.medium, paddingTop: SPACING.small },
  reveal: {
    minHeight: MIN_TOUCH_TARGET + 4,
    borderRadius: RADII.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  revealText: { fontSize: 16, fontWeight: '600', color: COLORS.text },
  grow: { flex: 1 },
  check: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  checkWaiting: { opacity: 0.5 },
  checkText: { color: COLORS.onPrimary },
  chosen: { borderColor: COLORS.choice, backgroundColor: COLORS.choiceSurface },
  choose: { fontSize: 14, color: COLORS.muted },
  ratings: { flexDirection: 'row', gap: SPACING.small },
  rating: {
    flex: 1,
    minHeight: 56,
    borderRadius: RADII.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingName: { fontSize: 16, fontWeight: '600' },
  ratingInterval: { fontSize: 12, color: COLORS.muted },
  pressed: { backgroundColor: COLORS.selected },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.large,
    backgroundColor: 'rgba(21, 23, 28, 0.4)',
  },
  sheet: { gap: SPACING.small, maxHeight: '85%' },
  scopeEntry: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.small,
    borderRadius: RADII.small,
  },
  scopeEntrySelected: { backgroundColor: COLORS.selected },
});
