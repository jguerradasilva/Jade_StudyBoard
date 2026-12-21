// The panel of a course run (MVP 6, ADR 034), in the place of the capture panel of Create: the
// user lists the pages of the course on show, ticks the ones to read, and follows the run. All
// of the run is in the main process; this panel only shows its state and sends the choices.
import {
  COURSE_LIMITS,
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

function groupsOf<T extends { group: string | null }>(items: readonly T[]) {
  const groups = new Map<string | null, T[]>();
  for (const item of items) {
    const list = groups.get(item.group);
    if (list) list.push(item);
    else groups.set(item.group, [item]);
  }
  return [...groups.entries()].map(([name, pages]) => ({ name, pages }));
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
      {groupsOf(items).map((group) => (
        <li key={group.name ?? ''}>
          <p className="course-group">{group.name ?? m.otherPages}</p>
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
        setConsent({ domain: result.domain, robotsText: result.robotsText });
      } else {
        setProblem(result.message);
      }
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
      if (confirmed) await list();
      else setProblem(t().create.pageChangedMeanwhile);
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

  if (view && phase !== 'idle') {
    const { run } = view;
    const { summary } = run;
    const read = run.items.filter(
      (item) => item.status !== 'waiting' && item.status !== 'opening',
    ).length;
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
  const requests = (questions > 0 ? 2 : 0) + lessons * (checkQuality ? 2 : 1);
  const minutes = Math.max(1, Math.ceil(((chosen.length - 1) * COURSE_LIMITS.minPauseMs) / 60_000));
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
                  {m.confirm}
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
                {groupsOf(outline.items).map((group) => (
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
              <p className="notice warning">
                <WarningIcon />
                {m.yourCall}
              </p>
            </>
          )}
          {!consent && (
            <div className="form-actions">
              <button
                type="button"
                className={outline ? 'button' : 'button primary'}
                disabled={!hasPage || listing || working}
                onClick={() => void list()}
              >
                {listing ? m.listing : outline ? m.listAgain : m.listPages}
              </button>
            </div>
          )}
        </section>

        {outline && !consent && (
          <section className="panel-section">
            <div className="count-fields">
              <div>
                <label className="field-label" htmlFor={`${ids}-per-lesson`}>
                  {m.cardsPerLesson}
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
      </section>
    </>
  );
}
