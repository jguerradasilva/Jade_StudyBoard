// The panel of a course run (MVP 6, ADR 034) under the in-app browser: the user has the page on
// show read as it stands or, for several pages, lists the pages of the course, ticks the ones
// to read, and follows the run. The run itself is core's
// (`createCourseRun`); the browser screen gives it the WebView to open and read pages with.
import {
  checkRobots,
  confirmDomainConsent,
  COURSE_LIMITS,
  describeRobots,
  domainOf,
  estimateCourseRun,
  getDevicePreferences,
  groupCoursePages,
  LIMITS,
  looksLikeQuestions,
  buildOutlineExpression,
  needsDomainConsent,
  readOutline,
  restoreCourseProfile,
  previousCourseProfile,
  saveClearCourseDrafts,
  type CourseOutline,
  type CourseRun,
  type CourseRunItem,
  type CourseRunState,
  type OutlineItem,
  type OutlineItemKind,
  type RobotsInfo,
} from '@jade/core';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { notifyDataChanged } from '../../db/changes';
import { useDatabase } from '../../db/DatabaseProvider';
import { useT } from '../../i18n';
import { Button, Field, Segmented, Status } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { useHasApiKey } from '../api-key/useApiKey';
import { sentence } from './present';
import { getRobotsText } from './robots';

const CARD_CAPS = [1, 2, 3, 5, 8, 10].map((cap) => [cap, String(cap)] as const);
const DEFAULT_CARDS_PER_LESSON = 5;
const ENDED = new Set(['finished', 'stopped', 'failed']);

interface CoursePanelProps {
  collectionId: string;
  /** The address of the page on show in the browser above. */
  pageUrl: string;
  pageTitle: string;
  /** Runs an expression in the page and hands back its value, unread, with the page's address. */
  evaluate: (expression: string) => Promise<{ raw: unknown; href: string | null }>;
  run: CourseRun;
  state: CourseRunState;
  /** Back to the capture of one page. */
  onClose: () => void;
}

/** The question about a site, and what the user asked for when it came up. */
type Asking = { domain: string; robots: RobotsInfo; then: 'list' | 'read' };

const KIND_VALUES = ['lesson', 'questions'] as const;

function statusText(item: CourseRunItem, words: ReturnType<typeof useT>['course']['status']) {
  if (item.status === 'done') return words.done(item.draftCount);
  return item.note ?? words[item.status];
}

