// The board (ADR 025): sticky notes for what the user wants in sight while studying. A note is
// saved as it is written; its colour, its place and its removal are one click each.
import {
  coreMessages,
  DEFAULT_NOTE_COLOR,
  MAX_NOTE_LENGTH,
  NOTE_COLORS,
  type StickyNote,
} from '@jade/core';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { call, messageOf } from './api';
import { ConfirmDialog } from './ConfirmDialog';
import { BackIcon, ForwardIcon, PlusIcon, TrashIcon } from './icons';
import { t } from './i18n';

/** How long after the last key a note is saved. */
const SAVE_DELAY_MS = 600;
/** From how few characters left the count is shown. */
const SHOW_LEFT_BELOW = 200;

interface NoteCardProps {
  note: StickyNote;
  index: number;
  total: number;
  /** The note was just made: the caret goes into it. */
  fresh: boolean;
  onBoard: (notes: StickyNote[]) => void;
  onProblem: (message: string) => void;
  onAskDelete: (note: StickyNote, text: string) => void;
}

function NoteCard({ note, index, total, fresh, onBoard, onProblem, onAskDelete }: NoteCardProps) {
  const m = t().board;
  const [text, setText] = useState(note.text);
  /** The text the main process has. What differs from it is still to be saved. */
  const saved = useRef(note.text);
  const latest = useRef(text);
  latest.current = text;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = latest.current;
    if (next === saved.current) return;
    saved.current = next;
    call('notes:update', { id: note.id, text: next }).then(onBoard, (caught: unknown) => {
      onProblem(messageOf(caught));
    });
  }, [note.id, onBoard, onProblem]);

  // A note that leaves the screen with unsaved text is saved on the way out.
  useEffect(() => save, [save]);

  // A sync brought another text for this note while nothing was being typed here.
  useEffect(() => {
    if (latest.current === saved.current && note.text !== saved.current) {
      saved.current = note.text;
      setText(note.text);
    }
  }, [note.text]);

  const move = (toIndex: number) => {
    call('notes:move', { id: note.id, toIndex }).then(onBoard, (caught: unknown) => {
      onProblem(messageOf(caught));
    });
  };
  const left = MAX_NOTE_LENGTH - text.length;
  const colors = coreMessages().study.noteColors;

  return (
    <li className={`note ${note.color}`}>
      <textarea
        className="note-text"
        aria-label={`${m.noteText} · ${m.position(index + 1, total)}`}
        placeholder={m.placeholder}
        value={text}
        maxLength={MAX_NOTE_LENGTH}
        autoFocus={fresh}
        onChange={(event) => {
          setText(event.target.value);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(save, SAVE_DELAY_MS);
        }}
        onBlur={save}
      />
      {left <= SHOW_LEFT_BELOW && <p className="note-left">{m.left(left)}</p>}
      <div className="note-tools">
        <div className="note-colors" role="radiogroup" aria-label={m.color}>
          {NOTE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={note.color === color}
              aria-label={colors[color]}
              title={colors[color]}
              className={`note-swatch ${color}`}
              onClick={() => {
                if (note.color === color) return;
                call('notes:update', { id: note.id, color }).then(onBoard, (caught: unknown) => {
                  onProblem(messageOf(caught));
                });
              }}
            />
          ))}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={m.moveEarlier}
          title={m.moveEarlier}
          disabled={index === 0}
          onClick={() => {
            move(index - 1);
          }}
        >
          <BackIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={m.moveLater}
          title={m.moveLater}
          disabled={index === total - 1}
          onClick={() => {
            move(index + 1);
          }}
        >
          <ForwardIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={m.delete}
          title={m.delete}
          onClick={() => {
            // What was typed is saved first: the answer may be to keep the note.
            save();
            onAskDelete(note, text);
          }}
        >
          <TrashIcon />
        </button>
      </div>
    </li>
  );
}

interface BoardScreenProps {
  banner: ReactNode;
  /** Goes up when a sync may have changed the notes. */
  dataVersion: number;
}

export function BoardScreen({ banner, dataVersion }: BoardScreenProps) {
  const m = t().board;
  const [notes, setNotes] = useState<StickyNote[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<StickyNote | null>(null);

  useEffect(() => {
    let live = true;
    call('notes:list', null).then(
      (list) => {
        if (live) setNotes(list);
      },
      (caught: unknown) => {
        if (live) setProblem(messageOf(caught));
      },
    );
    return () => {
      live = false;
    };
  }, [dataVersion]);

  const remove = (note: StickyNote) => {
    setDeleting(null);
    call('notes:delete', { id: note.id }).then(setNotes, (caught: unknown) => {
      setProblem(messageOf(caught));
    });
  };

  return (
    <main className="work-area">
      {banner}
      <header className="work-header board-header">
        <div>
          <h1>{m.title}</h1>
          <p className="muted">{m.lead}</p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            setProblem(null);
            call('notes:create', { color: DEFAULT_NOTE_COLOR }).then(
              (made) => {
                setFreshId(made.id);
                setNotes(made.notes);
              },
              (caught: unknown) => {
                setProblem(messageOf(caught));
              },
            );
          }}
        >
          <PlusIcon />
          {m.newNote}
        </button>
      </header>
      {problem && (
        <p className="banner warning" role="alert">
          {problem}
        </p>
      )}
      {notes?.length === 0 && <p className="muted">{m.empty}</p>}
      {notes && notes.length > 0 && (
        <ul className="notes">
          {notes.map((note, index) => (
            <NoteCard
              key={note.id}
              note={note}
              index={index}
              total={notes.length}
              fresh={note.id === freshId}
              onBoard={setNotes}
              onProblem={setProblem}
              onAskDelete={(asked: StickyNote, text: string) => {
                // An empty note has nothing to lose.
                if (text.trim() === '') remove(asked);
                else setDeleting(asked);
              }}
            />
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title={m.deleteTitle}
          body={<p>{m.deleteBody}</p>}
          confirm={m.deleteConfirm}
          cancel={t().common.cancel}
          onConfirm={() => {
            remove(deleting);
          }}
          onCancel={() => {
            setDeleting(null);
          }}
        />
      )}
    </main>
  );
}
