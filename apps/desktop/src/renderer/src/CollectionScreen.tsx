// A collection (screens D5 and D6): its cards in a table with search and filters (F15), the
// generation profile on the right (F3), and the editor of a card in its place when a row is
// chosen (F16). Renaming and deleting the collection are here too (F2). What is listed, how it is
// filtered and what an edit may say are core's, in the main process.
import {
  contentOf,
  formOf,
  hasMedia,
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
import { t } from './i18n';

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
  onImported: (collectionId: string, missingMedia: number) => void;
  /**
   * This collection was just imported and this many of its media files did not come with the
   * file (ADR 030). Zero: nothing to say.
   */
  missingMedia: number;
}

/** The labels of the card states, in the active language. */
function stateLabels(): Record<FsrsState, string> {
  return t().collection.states;
}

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
  const m = t().collection;
  return (
    <table className="draft-table card-table">
      <thead>
        <tr>
          <th scope="col">{m.question}</th>
          <th scope="col">{m.source}</th>
          <th scope="col">{m.nextReview}</th>
          <th scope="col">{m.state}</th>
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
              {hasMedia(entry.card.media) && <span className="chip">{t().media.chip}</span>}
              {entry.sourceChanged && <span className="chip chip-warning">{m.pageChanged}</span>}
            </td>
            <td className="muted source-column">
              {entry.card.source.url === null ? m.pastedText : hostOf(entry.card.source.url)}
              {entry.card.source.section && <> · § {entry.card.source.section}</>}
            </td>
            <td className="nowrap">{entry.nextReview}</td>
            <td className="nowrap">
              <span className="chip">{m.states[entry.state]}</span>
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
  missingMedia,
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
  /** How many media files the last export had to leave out: said where it can be seen. */
  const [exportGap, setExportGap] = useState(0);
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
      setNotice(t().collection.cardSaved);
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
      setNotice(t().collection.cardDeleted);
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
      setNotice(t().collection.markedChecked);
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
        t().settings.exported(
          result.cardCount,
          withReviews ? result.reviewCount : null,
          result.fileName,
        ) + t().media.exportedWith(result.mediaCount, result.missingMedia),
      );
      setExportGap(result.missingMedia);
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
      if (result.status === 'imported') onImported(result.collectionId, result.missingMedia);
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

  const m = t().collection;
  if (missing) {
    return (
      <main className="work-area">
        {banner}
        <header className="work-header">
          <h1>{m.title}</h1>
        </header>
        <div className="empty-state">{m.gone}</div>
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
        {missingMedia > 0 && (
          <p className="banner warning" role="note">
            {t().media.importMissing(missingMedia)}
          </p>
        )}
        {exportGap > 0 && (
          <p className="banner warning" role="note">
            {t().media.exportMissing(exportGap)}
          </p>
        )}
        <header className="drafts-header">
          <div className="drafts-heading">
            <h1>{details.name}</h1>
            <p className="muted">
              {m.summary(view.cardCount, view.dueTodayCount, view.sources.length)}
            </p>
          </div>
          <div className="drafts-actions">
            <button
              type="button"
              className="button primary"
              disabled={view.dueTodayCount === 0}
              onClick={onReview}
            >
              {m.review(view.dueTodayCount)}
            </button>
            <button type="button" className="button" onClick={onAddCards}>
              {m.addCards}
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
              {m.exportJson}
            </button>
            <button
              type="button"
              className="button"
              disabled={transferring}
              onClick={() => void importFile()}
            >
              {m.importJson}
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
                aria-label={m.moreActions}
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
                    {m.rename}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu('deleting');
                    }}
                  >
                    {m.deleteCollection}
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
              {m.name}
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
                {m.rename}
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setMenu('closed');
                  setMenuError(null);
                }}
              >
                {t().common.cancel}
              </button>
            </div>
          </form>
        )}

        {menu === 'exporting' && (
          <form
            className="card inline-form"
            aria-label={m.exportForm}
            onSubmit={(event) => {
              event.preventDefault();
              void exportFile();
            }}
          >
            <p>{m.exportLead(details.name, view.cardCount)}</p>
            <label className="check-line">
              <input
                type="checkbox"
                checked={withReviews}
                onChange={(event) => {
                  setWithReviews(event.target.checked);
                }}
              />
              <span>{m.withReviews}</span>
            </label>
            {menuError && (
              <p className="hint left warning-text" role="alert">
                {menuError}
              </p>
            )}
            <div className="form-actions">
              <button type="submit" className="button small primary" disabled={transferring}>
                {m.export}
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setMenu('closed');
                }}
              >
                {t().common.cancel}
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
          <div className="card inline-form" role="group" aria-label={m.deleteGroup}>
            <p>{m.deleteAsk(details.name, view.cardCount)}</p>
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
                {m.deleteCollection}
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setMenu('closed');
                  setMenuError(null);
                }}
              >
                {t().common.cancel}
              </button>
            </div>
          </div>
        )}

        {view.cardCount === 0 ? (
          <div className="empty-state">
            <p>{m.empty}</p>
            <button type="button" className="button primary" onClick={onAddCards}>
              {m.addCards}
            </button>
          </div>
        ) : (
          <>
            {(view.sourceChangedCount > 0 || changedOnly) && (
              <div className="notice warning source-changed">
                <WarningIcon />
                <span className="grow">
                  {view.sourceChangedCount === 0
                    ? m.noneMarked
                    : m.changedCards(view.sourceChangedCount)}
                </span>
                <button
                  type="button"
                  className="button"
                  aria-pressed={changedOnly}
                  onClick={() => {
                    setChangedOnly((only) => !only);
                  }}
                >
                  {changedOnly ? m.showAll : m.showThem}
                </button>
              </div>
            )}
            <div className="card-filters" role="search">
              <label className="visually-hidden" htmlFor={`${ids}-search`}>
                {m.search}
              </label>
              <input
                id={`${ids}-search`}
                type="search"
                className="text-input"
                placeholder={m.search}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                }}
              />
              <label className="visually-hidden" htmlFor={`${ids}-state`}>
                {m.state}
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
                <option value={ALL}>{m.allStates}</option>
                {Object.entries(stateLabels()).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <label className="visually-hidden" htmlFor={`${ids}-source`}>
                {m.source}
              </label>
              <select
                id={`${ids}-source`}
                className="text-input"
                value={sourceFilter ?? ALL}
                onChange={(event) => {
                  setSourceFilter(event.target.value === ALL ? null : event.target.value);
                }}
              >
                <option value={ALL}>{m.allSources}</option>
                {view.sources.map((source) => (
                  <option key={source.key} value={source.key}>
                    {source.label} · {source.cardCount}
                  </option>
                ))}
              </select>
            </div>
            <p className="visually-hidden" role="status">
              {notice}
              {filtering ? m.found(view.cards.length) : ''}
            </p>
            {view.cards.length === 0 ? (
              <div className="empty-state">{m.noMatch}</div>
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
      <aside className="detail-panel capture-panel" aria-label={selected ? m.editCard : m.profile}>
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
            onMediaSaved={(card) => {
              // Only the media changed: what is being typed in the form stays as it is. The
              // answer of a slow attach may come after another card was selected; it is stored
              // already, and the card on screen is left alone.
              setSelected((current) =>
                current?.card.id === card.id
                  ? {
                      ...current,
                      card: { ...current.card, media: card.media, updatedAt: card.updatedAt },
                    }
                  : current,
              );
              setRevision((count) => count + 1);
            }}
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
