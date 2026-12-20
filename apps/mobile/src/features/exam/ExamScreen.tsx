// Exam simulation (MVP 4, ADR 027): the set-up with the past results, then a screen with one
// question, the clock and nothing else, then the result. The session is core's
// (`createExamSession`, the same view model the desktop uses); this screen renders its state.
import {
  createExamSession,
  EXAM_DEFAULTS,
  ExamHasNoCardsError,
  formatClock,
  getExamSetup,
  getLocale,
  listExamResults,
  type DbContext,
  type ExamQuestionResult,
  type ExamResult,
  type ExamSession,
  type ExamState,
} from '@jade/core';
import { router, useNavigation, usePreventRemove } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppData } from '../../db/DatabaseProvider';
import { notifyDataChanged } from '../../db/changes';
import { useCoreQuery } from '../../db/useCoreQuery';
import { useT } from '../../i18n';
import { MediaBlock } from '../media/CardMedia';
import { systemRandom } from '../../platform/random';
import { Button, Field } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { optionLetter } from '../review/present';
import { percentOf, readExamForm, statusOf, type ExamForm } from './present';

const readSetup = (context: DbContext) => ({
  collections: getExamSetup(context).collections,
  history: listExamResults(context),
});

function whenOf(at: string): string {
  return new Date(at).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}

function TopBar({ title, detail, clock }: { title: string; detail?: string; clock?: string }) {
  const insets = useSafeAreaInsets();
  const text = useT();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + SPACING.small }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text.common.close}
        onPress={() => {
          router.back();
        }}
        style={styles.barClose}
      >
        <Text style={styles.barCloseText}>✕</Text>
      </Pressable>
      <View style={styles.barTitles}>
        <Text style={styles.barTitle} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        {detail !== undefined && <Text style={styles.barDetail}>{detail}</Text>}
      </View>
      {clock !== undefined && (
        <Text style={styles.clock} accessibilityLiveRegion="none">
          {clock}
        </Text>
      )}
    </View>
  );
}

function CheckRow({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={detail === undefined ? label : `${label}, ${detail}`}
      accessibilityState={{ checked }}
      onPress={() => {
        onChange(!checked);
      }}
      style={styles.checkRow}
    >
      <View style={[styles.box, checked && styles.boxChecked]}>
        {checked && <Text style={styles.boxMark}>✓</Text>}
      </View>
      <Text style={[common.body, styles.grow]} numberOfLines={2}>
        {label}
      </Text>
      {detail !== undefined && <Text style={common.muted}>{detail}</Text>}
    </Pressable>
  );
}

function PassChip({ passed }: { passed: boolean | null }) {
  const text = useT().exam;
  if (passed === null) return null;
  return (
    <Text style={[styles.outcome, passed ? styles.outcomePassed : styles.outcomeFailed]}>
      {passed ? `✓ ${text.passed}` : `✕ ${text.failed}`}
    </Text>
  );
}

