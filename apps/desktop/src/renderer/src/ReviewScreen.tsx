// Review (screen D3): one due card in the centre. An answer marks the options (red with an X
// and "Your answer", green with a check and "Correct"), shows the explanation with its source,
// and offers Again / Hard / Good / Easy with what each would do (F13, F14). The session, the
// shuffle and the schedule are core's, in the main process; before an answer this screen does
// not hold which option is right.
import {
  answerSoundFor,
  type Rating,
  type ReviewState,
  type TutorAnswer,
  type WorkspaceSummary,
} from '@jade/core';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';

import { playAnswerSound } from './answerSound';
import { call, messageOf } from './api';
import { MediaBlock } from './CardMedia';
import { focusOnMount } from './focus';
import { CheckIcon, CrossIcon } from './icons';
import { t } from './i18n';

interface ReviewScreenProps {
  summary: WorkspaceSummary;
  banner: ReactNode;
  /** The collection to review. Null: the cards due today in all collections. */
  collectionId: string | null;
  onScopeChange: (collectionId: string | null) => void;
  /** A card was rated: the counts of the sidebar are out of date. */
  onChanged: () => void;
  onOpenCreate: () => void;
}

const RATING_CLASS: Record<Rating, string> = {
  Again: 'again',
  Hard: 'hard',
  Good: 'good',
  Easy: 'easy',
};

/** True while the keyboard is choosing in a list or writing: the number keys stay out of it. */
function isChoosing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('select, input, textarea') !== null;
}

/** True for an option button of the card on show. */
function isReviewOption(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('.review-option') !== null;
}

/** True when Space already means something on the element that has the focus. */
function usesSpace(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    // On a player of the card's media (ADR 030), Space plays and pauses.
    target.closest('button, select, input, textarea, a[href], audio, video') !== null
  );
}

/** What happened, in words, for someone who does not see the colours. */
function outcomeText(state: ReviewState): string {
  if (state.phase !== 'answered' || !state.card) return '';
  const correctOptions = state.card.options.filter((option) => option.mark === 'correct');
  const correct = correctOptions.map((option) => option.text).join('; ');
  const several = correctOptions.length > 1;
  const m = t().review;
  if (state.wasCorrect === true) return m.correct;
  if (state.wasCorrect === false) return m.notCorrect(correct, several);
  return m.theCorrect(correct, several);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return t().review.thePage;
  }
}

