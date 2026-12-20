// The Music area (ADR 031): the playlists of YouTube Music and Spotify the user keeps at hand,
// and YouTube Music itself in a web view the main process draws over the stage of this screen.
// The app places and navigates that view and never reads it. Spotify entries open in Spotify.
import { useCallback, useEffect, useId, useState, type ReactNode, type SubmitEvent } from 'react';

import {
  coreMessages,
  MAX_MUSIC_ADDRESS_LENGTH,
  MAX_PLAYLIST_TITLE_LENGTH,
  type SavedPlaylist,
} from '@jade/core';

import type { MusicPaneState } from '../../shared/capture';
import { call, messageOf } from './api';
import { SignInRefusedNotice, usePaneStage } from './BrowserScreen';
import { BackIcon, ForwardIcon, ReloadIcon, StopIcon } from './icons';
import { t } from './i18n';
import { stopMusic } from './useMusic';

interface MusicScreenProps {
  banner: ReactNode;
  /** A dialog of the app is open: the web view steps aside. */
  covered: boolean;
  /** Goes up after each sync: the list is read again. */
  dataVersion: number;
  state: MusicPaneState;
}

type Note = { kind: 'done' | 'problem'; text: string };

function PlaylistRow({
  playlist,
  onPlay,
  onOpenOutside,
  onRemove,
}: {
  playlist: SavedPlaylist;
  onPlay: () => void;
  onOpenOutside: () => void;
  onRemove: () => void;
}) {
  const m = t().music;
  const inApp = playlist.service === 'youtubeMusic';
  return (
    <li className="music-row">
      <div className="music-row-text">
        <span className="music-row-title">{playlist.title}</span>
        <span className="muted">{playlist.label}</span>
      </div>
      <div className="music-row-actions">
        <button
          type="button"
          className="button small primary"
          aria-label={(inApp ? m.playNamed : m.openInSpotifyNamed)(playlist.title)}
          onClick={onPlay}
        >
          {inApp ? m.play : m.openInSpotify}
        </button>
        {inApp && (
          <button
            type="button"
            className="button small"
            aria-label={m.openInBrowserNamed(playlist.title)}
            onClick={onOpenOutside}
          >
            {m.openInBrowser}
          </button>
        )}
        <button
          type="button"
          className="button small"
          aria-label={m.removeNamed(playlist.title)}
          onClick={onRemove}
        >
          {m.remove}
        </button>
      </div>
    </li>
  );
}