function Setup({ onStart }: { onStart: (session: ExamSession) => void }) {
  const text = useT();
  const { context, deviceId } = useAppData();
  const { value: setup } = useCoreQuery(readSetup);
  const [form, setForm] = useState<ExamForm>(() => {
    const cards = setup.collections.reduce((total, collection) => total + collection.cards, 0);
    return {
      collectionIds: setup.collections.map((collection) => collection.id),
      questions: String(Math.max(1, Math.min(EXAM_DEFAULTS.questionCount, cards))),
      minutes: null,
      limited: true,
      passMark: String(EXAM_DEFAULTS.passPercent),
    };
  });
  const [problem, setProblem] = useState<string | null>(null);
  const view = readExamForm(form, setup.collections);

  const start = () => {
    if (!view.settings) return;
    try {
      onStart(
        createExamSession({ context, random: systemRandom, deviceId, settings: view.settings }),
      );
    } catch (error) {
      if (!(error instanceof ExamHasNoCardsError)) throw error;
      setProblem(text.exam.noCards);
    }
  };

  return (
    <View style={common.screen}>
      <TopBar title={text.exam.title} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <Text style={common.muted}>{text.exam.lead}</Text>
        {setup.collections.length === 0 ? (
          <View style={common.card}>
            <Text style={common.body}>{text.exam.noCards}</Text>
          </View>
        ) : (
          <View style={common.card}>
            <Text style={common.heading}>{text.exam.collections}</Text>
            {setup.collections.map((collection) => (
              <CheckRow
                key={collection.id}
                label={collection.name}
                detail={text.common.cards(collection.cards)}
                checked={form.collectionIds.includes(collection.id)}
                onChange={(checked) => {
                  setForm({
                    ...form,
                    collectionIds: checked
                      ? [...form.collectionIds, collection.id]
                      : form.collectionIds.filter((id) => id !== collection.id),
                  });
                }}
              />
            ))}
            <Field
              label={text.exam.questions}
              hint={text.exam.questionsHint(view.most)}
              keyboardType="number-pad"
              maxLength={3}
              value={form.questions}
              onChangeText={(questions) => {
                setForm({ ...form, questions });
              }}
            />
            <Field
              label={text.exam.timeLimit}
              keyboardType="number-pad"
              maxLength={3}
              editable={form.limited}
              value={form.limited ? view.minutesText : ''}
              onChangeText={(minutes) => {
                setForm({ ...form, minutes });
              }}
            />
            <CheckRow
              label={text.exam.noLimit}
              checked={!form.limited}
              onChange={(none) => {
                setForm({ ...form, limited: !none });
              }}
            />
            <Field
              label={text.exam.passMark}
              hint={text.exam.passMarkHint}
              keyboardType="number-pad"
              maxLength={3}
              value={form.passMark}
              onChangeText={(passMark) => {
                setForm({ ...form, passMark });
              }}
            />
            {problem !== null && (
              <Text style={styles.problem} accessibilityLiveRegion="polite">
                {problem}
              </Text>
            )}
            <Text style={common.muted} accessibilityLiveRegion="polite">
              {view.summary}
            </Text>
            <Button
              label={text.exam.start}
              kind="primary"
              disabled={view.settings === null}
              onPress={start}
            />
          </View>
        )}

        <View style={common.card}>
          <Text style={common.heading}>{text.exam.history}</Text>
          {setup.history.length === 0 ? (
            <Text style={common.muted}>{text.exam.noHistory}</Text>
          ) : (
            setup.history.map((entry) => (
              <View key={entry.id} style={styles.historyRow}>
                <View style={styles.grow}>
                  <Text style={common.body}>
                    {text.exam.historyLine(
                      entry.percent,
                      entry.correct,
                      entry.total,
                      formatClock(entry.durationSeconds),
                    )}
                  </Text>
                  <Text style={common.muted}>
                    {whenOf(entry.at)}
                    {entry.collectionNames.length > 0
                      ? ` · ${entry.collectionNames.join(', ')}`
                      : ''}
                  </Text>
                </View>
                <PassChip passed={entry.passed} />
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Running({ session, state }: { session: ExamSession; state: ExamState }) {
  const text = useT();
  const insets = useSafeAreaInsets();
  const total = state.questions.length;
  const question = state.questions[state.index];
  const blank = total - state.answered;

  // The clock: core ends the simulation by itself when the time is over.
  const timed = state.deadline !== null;
  useEffect(() => {
    if (!timed) return undefined;
    const timer = setInterval(() => {
      session.tick();
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, [session, timed]);

  const askToEnd = () => {
    Alert.alert(
      text.exam.endTitle,
      `${blank > 0 ? text.exam.endBlank(blank) : text.exam.endAllAnswered} ${text.exam.endBody}`,
      [
        { text: text.exam.keepGoing, style: 'cancel' },
        {
          text: text.exam.endConfirm,
          onPress: () => {
            session.finish();
          },
        },
      ],
    );
  };

  if (!question) return null;
  const low = state.remainingSeconds !== null && state.remainingSeconds <= 60;

  return (
    <View style={common.screen}>
      <View style={[styles.bar, { paddingTop: insets.top + SPACING.small }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.exam.leaveConfirm}
          onPress={() => {
            // Leaving asks first (see `usePreventRemove` in ExamScreen).
            router.back();
          }}
          style={styles.barClose}
        >
          <Text style={styles.barCloseText}>✕</Text>
        </Pressable>
        <View style={styles.barTitles}>
          <Text style={styles.barTitle} accessibilityRole="header">
            {text.exam.questionOf(state.index + 1, total)}
          </Text>
        </View>
        <Text
          style={[styles.clock, low && styles.clockLow]}
          accessibilityLabel={
            state.remainingSeconds === null
              ? text.exam.noClock
              : text.exam.timeLeft(formatClock(state.remainingSeconds))
          }
        >
          {state.remainingSeconds === null ? '∞' : formatClock(state.remainingSeconds)}
        </Text>
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={text.exam.overviewLead(state.answered, total, state.flagged)}
        accessibilityValue={{ min: 0, max: total, now: state.answered }}
      >
        <View style={[styles.fill, { width: `${String(percentOf(state.answered, total))}%` }]} />
      </View>

      {state.overview ? (
        <ScrollView contentContainerStyle={common.content}>
          <View style={common.card}>
            <Text style={common.heading} accessibilityRole="header">
              {text.exam.overviewTitle}
            </Text>
            <Text style={common.muted}>
              {text.exam.overviewLead(state.answered, total, state.flagged)}
            </Text>
            <View style={styles.grid}>
              {state.questions.map((entry, index) => {
                const answered = entry.selectedOptionIds.length > 0;
                return (
                  <Pressable
                    key={entry.cardId}
                    accessibilityRole="button"
                    accessibilityLabel={text.exam.questionState(index + 1, answered, entry.flagged)}
                    onPress={() => {
                      session.goTo(index);
                    }}
                    style={[
                      styles.cell,
                      answered && styles.cellAnswered,
                      index === state.index && styles.cellCurrent,
                    ]}
                  >
                    <Text style={styles.cellText}>{index + 1}</Text>
                    {entry.flagged && <Text style={styles.cellFlag}>⚑</Text>}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </ScrollView>
      ) : (
        // A new question starts at the top.
        <ScrollView key={question.cardId} contentContainerStyle={common.content}>
          <View style={common.card}>
            {question.flagged && <Text style={styles.flagNote}>⚑ {text.exam.flagged}</Text>}
            <Text style={styles.question} accessibilityRole="header">
              {question.question}
            </Text>
            {question.media !== null && <MediaBlock media={question.media} />}
            {question.answerCount > 1 && (
              <Text style={common.muted}>{text.exam.choose(question.answerCount)}</Text>
            )}
            <View style={styles.options}>
              {question.options.map((option, index) => {
                const picked = question.selectedOptionIds.includes(option.id);
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole={question.answerCount > 1 ? 'checkbox' : 'radio'}
                    accessibilityState={{ checked: picked }}
                    accessibilityLabel={`${optionLetter(index)}. ${option.text}`}
                    onPress={() => {
                      session.selectOption(option.id);
                    }}
                    style={[styles.option, picked && styles.optionPicked]}
                  >
                    <Text style={styles.optionText}>
                      {optionLetter(index)}. {option.text}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </ScrollView>
      )}

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACING.small) }]}>
        {state.overview ? (
          <Button
            label={text.exam.backToQuestion}
            style={styles.grow}
            onPress={() => {
              session.closeOverview();
            }}
          />
        ) : (
          <>
            <Button
              label={question.flagged ? text.exam.unflag : text.exam.flag}
              accessibilityLabel={text.exam.flagLabel}
              style={styles.footerButton}
              onPress={() => {
                session.toggleFlag();
              }}
            />
            <Button
              label={text.exam.allQuestions}
              accessibilityLabel={text.exam.allQuestionsLabel}
              style={styles.footerButton}
              onPress={() => {
                session.openOverview();
              }}
            />
            <Button
              label="‹"
              accessibilityLabel={text.exam.previous}
              disabled={state.index === 0}
              style={styles.footerArrow}
              onPress={() => {
                session.previous();
              }}
            />
            <Button
              label="›"
              accessibilityLabel={text.exam.next}
              disabled={state.index === total - 1}
              style={styles.footerArrow}
              onPress={() => {
                session.next();
              }}
            />
          </>
        )}
        <Button
          label={text.exam.end}
          accessibilityLabel={text.exam.endLabel}
          kind="primary"
          style={styles.footerButton}
          onPress={askToEnd}
        />
      </View>
    </View>
  );
}

function ResultQuestion({ question, number }: { question: ExamQuestionResult; number: number }) {
  const text = useT();
  const [open, setOpen] = useState(false);
  const status = statusOf(question);
  const label = {
    correct: text.exam.statusCorrect,
    wrong: text.exam.statusWrong,
    blank: text.exam.statusBlank,
  }[status];
  return (
    <View style={styles.resultQuestion}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${String(number)}. ${question.question}. ${label}`}
        onPress={() => {
          setOpen(!open);
        }}
        style={styles.resultSummary}
      >
        <Text style={[common.body, styles.grow]}>
          {number}. {question.question}
        </Text>
        <Text
          style={[
            styles.resultStatus,
            status === 'correct' && styles.statusCorrect,
            status === 'wrong' && styles.statusWrong,
          ]}
        >
          {status === 'correct' ? '✓' : status === 'wrong' ? '✕' : '–'}
        </Text>
      </Pressable>
      {open && (
        <View style={styles.options}>
          {question.media !== null && <MediaBlock media={question.media} />}
          {question.options.map((option, index) => (
            <View
              key={option.id}
              style={[
                styles.option,
                option.mark === 'correct' && styles.optionCorrect,
                option.mark === 'wrong' && styles.optionWrong,
              ]}
            >
              <Text style={[styles.optionText, option.mark === 'wrong' && { color: COLORS.wrong }]}>
                {optionLetter(index)}. {option.text}
              </Text>
              {option.mark !== 'none' && (
                <Text
                  style={[styles.markLabel, option.mark === 'wrong' && { color: COLORS.wrong }]}
                >
                  {option.mark === 'correct'
                    ? `✓ ${text.review.markCorrect}`
                    : `✕ ${text.review.markYours}`}
                </Text>
              )}
            </View>
          ))}
          {question.explanation !== '' && <Text style={common.body}>{question.explanation}</Text>}
          {question.explanationMedia !== null && <MediaBlock media={question.explanationMedia} />}
        </View>
      )}
    </View>
  );
}

function Result({ result, onNew }: { result: ExamResult; onNew: () => void }) {
  const text = useT();
  const [onlyMissed, setOnlyMissed] = useState(false);
  const shown = result.questions
    .map((question, index) => ({ question, number: index + 1 }))
    .filter(({ question }) => !onlyMissed || !question.correct);

  return (
    <View style={common.screen}>
      <TopBar
        title={text.exam.resultTitle}
        {...(result.endedBy === 'time' ? { detail: text.exam.timeOver } : {})}
      />
      <ScrollView contentContainerStyle={common.content}>
        <View style={[common.card, styles.score]}>
          <Text style={styles.scoreValue}>{result.percent}%</Text>
          <View style={styles.scoreLines}>
            <Text style={common.body}>{text.exam.scoreCorrect(result.correct, result.total)}</Text>
            <PassChip passed={result.passed} />
            {result.passPercent !== null && (
              <Text style={common.muted}>{text.exam.passAt(result.passPercent)}</Text>
            )}
          </View>
        </View>
        <View style={styles.tiles}>
          <Tile value={String(result.correct)} label={text.exam.statusCorrect} />
          <Tile value={String(result.wrong)} label={text.exam.statusWrong} />
          <Tile value={String(result.blank)} label={text.exam.statusBlank} />
          <Tile value={formatClock(result.durationSeconds)} label={text.exam.tileTime} />
        </View>

        {result.domains.length > 0 && (
          <View style={common.card}>
            <Text style={common.heading}>{text.exam.byDomain}</Text>
            {result.domains.map((domain) => (
              <View key={domain.name ?? ''} style={styles.domain}>
                <View style={styles.domainLine}>
                  <Text style={[common.body, styles.grow]}>
                    {domain.name ?? text.exam.noDomain}
                  </Text>
                  <Text style={common.muted}>
                    {text.exam.scoreLine(domain.correct, domain.total)} ·{' '}
                    {percentOf(domain.correct, domain.total)}%
                  </Text>
                </View>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      { width: `${String(percentOf(domain.correct, domain.total))}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={common.card}>
          <Text style={common.heading}>{text.exam.reviewTitle}</Text>
          <View style={styles.filter} accessibilityRole="radiogroup">
            {(
              [
                [false, text.exam.showAll],
                [true, text.exam.showMissed],
              ] as const
            ).map(([value, label]) => (
              <Pressable
                key={label}
                accessibilityRole="radio"
                accessibilityState={{ checked: onlyMissed === value }}
                onPress={() => {
                  setOnlyMissed(value);
                }}
                style={[styles.filterChoice, onlyMissed === value && styles.filterChosen]}
              >
                <Text style={onlyMissed === value ? styles.filterChosenText : common.body}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          {shown.length === 0 ? (
            <Text style={common.muted}>{text.exam.nothingMissed}</Text>
          ) : (
            shown.map(({ question, number }) => (
              <ResultQuestion key={question.cardId} question={question} number={number} />
            ))
          )}
        </View>
        <Button label={text.exam.newExam} kind="primary" onPress={onNew} />
      </ScrollView>
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={common.muted}>{label}</Text>
    </View>
  );
}

/** A simulation in progress or just finished. Leaving one in progress asks first. */
function Simulation({ session, onNew }: { session: ExamSession; onNew: () => void }) {
  const text = useT();
  const navigation = useNavigation();
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const running = state.phase === 'running';

  usePreventRemove(running, ({ data }) => {
    Alert.alert(text.exam.leaveTitle, text.exam.leaveBody, [
      { text: text.exam.keepGoing, style: 'cancel' },
      {
        text: text.exam.leaveConfirm,
        style: 'destructive',
        onPress: () => {
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  // The result is a new record: the lists that show it read again.
  useEffect(() => {
    if (!running) notifyDataChanged();
  }, [running]);

  if (state.result) return <Result result={state.result} onNew={onNew} />;
  return <Running session={session} state={state} />;
}

export function ExamScreen() {
  const [session, setSession] = useState<ExamSession | null>(null);
  if (!session) return <Setup onStart={setSession} />;
  return (
    <Simulation
      session={session}
      onNew={() => {
        setSession(null);
      }}
    />
  );
}

const styles = StyleSheet.create({
  // The frame of the simulation is dark, as the frame of the app (ADR 025).
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    paddingHorizontal: SPACING.small,
    paddingBottom: SPACING.small,
    backgroundColor: COLORS.chromeDeep,
  },
  barClose: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barCloseText: { fontSize: 18, color: COLORS.onChromeMuted },
  barTitles: { flex: 1 },
  barTitle: { fontSize: 17, fontWeight: '600', color: COLORS.onChrome },
  barDetail: { fontSize: 13, color: COLORS.onChromeMuted },
  clock: {
    minWidth: 72,
    paddingHorizontal: SPACING.small,
    paddingVertical: 6,
    borderRadius: RADII.small,
    backgroundColor: COLORS.chromeRaised,
    color: COLORS.onChrome,
    fontSize: 17,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    marginRight: SPACING.small,
  },
  clockLow: { color: COLORS.onChromeWrong },
  track: { height: 4, backgroundColor: COLORS.border },
  fill: { height: 4, backgroundColor: COLORS.primary },
  grow: { flex: 1 },
  problem: { color: COLORS.wrong, fontSize: 14 },
  checkRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxChecked: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  boxMark: { color: COLORS.onPrimary, fontSize: 15, fontWeight: '600' },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  outcome: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  outcomePassed: { color: COLORS.text, backgroundColor: COLORS.correctSurface },
  outcomeFailed: { color: COLORS.wrong, backgroundColor: COLORS.wrongSurface },
  question: { fontSize: 19, fontWeight: '600', color: COLORS.text, lineHeight: 26 },
  flagNote: { fontSize: 13, fontWeight: '600', color: COLORS.warning },
  options: { gap: SPACING.small },
  option: {
    minHeight: MIN_TOUCH_TARGET + 4,
    borderRadius: RADII.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.medium,
    paddingVertical: SPACING.small,
    justifyContent: 'center',
    gap: 2,
  },
  optionPicked: { borderColor: COLORS.choice, backgroundColor: COLORS.choiceSurface },
  optionCorrect: { borderColor: COLORS.correct, backgroundColor: COLORS.correctSurface },
  optionWrong: { borderColor: COLORS.wrong, backgroundColor: COLORS.wrongSurface },
  optionText: { fontSize: 16, color: COLORS.text, lineHeight: 22 },
  markLabel: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  footer: {
    flexDirection: 'row',
    gap: SPACING.small,
    paddingHorizontal: SPACING.small,
    paddingTop: SPACING.small,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  footerButton: { flex: 1, paddingHorizontal: SPACING.small },
  footerArrow: { width: MIN_TOUCH_TARGET, paddingHorizontal: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  cell: {
    width: 52,
    height: MIN_TOUCH_TARGET,
    borderRadius: RADII.small,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellAnswered: { borderColor: COLORS.choice, backgroundColor: COLORS.choiceSurface },
  cellCurrent: { borderWidth: 2, borderColor: COLORS.accentText },
  cellText: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  cellFlag: { position: 'absolute', top: 1, right: 4, fontSize: 11, color: COLORS.warning },
  score: { flexDirection: 'row', alignItems: 'center', gap: SPACING.medium },
  scoreValue: { fontSize: 44, fontWeight: '600', color: COLORS.text },
  scoreLines: { flex: 1, gap: 4 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.medium,
    padding: SPACING.medium,
    gap: 2,
  },
  tileValue: { fontSize: 24, fontWeight: '600', color: COLORS.text },
  domain: { gap: 4 },
  domainLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  filter: { flexDirection: 'row', gap: SPACING.small },
  filterChoice: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACING.medium,
    borderRadius: RADII.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChosen: { backgroundColor: COLORS.selected, borderColor: COLORS.accentText },
  filterChosenText: { fontSize: 15, fontWeight: '600', color: COLORS.selectedText },
  resultQuestion: { borderTopWidth: 1, borderTopColor: COLORS.border, gap: SPACING.small },
  resultSummary: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    paddingVertical: 6,
  },
  resultStatus: { fontSize: 16, fontWeight: '600', color: COLORS.muted },
  statusCorrect: { color: COLORS.correct },
  statusWrong: { color: COLORS.wrong },
});
