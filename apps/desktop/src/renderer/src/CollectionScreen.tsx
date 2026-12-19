// A collection (screens D5 and D6): its cards in a table with search and filters (F15), the
// generation profile on the right (F3), and the editor of a card in its place when a row is
// chosen (F16). Renaming and deleting the collection are here too (F2). What is listed, how it is
// filtered and what an edit may say are core's, in the main process.
import {
  contentOf,
  formOf,
  type CardForm,
  type CollectionCard,
  type CollectionCardsView,
  type FsrsState,
  type GenerationProfile,
} from '@jade/core';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';

import type { CollectionDetails } from '../../shared/capture';
import { call, IpcError, messageOf } from './api';
import { ImportRefused } from './ImportRefused';
import { CardEditor } from './CardEditor';
import { WarningIcon } from './icons';
import { ProfileEditor } from './ProfileEditor';
import { plural } from './text';

/**
 * Edits that were not stored when the screen was left, by collection id: what is typed in one
 * collection does not touch what waits in another. They live while the app is open.
 */
export interface UnsavedCollectionEdits {
  profiles: Map<string, GenerationProfile>;
  cards: Map<string, { cardId: string; form: CardForm }>;
}

interface CollectionScreenProps {
  collectionId: string;
  banner: ReactNode;
  unsavedRef: RefObject<UnsavedCollectionEdits>;
  /** The name or the cards changed: the sidebar is out of date. */
  onChanged: () => void;
  onReview: () => void;
  onAddCards: () => void;
  onDeleted: () => void;
  /** A file was imported as a new collection: show it. */
  onImported: (collectionId: string) => void;
}

// A record, so that the compiler asks for a label when core gains a state.
const STATE_LABELS: Record<FsrsState, string> = {
  New: 'New',
  Learning: 'Learning',
  Review: 'Review',
  Relearning: 'Relearning',
};

const ALL = '__all__';

type Menu = 'closed' | 'open' | 'renaming' | 'deleting' | 'exporting';

