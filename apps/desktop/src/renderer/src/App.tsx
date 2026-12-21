import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { PROVIDER_SITES, type ApiKeyStatus } from '../../shared/ipc';
import { call, messageOf } from './api';
import { ApiKeySetup } from './ApiKeySetup';
import { CollectionScreen, type UnsavedCollectionEdits } from './CollectionScreen';
import { BrowserScreen, type BrowserLayout } from './BrowserScreen';
import { ChatPromptDialog, useChatPrompt } from './ChatPromptDialog';
import { CreateScreen } from './CreateScreen';
import { DraftsScreen, type UnsavedDraftEdit } from './DraftsScreen';
import { BoardScreen } from './BoardScreen';
import { CalendarScreen } from './CalendarScreen';
import { ExamScreen } from './ExamScreen';
import { MusicScreen } from './MusicScreen';
import { NotebookScreen } from './NotebookScreen';
import { PomodoroWidget } from './PomodoroWidget';
import { ReviewScreen } from './ReviewScreen';
import { SettingsScreen } from './SettingsScreen';
import { StatsScreen } from './StatsScreen';
import { Sidebar } from './Sidebar';
import { stopMusic, useMusicState } from './useMusic';
import { SIDE_BARS_SHORTCUT, useSideBars } from './useSideBars';
import { useSync } from './useSync';
import { useWorkspace } from './useWorkspace';
import { areaOf, type Area, type View } from './view';
import { Rail } from './Rail';
import { ShowBarsIcon, StopMusicIcon } from './icons';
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
  // The app opens on the Board, with the work of the day (ADR 025).
  const [view, setView] = useState<View>({ name: 'board' });
  const [setupClosed, setSetupClosed] = useState(false);
  /** The app got past the key setup in this run. */
  const pastSetup = useRef(false);
  const lastCardsView = useRef<View>({ name: 'review' });
  if (areaOf(view) === 'cards') lastCardsView.current = view;
  /** Goes up on each click of the daily reminder: the review starts again from what is due now. */
  const [reviewRun, setReviewRun] = useState(0);
  const { summary, error, refresh } = useWorkspace();
  // The chat mode (ADR 022): the waiting prompt is a dialog, or a bar of the study browser when
  // the user chose to answer it next to the assistant pane (ADR 024).
  const chatPrompt = useChatPrompt();
  const [chatDocked, setChatDocked] = useState(false);
  const [browserLayout, setBrowserLayout] = useState<BrowserLayout>('both');
  /** Goes up when the study browser sends its lesson to Create: Create shows the page again. */
  const [pageRequest, setPageRequest] = useState(0);
  // An exam simulation in progress is the only thing on screen (ADR 027).
  const [examFocus, setExamFocus] = useState(false);
  const examRunning = useRef(false);
  examRunning.current = examFocus;
  // The rail and the side panel can be put away together (MVP 5).
  const sideBars = useSideBars(!examFocus);
  const barsOnShow = !examFocus && !sideBars.hidden;
  const chatPromptId = chatPrompt?.id ?? null;
  useEffect(() => {
    setChatDocked(false);
  }, [chatPromptId]);
  const apiKey = useApiKeyStatus();
  /** Goes up after each sync: the board and the calendar read their records again. */
  const [dataVersion, setDataVersion] = useState(0);
  /** The collection that was just imported without some of its media files (ADR 030). */
  const [importGap, setImportGap] = useState<{ collectionId: string; missingMedia: number } | null>(
    null,
  );
  const showImported = (collectionId: string, missingMedia: number) => {
    setImportGap(missingMedia > 0 ? { collectionId, missingMedia } : null);
    void refresh().then(() => {
      setView({ name: 'collection', collectionId });
    });
  };
  /** Goes up when a focus period ends: the Board and the calendar count its minutes. */
  const [focusVersion, setFocusVersion] = useState(0);
  useEffect(() => {
    let finished: number | null = null;
    return window.jade.on('pomodoro:changed', (state) => {
      if (finished !== null && state.finishedCount !== finished) {
        setFocusVersion((version) => version + 1);
      }
      finished = state.finishedCount;
    });
  }, []);
  // The panel of the Pomodoro timer opens over the work area.
  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  // It closes with the rail it hangs from, and does not come back open with it.
  useEffect(() => {
    if (!barsOnShow) setPomodoroOpen(false);
  }, [barsOnShow]);
  // The music pane (ADR 031) plays on while another area is on show.
  const music = useMusicState();
  // The notebook opens on the page it was left on.
  const [notebookPage, setNotebookPage] = useState<string | null>(null);
  const syncState = useSync(
    useCallback(() => {
      void refresh();
      setDataVersion((version) => version + 1);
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
        // The reminder does not take the user out of a simulation.
        if (examRunning.current) return;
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
  // Only at the start: choosing another provider in Settings must not bring this screen back.
  if (!canAskClaude && !keyStatus.setupPostponed && !setupClosed && !pastSetup.current) {
    return (
      <ApiKeySetup
        provider={keyStatus.provider}
        storage={keyStatus.storage}
        onDone={() => {
          setSetupClosed(true);
          void apiKey.refresh();
        }}
      />
    );
  }

  pastSetup.current = true;

  const area = areaOf(view);
  const openArea = (next: Area) => {
    if (next === area) return;
    // Cards opens where the user left it.
    if (next === 'cards') setView(lastCardsView.current);
    else if (next === 'board') setView({ name: 'board' });
    else if (next === 'browser') setView({ name: 'browser' });
    else if (next === 'notebook') setView({ name: 'notebook' });
    else if (next === 'calendar') setView({ name: 'calendar' });
    else if (next === 'music') setView({ name: 'music' });
    else setView({ name: 'settings' });
  };
  const relayOnShow = chatPrompt !== null && chatDocked && view.name === 'browser';
  // A dialog of this page would sit under the web views of the browsers, so they step aside.
  // The timer panel hangs from the rail: put away with it, it is no longer a dialog on show.
  const dialogOnShow = (chatPrompt !== null && !relayOnShow) || (pomodoroOpen && barsOnShow);

  return (
    <div className="workspace">
      {chatPrompt && !relayOnShow && (
        <ChatPromptDialog
          key={chatPrompt.id}
          pending={chatPrompt}
          onOpenHere={
            // Create stays mounted behind the browser; the screen of a review or of the drafts
            // would be taken down, and the answer it waits for with it.
            view.name !== 'create' && view.name !== 'browser'
              ? null
              : () => {
                  setChatDocked(true);
                  if (browserLayout === 'lesson') setBrowserLayout('both');
                  void call('assistant:state', null)
                    .then((state) =>
                      state.url === ''
                        ? call('assistant:open', { site: PROVIDER_SITES[chatPrompt.provider] })
                        : null,
                    )
                    .catch(() => undefined);
                  setView({ name: 'browser' });
                }
          }
        />
      )}
      {!examFocus && sideBars.hidden && (
        <button
          type="button"
          className="bars-handle"
          aria-label={t().rail.showBars(SIDE_BARS_SHORTCUT)}
          title={t().rail.showBars(SIDE_BARS_SHORTCUT)}
          onClick={sideBars.toggle}
        >
          <ShowBarsIcon />
        </button>
      )}
      {barsOnShow && (
        <Rail area={area} onOpen={openArea} musicPlaying={music.audible} onHide={sideBars.toggle}>
          {music.open && (
            <button
              type="button"
              className="rail-item rail-stop-music"
              aria-label={t().rail.stopMusic}
              title={t().rail.stopMusic}
              onClick={stopMusic}
            >
              <StopMusicIcon />
              <span>{t().rail.musicOn}</span>
            </button>
          )}
          <PomodoroWidget open={pomodoroOpen} onOpenChange={setPomodoroOpen} />
        </Rail>
      )}
      {/* Settings keeps the panel: the sync line and the way back to the cards stay in view. */}
      {barsOnShow && (area === 'cards' || area === 'settings') && (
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
      )}
      {/* Always mounted, so a capture survives a visit to Settings; hidden when not on show. */}
      <CreateScreen
        active={view.name === 'create'}
        requestedCollectionId={view.name === 'create' ? (view.collectionId ?? null) : null}
        summary={summary}
        hasKey={canAskClaude}
        draftVia={keyStatus.draftVia}
        covered={dialogOnShow}
        pageRequest={pageRequest}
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
        onOpenDrafts={() => {
          void refresh().then(() => {
            setView({ name: 'drafts' });
          });
        }}
        onChanged={() => void refresh()}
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
      {view.name === 'exam' && (
        <ExamScreen
          banner={banner}
          onFocusChange={setExamFocus}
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
          onImported={showImported}
          missingMedia={importGap?.collectionId === view.collectionId ? importGap.missingMedia : 0}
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
            setPageRequest((request) => request + 1);
            setView({ name: 'create' });
          }}
        />
      )}
      {view.name === 'stats' && <StatsScreen collections={summary.collections} />}
      {view.name === 'board' && (
        <BoardScreen
          banner={banner}
          dataVersion={dataVersion + focusVersion}
          onReview={() => {
            setReviewRun((run) => run + 1);
            setView({ name: 'review' });
          }}
          onOpenDrafts={() => {
            setView({ name: 'drafts' });
          }}
          onOpenCalendar={() => {
            setView({ name: 'calendar' });
          }}
          onOpenNotebook={(pageId) => {
            if (pageId !== null) setNotebookPage(pageId);
            setView({ name: 'notebook' });
          }}
          onNewExam={() => {
            setView({ name: 'exam' });
          }}
        />
      )}
      {view.name === 'notebook' && (
        <NotebookScreen
          banner={banner}
          dataVersion={dataVersion}
          pageId={notebookPage}
          onPageChange={setNotebookPage}
        />
      )}
      {view.name === 'music' && (
        <MusicScreen
          banner={banner}
          covered={dialogOnShow}
          dataVersion={dataVersion}
          state={music}
        />
      )}
      {view.name === 'calendar' && (
        <CalendarScreen
          banner={banner}
          collections={summary.collections}
          dataVersion={dataVersion + focusVersion}
          onReview={() => {
            setReviewRun((run) => run + 1);
            setView({ name: 'review' });
          }}
        />
      )}
      {view.name === 'settings' && (
        <SettingsArea banner={banner}>
          <SettingsScreen
            keyStatus={keyStatus}
            onKeyChanged={() => void apiKey.refresh()}
            collections={summary.collections}
            sync={syncState}
            onImported={showImported}
          />
        </SettingsArea>
      )}
    </div>
  );
}
