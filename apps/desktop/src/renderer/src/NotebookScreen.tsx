// The notebook (ADR 029): pages of typed text with ink over it. The text and the ink share one
// sheet measured in the units of the core, so a line of ink stays over the words it marks at
// any width of the window, and on the phone.
import {
  canDraw,
  changeInk,
  coreMessages,
  eraseAlong,
  eraseAt,
  HIGHLIGHTER_OPACITY,
  INK_COLORS,
  INK_SIZES,
  INK_TOOLS,
  inkHistory,
  makeStroke,
  MAX_PAGE_TEXT_LENGTH,
  MAX_PAGE_TITLE_LENGTH,
  redoInk,
  SHEET,
  sheetHeight,
  strokePath,
  undoInk,
  type InkColor,
  type InkPoint,
  type InkSize,
  type InkTool,
  type NotebookPage,
  type PageSummary,
  type Stroke,
} from '@jade/core';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

import { call, IpcError, messageOf } from './api';
import { ConfirmDialog } from './ConfirmDialog';
import {
  EraserIcon,
  HighlighterIcon,
  PencilIcon,
  PlusIcon,
  RedoIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
} from './icons';
import { t } from './i18n';

/** How long after the last change a page is saved. */
const SAVE_DELAY_MS = 800;
/** How long after a save that failed the same content is sent again. */
const RETRY_DELAY_MS = 5000;

type Mode = 'text' | InkTool | 'eraser';
const MODES: readonly Mode[] = ['text', ...INK_TOOLS, 'eraser'];
const MODE_ICONS: Record<Mode, () => ReactNode> = {
  text: TextIcon,
  pen: PencilIcon,
  highlighter: HighlighterIcon,
  eraser: EraserIcon,
};

/** Each tool keeps the colour and the width it was last used with. */
type Pens = Record<InkTool, { color: InkColor; size: InkSize }>;
const DEFAULT_PENS: Pens = {
  pen: { color: 'ink', size: 'medium' },
  highlighter: { color: 'yellow', size: 'medium' },
};

function isInkTool(mode: Mode): mode is InkTool {
  return mode === 'pen' || mode === 'highlighter';
}

function InkPath({ stroke }: { stroke: Stroke }) {
  return (
    <path
      className={`ink-stroke ${stroke.tool} ${stroke.color}`}
      d={strokePath(stroke)}
      strokeWidth={stroke.width}
      strokeOpacity={stroke.tool === 'highlighter' ? HIGHLIGHTER_OPACITY : undefined}
    />
  );
}

/** The ink that is already on the page. Not drawn again while a new stroke follows the pointer. */
const InkStrokes = memo(function InkStrokes({ strokes }: { strokes: readonly Stroke[] }) {
  return (
    <>
      {strokes.map((stroke, index) => (
        <InkPath key={index} stroke={stroke} />
      ))}
    </>
  );
});

interface Content {
  title: string;
  text: string;
  strokes: Stroke[];
}

interface PageEditorProps {
  page: NotebookPage;
  /** The page was just made: its title is ready to be typed over. */
  fresh: boolean;
  onPages: (pages: PageSummary[]) => void;
  onProblem: (message: string | null) => void;
  /** `empty`: the page has no text and no ink, so there is nothing to lose. */
  onAskDelete: (empty: boolean) => void;
}