export function ReviewScreen({
  summary,
  banner,
  collectionId,
  onScopeChange,
  onChanged,
  onOpenCreate,
}: ReviewScreenProps) {
  const [state, setState] = useState<ReviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One call at a time: a second key press while the first is on its way is dropped.
  const calling = useRef(false);
  // A short sound marks a right and a wrong answer (ADR 033), unless Settings turned it off.
  const sounds = useRef(false);
  useEffect(() => {
    let stale = false;
    call('preferences:get', null)
      .then((preferences) => {
        if (!stale) sounds.current = preferences.answerSounds;
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, []);

  const run = async (request: () => Promise<ReviewState>): Promise<ReviewState | null> => {
    if (calling.current) return null;
    calling.current = true;
    try {
      const next = await request();
      const sound = sounds.current ? answerSoundFor(state, next) : null;
      if (sound) playAnswerSound(sound);
      setState(next);
      setError(null);
      return next;
    } catch (caught) {
      setError(messageOf(caught));
      return null;
    } finally {
      calling.current = false;
    }
  };

  useEffect(() => {
    let stale = false;
    setState(null);
    call('review:start', { collectionId })
      .then((next) => {
        if (!stale) setState(next);
      })
      .catch((caught: unknown) => {
        if (!stale) setError(messageOf(caught));
      });
    return () => {
      stale = true;
    };
  }, [collectionId]);

  const answer = (optionId: string) => void run(() => call('review:answer', { optionId }));
  const reveal = () => void run(() => call('review:reveal', null));
  const check = () => void run(() => call('review:check', null));
  const rate = (rating: Rating) =>
    void run(() => call('review:rate', { rating })).then((next) => {
      if (next) onChanged();
    });
  const openSource = () => {
    call('review:openSource', null).catch((caught: unknown) => {
      setError(messageOf(caught));
    });
  };

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    // A key that is held down repeats: only the press itself answers or rates.
    if (event.repeat) return;
    if (!state?.card || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isChoosing(event.target)) return;
    const index = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
    if (state.phase === 'question') {
      const option = state.card.options[index];
      if (option) {
        answer(option.id);
        event.preventDefault();
      } else if (event.key === ' ' && !usesSpace(event.target)) {
        reveal();
        event.preventDefault();
      } else if (
        event.key === 'Enter' &&
        state.card.answerCount > 1 &&
        state.selectedOptionIds.length === state.card.answerCount &&
        // On an option, Enter checks the selection instead of unselecting that option.
        (!usesSpace(event.target) || isReviewOption(event.target))
      ) {
        check();
        event.preventDefault();
      }
    } else if (state.phase === 'answered') {
      const choice = state.ratings[index];
      if (choice) {
        rate(choice.rating);
        event.preventDefault();
      }
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      onShortcut(event);
    };
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, []);

  const scoped = summary.collections.find((entry) => entry.id === collectionId);
  const cardCount = scoped
    ? scoped.cardCount
    : summary.collections.reduce((sum, entry) => sum + entry.cardCount, 0);
  const todayOf = (entry: { dueCount: number; newCount: number }) =>
    entry.dueCount + entry.newCount;
  const m = t().review;

  const scope = summary.collections.length > 0 && (
    <div className="review-scope">
      <label className="visually-hidden" htmlFor="review-scope">
        {m.scopeLabel}
      </label>
      <select
        id="review-scope"
        className="text-input"
        value={collectionId ?? ''}
        onChange={(event) => {
          onScopeChange(event.target.value === '' ? null : event.target.value);
        }}
      >
        <option value="">{m.allToday(summary.reviewCount)}</option>
        {summary.collections.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {m.collectionToday(entry.name, todayOf(entry))}
          </option>
        ))}
      </select>
    </div>
  );

  const messages = (
    <>
      {banner}
      {error && (
        <p className="banner warning" role="alert">
          {error}
        </p>
      )}
    </>
  );

  if (!state?.card) {
    return (
      <main
        ref={focusOnMount}
        tabIndex={-1}
        className="work-area"
        aria-busy={state === null && error === null}
      >
        {messages}
        <div className="review-column">
          <header className="review-header">
            {scope}
            {state && state.reviewed > 0 && (
              <p className="muted">{m.reviewedCount(state.reviewed)}</p>
            )}
          </header>
          <h1 className="visually-hidden">{m.title}</h1>
          {state && (
            <div className="empty-state">
              {state.reviewed > 0 ? (
                <p>{m.done}</p>
              ) : cardCount === 0 ? (
                <>
                  <p>{scoped ? m.collectionEmpty : m.noCards}</p>
                  <button type="button" className="text-link" onClick={onOpenCreate}>
                    {m.goCreate}
                  </button>
                </>
              ) : (
                <p>{m.nothingToday}</p>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  const { card } = state;
  const answered = state.phase === 'answered';
  const several = card.answerCount > 1;
  const ready = several && state.selectedOptionIds.length === card.answerCount;
  const total = state.reviewed + state.remaining;
  const collection = summary.collections.find((entry) => entry.id === card.collectionId);

  return (
    <main ref={focusOnMount} tabIndex={-1} className="work-area">
      {messages}
      <div className="review-column">
        <header className="review-header">
          {scope}
          <p className="muted">{m.progress(state.remaining, state.reviewed)}</p>
        </header>
        <progress
          className="review-progress"
          aria-label={m.progressLabel}
          max={total}
          value={state.reviewed}
        />
        <h1 className="visually-hidden">{m.title}</h1>

        <section className="review-card" aria-label={m.card}>
          <ul className="chips" aria-label={m.chips}>
            {collectionId === null && collection && <li className="chip">{collection.name}</li>}
            {card.tags.slice(0, 3).map((tag) => (
              <li key={tag} className="chip">
                {tag}
              </li>
            ))}
          </ul>
          <h2 className="review-question">{card.question}</h2>
          {card.media && <MediaBlock media={card.media} />}
          {several && <p className="muted">{m.choose(card.answerCount)}</p>}
          <ol className="review-options">
            {card.options.map((option, index) => (
              <li key={option.id}>
                <button
                  type="button"
                  className={`review-option ${option.mark}${
                    !answered && state.selectedOptionIds.includes(option.id) ? ' chosen' : ''
                  }`}
                  aria-pressed={
                    several && !answered ? state.selectedOptionIds.includes(option.id) : undefined
                  }
                  // Not `disabled`: a button that is disabled while it has the focus takes the
                  // keyboard with it, and the next keys are the ratings.
                  aria-disabled={answered}
                  onClick={() => {
                    if (!answered) answer(option.id);
                  }}
                >
                  <span className="option-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="option-text">{option.text}</span>
                  {option.mark === 'correct' && (
                    <span className="option-mark">
                      <CheckIcon /> {m.markCorrect}
                    </span>
                  )}
                  {option.mark === 'wrong' && (
                    <span className="option-mark">
                      <CrossIcon /> {m.markYours}
                    </span>
                  )}
                  {option.mark === 'correct' &&
                    several &&
                    !state.selectedOptionIds.includes(option.id) &&
                    state.selectedOptionIds.length > 0 && (
                      <span className="option-mark">{m.missed}</span>
                    )}
                </button>
              </li>
            ))}
          </ol>
          <p className="visually-hidden" role="status">
            {outcomeText(state)}
          </p>
          {answered && (
            <div className="review-explanation">
              {state.explanation && <p>{state.explanation}</p>}
              {state.explanationMedia && <MediaBlock media={state.explanationMedia} />}
              {state.source?.url ? (
                <button type="button" className="text-link" onClick={openSource}>
                  {m.source(state.source.section || hostOf(state.source.url))}
                </button>
              ) : (
                <p className="muted">{m.source(state.source?.section || m.pastedText)}</p>
              )}
            </div>
          )}
          {answered && state.wasCorrect === false && (
            <TutorPanel key={card.id} onAdded={onChanged} />
          )}
        </section>

        {answered ? (
          <div className="review-ratings" role="group" aria-label={m.ratingsGroup}>
            {state.ratings.map((choice) => (
              <button
                key={choice.rating}
                type="button"
                className={`rating ${RATING_CLASS[choice.rating]}`}
                onClick={() => {
                  rate(choice.rating);
                }}
              >
                {m.ratings[choice.rating]} · {choice.interval}
              </button>
            ))}
          </div>
        ) : (
          <div className="review-ratings">
            {several && (
              <button
                type="button"
                className="button primary"
                aria-disabled={!ready}
                onClick={() => {
                  if (ready) check();
                }}
              >
                {m.check}
              </button>
            )}
            <button type="button" className="button" onClick={reveal}>
              {m.show}
            </button>
          </div>
        )}
        <p className="hint">
          {several ? m.hintSeveral(card.options.length) : m.hintOne(card.options.length)}
        </p>
      </div>
    </main>
  );
}

/**
 * The tutor after a wrong answer (MVP 2): why the answer is wrong, and a contrast card the user
 * may add. Asked only when the user wants it: it is one request with their API key.
 */
function TutorPanel({ onAdded }: { onAdded: () => void }) {
  const [answer, setAnswer] = useState<TutorAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const [added, setAdded] = useState(false);

  const ask = async () => {
    setAsking(true);
    try {
      setAnswer(await call('review:tutor', null));
    } catch (caught) {
      setAnswer({ ok: false, kind: 'invalid-response', message: messageOf(caught) });
    } finally {
      setAsking(false);
    }
  };
  const add = async () => {
    try {
      const result = await call('review:addContrast', null);
      if (result.added) {
        setAdded(true);
        onAdded();
      }
    } catch (caught) {
      setAnswer({ ok: false, kind: 'invalid-response', message: messageOf(caught) });
    }
  };

  const m = t().review;
  if (answer === null) {
    return (
      <div className="tutor">
        <button
          type="button"
          className="text-link"
          aria-busy={asking}
          disabled={asking}
          title={m.tutorTitle}
          onClick={() => void ask()}
        >
          {asking ? m.tutorAsking : m.tutorAsk}
        </button>
      </div>
    );
  }
  if (!answer.ok) {
    return (
      <div className="tutor" role="alert">
        <p className="warning-text">{answer.message}</p>
      </div>
    );
  }
  const contrast = answer.contrast;
  return (
    <section className="tutor" aria-label={m.tutor}>
      <p>{answer.explanation}</p>
      {contrast && (
        <div className="tutor-contrast">
          <p className="field-label">{m.contrast}</p>
          <p>{contrast.question}</p>
          <ul>
            {contrast.options.map((option) => (
              <li key={option.id}>
                {option.text}
                {contrast.correctOptionIds.includes(option.id) && (
                  <span className="muted">{m.contrastCorrect}</span>
                )}
              </li>
            ))}
          </ul>
          {added ? (
            <p role="status">{m.added}</p>
          ) : (
            <button type="button" className="button" onClick={() => void add()}>
              {m.addCard}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
