import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import type { ApiKeyStatus } from '../../shared/ipc';
import { call, messageOf } from './api';
import { ApiKeySetup } from './ApiKeySetup';
import { CollectionScreen, type UnsavedCollectionEdits } from './CollectionScreen';
import { BrowserScreen, type BrowserLayout } from './BrowserScreen';
import { ChatPromptDialog, useChatPrompt } from './ChatPromptDialog';
import { CreateScreen } from './CreateScreen';
import { DraftsScreen, type UnsavedDraftEdit } from './DraftsScreen';
import { ReviewScreen } from './ReviewScreen';
import { SettingsScreen } from './SettingsScreen';
import { StatsScreen } from './StatsScreen';
import { Sidebar } from './Sidebar';
import { useSync } from './useSync';
import { useWorkspace } from './useWorkspace';
import type { View } from './view';
import { t, useLocale } from './i18n';

function SettingsArea({ banner, children }: { banner: ReactNode; children: ReactNode }) {
  return (
    <main className="work-area">
      {banner}
      <header className="work-header">
        <h1>{t().app.settingsTitle}</h1>
        <p className="muted">{t().app.settingsLead}</p>
      </header>
      {children}
    </main>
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
  // Every screen reads its texts while it draws: a new language draws them all again (ADR 023).
  useLocale();
  const [view, setView] = useState<View>({ name: 'review' });
  const [setupClosed, setSetupClosed] = useState(false);
  /** Goes up on each click of the daily reminder: the review starts again from what is due now. */
  const [reviewRun, setReviewRun] = useState(0);
  const { summary, error, refresh } = useWorkspace();
  // The chat mode (ADR 022): the waiting prompt is a dialog, or a bar of the study browser when
  // the user chose to answer it next to the assistant pane (ADR 024).
  const chatPrompt = useChatPrompt();
  const [chatDocked, setChatDocked] = useState(false);
  const [browserLayout, setBrowserLayout] = useState<BrowserLayout>('both');
  const chatPromptId = chatPrompt?.id ?? null;
  useEffect(() => {
    setChatDocked(false);
  }, [chatPromptId]);
  const apiKey = useApiKeyStatus();
  const syncState = useSync(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  // Outlives the Drafts screen, which is taken down while another section is on show.
  const unsavedDraftEdit = useRef<UnsavedDraftEdit | null>(null);
  const unsavedCollectionEdits = useRef<UnsavedCollectionEdits>({
    profiles: new Map(),
    cards: new Map(),
  });

  // A click on the daily reminder opens today's review (F21).
  useEffect(
    () =>
      window.jade.on('reminder:clicked', () => {
        void refresh();
        setReviewRun((run) => run + 1);
        setView({ name: 'review' });
      }),
    [refresh],
  );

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
  // In the chat mode no key is needed (ADR 022).
  const canAskClaude = keyStatus.hasKey || keyStatus.draftVia === 'chat';
  if (!canAskClaude && !keyStatus.setupPostponed && !setupClosed) {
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

  const relayOnShow = chatPrompt !== null && chatDocked && view.name === 'browser';
  // A dialog of this page would sit under the web views of the browsers, so they step aside.
  const dialogOnShow = chatPrompt !== null && !relayOnShow;

  return (
    <div className="workspace">
      {chatPrompt && !relayOnShow && (
        <ChatPromptDialog
          key={chatPrompt.id}
          pending={chatPrompt}
          onOpenHere={() => {
            setChatDocked(true);
            if (browserLayout === 'lesson') setBrowserLayout('both');
            void call('assistant:state', null)
              .then((state) =>
                state.url === '' ? call('assistant:open', { site: 'claude' }) : null,
              )
              .catch(() => undefined);
            setView({ name: 'browser' });
          }}
        />
      )}
      <Sidebar
        view={view}
        summary={summary}
        onNavigate={setView}
        sync={syncState.sync}
        onCollectionCreated={(id) => {
          void refresh().then(() => {
            setView({ name: 'collection', collectionId: id });
          });
        }}
      />
      {/* Always mounted, so a capture survives a visit to Settings; hidden when not on show. */}
      <CreateScreen
        active={view.name === 'create'}
        requestedCollectionId={view.name === 'create' ? (view.collectionId ?? null) : null}
        summary={summary}
        hasKey={canAskClaude}
        covered={dialogOnShow}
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
          key={reviewRun}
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
      {view.name === 'collection' && (
        <CollectionScreen
          // A screen of its own for each collection: nothing of one shows in another.
          key={view.collectionId}
          collectionId={view.collectionId}
          banner={banner}
          unsavedRef={unsavedCollectionEdits}
          onChanged={() => void refresh()}
          onReview={() => {
            setView({ name: 'review', collectionId: view.collectionId });
          }}
          onAddCards={() => {
            setView({ name: 'create', collectionId: view.collectionId });
          }}
          onImported={(collectionId) => {
            void refresh().then(() => {
              setView({ name: 'collection', collectionId });
            });
          }}
          onDeleted={() => {
            void refresh().then(() => {
              setView({ name: 'review' });
            });
          }}
        />
      )}
      {view.name === 'browser' && (
        <BrowserScreen
          layout={browserLayout}
          onLayoutChange={setBrowserLayout}
          covered={dialogOnShow}
          relay={relayOnShow ? chatPrompt : null}
          onUndockRelay={() => {
            setChatDocked(false);
          }}
          onCreateCards={() => {
            setView({ name: 'create' });
          }}
        />
      )}
      {view.name === 'stats' && <StatsScreen collections={summary.collections} />}
      {view.name === 'settings' && (
        <SettingsArea banner={banner}>
          <SettingsScreen
            keyStatus={keyStatus}
            onKeyChanged={() => void apiKey.refresh()}
            collections={summary.collections}
            sync={syncState}
            onImported={(collectionId) => {
              void refresh().then(() => {
                setView({ name: 'collection', collectionId });
              });
            }}
          />
        </SettingsArea>
      )}
    </div>
  );
}
