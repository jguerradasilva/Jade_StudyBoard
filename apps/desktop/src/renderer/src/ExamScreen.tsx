// Exam simulation (MVP 4, ADR 027): a set-up form with the past results, then a focus screen with
// one question, the clock and nothing else, then the result. The session lives in the main
// process; until it ends, the state this screen gets does not hold which option is right.
import {
  EXAM_DEFAULTS,
  formatClock,
  getLocale,
  STUDY_LIMITS,
  suggestedExamMinutes,
  type ExamQuestionResult,
  type ExamResult,
  type ExamState,
  type ExamSummary,
} from '@jade/core';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import type { ExamAction, ExamSetupView } from '../../shared/ipc';
import { call, messageOf } from './api';
import { focusOnMount } from './focus';
import { CheckIcon, CrossIcon, FlagIcon, TimerIcon } from './icons';
import { t } from './i18n';
import { Logo } from './Logo';

interface ExamScreenProps {
  banner: ReactNode;
  /** True while a simulation runs: the app then shows nothing else. */
  onFocusChange: (focused: boolean) => void;
  /** There are no cards yet: the way to make some. */
  onOpenCreate: () => void;
}

function percentOf(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

function whenOf(at: string): string {
  return new Date(at).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}

/** A question to confirm, over everything else. Escape answers no. */
function ConfirmDialog({
  title,
  body,
  confirm,
  cancel,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: ReactNode;
  confirm: string;
  cancel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  return (
    <div className="dialog-backdrop">
      <div
        className="dialog exam-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
          // The keys of the question behind must not reach it.
          event.stopPropagation();
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {body}
        <div className="form-actions">
          <button type="button" className="button primary" onClick={onConfirm}>
            {confirm}
          </button>
          <button type="button" className="button" autoFocus onClick={onCancel}>
            {cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

function PassChip({ passed }: { passed: boolean | null }) {
  if (passed === null) return null;
  return (
    <span className={passed ? 'exam-outcome passed' : 'exam-outcome failed'}>
      {passed ? <CheckIcon /> : <CrossIcon />}
      {passed ? t().exam.passed : t().exam.failed}
    </span>
  );
}

/** The form that starts a simulation, with the results of the finished ones. */
function ExamSetup({
  setup,
  banner,
  onStart,
  onOpenCreate,
}: {
  setup: ExamSetupView;
  banner: ReactNode;
  onStart: (state: ExamState) => void;
  onOpenCreate: () => void;
}) {
  const m = t().exam;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(setup.collections.map((collection) => collection.id)),
  );
  const [questions, setQuestions] = useState(() => {
    const cards = setup.collections.reduce((total, collection) => total + collection.cards, 0);
    return String(Math.max(1, Math.min(EXAM_DEFAULTS.questionCount, cards)));
  });
  // Null: follow the suggestion for the number of questions.
  const [minutes, setMinutes] = useState<string | null>(null);
  const [limited, setLimited] = useState(true);
  const [passMark, setPassMark] = useState(String(EXAM_DEFAULTS.passPercent));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { questions: useId(), minutes: useId(), pass: useId(), hint: useId() };

  const available = setup.collections
    .filter((collection) => chosen.has(collection.id))
    .reduce((total, collection) => total + collection.cards, 0);
  const most = Math.min(available, STUDY_LIMITS.maxExamQuestions);
  const wanted = Number.parseInt(questions, 10);
  const count = Number.isFinite(wanted) ? Math.max(1, Math.min(wanted, Math.max(most, 1))) : 0;
  const minutesText = minutes ?? String(suggestedExamMinutes(count || 1));
  const minutesValue = Number.parseInt(minutesText, 10);
  const passValue = passMark.trim() === '' ? null : Number.parseInt(passMark, 10);

  const invalid =
    chosen.size === 0 ||
    available === 0 ||
    count < 1 ||
    (limited &&
      !(
        Number.isFinite(minutesValue) &&
        minutesValue >= 1 &&
        minutesValue <= STUDY_LIMITS.maxExamMinutes
      )) ||
    (passValue !== null && !(Number.isFinite(passValue) && passValue >= 1 && passValue <= 100));

  const start = async () => {
    if (invalid || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const state = await call('exam:start', {
        collectionIds: [...chosen],
        questionCount: count,
        timeLimitMinutes: limited ? minutesValue : null,
        passPercent: passValue,
      });
      if (state) onStart(state);
      else setProblem(m.noCards);
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="work-area">
      {banner}
      <header className="work-header">
        <h1>{m.title}</h1>
        <p className="muted">{m.lead}</p>
      </header>
      {setup.collections.length === 0 ? (
        <div className="empty-state">
          <p>{m.noCards}</p>
          <button type="button" className="button primary" onClick={onOpenCreate}>
            {t().review.goCreate}
          </button>
        </div>
      ) : (
        <div className="exam-setup">
          <form
            className="card exam-form"
            // The numbers are checked here, so that a count above the cards is lowered, not refused.
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <fieldset className="exam-collections">
              <legend>{m.collections}</legend>
              {setup.collections.map((collection) => (
                <label key={collection.id} className="check-line">
                  <input
                    type="checkbox"
                    checked={chosen.has(collection.id)}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(collection.id);
                      else next.delete(collection.id);
                      setChosen(next);
                    }}
                  />
                  <span className="exam-collection-name">{collection.name}</span>
                  <span className="muted">{t().common.cards(collection.cards)}</span>
                </label>
              ))}
            </fieldset>

            <div className="exam-fields">
              <div className="field">
                <label className="field-label" htmlFor={ids.questions}>
                  {m.questions}
                </label>
                <input
                  id={ids.questions}
                  className="text-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Math.max(most, 1)}
                  value={questions}
                  aria-describedby={ids.hint}
                  onChange={(event) => {
                    setQuestions(event.target.value);
                  }}
                />
                <p id={ids.hint} className="hint left">
                  {m.questionsHint(most)}
                </p>
              </div>
              <div className="field">
                <label className="field-label" htmlFor={ids.minutes}>
                  {m.timeLimit}
                </label>
                <input
                  id={ids.minutes}
                  className="text-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={STUDY_LIMITS.maxExamMinutes}
                  disabled={!limited}
                  value={limited ? minutesText : ''}
                  onChange={(event) => {
                    setMinutes(event.target.value);
                  }}
                />
                <label className="check-line">
                  <input
                    type="checkbox"
                    checked={!limited}
                    onChange={(event) => {
                      setLimited(!event.target.checked);
                    }}
                  />
                  <span>{m.noLimit}</span>
                </label>
              </div>
              <div className="field">
                <label className="field-label" htmlFor={ids.pass}>
                  {m.passMark}
                </label>
                <input
                  id={ids.pass}
                  className="text-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  value={passMark}
                  onChange={(event) => {
                    setPassMark(event.target.value);
                  }}
                />
                <p className="hint left">{m.passMarkHint}</p>
              </div>
            </div>

            {problem && (
              <p className="notice warning" role="alert">
                {problem}
              </p>
            )}
            <div className="form-actions">
              <button type="submit" className="button primary large" disabled={invalid || busy}>
                {m.start}
              </button>
              <p className="muted">
                {chosen.size === 0 || available === 0
                  ? m.chooseCollection
                  : m.summary(
                      count,
                      limited && Number.isFinite(minutesValue) ? minutesValue : null,
                    )}
              </p>
            </div>
          </form>

          <ExamHistory history={setup.history} />
        </div>
      )}
    </main>
  );
}

function ExamHistory({ history }: { history: readonly ExamSummary[] }) {
  const m = t().exam;
  const headingId = useId();
  return (
    <section className="card" aria-labelledby={headingId}>
      <h2 id={headingId}>{m.history}</h2>
      {history.length === 0 ? (
        <p className="muted">{m.noHistory}</p>
      ) : (
        <table className="domain-table exam-history">
          <thead>
            <tr>
              <th scope="col">{m.historyDate}</th>
              <th scope="col">{m.historyScore}</th>
              <th scope="col">{m.historyCorrect}</th>
              <th scope="col">{m.historyTime}</th>
              <th scope="col">{m.historyCollections}</th>
            </tr>
          </thead>
          <tbody>
            {history.map((entry) => (
              <tr key={entry.id}>
                <th scope="row">{whenOf(entry.at)}</th>
                <td>
                  <span className="exam-history-score">
                    {entry.percent}%
                    <PassChip passed={entry.passed} />
                  </span>
                </td>
                <td>{m.scoreLine(entry.correct, entry.total)}</td>
                <td>{formatClock(entry.durationSeconds)}</td>
                <td>{entry.collectionNames.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Seconds left, counted in the window from the deadline. Calls `onOver` once when none is left. */
function useRemaining(deadline: string | null, onOver: () => void): number | null {
  const [now, setNow] = useState(() => Date.now());
  const over = useRef(onOver);
  over.current = onOver;
  useEffect(() => {
    if (deadline === null) return undefined;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      window.clearInterval(timer);
    };
  }, [deadline]);
  const remaining =
    deadline === null ? null : Math.max(0, Math.ceil((new Date(deadline).getTime() - now) / 1000));
  const isOver = remaining === 0;
  useEffect(() => {
    if (isOver) over.current();
  }, [isOver]);
  return remaining;
}

/** The simulation on show: one question, or the list of all of them. */
function ExamRun({
  state,
  act,
  onLeave,
  problem,
}: {
  state: ExamState;
  act: (action: ExamAction) => void;
  onLeave: () => void;
  problem: string | null;
}) {
  const m = t().exam;
  const [asking, setAsking] = useState<'end' | 'leave' | null>(null);
  const remaining = useRemaining(state.deadline, () => {
    act({ type: 'tick' });
  });
  const total = state.questions.length;
  const question = state.questions[state.index];
  const blank = total - state.answered;

  // Said to a screen reader at five minutes and at one, not every second.
  const spoken = remaining === 300 || remaining === 60;
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (spoken) setAnnouncement(m.timeLeftSpoken(formatClock(remaining)));
  }, [spoken, remaining, m]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (asking !== null || event.ctrlKey || event.metaKey || event.altKey) return;
      if (state.overview || !question) return;
      const digit = Number.parseInt(event.key, 10);
      if (digit >= 1 && digit <= question.options.length) {
        const option = question.options[digit - 1];
        if (option) act({ type: 'select', optionId: option.id });
      } else if (event.key === 'ArrowRight') act({ type: 'next' });
      else if (event.key === 'ArrowLeft') act({ type: 'previous' });
      else if (event.key === 'f' || event.key === 'F') act({ type: 'flag' });
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [act, asking, question, state.overview]);

  if (!question) return null;
  const several = question.answerCount > 1;

  return (
    <main ref={focusOnMount} tabIndex={-1} className="exam-focus">
      <header className="exam-bar">
        <div className="exam-bar-brand">
          <Logo size={22} />
          <h1>{m.title}</h1>
        </div>
        <p className="exam-position">{m.questionOf(state.index + 1, total)}</p>
        <p
          className={remaining !== null && remaining <= 60 ? 'exam-clock low' : 'exam-clock'}
          aria-label={m.timeLeft}
        >
          <TimerIcon />
          {remaining === null ? m.noClock : formatClock(remaining)}
        </p>
        <button
          type="button"
          className="button small on-chrome"
          onClick={() => {
            setAsking('leave');
          }}
        >
          {m.leave}
        </button>
      </header>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <progress
        className="review-progress exam-progress"
        aria-label={m.overviewLead(state.answered, total, state.flagged)}
        max={total}
        value={state.answered}
      />

      <div className="exam-body">
        {problem && (
          <p className="notice warning" role="alert">
            {problem}
          </p>
        )}
        {state.overview ? (
          <section className="review-card exam-overview" aria-labelledby="exam-overview-title">
            <h2 id="exam-overview-title" className="review-question">
              {m.overviewTitle}
            </h2>
            <p className="muted">{m.overviewLead(state.answered, total, state.flagged)}</p>
            <ol className="exam-grid">
              {state.questions.map((entry, index) => {
                const answered = entry.selectedOptionIds.length > 0;
                return (
                  <li key={entry.cardId}>
                    <button
                      type="button"
                      className={`exam-cell${answered ? ' answered' : ''}${
                        entry.flagged ? ' flagged' : ''
                      }`}
                      aria-current={index === state.index ? 'true' : undefined}
                      aria-label={m.questionState(index + 1, answered, entry.flagged)}
                      onClick={() => {
                        act({ type: 'goTo', index });
                      }}
                    >
                      {index + 1}
                      {entry.flagged && <FlagIcon />}
                    </button>
                  </li>
                );
              })}
            </ol>
            <ul className="exam-legend muted">
              <li>
                <span className="exam-cell answered sample" aria-hidden="true" />
                {m.legendAnswered}
              </li>
              <li>
                <span className="exam-cell sample" aria-hidden="true" />
                {m.legendBlank}
              </li>
              <li>
                <FlagIcon />
                {m.legendFlagged}
              </li>
            </ul>
          </section>
        ) : (
          <section className="review-card" aria-label={m.questionOf(state.index + 1, total)}>
            {question.flagged && (
              <p className="exam-flag-note">
                <FlagIcon /> {m.flagged}
              </p>
            )}
            <h2 className="review-question">{question.question}</h2>
            {several && <p className="muted">{m.choose(question.answerCount)}</p>}
            <ol className="review-options">
              {question.options.map((option, index) => {
                const picked = question.selectedOptionIds.includes(option.id);
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      className={`review-option none${picked ? ' chosen' : ''}`}
                      aria-pressed={picked}
                      onClick={() => {
                        act({ type: 'select', optionId: option.id });
                      }}
                    >
                      <span className="option-number" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className="option-text">{option.text}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="hint">{m.hint(question.options.length)}</p>
          </section>
        )}
      </div>

      <footer className="exam-footer">
        <div className="exam-footer-group">
          {!state.overview && (
            <button
              type="button"
              className="button"
              aria-pressed={question.flagged}
              onClick={() => {
                act({ type: 'flag' });
              }}
            >
              <FlagIcon /> {m.flag}
            </button>
          )}
          <button
            type="button"
            className="button"
            onClick={() => {
              act({ type: 'overview', open: !state.overview });
            }}
          >
            {state.overview ? m.backToQuestion : m.allQuestions}
          </button>
        </div>
        <div className="exam-footer-group">
          {!state.overview && (
            <>
              <button
                type="button"
                className="button"
                disabled={state.index === 0}
                onClick={() => {
                  act({ type: 'previous' });
                }}
              >
                {m.previous}
              </button>
              <button
                type="button"
                className="button"
                disabled={state.index === total - 1}
                onClick={() => {
                  act({ type: 'next' });
                }}
              >
                {m.next}
              </button>
            </>
          )}
          <button
            type="button"
            className="button primary"
            onClick={() => {
              setAsking('end');
            }}
          >
            {m.end}
          </button>
        </div>
      </footer>

      {asking === 'end' && (
        <ConfirmDialog
          title={m.endTitle}
          body={
            <p>
              {blank > 0 ? m.endBlank(blank) : m.endAllAnswered} {m.endBody}
            </p>
          }
          confirm={m.endConfirm}
          cancel={m.keepGoing}
          onConfirm={() => {
            setAsking(null);
            act({ type: 'finish' });
          }}
          onCancel={() => {
            setAsking(null);
          }}
        />
      )}
      {asking === 'leave' && (
        <ConfirmDialog
          title={m.leaveTitle}
          body={<p>{m.leaveBody}</p>}
          confirm={m.leaveConfirm}
          cancel={m.keepGoing}
          onConfirm={onLeave}
          onCancel={() => {
            setAsking(null);
          }}
        />
      )}
    </main>
  );
}

function statusOf(question: ExamQuestionResult): 'correct' | 'wrong' | 'blank' {
  if (question.correct) return 'correct';
  return question.answered ? 'wrong' : 'blank';
}

function ResultQuestion({ question, number }: { question: ExamQuestionResult; number: number }) {
  const m = t().exam;
  const status = statusOf(question);
  const label = { correct: m.statusCorrect, wrong: m.statusWrong, blank: m.statusBlank }[status];
  return (
    <li>
      <details className={`exam-result-question ${status}`}>
        <summary>
          <span className="exam-result-number">{number}</span>
          <span className="exam-result-text">{question.question}</span>
          <span className={`exam-result-status ${status}`}>
            {status === 'correct' && <CheckIcon />}
            {status === 'wrong' && <CrossIcon />}
            {label}
          </span>
        </summary>
        <ol className="review-options">
          {question.options.map((option, index) => (
            <li key={option.id}>
              <div className={`review-option ${option.mark}`} aria-disabled="true">
                <span className="option-number" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="option-text">{option.text}</span>
                {option.mark === 'correct' && (
                  <span className="option-mark">
                    <CheckIcon /> {t().review.markCorrect}
                  </span>
                )}
                {option.mark === 'wrong' && (
                  <span className="option-mark">
                    <CrossIcon /> {t().review.markYours}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
        {question.explanation && (
          <div className="review-explanation">
            <p>{question.explanation}</p>
            {question.source.section && <p className="muted">{question.source.section}</p>}
          </div>
        )}
      </details>
    </li>
  );
}

function ExamResultView({
  result,
  banner,
  onClose,
}: {
  result: ExamResult;
  banner: ReactNode;
  onClose: () => void;
}) {
  const m = t().exam;
  const [onlyMissed, setOnlyMissed] = useState(false);
  const shown = result.questions
    .map((question, index) => ({ question, number: index + 1 }))
    .filter(({ question }) => !onlyMissed || !question.correct);

  return (
    <main ref={focusOnMount} tabIndex={-1} className="work-area">
      {banner}
      <header className="work-header">
        <h1>{m.resultTitle}</h1>
        {result.endedBy === 'time' && <p className="muted">{m.timeOver}</p>}
      </header>
      <div className="stats">
        <section className="card exam-score" aria-label={m.historyScore}>
          <p className="exam-score-value">{result.percent}%</p>
          <div className="exam-score-lines">
            <p>{m.scoreCorrect(result.correct, result.total)}</p>
            <p className="exam-score-pass">
              <PassChip passed={result.passed} />
              {result.passPercent !== null && (
                <span className="muted">{m.passAt(result.passPercent)}</span>
              )}
            </p>
          </div>
        </section>
        <ul className="stat-tiles">
          <li className="stat-tile">
            <span className="stat-value">{result.correct}</span>
            <span className="muted">{m.statusCorrect}</span>
          </li>
          <li className="stat-tile">
            <span className="stat-value">{result.wrong}</span>
            <span className="muted">{m.statusWrong}</span>
          </li>
          <li className="stat-tile">
            <span className="stat-value">{result.blank}</span>
            <span className="muted">{m.statusBlank}</span>
          </li>
          <li className="stat-tile">
            <span className="stat-value">{formatClock(result.durationSeconds)}</span>
            <span className="muted">{m.tileTime}</span>
          </li>
        </ul>

        {result.domains.length > 0 && (
          <section className="card">
            <h2>{m.byDomain}</h2>
            <table className="domain-table">
              <thead>
                <tr>
                  <th scope="col">{m.domain}</th>
                  <th scope="col">{m.historyCorrect}</th>
                  <th scope="col">{m.historyScore}</th>
                </tr>
              </thead>
              <tbody>
                {result.domains.map((domain) => (
                  <tr key={domain.name ?? ''}>
                    <th scope="row">{domain.name ?? m.noDomain}</th>
                    <td>{m.scoreLine(domain.correct, domain.total)}</td>
                    <td>
                      <span className="domain-ready">
                        <span className="domain-track" aria-hidden="true">
                          <span
                            className="domain-fill"
                            style={{
                              width: `${String(percentOf(domain.correct, domain.total))}%`,
                            }}
                          />
                        </span>
                        {percentOf(domain.correct, domain.total)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="card">
          <div className="exam-review-header">
            <h2>{m.reviewTitle}</h2>
            <div className="layout-toggle" role="group" aria-label={m.reviewTitle}>
              <button
                type="button"
                className="button small"
                aria-pressed={!onlyMissed}
                onClick={() => {
                  setOnlyMissed(false);
                }}
              >
                {m.showAll}
              </button>
              <button
                type="button"
                className="button small"
                aria-pressed={onlyMissed}
                onClick={() => {
                  setOnlyMissed(true);
                }}
              >
                {m.showMissed}
              </button>
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="muted">{m.nothingMissed}</p>
          ) : (
            <ol className="exam-result-list">
              {shown.map(({ question, number }) => (
                <ResultQuestion key={question.cardId} question={question} number={number} />
              ))}
            </ol>
          )}
        </section>

        <div className="form-actions">
          <button type="button" className="button primary" onClick={onClose}>
            {m.newExam}
          </button>
        </div>
      </div>
    </main>
  );
}

export function ExamScreen({ banner, onFocusChange, onOpenCreate }: ExamScreenProps) {
  const [setup, setSetup] = useState<ExamSetupView | null>(null);
  const [exam, setExam] = useState<ExamState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await call('exam:setup', null);
      setSetup(next);
      setExam(next.current);
      setProblem(null);
    } catch (caught) {
      setProblem(messageOf(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const running = exam?.phase === 'running';
  useEffect(() => {
    onFocusChange(running);
    return () => {
      onFocusChange(false);
    };
  }, [running, onFocusChange]);

  const act = useCallback(
    (action: ExamAction) => {
      void call('exam:act', action)
        .then((state) => {
          setProblem(null);
          // Null: the session is gone (the app restarted). Back to the form.
          if (state) setExam(state);
          else void load();
        })
        .catch((caught: unknown) => {
          setProblem(messageOf(caught));
        });
    },
    [load],
  );

  const close = useCallback(() => {
    void call('exam:close', null)
      .catch(() => undefined)
      .then(load);
  }, [load]);

  if (exam?.phase === 'running') {
    return <ExamRun state={exam} act={act} onLeave={close} problem={problem} />;
  }
  if (exam?.result) {
    return <ExamResultView result={exam.result} banner={banner} onClose={close} />;
  }
  if (!setup) {
    return (
      <main className="work-area" aria-busy={problem === null}>
        {banner}
        {problem && (
          <p className="notice warning" role="alert">
            {problem}
          </p>
        )}
      </main>
    );
  }
  return (
    <ExamSetup
      // A form of its own after each simulation: the collections may have changed.
      key={setup.history.length}
      setup={setup}
      banner={banner}
      onStart={setExam}
      onOpenCreate={onOpenCreate}
    />
  );
}
