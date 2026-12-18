import type { WorkspaceCollection, WorkspaceSummary } from '@jade/core';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import type { ApiKeyStatus } from '../../shared/ipc';
import { call, messageOf } from './api';
import { ApiKeySetup } from './ApiKeySetup';
import { CreateScreen } from './CreateScreen';
import { DraftsScreen, type UnsavedDraftEdit } from './DraftsScreen';
import { ReviewScreen } from './ReviewScreen';
import { SettingsScreen } from './SettingsScreen';
import { Sidebar } from './Sidebar';
import { useWorkspace } from './useWorkspace';
import { plural } from './text';
import type { View } from './view';

interface Screen {
  title: string;
  subtitle: string;
  /** The message of the work area while the screen has nothing to show. Null: it has content. */
  empty: string | null;
  /** The title of the detail panel on the right; screens without one use the full width. */
  detail?: { title: string; empty: string };
}

function collectionScreen(collection: WorkspaceCollection): Screen {
  const today = collection.dueCount + collection.newCount;
  return {
    title: collection.name,
    subtitle: `${plural(collection.cardCount, 'card', 'cards')} · ${String(today)} due today`,
    empty:
      collection.cardCount === 0
        ? 'This collection has no cards yet.'
        : 'The card table is not in this build yet.',
    detail: {
      title: 'Generation profile',
      empty: 'Sent with every draft request for this collection.',
    },
  };
}

function screenOf(view: View, summary: WorkspaceSummary): Screen {
  switch (view.name) {
    case 'review':
      // Drawn by ReviewScreen.
      return { title: 'Review', subtitle: '', empty: null };
    case 'create':
      // Drawn by CreateScreen, which has a layout of its own.
      return { title: 'Create', subtitle: '', empty: null };
    case 'drafts':
      // Drawn by DraftsScreen.
      return { title: 'Drafts', subtitle: '', empty: null };
    case 'settings':
      return {
        title: 'Settings',
        subtitle: 'API key, model, sync and export.',
        empty: null,
      };
    case 'collection': {
      const collection = summary.collections.find((entry) => entry.id === view.collectionId);
      return collection
        ? collectionScreen(collection)
        : { title: 'Collection', subtitle: '', empty: 'This collection does not exist any more.' };
    }
  }
}

function WorkArea({
  screen,
  banner,
  children,
}: {
  screen: Screen;
  banner: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <main className="work-area">
        {banner}
        <header className="work-header">
          <h1>{screen.title}</h1>
          {screen.subtitle && <p className="muted">{screen.subtitle}</p>}
        </header>
        {screen.empty !== null && <div className="empty-state">{screen.empty}</div>}
        {children}
      </main>
      {screen.detail && (
        <aside className="detail-panel" aria-label={screen.detail.title}>
          <h2>{screen.detail.title}</h2>
          <p className="muted">{screen.detail.empty}</p>
        </aside>
      )}
    </>
  );
}

/** What the interface may know about the API key. Null until the first answer arrives. */
function useApiKeyStatus() {
  const [status, setStatus] = useState<ApiKeyStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await call('apiKey:status', null));
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { status, error, refresh };
}

export function App() {
  const [view, setView] = useState<View>({ name: 'review' });
  const [setupClosed, setSetupClosed] = useState(false);
  const { summary, error, refresh } = useWorkspace();
  const apiKey = useApiKeyStatus();
  // Outlives the Drafts screen, which is taken down while another section is on show.
  const unsavedDraftEdit = useRef<UnsavedDraftEdit | null>(null);

  const problem = error ?? apiKey.error;
  const banner = problem ? (
    <p className="banner warning" role="alert">
      {problem}
    </p>
  ) : null;

  if (!summary || !apiKey.status) {
    return (
      <div className="workspace">
        <main className="work-area" aria-busy={problem === null}>
          {banner}
        </main>
      </div>
    );
  }

  const keyStatus = apiKey.status;
  if (!keyStatus.hasKey && !keyStatus.setupPostponed && !setupClosed) {
    return (
      <ApiKeySetup
        storage={keyStatus.storage}
        onDone={() => {
          setSetupClosed(true);
          void apiKey.refresh();
        }}
      />
    );
  }

  return (
    <div className="workspace">
      <Sidebar
        view={view}
        summary={summary}
        onNavigate={setView}
        onCollectionCreated={(id) => {
          void refresh().then(() => {
            setView({ name: 'collection', collectionId: id });
          });
        }}
      />
      {/* Always mounted, so a capture survives a visit to Settings; hidden when not on show. */}
      <CreateScreen
        active={view.name === 'create'}
        summary={summary}
        hasKey={keyStatus.hasKey}
        banner={banner}
        onDrafted={() => {
          void refresh().then(() => {
            setView({ name: 'drafts' });
          });
        }}
        onOpenSettings={() => {
          setView({ name: 'settings' });
        }}
        onOpenCollection={(collectionId) => {
          setView({ name: 'collection', collectionId });
        }}
      />
      {view.name === 'review' && (
        <ReviewScreen
          summary={summary}
          banner={banner}
          collectionId={view.collectionId ?? null}
          onScopeChange={(collectionId) => {
            setView(collectionId === null ? { name: 'review' } : { name: 'review', collectionId });
          }}
          onChanged={() => void refresh()}
          onOpenCreate={() => {
            setView({ name: 'create' });
          }}
        />
      )}
      {view.name === 'drafts' && (
        <DraftsScreen
          summary={summary}
          unsavedEditRef={unsavedDraftEdit}
          banner={banner}
          onChanged={() => void refresh()}
          onOpenCollection={(collectionId) => {
            setView({ name: 'collection', collectionId });
          }}
          onOpenCreate={() => {
            setView({ name: 'create' });
          }}
        />
      )}
      {(view.name === 'settings' || view.name === 'collection') && (
        <WorkArea screen={screenOf(view, summary)} banner={banner}>
          {view.name === 'settings' && (
            <SettingsScreen keyStatus={keyStatus} onKeyChanged={() => void apiKey.refresh()} />
          )}
        </WorkArea>
      )}
    </div>
  );
}