function PageEditor({ page, fresh, onPages, onProblem, onAskDelete }: PageEditorProps) {
  const m = t().notebook;
  const labels = coreMessages().study;
  const [title, setTitle] = useState(page.title);
  const [text, setText] = useState(page.text);
  const [ink, setInk] = useState(() => inkHistory(page.strokes));
  const [mode, setMode] = useState<Mode>('text');
  const [pens, setPens] = useState<Pens>(DEFAULT_PENS);
  /** The stroke that follows the pointer, not yet on the page. */
  const [live, setLive] = useState<Stroke | null>(null);
  /** What is left of the ink while the eraser is down. One drag is one step to undo. */
  const [erasing, setErasing] = useState<Stroke[] | null>(null);
  const [textHeight, setTextHeight] = useState(0);
  const [saving, setSaving] = useState(false);
  /** The last save did not reach the database: the content is still to be saved. */
  const [unsaved, setUnsaved] = useState(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [full, setFull] = useState(false);

  /** What the main process has. What differs from it is still to be saved. */
  const saved = useRef<Content>({ title: page.title, text: page.text, strokes: page.strokes });
  const latest = useRef<Content>(saved.current);
  latest.current = { title, text, strokes: ink.strokes };
  const knownUpdatedAt = useRef(page.updatedAt);
  const inFlight = useRef(0);
  /** The editor left the screen. A save that fails after that is not tried again. */
  const gone = useRef(false);
  const path = useRef<InkPoint[] | null>(null);
  const eraserAt = useRef<InkPoint | null>(null);
  /** The same as `erasing`, for the pointer events that come before the next drawing. */
  const erased = useRef<Stroke[] | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const textArea = useRef<HTMLTextAreaElement | null>(null);
  const titleInput = useRef<HTMLInputElement | null>(null);

  const save = useCallback(
    (leaving = false) => {
      const next = latest.current;
      const before = saved.current;
      const patch = {
        ...(next.title === before.title ? {} : { title: next.title }),
        ...(next.text === before.text ? {} : { text: next.text }),
        ...(next.strokes === before.strokes ? {} : { strokes: next.strokes }),
      };
      if (Object.keys(patch).length === 0) return;
      if (retry.current !== null) clearTimeout(retry.current);
      retry.current = null;
      saved.current = next;
      inFlight.current += 1;
      if (!leaving) setSaving(true);
      call('notebook:save', { id: page.id, ...patch })
        .then(
          (result) => {
            knownUpdatedAt.current = result.page.updatedAt;
            onPages(result.pages);
            if (!leaving) setUnsaved(false);
          },
          (caught: unknown) => {
            // The page was deleted while this screen was closing: there is nothing to save to.
            if (leaving && caught instanceof IpcError && caught.code === 'not-found') return;
            // Nothing was written: what this call carried is still to be saved, unless a later
            // save already took the field further.
            const now = saved.current;
            saved.current = {
              title: 'title' in patch && now.title === next.title ? before.title : now.title,
              text: 'text' in patch && now.text === next.text ? before.text : now.text,
              strokes:
                'strokes' in patch && now.strokes === next.strokes ? before.strokes : now.strokes,
            };
            onProblem(messageOf(caught));
            // An editor that is gone does not try again: by then the page may have been
            // opened anew and taken further, and this one only knows the older content.
            if (leaving || gone.current) return;
            setUnsaved(true);
            retry.current = setTimeout(() => {
              retry.current = null;
              save();
            }, RETRY_DELAY_MS);
          },
        )
        .finally(() => {
          inFlight.current -= 1;
          if (!leaving && inFlight.current === 0) setSaving(false);
        });
    },
    [page.id, onPages, onProblem],
  );

  // Saved a moment after the last change, and on the way out.
  useEffect(() => {
    const timer = setTimeout(save, SAVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [title, text, ink.strokes, save]);
  useEffect(
    () => () => {
      if (retry.current !== null) clearTimeout(retry.current);
      retry.current = null;
      save(true);
    },
    [save],
  );
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  // Closing the window takes the page down without unmounting this editor: what was typed in
  // the last moment is sent while the page still can.
  useEffect(() => {
    const flush = () => {
      save(true);
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [save]);

  // A sync brought a newer version of this page while nothing here waited to be saved.
  useEffect(() => {
    const now = latest.current;
    const before = saved.current;
    const unsaved =
      now.title !== before.title || now.text !== before.text || now.strokes !== before.strokes;
    if (unsaved || inFlight.current > 0 || page.updatedAt <= knownUpdatedAt.current) return;
    knownUpdatedAt.current = page.updatedAt;
    saved.current = { title: page.title, text: page.text, strokes: page.strokes };
    setTitle(page.title);
    setText(page.text);
    setInk(inkHistory(page.strokes));
  }, [page]);

  useEffect(() => {
    if (fresh) titleInput.current?.select();
  }, [fresh]);

  // How tall the text is, in sheet units: the sheet grows with it.
  const measure = useCallback(() => {
    const area = textArea.current;
    const width = sheet.current?.clientWidth ?? 0;
    if (!area || width === 0) return;
    area.style.height = '0px';
    const height = area.scrollHeight;
    area.style.height = '';
    setTextHeight(Math.ceil((height / width) * SHEET.width));
  }, []);
  useLayoutEffect(measure, [measure, text]);
  useEffect(() => {
    const element = sheet.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [measure]);

  const strokes = erasing ?? ink.strokes;
  const height = sheetHeight(strokes, textHeight);
  const tool = isInkTool(mode) ? mode : null;
  const pen = tool ? pens[tool] : null;

  const pointOf = (event: ReactPointerEvent<SVGSVGElement>): InkPoint => {
    const box = event.currentTarget.getBoundingClientRect();
    const scale = SHEET.width / box.width;
    return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || mode === 'text') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = pointOf(event);
    if (mode === 'eraser') {
      eraserAt.current = at;
      erased.current = eraseAt(ink.strokes, at);
      setErasing(erased.current);
      return;
    }
    if (!canDraw(ink.strokes)) {
      setFull(true);
      return;
    }
    path.current = [at];
    setLive(makeStroke(mode, pens[mode].color, pens[mode].size, path.current));
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const at = pointOf(event);
    if (eraserAt.current) {
      const from = eraserAt.current;
      eraserAt.current = at;
      erased.current = eraseAlong(erased.current ?? ink.strokes, from, at);
      setErasing(erased.current);
      return;
    }
    if (!path.current || !tool) return;
    path.current.push(at);
    setLive(makeStroke(tool, pens[tool].color, pens[tool].size, path.current));
  };

  const finish = (keep: boolean) => {
    if (eraserAt.current) {
      const left = erased.current;
      eraserAt.current = null;
      erased.current = null;
      if (keep && left) setInk((history) => changeInk(history, left));
      setErasing(null);
    }
    if (path.current) {
      const drawn =
        keep && tool ? makeStroke(tool, pens[tool].color, pens[tool].size, path.current) : null;
      path.current = null;
      setLive(null);
      if (drawn) setInk((history) => changeInk(history, [...history.strokes, drawn]));
    }
  };

  const undo = () => {
    setInk(undoInk);
    setFull(false);
  };
  const redo = () => {
    setInk(redoInk);
  };

  return (
    <section
      className="notebook"
      aria-label={m.page}
      onKeyDown={(event) => {
        // The text fields undo their own typing.
        const target = event.target as HTMLElement;
        if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') return;
        if (!(event.ctrlKey || event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) undo();
        else if (key === 'y' || (key === 'z' && event.shiftKey)) redo();
        else return;
        event.preventDefault();
      }}
    >
      <header className="notebook-head">
        <input
          ref={titleInput}
          className="page-title"
          aria-label={m.pageTitle}
          value={title}
          maxLength={MAX_PAGE_TITLE_LENGTH}
          autoFocus={fresh}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          onBlur={() => {
            // A page always has a title: the list shows it.
            if (title.trim() === '') setTitle(labels.untitledPage);
          }}
        />
        <span className="muted notebook-status" role="status">
          {saving ? t().common.saving : unsaved ? m.notSaved : m.saved}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label={m.deletePage}
          title={m.deletePage}
          onClick={() => {
            // What was written is saved first: the answer may be to keep the page.
            save();
            onAskDelete(text.trim() === '' && ink.strokes.length === 0);
          }}
        >
          <TrashIcon />
        </button>
      </header>
      <div className="ink-bar" role="toolbar" aria-label={m.tools}>
        <div className="ink-modes" role="radiogroup" aria-label={m.tool}>
          {MODES.map((entry) => {
            const Icon = MODE_ICONS[entry];
            const label = isInkTool(entry) ? labels.inkTools[entry] : m.modes[entry];
            return (
              <button
                key={entry}
                type="button"
                role="radio"
                aria-checked={mode === entry}
                className="ink-mode"
                onClick={() => {
                  setMode(entry);
                  setFull(false);
                }}
              >
                <Icon />
                {label}
              </button>
            );
          })}
        </div>
        {tool && pen && (
          <>
            <div className="ink-swatches" role="radiogroup" aria-label={m.color}>
              {INK_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={pen.color === color}
                  aria-label={labels.inkColors[color]}
                  title={labels.inkColors[color]}
                  className={`ink-swatch ${color}`}
                  onClick={() => {
                    setPens((all) => ({ ...all, [tool]: { ...all[tool], color } }));
                  }}
                />
              ))}
            </div>
            <div className="ink-sizes" role="radiogroup" aria-label={m.width}>
              {INK_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={pen.size === size}
                  aria-label={labels.inkSizes[size]}
                  title={labels.inkSizes[size]}
                  className="ink-size"
                  onClick={() => {
                    setPens((all) => ({ ...all, [tool]: { ...all[tool], size } }));
                  }}
                >
                  <span className={`ink-dot ${size}`} />
                </button>
              ))}
            </div>
          </>
        )}
        <div className="ink-bar-end">
          <button
            type="button"
            className="icon-button"
            aria-label={m.undo}
            title={m.undo}
            disabled={ink.past.length === 0}
            onClick={undo}
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={m.redo}
            title={m.redo}
            disabled={ink.future.length === 0}
            onClick={redo}
          >
            <RedoIcon />
          </button>
          <button
            type="button"
            className="button"
            disabled={ink.strokes.length === 0}
            onClick={() => {
              setInk((history) => changeInk(history, []));
              setFull(false);
            }}
          >
            {m.clearInk}
          </button>
        </div>
      </div>
      {full && (
        <p className="banner warning notebook-banner" role="alert">
          {m.inkFull}
        </p>
      )}
      <div className="sheet-scroll">
        <div
          ref={sheet}
          className="sheet"
          style={{ aspectRatio: `${String(SHEET.width)} / ${String(height)}` }}
        >
          <textarea
            ref={textArea}
            className="sheet-text"
            aria-label={m.pageText}
            placeholder={m.placeholder}
            value={text}
            maxLength={MAX_PAGE_TEXT_LENGTH}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <svg
            className={`sheet-ink ${mode === 'text' ? '' : mode === 'eraser' ? 'erasing' : 'drawing'}`}
            viewBox={`0 0 ${String(SHEET.width)} ${String(height)}`}
            role="img"
            aria-label={m.ink(strokes.length)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => {
              finish(true);
            }}
            onPointerCancel={() => {
              finish(false);
            }}
          >
            <InkStrokes strokes={strokes} />
            {live && <InkPath stroke={live} />}
          </svg>
        </div>
      </div>
    </section>
  );
}

interface NotebookScreenProps {
  banner: ReactNode;
  /** Goes up when a sync may have changed the pages. */
  dataVersion: number;
  /** The page on show. The app keeps it, so the notebook opens where it was left. */
  pageId: string | null;
  onPageChange: (id: string | null) => void;
}

export function NotebookScreen({ banner, dataVersion, pageId, onPageChange }: NotebookScreenProps) {
  const m = t().notebook;
  const [pages, setPages] = useState<PageSummary[] | null>(null);
  const [page, setPage] = useState<NotebookPage | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // The list; and when the page on show is not in it (any more), the first page instead.
  useEffect(() => {
    let live = true;
    call('notebook:list', null).then(
      (list) => {
        if (!live) return;
        setPages(list);
        if (!list.some((entry) => entry.id === pageId)) onPageChange(list[0]?.id ?? null);
      },
      (caught: unknown) => {
        if (live) setProblem(messageOf(caught));
      },
    );
    return () => {
      live = false;
    };
    // Only a sync asks for the list again; a change made here answers with the new list.
  }, [dataVersion]);

  useEffect(() => {
    if (pageId === null) {
      setPage(null);
      return;
    }
    let live = true;
    call('notebook:get', { id: pageId }).then(
      (loaded) => {
        if (live) setPage(loaded);
      },
      (caught: unknown) => {
        if (live) setProblem(messageOf(caught));
      },
    );
    return () => {
      live = false;
    };
  }, [pageId, dataVersion]);

  const create = () => {
    setProblem(null);
    call('notebook:create', null).then(
      (made) => {
        setPages(made.pages);
        setPage(made.page);
        setFreshId(made.page.id);
        onPageChange(made.page.id);
      },
      (caught: unknown) => {
        setProblem(messageOf(caught));
      },
    );
  };

  const remove = (id: string) => {
    setDeleting(false);
    call('notebook:delete', { id }).then(
      (left) => {
        const at = pages?.findIndex((entry) => entry.id === id) ?? -1;
        setPages(left);
        // The page that took its place, or the one before the last.
        onPageChange((left[at] ?? left[left.length - 1])?.id ?? null);
      },
      (caught: unknown) => {
        setProblem(messageOf(caught));
      },
    );
  };

  const shown = page && page.id === pageId ? page : null;

  return (
    <>
      <aside className="sidebar notebook-pages" aria-label={m.pages}>
        <div className="notebook-pages-head">
          <h2 className="section-label">{m.pages}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label={m.newPage}
            title={m.newPage}
            onClick={create}
          >
            <PlusIcon />
          </button>
        </div>
        <ul className="nav-list">
          {pages?.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="page-item"
                aria-current={entry.id === pageId ? 'page' : undefined}
                onClick={() => {
                  onPageChange(entry.id);
                }}
              >
                <span className="page-item-title">{entry.title}</span>
                <span className="page-item-preview">
                  {entry.preview === '' ? (entry.hasInk ? m.inkOnly : m.emptyPage) : entry.preview}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main className="notebook-area">
        {banner}
        {problem && (
          <p className="banner warning notebook-banner" role="alert">
            {problem}
          </p>
        )}
        {pages?.length === 0 && (
          <div className="empty-state">
            <h1>{m.title}</h1>
            <p className="muted">{m.empty}</p>
            <button type="button" className="button primary" onClick={create}>
              {m.newPage}
            </button>
          </div>
        )}
        {shown && (
          <PageEditor
            // An editor of its own for each page: nothing of one shows in another.
            key={shown.id}
            page={shown}
            fresh={shown.id === freshId}
            onPages={setPages}
            onProblem={setProblem}
            onAskDelete={(empty) => {
              if (empty) remove(shown.id);
              else setDeleting(true);
            }}
          />
        )}
      </main>
      {deleting && shown && (
        <ConfirmDialog
          title={m.deleteTitle}
          body={<p>{m.deleteBody}</p>}
          confirm={m.deleteConfirm}
          cancel={t().common.cancel}
          onConfirm={() => {
            remove(shown.id);
          }}
          onCancel={() => {
            setDeleting(false);
          }}
        />
      )}
    </>
  );
}