export function CoursePanel({
  collectionId,
  pageUrl,
  pageTitle,
  evaluate,
  run,
  state,
  onClose,
}: CoursePanelProps) {
  const text = useT();
  const m = text.course;
  const context = useDatabase();
  const { provider, draftVia } = getDevicePreferences(context);
  const { hasKey } = useHasApiKey(provider);
  const canAsk = draftVia === 'chat' || hasKey === true;

  const [outline, setOutline] = useState<CourseOutline | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [kinds, setKinds] = useState<Readonly<Record<string, OutlineItemKind>>>({});
  const [asking, setAsking] = useState<Asking | null>(null);
  /** The kind the user gave to the page on show, kept while that page is. */
  const [pageKind, setPageKind] = useState<{ url: string; kind: OutlineItemKind } | null>(null);
  /** The part of the page a lesson is drafted about. Empty: all of it. */
  const [focus, setFocus] = useState('');
  // What reads like a quiz is taken for a page of questions, until the user says otherwise.
  const thisKind: OutlineItemKind =
    pageKind?.url === pageUrl
      ? pageKind.kind
      : looksLikeQuestions(pageTitle, pageUrl)
        ? 'questions'
        : 'lesson';
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [cardsPerLesson, setCardsPerLesson] = useState(DEFAULT_CARDS_PER_LESSON);
  // The check costs a request for each lesson: in the chat mode, a prompt to paste (ADR 034).
  const [checkChoice, setCheckChoice] = useState<boolean | null>(null);
  const checkQuality = checkChoice ?? draftVia === 'api';
  const [done, setDone] = useState<string | null>(null);
  /** Counts up when the profile was put back: the offer to do so is read again. */
  const [, setProfileRead] = useState(0);

  const kindOf = (item: OutlineItem): OutlineItemKind => kinds[item.url] ?? item.kind;
  const chosen = useMemo(
    () => (outline ? outline.items.filter((item) => ticked.has(item.url)) : []),
    [outline, ticked],
  );

  const list = async () => {
    const domain = domainOf(pageUrl);
    if (domain === null) {
      setProblem(text.browser.openFirst);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // The same question as for a capture, before anything of the site is read (F23).
      if (needsDomainConsent(context, pageUrl)) {
        const robots = await checkRobots(getRobotsText, pageUrl, context.clock);
        setAsking({ domain, robots, then: 'list' });
        return;
      }
      const { raw, href } = await evaluate(buildOutlineExpression());
      const address = href ?? pageUrl;
      // The page may have moved on meanwhile: the outline must come from the confirmed site.
      if (domainOf(address) !== domain || needsDomainConsent(context, address)) {
        setProblem(text.browser.pageChanged);
        return;
      }
      const result = readOutline(raw, address);
      if (!result.ok) {
        setProblem(m.unreadable(result.error));
        return;
      }
      if (result.outline.items.length === 0) {
        setProblem(m.noLinks);
        return;
      }
      setOutline(result.outline);
      setKinds({});
      setTicked(
        new Set(result.outline.items.filter((item) => item.suggested).map((item) => item.url)),
      );
    } catch (error) {
      setProblem(sentence(error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (asking === null) return;
    // The answer counts for the site on show now, the one the user was asked about.
    if (domainOf(pageUrl) === asking.domain) {
      confirmDomainConsent(context, { url: pageUrl, robots: asking.robots });
    }
    setAsking(null);
    void (asking.then === 'read' ? readPage() : list());
  };

  /** Reads the page on show as it stands: no page is opened. */
  const readPage = async () => {
    const domain = domainOf(pageUrl);
    if (domain === null) {
      setProblem(text.browser.openFirst);
      return;
    }
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      if (needsDomainConsent(context, pageUrl)) {
        const robots = await checkRobots(getRobotsText, pageUrl, context.clock);
        // The question is asked on the setup view: a run that ended makes room for it.
        run.clear();
        setAsking({ domain, robots, then: 'read' });
        return;
      }
      const title = pageTitle.trim() || pageUrl;
      const started = run.start({
        collectionId,
        courseUrl: pageUrl,
        courseTitle: title,
        items: [{ url: pageUrl, title, group: null, kind: thisKind }],
        cardsPerLesson,
        checkQuality,
        readAsShown: true,
        focus: thisKind === 'lesson' ? focus : '',
      });
      setProblem(started.ok ? null : started.message);
    } catch (error) {
      setProblem(sentence(error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (outline === null) return;
    setDone(null);
    const started = run.start({
      collectionId,
      courseUrl: outline.url,
      courseTitle: outline.title,
      // Only pages of the outline, in the order of the course.
      items: chosen.map((item) => ({
        url: item.url,
        title: item.title,
        group: item.group,
        kind: kindOf(item),
      })),
      cardsPerLesson,
      checkQuality,
    });
    setProblem(started.ok ? null : started.message);
  };

  const { phase, summary } = state;

  /** What the page on show is, and what to draft about: asked before each read of a page. */
  const pageChoice = (
    <>
      <Segmented
        legend={m.pageKind}
        value={thisKind}
        choices={KIND_VALUES.map((kind) => [kind, m.kind[kind]] as const)}
        onChange={(kind) => {
          setPageKind({ url: pageUrl, kind });
        }}
      />
      <Text style={common.muted}>{m.kindHint[thisKind]}</Text>
      {thisKind === 'lesson' && (
        <Field
          label={m.focus}
          hint={m.focusHint}
          placeholder={m.focusPlaceholder}
          maxLength={LIMITS.maxFocusLength}
          value={focus}
          onChangeText={setFocus}
        />
      )}
    </>
  );

  if (phase !== 'idle') {
    const ended = ENDED.has(phase);
    const read = state.items.filter(
      (item) => item.status !== 'waiting' && item.status !== 'opening',
    ).length;
    const canRestore =
      summary.profileChanged && previousCourseProfile(context, collectionId) !== null;
    /** The page of a run that read the page on show by itself. */
    const onePage =
      state.items.length === 1 && state.items[0]?.group === null ? state.items[0] : null;
    return (
      <View style={styles.panel}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={common.heading} accessibilityLiveRegion="polite">
            {m.phase[phase]}
          </Text>
          <Text style={common.muted}>{state.courseTitle}</Text>
          {!ended && <Text style={common.muted}>{m.progress(read, state.items.length)}</Text>}
          {/* The run lives in this screen: leaving it stops the run, also while it drafts. */}
          {!ended && (
            <Text style={common.muted}>
              {phase === 'visiting' ? m.keepOpen : m.keepOpenDrafting}
            </Text>
          )}
          {state.message !== null && (
            <Text style={styles.problem} accessibilityLiveRegion="polite">
              {state.message}
            </Text>
          )}
          {state.notes.map((note) => (
            <Text key={note} style={common.muted}>
              {note}
            </Text>
          ))}

          {ended && (
            <View style={styles.summary}>
              {summary.questionsFound > 0 && (
                <Text style={common.body}>{m.questionsFound(summary.questionsFound)}</Text>
              )}
              {summary.unconfirmedCount > 0 && (
                <Text style={styles.problem}>{m.unconfirmed(summary.unconfirmedCount)}</Text>
              )}
              {summary.draftedCount > 0 && (
                <Text style={common.body}>{m.drafted(summary.draftedCount)}</Text>
              )}
              {summary.questionsFound + summary.draftedCount === 0 && (
                <Text style={common.muted}>{m.nothingDrafted}</Text>
              )}
              {canRestore && (
                <>
                  <Text style={common.body}>{m.profileSet}</Text>
                  <Button
                    label={m.restoreProfile}
                    onPress={() => {
                      if (restoreCourseProfile(context, collectionId)) setDone(m.profileRestored);
                      setProfileRead((before) => before + 1);
                      notifyDataChanged();
                    }}
                  />
                </>
              )}
              {summary.waitingCount > 0 && (
                <Text style={common.body}>
                  {m.waiting(summary.waitingCount, summary.weakCount)}
                </Text>
              )}
              {onePage !== null && onePage.readChars > 0 && (
                <Text style={common.muted}>
                  {m.readSize(onePage.readChars, onePage.hiddenChars)}
                </Text>
              )}
              {done !== null && <Status>{done}</Status>}
            </View>
          )}

          {groupCoursePages(state.items).map((group) => (
            <View key={group.name ?? ''} style={styles.group}>
              {/* One page read by itself is in no module, and needs no heading. */}
              {(group.name !== null || state.items.length > 1) && (
                <Text style={styles.groupName}>{group.name ?? m.otherPages}</Text>
              )}
              {group.pages.map((item) => (
                <View key={item.url} style={styles.page}>
                  <Text style={[common.body, styles.grow]}>{item.title}</Text>
                  <Text style={[common.muted, styles.status]}>{statusText(item, m.status)}</Text>
                </View>
              ))}
            </View>
          ))}

          {/* After a page read by itself, the next one is a tap away: the user moves on. */}
          {ended && onePage !== null && (
            <View style={styles.summary}>
              <Text style={common.heading}>{m.nextRead}</Text>
              <Text style={common.muted}>{m.nextLead}</Text>
              {pageChoice}
              {problem !== null && <Text style={styles.problem}>{problem}</Text>}
            </View>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {!ended ? (
            <Button
              label={m.stop}
              onPress={() => {
                run.stop();
              }}
            />
          ) : (
            <>
              {summary.waitingCount > 0 && (
                <>
                  <Button
                    label={m.saveClear}
                    kind="primary"
                    onPress={() => {
                      const saved = saveClearCourseDrafts(context, summary.captureIds);
                      run.refresh();
                      setDone(m.saved(saved.savedCount, saved.waitingCount));
                      notifyDataChanged();
                    }}
                  />
                  <Button
                    label={m.reviewDrafts}
                    onPress={() => {
                      // The captures whose drafts wait are listed on the import tab.
                      router.navigate('/(tabs)/create');
                    }}
                  />
                </>
              )}
              {onePage !== null && (
                <Button
                  label={m.readPage}
                  kind={summary.waitingCount === 0 ? 'primary' : 'secondary'}
                  busy={busy}
                  disabled={!canAsk}
                  onPress={() => void readPage()}
                />
              )}
              <Button
                label={m.newRun}
                onPress={() => {
                  setDone(null);
                  run.clear();
                }}
              />
            </>
          )}
        </View>
      </View>
    );
  }

  const lessons = chosen.filter((item) => kindOf(item) === 'lesson').length;
  const questions = chosen.length - lessons;
  const tooMany = chosen.length > COURSE_LIMITS.maxPages;
  const { requests, minutes } = estimateCourseRun({
    lessons,
    questionPages: questions,
    checkQuality,
  });

  const pageRequests = estimateCourseRun({
    lessons: thisKind === 'lesson' ? 1 : 0,
    questionPages: thisKind === 'questions' ? 1 : 0,
    checkQuality,
  }).requests;

  return (
    <View style={styles.panel}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {asking !== null ? (
          <View style={styles.summary} accessibilityRole="alert">
            <Text style={common.heading}>{m.firstRead(asking.domain)}</Text>
            <Text style={common.body}>{text.browser.consent}</Text>
            <Text style={common.muted}>{describeRobots(asking.robots)}</Text>
            <View style={styles.row}>
              <Button
                label={asking.then === 'read' ? m.confirmRead : m.confirm}
                kind="primary"
                style={styles.grow}
                onPress={confirm}
              />
              <Button
                label={text.common.cancel}
                style={styles.grow}
                onPress={() => {
                  setAsking(null);
                }}
              />
            </View>
          </View>
        ) : outline === null ? (
          <>
            <Text style={common.heading}>{m.wholeCourse}</Text>
            <Text style={common.body}>{m.lead}</Text>
            {pageChoice}
            {thisKind === 'lesson' && (
              <>
                <Segmented
                  legend={m.cardsThisPage}
                  value={cardsPerLesson}
                  choices={CARD_CAPS}
                  onChange={setCardsPerLesson}
                />
                <View style={styles.row}>
                  <View style={styles.grow}>
                    <Text style={common.body}>{m.checkQuality}</Text>
                    <Text style={common.muted}>{m.checkHint[draftVia]}</Text>
                  </View>
                  <Switch
                    accessibilityLabel={m.checkQuality}
                    value={checkQuality}
                    onValueChange={setCheckChoice}
                  />
                </View>
              </>
            )}
            <Text style={common.muted}>{m.pageEstimate[draftVia](pageRequests)}</Text>
            <Text style={styles.problem}>{m.yourCall}</Text>
            <Text style={common.muted}>{m.listLead}</Text>
          </>
        ) : (
          <>
            <Text style={common.heading}>{outline.title}</Text>
            <View style={styles.row}>
              <Text style={[common.muted, styles.grow]}>{m.found(outline.items.length)}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setTicked(new Set(outline.items.map((item) => item.url)));
                }}
                style={styles.link}
              >
                <Text style={styles.linkText}>{m.tickAll}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setTicked(new Set());
                }}
                style={styles.link}
              >
                <Text style={styles.linkText}>{m.tickNone}</Text>
              </Pressable>
            </View>
            {outline.truncated && <Text style={common.muted}>{m.truncated}</Text>}
            {groupCoursePages(outline.items).map((group) => (
              <View key={group.name ?? ''} style={styles.group}>
                <Text style={styles.groupName}>{group.name ?? m.otherPages}</Text>
                {group.pages.map((item) => {
                  const on = ticked.has(item.url);
                  const kind = kindOf(item);
                  return (
                    <View key={item.url} style={styles.page}>
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={item.title}
                        onPress={() => {
                          const next = new Set(ticked);
                          if (!next.delete(item.url)) next.add(item.url);
                          setTicked(next);
                        }}
                        style={styles.tick}
                      >
                        <Text style={[styles.box, on && styles.boxOn]}>{on ? '✓' : ''}</Text>
                        <Text style={[common.body, styles.grow]}>{item.title}</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={m.kindOf(item.title, m.kind[kind])}
                        onPress={() => {
                          setKinds({
                            ...kinds,
                            [item.url]: kind === 'lesson' ? 'questions' : 'lesson',
                          });
                        }}
                        style={[styles.kind, kind === 'questions' && styles.kindQuestions]}
                      >
                        <Text style={styles.kindText}>{m.kind[kind]}</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ))}
            <Segmented
              legend={m.cardsPerLesson}
              value={cardsPerLesson}
              choices={CARD_CAPS}
              onChange={setCardsPerLesson}
            />
            <View style={styles.row}>
              <View style={styles.grow}>
                <Text style={common.body}>{m.checkQuality}</Text>
                <Text style={common.muted}>{m.checkHint[draftVia]}</Text>
              </View>
              <Switch
                accessibilityLabel={m.checkQuality}
                value={checkQuality}
                onValueChange={setCheckChoice}
              />
            </View>
            <Text style={tooMany ? styles.problem : common.muted}>
              {tooMany
                ? m.tooMany(COURSE_LIMITS.maxPages)
                : m.ticked(chosen.length, COURSE_LIMITS.maxPages)}
            </Text>
            {chosen.length > 0 && !tooMany && (
              <Text style={common.muted}>
                {m.estimate[draftVia](requests, minutes)}
                {questions === 0 ? ` ${m.noQuestions}` : ''}
              </Text>
            )}
            <Text style={common.muted}>{m.yourCall}</Text>
          </>
        )}
        {problem !== null && (
          <Text style={styles.problem} accessibilityLiveRegion="polite">
            {problem}
          </Text>
        )}
        {!canAsk && hasKey !== null && <Text style={styles.problem}>{m.needsKey}</Text>}
      </ScrollView>

      {asking === null && (
        <View style={styles.footer}>
          {outline !== null ? (
            <Button
              label={m.start}
              kind="primary"
              disabled={!canAsk || chosen.length === 0 || tooMany || busy}
              onPress={start}
            />
          ) : (
            <Button
              label={m.readPage}
              kind="primary"
              busy={busy}
              disabled={!canAsk}
              onPress={() => void readPage()}
            />
          )}
          <View style={styles.row}>
            <Button
              label={outline === null ? m.listPages : m.listAgain}
              disabled={busy}
              style={styles.grow}
              onPress={() => void list()}
            />
            {outline === null ? (
              <Button label={m.backToCapture} style={styles.grow} onPress={onClose} />
            ) : (
              <Button
                label={m.onlyThisPage}
                style={styles.grow}
                onPress={() => {
                  setOutline(null);
                  setProblem(null);
                }}
              />
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 2,
    backgroundColor: COLORS.surface,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
  },
  scroll: { gap: SPACING.small, padding: SPACING.medium },
  footer: {
    gap: SPACING.small,
    padding: SPACING.medium,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
  },
  summary: { gap: SPACING.small },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  grow: { flex: 1 },
  group: { gap: 4 },
  groupName: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  page: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACING.small,
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.small,
  },
  status: { maxWidth: '55%', textAlign: 'right' },
  tick: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    minHeight: MIN_TOUCH_TARGET,
  },
  box: {
    width: 22,
    height: 22,
    borderColor: COLORS.primary,
    borderWidth: 1,
    borderRadius: 4,
    color: COLORS.onPrimary,
    textAlign: 'center',
    lineHeight: 20,
    fontSize: 14,
    overflow: 'hidden',
  },
  boxOn: { backgroundColor: COLORS.primary },
  kind: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.small,
    borderLeftColor: COLORS.border,
    borderLeftWidth: 1,
  },
  kindQuestions: { backgroundColor: COLORS.selected },
  kindText: { fontSize: 13, color: COLORS.accentText },
  link: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  linkText: { fontSize: 14, color: COLORS.accentText, textDecorationLine: 'underline' },
  problem: { color: COLORS.wrong, fontSize: 14, lineHeight: 20 },
});
