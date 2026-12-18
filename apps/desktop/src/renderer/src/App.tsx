import type { WorkspaceCollection, WorkspaceSummary } from '@jade/core';
import { useState, type ReactNode } from 'react';

import { Sidebar } from './Sidebar';
import { useWorkspace } from './useWorkspace';
import type { View } from './view';

interface Screen {
  title: string;
  subtitle: string;
  /** The message of the work area while the screen has nothing to show. */
  empty: string;
  /** The title of the detail panel on the right; screens without one use the full width. */
  detail?: { title: string; empty: string };
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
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
      return {
        title: 'Review',
        subtitle: `${plural(summary.reviewCount, 'card', 'cards')} today`,
        empty:
          summary.reviewCount === 0
            ? 'Nothing to review today.'
            : 'The review screen is not in this build yet.',
      };
    case 'create':
      return {
        title: 'Create',
        subtitle: 'Capture a page or paste text, then draft cards from it.',
        empty: 'The capture browser is not in this build yet.',
        detail: { title: 'Capture', empty: 'Captured blocks will be listed here.' },
      };
    case 'drafts':
      return {
        title: 'Drafts',
        subtitle: `${plural(summary.draftCount, 'draft', 'drafts')} waiting`,
        empty:
          summary.draftCount === 0 ? 'No drafts waiting.' : 'Drafts are not in this build yet.',
        detail: { title: 'Draft', empty: 'Select a draft to edit it.' },
      };
    case 'settings':
      return {
        title: 'Settings',
        subtitle: 'Sync, API key, model and export.',
        empty: 'Settings are not in this build yet.',
      };
    case 'collection': {
      const collection = summary.collections.find((entry) => entry.id === view.collectionId);
      return collection
        ? collectionScreen(collection)
        : { title: 'Collection', subtitle: '', empty: 'This collection does not exist any more.' };
    }
  }
}

function WorkArea({ screen, banner }: { screen: Screen; banner: ReactNode }) {
  return (
    <>
      <main className="work-area">
        {banner}
        <header className="work-header">
          <h1>{screen.title}</h1>
          {screen.subtitle && <p className="muted">{screen.subtitle}</p>}
        </header>
        <div className="empty-state">{screen.empty}</div>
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

export function App() {
  const [view, setView] = useState<View>({ name: 'review' });
  const { summary, error, refresh } = useWorkspace();

  const banner = error ? (
    <p className="banner warning" role="alert">
      {error}
    </p>
  ) : null;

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
      {summary ? (
        <WorkArea screen={screenOf(view, summary)} banner={banner} />
      ) : (
        <main className="work-area" aria-busy={error === null}>
          {banner}
        </main>
      )}
    </div>
  );
}
