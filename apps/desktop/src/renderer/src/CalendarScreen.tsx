// The calendar (ADR 025): a month with what each day holds (the user's entries, the cards that
// fall due, the study done) and, next to it, the chosen day with its entries and the form to add
// or change one. The entry form is read in the main process, by core.
import {
  coreMessages,
  emptyEventForm,
  EVENT_KINDS,
  eventFormOf,
  getLocale,
  shiftMonth,
  STUDY_LIMITS,
  type CalendarDay,
  type CalendarEvent,
  type CalendarMonth,
  type EventForm,
  type EventFormErrors,
  type EventKind,
} from '@jade/core';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { call, messageOf } from './api';
import { ConfirmDialog } from './ConfirmDialog';
import { BackIcon, ForwardIcon, PencilIcon, PlusIcon, TrashIcon } from './icons';
import { t } from './i18n';

/** Entries named inside a day of the grid; the rest is a count. */
const NAMED_PER_DAY = 2;

/** A calendar date has no time zone: it is formatted as the UTC day it names. */
function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(getLocale(), {
    ...options,
    timeZone: 'UTC',
  });
}

function timeOf(event: CalendarEvent): string {
  const m = t().calendar;
  if (event.time === null) return m.allDay;
  return event.durationMinutes === null
    ? event.time
    : `${event.time} · ${m.minutes(event.durationMinutes)}`;
}

interface EntryFormProps {
  /** The entry being changed, or null for a new one. */
  editing: CalendarEvent | null;
  date: string;
  collections: readonly { id: string; name: string }[];
  onSaved: (event: CalendarEvent) => void;
  onCancel: () => void;
}

