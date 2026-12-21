// The panel of a course run (MVP 6, ADR 034), in the place of the capture panel of Create: the
// user has the page on show read as it stands or, for several pages, lists the pages of the
// course, ticks the ones to read, and follows the run. All of the run is in the main process;
// this panel only shows its state and sends the choices.
import {
  COURSE_LIMITS,
  estimateCourseRun,
  groupCoursePages,
  LIMITS,
  looksLikeQuestions,
  type CourseOutline,
  type CourseRunItem,
  type OutlineItem,
  type OutlineItemKind,
} from '@jade/core';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';

import type { CaptureBrowserState } from '../../shared/capture';
import type { CourseView } from '../../shared/course';
import { call, messageOf } from './api';
import { WarningIcon } from './icons';
import { t } from './i18n';

const DEFAULT_CARDS_PER_LESSON = 5;
const ENDED = new Set(['finished', 'stopped', 'failed']);

/** The course run of the main process, kept up to date by its events. */
export function useCourseView(): [CourseView | null, (view: CourseView) => void] {
  const [view, setView] = useState<CourseView | null>(null);
  useEffect(() => {
    let current = true;
    const stop = window.jade.on('course:changed', (next) => {
      if (current) setView(next);
    });
    void call('course:state', null)
      .then((first) => {
        if (current) setView((shown) => shown ?? first);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      stop();
    };
  }, []);
  return [view, setView];
}

/** True while the run opens pages: the browser is its own until the last one is read. */
export function isWalking(view: CourseView | null): boolean {
  return view?.run.phase === 'visiting';
}

interface Consent {
  domain: string;
  robotsText: string;
  /** What the user asked for when the question came up. */
  then: 'list' | 'read';
}

interface CoursePanelProps {
  view: CourseView | null;
  onView: (view: CourseView) => void;
  browser: CaptureBrowserState;
  collectionId: string | null;
  /** The collection field of Create, shown on top while a run is set up. */
  collectionField: ReactNode;
  hasKey: boolean;
  draftVia: 'api' | 'chat';
  /** The cards or the profile of a collection changed. */
  onChanged: () => void;
  onOpenSettings: () => void;
  onOpenDrafts: () => void;
}

function statusText(item: CourseRunItem): string {
  const m = t().course.status;
  if (item.status === 'done') return m.done(item.draftCount);
  return item.note ?? m[item.status];
}

function RunPages({ items }: { items: readonly CourseRunItem[] }) {
  const m = t().course;
  return (
    <ul className="course-list" aria-label={m.pages}>
      {groupCoursePages(items).map((group) => (
        <li key={group.name ?? ''}>
          {/* One page read by itself is in no module, and needs no heading. */}
          {(group.name !== null || items.length > 1) && (
            <p className="course-group">{group.name ?? m.otherPages}</p>
          )}
          <ul>
            {group.pages.map((item) => (
              <li key={item.url} className="course-page" data-status={item.status}>
                <span className="course-page-title">{item.title}</span>
                <span className="course-page-status">{statusText(item)}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function CoursePanel({
  view,
  onView,
  browser,
  collectionId,
  collectionField,
  hasKey,
  draftVia,
  onChanged,
  onOpenSettings,
  onOpenDrafts,
}: CoursePanelProps) {
  const ids = useId();
  const [outline, setOutline] = useState<CourseOutline | null>(null);
  /** The pages ticked, and the kind the user gave to a page, by address. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [kinds, setKinds] = useState<Readonly<Record<string, OutlineItemKind>>>({});
  const [listing, setListing] = useState(false);
  /** The kind the user gave to the page on show, kept while that page is. */
  const [pageKind, setPageKind] = useState<{ url: string; kind: OutlineItemKind } | null>(null);
  /** The part of the page a lesson is drafted about. Empty: all of it. */
  const [focus, setFocus] = useState('');
  const [consent, setConsent] = useState<Consent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cardsPerLesson, setCardsPerLesson] = useState(DEFAULT_CARDS_PER_LESSON);
  // The check costs a request for each lesson: in the chat mode, a prompt to paste (ADR 034).
  const [checkChoice, setCheckChoice] = useState<boolean | null>(null);
  const checkQuality = checkChoice ?? draftVia === 'api';
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const phase = view?.run.phase ?? 'idle';
  const ended = ENDED.has(phase);
  // A run that ends changed the drafts, and maybe the profile of the collection.
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => {
    if (ended) changed.current();
  }, [ended]);

  const kindOf = (item: OutlineItem): OutlineItemKind => kinds[item.url] ?? item.kind;
  const chosen = useMemo(
    () => (outline ? outline.items.filter((item) => ticked.has(item.url)) : []),
    [outline, ticked],
  );

  const list = async () => {
    setListing(true);
    setProblem(null);
    setConsent(null);
    try {
      const result = await call('course:outline', null);
      if (result.ok) {
        setOutline(result.outline);
        setKinds({});
        setTicked(
          new Set(result.outline.items.filter((item) => item.suggested).map((item) => item.url)),
        );
      } else if (result.reason === 'consent-needed') {
        setConsent({ domain: result.domain, robotsText: result.robotsText, then: 'list' });
      } else {
        setProblem(result.message);
      }
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setListing(false);
    }
  };

  // What reads like a quiz is taken for a page of questions, until the user says otherwise.
  const thisKind: OutlineItemKind =
    pageKind?.url === browser.url
      ? pageKind.kind
      : looksLikeQuestions(browser.title, browser.url)
        ? 'questions'
        : 'lesson';

  /** Reads the page on show as it stands: no page is opened. */
  const readPage = async () => {
    if (collectionId === null) return;
    setListing(true);
    setProblem(null);
    setConsent(null);
    setDone(null);
    try {
      const result = await call('course:readPage', {
        collectionId,
        kind: thisKind,
        cardsPerLesson,
        checkQuality,
        focus: thisKind === 'lesson' ? focus.trim() : '',
      });
      if (result.ok) onView(result.view);
      else if (result.reason === 'consent-needed') {
        // The question is asked on the setup view: the run that ended makes room for it.
        if (phase !== 'idle') onView(await call('course:clear', null));
        setConsent({ domain: result.domain, robotsText: result.robotsText, then: 'read' });
      } else setProblem(result.message);
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setListing(false);
    }
  };

  const confirmConsent = async (asked: Consent) => {
    try {
      const { confirmed } = await call('capture:confirmConsent', { domain: asked.domain });
      setConsent(null);
      if (!confirmed) setProblem(t().create.pageChangedMeanwhile);
      else if (asked.then === 'read') await readPage();
      else await list();
    } catch (caught) {
      setProblem(messageOf(caught));
    }
  };

  /** A call that answers with the run: what it says is shown, and a failure is told. */
  const act = async (work: () => Promise<void>) => {
    setWorking(true);
    setProblem(null);
    try {
      await work();
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setWorking(false);
    }
  };

  const start = () =>
    act(async () => {
      if (collectionId === null) return;
      setDone(null);
      const result = await call('course:start', {
        collectionId,
        pages: chosen.map((item) => ({ url: item.url, kind: kindOf(item) })),
        cardsPerLesson,
        checkQuality,
      });
      if (result.ok) onView(result.view);
      else setProblem(result.message);
    });

  const m = t().course;
  const hasPage = browser.url !== '' && !browser.loading;

  /** What the page on show is, and what to draft about: asked before each read of a page. */
  const pageChoice = (
    <>
      <div>
        <label className="field-label" htmlFor={`${ids}-page-kind`}>
          {m.pageKind}
        </label>
        <select
          id={`${ids}-page-kind`}
          className="text-input"
          value={thisKind}
          disabled={!hasPage}
          onChange={(event) => {
            setPageKind({
              url: browser.url,
              kind: event.target.value === 'questions' ? 'questions' : 'lesson',
            });
          }}
        >
          <option value="lesson">{m.kind.lesson}</option>
          <option value="questions">{m.kind.questions}</option>
        </select>
        <p className="hint left">{m.kindHint[thisKind]}</p>
      </div>
      {thisKind === 'lesson' && (
        <div>
          <label className="field-label" htmlFor={`${ids}-page-focus`}>
            {t().create.focus} <span className="muted">{t().create.optional}</span>
          </label>
          <textarea
            id={`${ids}-page-focus`}
            className="text-input focus-input"
            placeholder={m.focusPlaceholder}
            maxLength={LIMITS.maxFocusLength}
            value={focus}
            onChange={(event) => {
              setFocus(event.target.value);
            }}
          />
          <p className="hint left">{m.focusHint}</p>
        </div>
      )}
    </>
  );
  const readButton = (primary: boolean) => (
    <button
      type="button"
      className={primary ? 'button primary large' : 'button large'}
      disabled={collectionId === null || !hasKey || !hasPage || listing || working}
      onClick={() => void readPage()}
    >
      {listing ? m.listing : m.readPage}
    </button>
  );

  if (view && phase !== 'idle') {
    const { run } = view;
    const { summary } = run;
    const read = run.items.filter(
      (item) => item.status !== 'waiting' && item.status !== 'opening',
    ).length;
    /** The page of a run that read the page on show by itself. */
    const onePage = run.items.length === 1 && run.items[0]?.group === null ? run.items[0] : null;
    return (
      <>
        <div className="panel-scroll">
          <section className="panel-section" aria-labelledby={`${ids}-run`}>
            {/* Announced when the run moves on to its next step, or ends. */}
            <div role="status">
              <h2 id={`${ids}-run`}>{m.phase[phase]}</h2>
            </div>
            <p className="muted capture-title">{run.courseTitle}</p>
            {!ended && <p className="muted">{m.progress(read, run.items.length)}</p>}
            {phase === 'visiting' && <p className="hint left">{m.keepOpen}</p>}
            {run.message !== null && (
              <p className="notice warning" role="alert">
                <WarningIcon />
                {run.message}
              </p>
            )}
            {run.notes.map((note) => (
              <p key={note} className="hint left">
                {note}
              </p>
            ))}
          </section>

          {ended && (
            <section className="panel-section course-summary">
              {summary.questionsFound > 0 && <p>{m.questionsFound(summary.questionsFound)}</p>}
              {summary.unconfirmedCount > 0 && (
                <p className="notice warning">
                  <WarningIcon />
                  {m.unconfirmed(summary.unconfirmedCount)}
                </p>
              )}
              {summary.draftedCount > 0 && <p>{m.drafted(summary.draftedCount)}</p>}
              {summary.questionsFound + summary.draftedCount === 0 && (
                <p className="muted">{m.nothingDrafted}</p>
              )}
              {summary.profileChanged && view.canRestoreProfile && (
                <p className="course-profile">
                  <span>{m.profileSet}</span>
                  <button
                    type="button"
                    className="text-link"
                    disabled={working}
                    onClick={() =>
                      void act(async () => {
                        const result = await call('course:restoreProfile', null);
                        onView(result.view);
                        if (result.restored) setDone(m.profileRestored);
                        onChanged();
                      })
                    }
                  >
                    {m.restoreProfile}
                  </button>
                </p>
              )}
              {summary.waitingCount > 0 && (
                <p>{m.waiting(summary.waitingCount, summary.weakCount)}</p>
              )}
              {onePage !== null && onePage.readChars > 0 && (
                <p className="muted">{m.readSize(onePage.readChars, onePage.hiddenChars)}</p>
              )}
              {done !== null && (
                <p className="notice correct" role="status">
                  {done}
                </p>
              )}
            </section>
          )}

          <section className="panel-section">
            <RunPages items={run.items} />
          </section>

          {/* After a page read by itself, the next one is a click away: the user moves on. */}
          {ended && onePage !== null && (
            <section className="panel-section" aria-labelledby={`${ids}-next`}>
              <h2 id={`${ids}-next`}>{m.nextRead}</h2>
              <p className="muted">{m.nextLead}</p>
              {pageChoice}
            </section>
          )}
        </div>

        <section className="panel-section panel-footer">
          {problem && (
            <p className="notice warning" role="alert">
              <WarningIcon />
              {problem}
            </p>
          )}
          <div className="form-actions stacked">
            {!ended ? (
              <button
                type="button"
                className="button large"
                onClick={() =>
                  void act(async () => {
                    onView(await call('course:stop', null));
                  })
                }
              >
                {m.stop}
              </button>
            ) : (
              <>
                {summary.waitingCount > 0 && (
                  <>
                    <button
                      type="button"
                      className="button primary large"
                      disabled={working}
                      onClick={() =>
                        void act(async () => {
                          const result = await call('course:saveClear', null);
                          onView(result.view);
                          setDone(m.saved(result.savedCount, result.waitingCount));
                          onChanged();
                        })
                      }
                    >
                      {m.saveClear}
                    </button>
                    <button type="button" className="button" onClick={onOpenDrafts}>
                      {m.reviewDrafts}
                    </button>
                  </>
                )}
                {onePage !== null && readButton(summary.waitingCount === 0)}
                <button
                  type="button"
                  className="button"
                  disabled={working}
                  onClick={() =>
                    void act(async () => {
                      setDone(null);
                      onView(await call('course:clear', null));
                    })
                  }
                >
                  {m.newRun}
                </button>
              </>
            )}
          </div>
        </section>
      </>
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
  const canStart =
    collectionId !== null && hasKey && chosen.length > 0 && !tooMany && !working && !listing;

  return (
    <>
      <div className="panel-scroll">
        {collectionField}
        <section className="panel-section" aria-labelledby={`${ids}-course`}>
          <h2 id={`${ids}-course`}>{outline ? outline.title : m.panel}</h2>
          {consent ? (
            <div className="consent" role="group" aria-label={m.firstRead}>
              <p>
                <strong>{t().create.firstOn(consent.domain)}</strong>
                {t().create.confirmRight}
              </p>
              <p className="muted">
                {consent.robotsText}
                {t().create.infoOnly}
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={listing}
                  onClick={() => void confirmConsent(consent)}
                >
                  {consent.then === 'read' ? m.confirmRead : m.confirm}
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={listing}
                  onClick={() => {
                    setConsent(null);
                  }}
                >
                  {t().common.cancel}
                </button>
              </div>
            </div>
          ) : outline ? (
            <>
              <p className="profile-line">
                <span className="muted">{m.found(outline.items.length)}</span>
                <span className="course-ticks">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setTicked(new Set(outline.items.map((item) => item.url)));
                    }}
                  >
                    {m.tickAll}
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setTicked(new Set());
                    }}
                  >
                    {m.tickNone}
                  </button>
                </span>
              </p>
              {outline.truncated && <p className="hint left">{m.truncated}</p>}
              <ul className="course-list" aria-label={m.pages}>
                {groupCoursePages(outline.items).map((group) => (
                  <li key={group.name ?? ''}>
                    <p className="course-group">{group.name ?? m.otherPages}</p>
                    <ul>
                      {group.pages.map((item) => (
                        <li key={item.url} className="course-page">
                          <label className="check-line course-page-title">
                            <input
                              type="checkbox"
                              checked={ticked.has(item.url)}
                              onChange={() => {
                                setTicked((before) => {
                                  const next = new Set(before);
                                  if (!next.delete(item.url)) next.add(item.url);
                                  return next;
                                });
                              }}
                            />
                            <span>{item.title}</span>
                          </label>
                          <select
                            className="text-input course-kind"
                            aria-label={m.kindOf(item.title)}
                            value={kindOf(item)}
                            onChange={(event) => {
                              const kind: OutlineItemKind =
                                event.target.value === 'questions' ? 'questions' : 'lesson';
                              setKinds((before) => ({ ...before, [item.url]: kind }));
                            }}
                          >
                            <option value="lesson">{m.kind.lesson}</option>
                            <option value="questions">{m.kind.questions}</option>
                          </select>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="muted">{m.lead}</p>
              {pageChoice}
            </>
          )}
          {outline && !consent && (
            <div className="form-actions">
              <button
                type="button"
                className="button"
                disabled={!hasPage || listing || working}
                onClick={() => void list()}
              >
                {listing ? m.listing : m.listAgain}
              </button>
              <button
                type="button"
                className="button"
                disabled={listing || working}
                onClick={() => {
                  setOutline(null);
                  setProblem(null);
                }}
              >
                {m.onlyThisPage}
              </button>
            </div>
          )}
        </section>

        {!consent && (outline !== null || thisKind === 'lesson') && (
          <section className="panel-section">
            <div className="count-fields">
              <div>
                <label className="field-label" htmlFor={`${ids}-per-lesson`}>
                  {outline ? m.cardsPerLesson : m.cardsThisPage}
                </label>
                <select
                  id={`${ids}-per-lesson`}
                  className="text-input"
                  value={cardsPerLesson}
                  onChange={(event) => {
                    setCardsPerLesson(Number(event.target.value));
                  }}
                >
                  {Array.from(
                    {
                      length: COURSE_LIMITS.maxCardsPerLesson - COURSE_LIMITS.minCardsPerLesson + 1,
                    },
                    (_, index) => COURSE_LIMITS.minCardsPerLesson + index,
                  ).map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="check-line">
              <input
                type="checkbox"
                checked={checkQuality}
                onChange={(event) => {
                  setCheckChoice(event.target.checked);
                }}
              />
              <span>
                {m.checkQuality}
                <span className="muted"> {m.checkHint[draftVia]}</span>
              </span>
            </label>
          </section>
        )}

        {!outline && !consent && (
          <section className="panel-section" aria-labelledby={`${ids}-several`}>
            <h2 id={`${ids}-several`}>{m.severalPages}</h2>
            <p className="muted">{m.listLead}</p>
            <div className="form-actions">
              <button
                type="button"
                className="button"
                disabled={!hasPage || listing || working}
                onClick={() => void list()}
              >
                {m.listPages}
              </button>
            </div>
          </section>
        )}
      </div>

      <section className="panel-section panel-footer">
        {!hasKey && (
          <p className="notice warning">
            <WarningIcon />
            <span>
              {t().create.needsKey}{' '}
              <button type="button" className="text-link inline" onClick={onOpenSettings}>
                {t().create.openSettings}
              </button>
            </span>
          </p>
        )}
        {problem && (
          <p className="notice warning" role="alert">
            <WarningIcon />
            {problem}
          </p>
        )}
        {outline && (
          <>
            <p
              className={tooMany ? 'field-error' : 'hint left'}
              role={tooMany ? 'alert' : undefined}
            >
              {tooMany
                ? m.tooMany(COURSE_LIMITS.maxPages)
                : m.ticked(chosen.length, COURSE_LIMITS.maxPages)}
            </p>
            {chosen.length > 0 && !tooMany && (
              <p className="hint left">
                {m.estimate[draftVia](requests, minutes)}
                {questions === 0 ? ` ${m.noQuestions}` : ''}
              </p>
            )}
            <div className="form-actions stacked">
              <button
                type="button"
                className="button primary large"
                disabled={!canStart}
                onClick={() => void start()}
              >
                {m.start}
              </button>
            </div>
            <p className="hint">{m.yourCall}</p>
          </>
        )}
        {!outline && !consent && (
          <>
            <p className="hint left">{m.pageEstimate[draftVia](pageRequests)}</p>
            <div className="form-actions stacked">{readButton(true)}</div>
            <p className="hint">{m.yourCall}</p>
          </>
        )}
      </section>
    </>
  );
}