export function MusicScreen({ banner, covered, dataVersion, state }: MusicScreenProps) {
  const m = t().music;
  const [playlists, setPlaylists] = useState<SavedPlaylist[] | null>(null);
  const [address, setAddress] = useState('');
  const [title, setTitle] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const id = useId();

  const load = useCallback(() => {
    call('music:list', null).then(setPlaylists, (caught: unknown) => {
      setNote({ kind: 'problem', text: messageOf(caught) });
    });
  }, []);
  useEffect(load, [load, dataVersion]);

  const hasPage = state.open && (state.url !== '' || state.loading);
  const stage = usePaneStage('music', !covered && hasPage && state.loadError === null);

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    setNote(null);
    call('music:save', { address, title }).then(
      (result) => {
        if (!result.ok) {
          setFormError(result.message);
          return;
        }
        setFormError(null);
        setAddress('');
        setTitle('');
        setNote({ kind: 'done', text: m.saved(result.playlist.title) });
        load();
      },
      (caught: unknown) => {
        setFormError(messageOf(caught));
      },
    );
  };

  const open = (playlist: SavedPlaylist | null, outside: boolean) => {
    setNote(null);
    const asked =
      playlist !== null && outside
        ? call('music:openOutside', { id: playlist.id })
        : call('music:play', { id: playlist?.id ?? null });
    asked.then(
      (result) => {
        if (!result.ok) {
          setNote({ kind: 'problem', text: result.message });
          load();
        } else if (result.where === 'outside' && playlist !== null) {
          const service = coreMessages().music.services[playlist.service];
          setNote({ kind: 'done', text: m.openedOutside(playlist.title, service) });
        }
      },
      (caught: unknown) => {
        setNote({ kind: 'problem', text: messageOf(caught) });
      },
    );
  };

  const remove = (playlist: SavedPlaylist) => {
    setNote(null);
    call('music:remove', { id: playlist.id }).then(
      () => {
        setNote({ kind: 'done', text: m.removed(playlist.title) });
        load();
      },
      (caught: unknown) => {
        setNote({ kind: 'problem', text: messageOf(caught) });
      },
    );
  };

  const history = (action: 'back' | 'forward' | 'reload' | 'stop') => {
    void call('music:history', { action }).catch(() => undefined);
  };

  const c = t().create;
  return (
    <main className="browser-screen music-screen">
      {banner}
      <header className="browser-header">
        <h1>{m.title}</h1>
        <p className="muted music-lead">{m.lead}</p>
      </header>
      <div className="browser-panes">
        <section className="music-list" aria-labelledby={`${id}-saved`}>
          <h2 className="section-label" id={`${id}-saved`}>
            {m.savedTitle}
          </h2>
          <form className="music-form" noValidate onSubmit={save}>
            <div className="field">
              <label className="field-label" htmlFor={`${id}-address`}>
                {m.address}
              </label>
              <input
                id={`${id}-address`}
                className="text-input"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                maxLength={MAX_MUSIC_ADDRESS_LENGTH}
                placeholder={m.addressPlaceholder}
                value={address}
                aria-invalid={formError !== null}
                aria-describedby={`${id}-hint${formError ? ` ${id}-error` : ''}`}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setFormError(null);
                }}
              />
              <p className="muted field-hint" id={`${id}-hint`}>
                {m.addressHint}
              </p>
              {formError && (
                <p className="field-error" id={`${id}-error`} role="alert">
                  {formError}
                </p>
              )}
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${id}-name`}>
                {m.name}
              </label>
              <input
                id={`${id}-name`}
                className="text-input"
                type="text"
                autoComplete="off"
                maxLength={MAX_PLAYLIST_TITLE_LENGTH}
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                }}
              />
            </div>
            <button type="submit" className="button primary" disabled={address.trim() === ''}>
              {m.save}
            </button>
          </form>
          <p
            className={note?.kind === 'problem' ? 'field-error' : 'muted'}
            role={note?.kind === 'problem' ? 'alert' : 'status'}
          >
            {note?.text ?? ''}
          </p>
          {playlists !== null && playlists.length === 0 ? (
            <p className="muted">{m.empty}</p>
          ) : (
            <ul className="music-rows">
              {(playlists ?? []).map((playlist) => (
                <PlaylistRow
                  key={playlist.id}
                  playlist={playlist}
                  onPlay={() => {
                    open(playlist, false);
                  }}
                  onOpenOutside={() => {
                    open(playlist, true);
                  }}
                  onRemove={() => {
                    remove(playlist);
                  }}
                />
              ))}
            </ul>
          )}
          <p className="muted music-note">{m.spotifyNote}</p>
        </section>
        <section className="browser-pane" aria-label={m.player}>
          <div className="pane-head">
            <h2 className="section-label">{m.player}</h2>
            <div className="site-shortcuts">
              <button
                type="button"
                className="button small"
                onClick={() => {
                  open(null, false);
                }}
              >
                {m.openPlayer}
              </button>
              <button
                type="button"
                className="button small"
                disabled={!state.open}
                onClick={stopMusic}
              >
                {m.stop}
              </button>
            </div>
          </div>
          <div className="pane-bar">
            <div className="browser-controls" role="toolbar" aria-label={m.player}>
              <button
                type="button"
                className="icon-button"
                aria-label={c.back}
                disabled={!state.canGoBack}
                onClick={() => {
                  history('back');
                }}
              >
                <BackIcon />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={c.forward}
                disabled={!state.canGoForward}
                onClick={() => {
                  history('forward');
                }}
              >
                <ForwardIcon />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={state.loading ? c.stop : c.reload}
                disabled={state.url === ''}
                onClick={() => {
                  history(state.loading ? 'stop' : 'reload');
                }}
              >
                {state.loading ? <StopIcon /> : <ReloadIcon />}
              </button>
              <p className="muted music-now" aria-live="polite">
                {state.open ? state.title : ''}
              </p>
            </div>
          </div>
          {state.signInRefused && <SignInRefusedNotice pane="music" />}
          <div ref={stage} className="browser-stage">
            {state.loadError !== null ? (
              <p className="stage-message" role="alert">
                {state.loadError}
              </p>
            ) : (
              !hasPage && (
                <div className="stage-message">
                  <p>{m.playerEmpty}</p>
                  <p className="muted">{m.playerHint}</p>
                </div>
              )
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