function CardTable({
  cards,
  selectedId,
  onSelect,
}: {
  cards: CollectionCard[];
  selectedId: string | null;
  onSelect: (entry: CollectionCard) => void;
}) {
  return (
    <table className="draft-table card-table">
      <thead>
        <tr>
          <th scope="col">Question</th>
          <th scope="col">Source</th>
          <th scope="col">Next review</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {cards.map((entry) => (
          <tr
            key={entry.card.id}
            aria-current={entry.card.id === selectedId ? 'true' : undefined}
            onClick={() => {
              onSelect(entry);
            }}
          >
            <td>
              <button
                type="button"
                className="row-button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(entry);
                }}
              >
                {entry.card.question}
              </button>
              {entry.sourceChanged && <span className="chip chip-warning">Page changed</span>}
            </td>
            <td className="muted source-column">
              {entry.card.source.url === null ? 'Pasted text' : hostOf(entry.card.source.url)}
              {entry.card.source.section && <> · § {entry.card.source.section}</>}
            </td>
            <td className="nowrap">{entry.nextReview}</td>
            <td className="nowrap">
              <span className="chip">{STATE_LABELS[entry.state]}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function CollectionScreen({
  collectionId,
  banner,
  unsavedRef,
  onChanged,
  onReview,
  onAddCards,
  onDeleted,
  onImported,
}: CollectionScreenProps) {
  const [details, setDetails] = useState<CollectionDetails | null>(null);
  const [missing, setMissing] = useState(false);
  const [view, setView] = useState<CollectionCardsView | null>(null);
  const [optionRange, setOptionRange] = useState({ min: 2, max: 5 });
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<FsrsState | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [changedOnly, setChangedOnly] = useState(false);
  /** Counts the changes to the cards, so that the list is read again after each one. */
  const [revision, setRevision] = useState(0);

  /** The card in the editor. Kept apart from the list: a search may leave it out. */
  const [selected, setSelected] = useState<CollectionCard | null>(null);
  const [form, setForm] = useState<CardForm | null>(null);
  const [dirty, setDirty] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [confirmingCardDelete, setConfirmingCardDelete] = useState(false);

  const [menu, setMenu] = useState<Menu>('closed');
  const [nameDraft, setNameDraft] = useState('');
  const [menuError, setMenuError] = useState<string | null>(null);
  const [withReviews, setWithReviews] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [importIssues, setImportIssues] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const restored = useRef(false);
  const ids = useId();

  useEffect(() => {
    let stale = false;
    call('collections:get', { id: collectionId })
      .then((next) => {
        if (!stale) setDetails(next);
      })
      .catch((caught: unknown) => {
        if (stale) return;
        if (caught instanceof IpcError && caught.code === 'not-found') setMissing(true);
        else setError(messageOf(caught));
      });
    call('drafts:options', null)
      .then((options) => {
        if (!stale) setOptionRange(options.optionsPerCard);
      })
      .catch(() => {
        // The usual range stays; core checks an edit in any case.
      });
    return () => {
      stale = true;
    };
  }, [collectionId]);

  useEffect(() => {
    let stale = false;
    call('cards:list', {
      collectionId,
      query,
      state: stateFilter,
      sourceKey: sourceFilter,
      sourceChanged: changedOnly,
    })
      .then((next) => {
        if (stale) return;
        setView(next);
        if (restored.current) return;
        restored.current = true;
        // Back from another section: the editor is as it was left, with the edit still to store.
        const unsaved = unsavedRef.current.cards.get(collectionId);
        if (!unsaved) return;
        const entry = next.cards.find((candidate) => candidate.card.id === unsaved.cardId);
        if (!entry) {
          unsavedRef.current.cards.delete(collectionId);
          return;
        }
        setSelected(entry);
        setForm(unsaved.form);
        setDirty(true);
      })
      .catch((caught: unknown) => {
        if (stale) return;
        if (caught instanceof IpcError && caught.code === 'not-found') setMissing(true);
        else setError(messageOf(caught));
      });
    return () => {
      stale = true;
    };
  }, [collectionId, query, stateFilter, sourceFilter, changedOnly, revision, unsavedRef]);

  const open = (entry: CollectionCard | null) => {
    unsavedRef.current.cards.delete(collectionId);
    setSelected(entry);
    setForm(entry ? formOf(entry) : null);
    setDirty(false);
    setIssues([]);
    setConfirmingCardDelete(false);
  };

  /** Stores what was typed in the editor. False when the edit broke a rule: nothing moves on. */
  const saveCard = async (): Promise<boolean> => {
    if (!selected || !form || !dirty) return true;
    setWorking(true);
    try {
      const result = await call('cards:update', {
        cardId: selected.card.id,
        content: contentOf(form, selected.card.tags),
      });
      if (!result.ok) {
        setIssues(result.issues);
        return false;
      }
      const entry = { ...selected, card: result.card };
      unsavedRef.current.cards.delete(collectionId);
      setSelected(entry);
      setForm(formOf(entry));
      setDirty(false);
      setIssues([]);
      setNotice('Card saved.');
      setRevision((count) => count + 1);
      return true;
    } catch (caught) {
      setIssues([messageOf(caught)]);
      return false;
    } finally {
      setWorking(false);
    }
  };

  const select = async (entry: CollectionCard | null) => {
    if (entry !== null && entry.card.id === selected?.card.id) return;
    // An edit is stored before the editor moves on; one that breaks a rule keeps it here.
    if (!(await saveCard())) return;
    open(entry);
  };

  const deleteCard = async () => {
    if (!selected) return;
    setWorking(true);
    try {
      await call('cards:delete', { cardId: selected.card.id });
      open(null);
      setNotice('Card deleted.');
      setRevision((count) => count + 1);
      onChanged();
    } catch (caught) {
      setIssues([messageOf(caught)]);
    } finally {
      setWorking(false);
    }
  };

  /** The user checked the card against its page: the alert goes, the card stays as it is. */
  const dismissSourceAlert = async () => {
    if (!selected) return;
    try {
      await call('cards:dismissSourceAlert', { cardId: selected.card.id });
      setSelected({ ...selected, sourceChanged: null });
      setNotice('Marked as checked.');
      setRevision((count) => count + 1);
    } catch (caught) {
      setError(messageOf(caught));
    }
  };

  const openSource = () => {
    if (!selected) return;
    call('cards:openSource', { cardId: selected.card.id }).catch((caught: unknown) => {
      setError(messageOf(caught));
    });
  };

  const rename = async () => {
    if (!details) return;
    try {
      const next = await call('collections:rename', { id: details.id, name: nameDraft.trim() });
      setDetails(next);
      setMenu('closed');
      setMenuError(null);
      onChanged();
    } catch (caught) {
      setMenuError(messageOf(caught));
    }
  };

  const exportFile = async () => {
    setTransferring(true);
    setMenuError(null);
    try {
      const result = await call('collections:export', {
        id: collectionId,
        includeScheduling: withReviews,
      });
      if (!result.saved) return;
      setMenu('closed');
      setNotice(
        `Exported ${plural(result.cardCount, 'card', 'cards')}` +
          (withReviews ? ` and ${plural(result.reviewCount, 'review', 'reviews')}` : '') +
          ` to ${result.fileName}.`,
      );
    } catch (caught) {
      setMenuError(messageOf(caught));
    } finally {
      setTransferring(false);
    }
  };

  const importFile = async () => {
    setTransferring(true);
    setImportIssues([]);
    try {
      const result = await call('collections:import', null);
      if (result.status === 'refused') setImportIssues(result.issues);
      if (result.status === 'imported') onImported(result.collectionId);
    } catch (caught) {
      setImportIssues([messageOf(caught)]);
    } finally {
      setTransferring(false);
    }
  };

  const deleteCollection = async () => {
    try {
      await call('collections:delete', { id: collectionId });
      unsavedRef.current.cards.delete(collectionId);
      unsavedRef.current.profiles.delete(collectionId);
      onDeleted();
    } catch (caught) {
      setMenuError(messageOf(caught));
    }
  };

  if (missing) {
    return (
      <main className="work-area">
        {banner}
        <header className="work-header">
          <h1>Collection</h1>
        </header>
        <div className="empty-state">This collection does not exist any more.</div>
      </main>
    );
  }

  if (!details || !view) {
    return (
      <main className="work-area" aria-busy={error === null}>
        {banner}
        {error && (
          <p className="banner warning" role="alert">
            {error}
          </p>
        )}
      </main>
    );
  }

  const filtering =
    query.trim() !== '' || stateFilter !== null || sourceFilter !== null || changedOnly;
  const unsavedProfile = unsavedRef.current.profiles.get(collectionId) ?? null;

  return (
    <>
      <main className="work-area">
        {banner}
        {error && (
          <p className="banner warning" role="alert">
            {error}
          </p>
        )}
        <header className="drafts-header">
          <div className="drafts-heading">
            <h1>{details.name}</h1>
            <p className="muted">
              {plural(view.cardCount, 'card', 'cards')} · {view.dueTodayCount} due today ·{' '}
              {plural(view.sources.length, 'source', 'sources')}
            </p>
          </div>
          <div className="drafts-actions">
            <button
              type="button"
              className="button primary"
              disabled={view.dueTodayCount === 0}
              onClick={onReview}
            >
              Review {view.dueTodayCount}
            </button>
            <button type="button" className="button" onClick={onAddCards}>
              Add cards
            </button>
            <button
              type="button"
              className="button"
              aria-expanded={menu === 'exporting'}
              disabled={transferring}
              onClick={() => {
                setMenuError(null);
                setMenu(menu === 'exporting' ? 'closed' : 'exporting');
              }}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="button"
              disabled={transferring}
              onClick={() => void importFile()}
            >
              Import JSON
            </button>
            <div
              className="menu-anchor"
              onKeyDown={(event) => {
                if (event.key === 'Escape' && menu === 'open') setMenu('closed');
              }}
            >
              <button
                type="button"
                className="button"
                aria-label="More actions"
                aria-haspopup="menu"
                aria-expanded={menu === 'open'}
                onClick={() => {
                  setMenuError(null);
                  setMenu(menu === 'open' ? 'closed' : 'open');
                }}
              >
                ···
              </button>
              {menu === 'open' && (
                <div className="menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setNameDraft(details.name);
                      setMenu('renaming');
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu('deleting');
                    }}
                  >
                    Delete collection
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {menu === 'renaming' && (
          <form
            className="card inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void rename();
            }}
          >
            <label className="field-label" htmlFor={`${ids}-name`}>
              Collection name
            </label>
            <input
              id={`${ids}-name`}
              type="text"
              className="text-input"
              autoFocus
              value={nameDraft}
              aria-invalid={menuError !== null}
              onChange={(event) => {
                setNameDraft(event.target.value);
              }}
            />
            {menuError && (
              <p className="hint left warning-text" role="alert">
                {menuError}
              </p>
            )}
            <div className="form-actions">
              <button type="submit" className="button small primary">
                Rename
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setMenu('closed');
                  setMenuError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {menu === 'exporting' && (
          <form
            className="card inline-form"
            aria-label="Export this collection"
            onSubmit={(event) => {
              event.preventDefault();
              void exportFile();
            }}
          >
            <p>
              Saves “{details.name}” with its generation profile and{' '}
              {plural(view.cardCount, 'card', 'cards')} as a JSON file. Your API key is never part
              of it.
            </p>
            <label className="check-line">
              <input
                type="checkbox"
                checked={withReviews}
                onChange={(event) => {
                  setWithReviews(event.target.checked);
                }}
              />
              <span>Include the review history, so the schedule comes along</span>
            </label>
            {menuError && (
              <p className="hint left warning-text" role="alert">
                {menuError}
              </p>
            )}
            <div className="form-actions">
              <button type="submit" className="button small primary" disabled={transferring}>
                Export…
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setMenu('closed');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <ImportRefused
          issues={importIssues}
          onClose={() => {
            setImportIssues([]);
          }}
        />

        {menu === 'deleting' && (
          <div className="card inline-form" role="group" aria-label="Delete this collection">
            <p>
              Delete “{details.name}” and its {plural(view.cardCount, 'card', 'cards')}? Drafts
              waiting for this collection are dropped too.
            </p>
            {menuError && (
              <p className="hint left warning-text" role="alert">
                {menuError}
              </p>
            )}
            <div className="form-actions">
              <button
                type="button"
                className="button small primary"
                onClick={() => void deleteCollection()}
              >
                Delete collection
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setMenu('closed');
                  setMenuError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {view.cardCount === 0 ? (
          <div className="empty-state">
            <p>This collection has no cards yet.</p>
            <button type="button" className="button primary" onClick={onAddCards}>
              Add cards
            </button>
          </div>
        ) : (
          <>
            {(view.sourceChangedCount > 0 || changedOnly) && (
              <div className="notice warning source-changed">
                <WarningIcon />
                <span className="grow">
                  {view.sourceChangedCount === 0
                    ? 'No card is marked any more.'
                    : `${plural(view.sourceChangedCount, 'card quotes', 'cards quote')} text that was not on the page when it was captured again: check ${view.sourceChangedCount === 1 ? 'it' : 'them'}.`}
                </span>
                <button
                  type="button"
                  className="button"
                  aria-pressed={changedOnly}
                  onClick={() => {
                    setChangedOnly((only) => !only);
                  }}
                >
                  {changedOnly ? 'Show all cards' : 'Show them'}
                </button>
              </div>
            )}
            <div className="card-filters" role="search">
              <label className="visually-hidden" htmlFor={`${ids}-search`}>
                Search questions, options, tags
              </label>
              <input
                id={`${ids}-search`}
                type="search"
                className="text-input"
                placeholder="Search questions, options, tags"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                }}
              />
              <label className="visually-hidden" htmlFor={`${ids}-state`}>
                State
              </label>
              <select
                id={`${ids}-state`}
                className="text-input"
                value={stateFilter ?? ALL}
                onChange={(event) => {
                  const value = event.target.value;
                  setStateFilter(value === ALL ? null : (value as FsrsState));
                }}
              >
                <option value={ALL}>All states</option>
                {Object.entries(STATE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <label className="visually-hidden" htmlFor={`${ids}-source`}>
                Source
              </label>
              <select
                id={`${ids}-source`}
                className="text-input"
                value={sourceFilter ?? ALL}
                onChange={(event) => {
                  setSourceFilter(event.target.value === ALL ? null : event.target.value);
                }}
              >
                <option value={ALL}>All sources</option>
                {view.sources.map((source) => (
                  <option key={source.key} value={source.key}>
                    {source.label} · {source.cardCount}
                  </option>
                ))}
              </select>
            </div>
            <p className="visually-hidden" role="status">
              {notice}
              {filtering ? ` ${plural(view.cards.length, 'card', 'cards')} found.` : ''}
            </p>
            {view.cards.length === 0 ? (
              <div className="empty-state">No card matches this search.</div>
            ) : (
              <CardTable
                cards={view.cards}
                selectedId={selected?.card.id ?? null}
                onSelect={(entry) => void select(entry)}
              />
            )}
          </>
        )}
      </main>
      <aside
        className="detail-panel capture-panel"
        aria-label={selected ? 'Edit card' : 'Generation profile'}
      >
        {selected && form ? (
          <CardEditor
            entry={selected}
            form={form}
            dirty={dirty}
            issues={issues}
            disabled={working}
            optionRange={optionRange}
            confirmingDelete={confirmingCardDelete}
            onChange={(next) => {
              unsavedRef.current.cards.set(collectionId, { cardId: selected.card.id, form: next });
              setForm(next);
              setDirty(true);
              setNotice('');
            }}
            onSave={() => void saveCard()}
            onRevert={() => {
              open(selected);
            }}
            onClose={() => void select(null)}
            onAskDelete={setConfirmingCardDelete}
            onDelete={() => void deleteCard()}
            onOpenSource={openSource}
            onDismissSourceAlert={() => void dismissSourceAlert()}
          />
        ) : (
          <ProfileEditor
            details={details}
            optionRange={optionRange}
            unsaved={unsavedProfile}
            onUnsavedChange={(profile) => {
              if (profile) unsavedRef.current.profiles.set(collectionId, profile);
              else unsavedRef.current.profiles.delete(collectionId);
            }}
            onSaved={setDetails}
          />
        )}
      </aside>
    </>
  );
}
