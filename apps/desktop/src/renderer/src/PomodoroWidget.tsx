// The Pomodoro timer in the frame (ADR 025): a button on the rail that always shows the time
// left, and a panel with the controls. The timer itself runs in the main process, so it goes on
// while the user moves between areas or minimizes the window.
import {
  coreMessages,
  formatClock,
  POMODORO_FIELDS,
  POMODORO_LIMITS,
  pomodoroLengthsForm,
  readPomodoroLengths,
  type PomodoroSettings,
  type PomodoroState,
} from '@jade/core';
import { useEffect, useId, useRef, useState } from 'react';

import type { PomodoroAction } from '../../shared/ipc';
import { call, messageOf } from './api';
import { TimerIcon } from './icons';
import { t } from './i18n';

/** The state of the timer in the main process. Null until the first answer. */
function usePomodoro(): [PomodoroState | null, (state: PomodoroState) => void] {
  const [state, setState] = useState<PomodoroState | null>(null);
  useEffect(() => {
    let live = true;
    call('pomodoro:state', null).then(
      (first) => {
        if (live) setState(first);
      },
      () => undefined,
    );
    const stop = window.jade.on('pomodoro:changed', setState);
    return () => {
      live = false;
      stop();
    };
  }, []);
  return [state, setState];
}

function Lengths({
  settings,
  onSaved,
}: {
  settings: PomodoroSettings;
  onSaved: (state: PomodoroState) => void;
}) {
  const m = t().pomodoro;
  const [form, setForm] = useState(() => pomodoroLengthsForm(settings));
  const [note, setNote] = useState<{ kind: 'saved' | 'problem'; text: string } | null>(null);
  const baseId = useId();
  const labels: Record<keyof PomodoroSettings, string> = {
    focusMinutes: m.focusMinutes,
    shortBreakMinutes: m.shortBreakMinutes,
    longBreakMinutes: m.longBreakMinutes,
    roundsBeforeLongBreak: m.rounds,
  };
  const read = readPomodoroLengths(form);

  return (
    <form
      className="pomodoro-lengths"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!read.ok) {
          setNote({
            kind: 'problem',
            text: `${labels[read.field]}: ${m.outOfRange(read.min, read.max)}`,
          });
          return;
        }
        call('pomodoro:saveSettings', read.settings).then(
          (state) => {
            onSaved(state);
            setNote({ kind: 'saved', text: m.saved });
          },
          (caught: unknown) => {
            setNote({ kind: 'problem', text: messageOf(caught) });
          },
        );
      }}
    >
      {POMODORO_FIELDS.map((field) => (
        <div className="pomodoro-length" key={field}>
          <label htmlFor={`${baseId}-${field}`}>{labels[field]}</label>
          <input
            id={`${baseId}-${field}`}
            className="text-input"
            type="number"
            inputMode="numeric"
            min={POMODORO_LIMITS[field].min}
            max={POMODORO_LIMITS[field].max}
            value={form[field]}
            aria-invalid={
              note?.kind === 'problem' && !read.ok && read.field === field ? true : undefined
            }
            onChange={(event) => {
              setForm({ ...form, [field]: event.target.value });
              setNote(null);
            }}
          />
        </div>
      ))}
      <button type="submit" className="button on-chrome small">
        {t().common.save}
      </button>
      <p className="pomodoro-note" role="status">
        {note?.kind === 'saved' ? note.text : ''}
      </p>
      {note?.kind === 'problem' && (
        <p className="pomodoro-note problem" role="alert">
          {note.text}
        </p>
      )}
    </form>
  );
}

interface PomodoroWidgetProps {
  open: boolean;
  /** The panel sits over the work area: the web views of the browsers step aside for it. */
  onOpenChange: (open: boolean) => void;
}

export function PomodoroWidget({ open, onOpenChange }: PomodoroWidgetProps) {
  const m = t().pomodoro;
  const [state, setState] = usePomodoro();
  const [problem, setProblem] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // A click anywhere else closes the panel, as a menu does.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        onOpenChange(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, onOpenChange]);

  if (!state) return null;
  const phases = coreMessages().study.pomodoro.phases;
  const clock = formatClock(state.remainingSeconds);
  const act = (type: PomodoroAction) => {
    setProblem(null);
    call('pomodoro:act', { type }).then(setState, (caught: unknown) => {
      setProblem(messageOf(caught));
    });
  };
  const done = state.totalSeconds === 0 ? 0 : 1 - state.remainingSeconds / state.totalSeconds;

  return (
    <div
      className="pomodoro"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        onOpenChange(false);
        button.current?.focus();
      }}
    >
      <button
        type="button"
        ref={button}
        className={`rail-item pomodoro-button ${state.status}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={m.open(phases[state.phase], clock, m.status[state.status])}
        onClick={() => {
          onOpenChange(!open);
        }}
      >
        <TimerIcon />
        <span className="pomodoro-time">{clock}</span>
      </button>
      {open && (
        <div className="pomodoro-panel" id={panelId} role="dialog" aria-label={m.title}>
          <div className="pomodoro-head">
            <span className={`pomodoro-phase ${state.phase}`}>{phases[state.phase]}</span>
            <span className="pomodoro-round">
              {m.round(state.round, state.settings.roundsBeforeLongBreak)}
            </span>
          </div>
          {/* The button on the rail already says the time to a screen reader. */}
          <p className="pomodoro-clock" aria-hidden="true">
            {clock}
          </p>
          <progress className="pomodoro-progress" max={1} value={done} aria-hidden="true" />
          <div className="pomodoro-actions">
            {state.status === 'running' ? (
              <button
                type="button"
                className="button primary"
                autoFocus
                onClick={() => {
                  act('pause');
                }}
              >
                {m.pause}
              </button>
            ) : (
              <button
                type="button"
                className="button primary"
                autoFocus
                onClick={() => {
                  act('start');
                }}
              >
                {state.status === 'paused' ? m.resume : m.start}
              </button>
            )}
            <button
              type="button"
              className="button on-chrome"
              onClick={() => {
                act('skip');
              }}
            >
              {m.skip}
            </button>
            <button
              type="button"
              className="button on-chrome"
              onClick={() => {
                act('reset');
              }}
            >
              {m.reset}
            </button>
          </div>
          <p className="pomodoro-today">{m.today(state.finishedToday, state.focusMinutesToday)}</p>
          {problem && (
            <p className="pomodoro-note problem" role="alert">
              {problem}
            </p>
          )}
          <details className="pomodoro-settings">
            <summary>{m.lengths}</summary>
            <Lengths settings={state.settings} onSaved={setState} />
          </details>
        </div>
      )}
    </div>
  );
}