function EntryForm({ editing, date, collections, onSaved, onCancel }: EntryFormProps) {
  const m = t().calendar;
  const [form, setForm] = useState<EventForm>(() =>
    editing ? eventFormOf(editing) : emptyEventForm(date),
  );
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const kinds = coreMessages().study.eventKinds;
  const set = (patch: Partial<EventForm>) => {
    setForm((now) => ({ ...now, ...patch }));
  };
  const describedBy = (field: keyof EventFormErrors, hint?: string) =>
    [errors[field] ? `${id}-${field}-error` : null, hint ?? null].filter(Boolean).join(' ') ||
    undefined;
  const errorOf = (field: keyof EventFormErrors) =>
    errors[field] ? (
      <p className="field-error" id={`${id}-${field}-error`}>
        {errors[field]}
      </p>
    ) : null;
  // The collection of an entry may be gone: it stays chosen until the user picks another.
  const knownCollection =
    form.collectionId === null || collections.some((entry) => entry.id === form.collectionId);

  return (
    <form
      className="entry-form"
      aria-label={editing ? m.editEntry : m.addEntry}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setProblem(null);
        call('calendar:saveEvent', { id: editing?.id ?? null, form })
          .then(
            (answer) => {
              if (answer.ok) onSaved(answer.event);
              else setErrors(answer.errors);
            },
            (caught: unknown) => {
              setProblem(messageOf(caught));
            },
          )
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <h3>{editing ? m.editEntry : m.addEntry}</h3>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-title`}>
          {m.entryTitle}
        </label>
        <input
          id={`${id}-title`}
          className="text-input"
          autoFocus
          maxLength={STUDY_LIMITS.maxTitleLength}
          value={form.title}
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={describedBy('title')}
          onChange={(event) => {
            set({ title: event.target.value });
          }}
        />
        {errorOf('title')}
      </div>
      <div className="entry-row">
        <div className="field">
          <label className="field-label" htmlFor={`${id}-date`}>
            {m.date}
          </label>
          <input
            id={`${id}-date`}
            className="text-input"
            type="date"
            value={form.date}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={describedBy('date')}
            onChange={(event) => {
              set({ date: event.target.value });
            }}
          />
          {errorOf('date')}
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-kind`}>
            {m.kind}
          </label>
          <select
            id={`${id}-kind`}
            className="text-input"
            value={form.kind}
            onChange={(event) => {
              set({ kind: event.target.value as EventKind });
            }}
          >
            {EVENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kinds[kind]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="entry-row">
        <div className="field">
          <label className="field-label" htmlFor={`${id}-time`}>
            {m.time}
          </label>
          <input
            id={`${id}-time`}
            className="text-input"
            type="time"
            value={form.time}
            aria-invalid={errors.time ? true : undefined}
            aria-describedby={describedBy('time', `${id}-time-hint`)}
            onChange={(event) => {
              set({ time: event.target.value });
            }}
          />
          {errorOf('time')}
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-duration`}>
            {m.duration}
          </label>
          <input
            id={`${id}-duration`}
            className="text-input"
            type="number"
            inputMode="numeric"
            min={5}
            max={1440}
            step={5}
            value={form.duration}
            aria-invalid={errors.duration ? true : undefined}
            aria-describedby={describedBy('duration')}
            onChange={(event) => {
              set({ duration: event.target.value });
            }}
          />
          {errorOf('duration')}
        </div>
      </div>
      <p className="muted entry-hint" id={`${id}-time-hint`}>
        {m.timeHint}
      </p>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-collection`}>
          {m.collection}
        </label>
        <select
          id={`${id}-collection`}
          className="text-input"
          value={form.collectionId ?? ''}
          onChange={(event) => {
            set({ collectionId: event.target.value === '' ? null : event.target.value });
          }}
        >
          <option value="">{m.noCollection}</option>
          {!knownCollection && form.collectionId !== null && (
            <option value={form.collectionId}>{coreMessages().collectionGone}</option>
          )}
          {collections.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-notes`}>
          {m.notes}
        </label>
        <textarea
          id={`${id}-notes`}
          className="text-input"
          rows={3}
          maxLength={STUDY_LIMITS.maxEventNotesLength}
          value={form.notes}
          aria-invalid={errors.notes ? true : undefined}
          aria-describedby={describedBy('notes')}
          onChange={(event) => {
            set({ notes: event.target.value });
          }}
        />
        {errorOf('notes')}
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={busy}>
          {m.saveEntry}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          {t().common.cancel}
        </button>
      </div>
    </form>
  );
}

function DayCell({
  day,
  selected,
  onSelect,
}: {
  day: CalendarDay;
  selected: boolean;
  onSelect: (date: string) => void;
}) {
  const m = t().calendar;
  const label = formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' });
  const classes = ['calendar-day'];
  if (!day.inMonth) classes.push('outside');
  if (day.today) classes.push('today');
  return (
    <td>
      <button
        type="button"
        className={classes.join(' ')}
        aria-pressed={selected}
        aria-current={day.today ? 'date' : undefined}
        aria-label={m.dayLabel(label, day.events.length, day.due)}
        onClick={() => {
          onSelect(day.date);
        }}
      >
        <span className="calendar-number">{day.dayOfMonth}</span>
        {day.events.slice(0, NAMED_PER_DAY).map((event) => (
          <span key={event.id} className={`calendar-entry ${event.kind}`}>
            {event.title}
          </span>
        ))}
        {day.events.length > NAMED_PER_DAY && (
          <span className="calendar-more">{m.more(day.events.length - NAMED_PER_DAY)}</span>
        )}
        {day.due > 0 && <span className="calendar-due">{m.dueShort(day.due)}</span>}
        {day.due === 0 && day.reviews + day.focusMinutes + day.exams > 0 && (
          <span className="calendar-done" />
        )}
      </button>
    </td>
  );
}

interface CalendarScreenProps {
  banner: ReactNode;
  collections: readonly { id: string; name: string }[];
  /** Goes up when a sync or the end of a focus period may have changed what the days hold. */
  dataVersion: number;
  onReview: () => void;
}

type Editing = { mode: 'new' } | { mode: 'edit'; event: CalendarEvent } | null;

export function CalendarScreen({
  banner,
  collections,
  dataVersion,
  onReview,
}: CalendarScreenProps) {
  const m = t().calendar;
  const [month, setMonth] = useState<CalendarMonth | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<CalendarEvent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const headingId = useId();

  const load = useCallback((at: { year: number; month: number } | null) => {
    call('calendar:month', at).then(
      (loaded) => {
        setMonth(loaded);
        // The chosen day stays while it is on show; another month starts on today or its 1st.
        setSelected((now) => {
          const inMonth = loaded.weeks.flat().filter((entry) => entry.inMonth);
          if (now !== null && inMonth.some((entry) => entry.date === now)) return now;
          return inMonth.find((entry) => entry.today)?.date ?? inMonth[0]?.date ?? loaded.today;
        });
        setProblem(null);
      },
      (caught: unknown) => {
        setProblem(messageOf(caught));
      },
    );
  }, []);
  // The month on show, for the effect below: it loads when the screen opens and after a sync,
  // not on every change of month, which `show` loads itself.
  const shown = useRef<{ year: number; month: number } | null>(null);
  shown.current = month ? { year: month.year, month: month.month } : null;
  useEffect(() => {
    load(shown.current);
  }, [load, dataVersion]);

  if (!month) {
    return (
      <main className="work-area" aria-busy={problem === null}>
        {banner}
        {problem && (
          <p className="banner warning" role="alert">
            {problem}
          </p>
        )}
      </main>
    );
  }

  const days = month.weeks.flat();
  const day = days.find((entry) => entry.date === selected) ?? null;
  const show = (at: { year: number; month: number }, select?: string) => {
    setEditing(null);
    if (select) setSelected(select);
    load(at);
  };
  const monthLabel = formatDate(
    `${String(month.year)}-${String(month.month).padStart(2, '0')}-01`,
    { month: 'long', year: 'numeric' },
  );
  const reload = () => {
    load({ year: month.year, month: month.month });
  };
  const hasActivity = day !== null && day.reviews + day.focusMinutes + day.exams + day.due > 0;

  return (
    <>
      <main className="work-area">
        {banner}
        <header className="work-header">
          <h1>{m.title}</h1>
          <p className="muted">{m.lead}</p>
        </header>
        {problem && (
          <p className="banner warning" role="alert">
            {problem}
          </p>
        )}
        <div className="calendar-bar">
          <button
            type="button"
            className="icon-button"
            aria-label={m.previousMonth}
            title={m.previousMonth}
            onClick={() => {
              show(shiftMonth(month, -1));
            }}
          >
            <BackIcon />
          </button>
          <h2 id={headingId} className="calendar-month" aria-live="polite">
            {monthLabel}
          </h2>
          <button
            type="button"
            className="icon-button"
            aria-label={m.nextMonth}
            title={m.nextMonth}
            onClick={() => {
              show(shiftMonth(month, 1));
            }}
          >
            <ForwardIcon />
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              show(
                { year: Number(month.today.slice(0, 4)), month: Number(month.today.slice(5, 7)) },
                month.today,
              );
            }}
          >
            {m.today}
          </button>
        </div>
        <table className="calendar" aria-labelledby={headingId}>
          <thead>
            <tr>
              {(month.weeks[0] ?? []).map((weekday) => (
                <th key={weekday.date} scope="col">
                  <span aria-hidden="true">{formatDate(weekday.date, { weekday: 'short' })}</span>
                  <span className="visually-hidden">
                    {formatDate(weekday.date, { weekday: 'long' })}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {month.weeks.map((week) => (
              <tr key={week[0]?.date}>
                {week.map((entry) => (
                  <DayCell
                    key={entry.date}
                    day={entry}
                    selected={entry.date === selected}
                    onSelect={(date) => {
                      setSelected(date);
                      setEditing(null);
                    }}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </main>
      <aside className="detail-panel calendar-detail" aria-label={m.title}>
        {day && (
          <>
            <h2>{formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
            {editing ? (
              <EntryForm
                key={editing.mode === 'edit' ? editing.event.id : 'new'}
                editing={editing.mode === 'edit' ? editing.event : null}
                date={day.date}
                collections={collections}
                onCancel={() => {
                  setEditing(null);
                }}
                onSaved={(event) => {
                  setEditing(null);
                  setSelected(event.date);
                  load({
                    year: Number(event.date.slice(0, 4)),
                    month: Number(event.date.slice(5, 7)),
                  });
                }}
              />
            ) : (
              <>
                <section className="calendar-section">
                  <h3>{m.activity}</h3>
                  {hasActivity ? (
                    <ul className="calendar-facts">
                      {day.due > 0 && (
                        <li>
                          {m.due(day.due)}
                          {day.today && (
                            <button type="button" className="link-button" onClick={onReview}>
                              {m.reviewNow}
                            </button>
                          )}
                        </li>
                      )}
                      {day.reviews > 0 && <li>{m.reviews(day.reviews)}</li>}
                      {day.focusMinutes > 0 && <li>{m.focus(day.focusMinutes)}</li>}
                      {day.exams > 0 && <li>{m.exams(day.exams)}</li>}
                    </ul>
                  ) : (
                    <p className="muted">{m.nothing}</p>
                  )}
                </section>
                <section className="calendar-section">
                  <h3>{m.entries}</h3>
                  {day.events.length === 0 ? (
                    <p className="muted">{m.noEntries}</p>
                  ) : (
                    <ul className="calendar-entries">
                      {day.events.map((event) => (
                        <li key={event.id} className={`calendar-item ${event.kind}`}>
                          <div className="calendar-item-text">
                            <strong>{event.title}</strong>
                            <span className="muted">
                              {timeOf(event)} · {coreMessages().study.eventKinds[event.kind]}
                              {event.collectionName ? ` · ${event.collectionName}` : ''}
                            </span>
                            {event.notes !== '' && <p>{event.notes}</p>}
                          </div>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={m.editOf(event.title)}
                            title={t().common.edit}
                            onClick={() => {
                              setEditing({ mode: 'edit', event });
                            }}
                          >
                            <PencilIcon />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={m.deleteOf(event.title)}
                            title={m.deleteEntry}
                            onClick={() => {
                              setDeleting(event);
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => {
                      setEditing({ mode: 'new' });
                    }}
                  >
                    <PlusIcon />
                    {m.newEntry}
                  </button>
                </section>
              </>
            )}
          </>
        )}
      </aside>
      {deleting && (
        <ConfirmDialog
          title={m.deleteTitle}
          body={<p>{m.deleteBody(deleting.title)}</p>}
          confirm={m.deleteConfirm}
          cancel={t().common.cancel}
          onConfirm={() => {
            const { id } = deleting;
            setDeleting(null);
            call('calendar:deleteEvent', { id }).then(reload, (caught: unknown) => {
              setProblem(messageOf(caught));
            });
          }}
          onCancel={() => {
            setDeleting(null);
          }}
        />
      )}
    </>
  );
}
