import { syncSummary, type WorkspaceSummary } from '@jade/core';
import { useState, type SubmitEvent } from 'react';

import { call, messageOf } from './api';
import type { SyncView } from '../../shared/ipc';
import type { View } from './view';
import { t } from './i18n';

interface SidebarProps {
  view: View;
  summary: WorkspaceSummary;
  onNavigate: (view: View) => void;
  onCollectionCreated: (id: string) => void;
  sync: SyncView | null;
}

const SECTIONS = ['review', 'create', 'drafts', 'browser', 'stats', 'settings'] as const;

function NewCollection({ onCreated }: { onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setOpen(false);
    setName('');
    setError(null);
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const created = await call('collections:create', { name });
      close();
      onCreated(created.id);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="link-button"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t().sidebar.newCollection}
      </button>
    );
  }
  return (
    <form className="new-collection" onSubmit={(event) => void submit(event)}>
      <label className="visually-hidden" htmlFor="new-collection-name">
        {t().sidebar.collectionName}
      </label>
      <input
        id="new-collection-name"
        autoFocus
        value={name}
        placeholder={t().sidebar.collectionName}
        maxLength={120}
        aria-invalid={error !== null}
        aria-describedby={error ? 'new-collection-error' : undefined}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
      />
      {error && (
        <p id="new-collection-error" className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="new-collection-actions">
        <button
          type="submit"
          className="button primary small"
          aria-label={t().sidebar.createCollection}
          disabled={busy}
        >
          {t().common.create}
        </button>
        <button type="button" className="button small" onClick={close}>
          {t().common.cancel}
        </button>
      </div>
    </form>
  );
}

export function Sidebar({ view, summary, onNavigate, onCollectionCreated, sync }: SidebarProps) {
  const counts: Partial<Record<View['name'], number>> = {
    review: summary.reviewCount,
    drafts: summary.draftCount,
  };
  const m = t().sidebar;
  const countLabels: Partial<Record<View['name'], string>> = {
    review: m.toReview,
    drafts: m.draftsWaiting,
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">Jade Flashcards</span>
      </div>

      <nav aria-label={m.sections}>
        <ul className="nav-list">
          {SECTIONS.map((name) => {
            const section = { name, label: m[name] };
            const count = counts[section.name];
            return (
              <li key={section.name}>
                <button
                  type="button"
                  className="nav-item"
                  aria-current={view.name === section.name ? 'page' : undefined}
                  onClick={() => {
                    onNavigate({ name: section.name });
                  }}
                >
                  <span>{section.label}</span>
                  {count !== undefined && count > 0 && (
                    <span className={section.name === 'review' ? 'count strong' : 'count'}>
                      {count}
                      <span className="visually-hidden"> {countLabels[section.name]}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <nav aria-labelledby="collections-heading" className="collections">
        <h2 id="collections-heading" className="section-label">
          {m.collections}
        </h2>
        <ul className="nav-list">
          {summary.collections.map((collection) => (
            <li key={collection.id}>
              <button
                type="button"
                className="nav-item"
                aria-current={
                  view.name === 'collection' && view.collectionId === collection.id
                    ? 'page'
                    : undefined
                }
                onClick={() => {
                  onNavigate({ name: 'collection', collectionId: collection.id });
                }}
              >
                <span className="nav-item-text">{collection.name}</span>
                <span className="count">
                  {collection.cardCount}
                  <span className="visually-hidden"> {m.cardsHidden}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <NewCollection onCreated={onCollectionCreated} />
      </nav>

      {sync && <SyncLine sync={sync} />}
    </aside>
  );
}

function SyncLine({ sync }: { sync: SyncView }) {
  const line = syncSummary(sync, new Date());
  return (
    <p className="sync-status" role="status">
      <span className={`status-dot ${line.tone}`} aria-hidden="true" />
      {line.text}
    </p>
  );
}
