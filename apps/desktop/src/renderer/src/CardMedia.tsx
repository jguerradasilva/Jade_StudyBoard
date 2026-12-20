// Video and audio on a card (ADR 030). A file of the app plays in the window, from the app
// itself. A link plays in the player window, apart from the app, and only when the user asks:
// this window has no network. `MediaFields` is the part of the card editor that sets them.
import { mediaPlayerOf, type Card, type Media, type MediaSide } from '@jade/core';
import { useEffect, useId, useRef, useState } from 'react';

import type { CardMediaResult } from '../../shared/ipc';
import { mediaUrlOf } from '../../shared/media';
import { call, messageOf } from './api';
import { t } from './i18n';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function FilePlayer({ type, fileName, label }: { type: string; fileName: string; label: string }) {
  const m = t().media;
  // A file the card names may not be on this computer yet: it comes with a sync or a package.
  const [missing, setMissing] = useState(false);
  if (missing) {
    return (
      <p className="media-missing" role="note">
        {m.missing(label)}
      </p>
    );
  }
  const shared = {
    controls: true,
    preload: 'metadata',
    src: mediaUrlOf(fileName),
    'aria-label': label,
    onError: () => {
      setMissing(true);
    },
  } as const;
  return type === 'video' ? (
    <video className="media-video" {...shared} />
  ) : (
    <audio className="media-audio" {...shared} />
  );
}

function LinkPlayer({ kind, url }: { kind: 'youtube' | 'video' | 'audio'; url: string }) {
  const m = t().media;
  const [problem, setProblem] = useState<string | null>(null);
  const played = useRef(false);
  // The player window belongs to the card on screen: it closes when the card goes.
  useEffect(
    () => () => {
      if (played.current) void call('media:stop', null).catch(() => undefined);
    },
    [url],
  );
  const open = (channel: 'media:play' | 'media:openInBrowser') => {
    setProblem(null);
    call(channel, { url })
      .then((result) => {
        if (!result.opened) setProblem(m.cannotPlay);
        else if (channel === 'media:play') played.current = true;
      })
      .catch((caught: unknown) => {
        setProblem(messageOf(caught));
      });
  };
  return (
    <div className="media-link">
      <div className="media-link-text">
        <span className="media-link-kind">{m.linkKinds[kind]}</span>
        <span className="muted">{hostOf(url)}</span>
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="button small primary"
          onClick={() => {
            open('media:play');
          }}
        >
          {m.play}
        </button>
        <button
          type="button"
          className="button small"
          onClick={() => {
            open('media:openInBrowser');
          }}
        >
          {m.openInBrowser}
        </button>
      </div>
      {problem !== null && (
        <p className="notice warning" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Plays one media item of a card. */
export function MediaBlock({ media }: { media: Media }) {
  const view = mediaPlayerOf(media);
  return (
    <div className="card-media">
      {view.kind === 'file' ? (
        // A new element for another file: the state of the old one does not carry over.
        <FilePlayer
          key={view.fileName}
          type={view.type}
          fileName={view.fileName}
          label={view.label}
        />
      ) : (
        <LinkPlayer
          key={view.url}
          kind={view.kind === 'youtube' ? 'youtube' : view.type}
          url={view.url}
        />
      )}
    </div>
  );
}

/**
 * The media of one side of a saved card, in the editor: what is there, with a way to remove it,
 * or the two ways to add one. A change is stored at once, apart from the text of the card.
 */
export function MediaFields({
  card,
  side,
  disabled,
  onSaved,
}: {
  card: Card;
  side: MediaSide;
  disabled: boolean;
  onSaved: (card: Card) => void;
}) {
  const id = useId();
  const m = t().media;
  const media = card.media[side];
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The card these fields show now. An answer for another card (the user moved on while a
  // large file was being read) says nothing here.
  const shown = useRef(card.id);
  useEffect(() => {
    shown.current = card.id;
    setLinking(false);
    setAddress('');
    setProblem(null);
  }, [card.id]);

  const run = (change: Promise<CardMediaResult>) => {
    const startedFor = card.id;
    setBusy(true);
    setProblem(null);
    change
      .then((result) => {
        if (result.status === 'saved') onSaved(result.card);
        if (shown.current !== startedFor) return;
        if (result.status === 'refused') setProblem(result.message);
        if (result.status === 'saved') {
          setLinking(false);
          setAddress('');
        }
      })
      .catch((caught: unknown) => {
        if (shown.current === startedFor) setProblem(messageOf(caught));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const view = media ? mediaPlayerOf(media) : null;
  const off = disabled || busy;

  return (
    <div className="media-fields" role="group" aria-label={m.sides[side]}>
      {media && view ? (
        <>
          <div className="media-current">
            <span className="grow">
              {view.kind === 'file'
                ? `${view.label} · ${m.types[view.type]} · ${view.size}`
                : `${m.linkKinds[view.kind === 'youtube' ? 'youtube' : view.type]} · ${hostOf(view.url)}`}
            </span>
            <button
              type="button"
              className="text-link"
              disabled={off}
              onClick={() => {
                run(call('cards:removeMedia', { cardId: card.id, side }));
              }}
            >
              {m.remove}
            </button>
          </div>
          <MediaBlock media={media} />
        </>
      ) : linking ? (
        <div className="media-link-form">
          <label className="visually-hidden" htmlFor={`${id}-address`}>
            {m.linkLabel}
          </label>
          <input
            id={`${id}-address`}
            type="url"
            className="text-input"
            placeholder="https://youtu.be/…"
            aria-describedby={`${id}-hint`}
            value={address}
            disabled={off}
            autoFocus
            onChange={(event) => {
              setAddress(event.target.value);
            }}
            onKeyDown={(event) => {
              // Inside the form of the card: Enter adds the link, it does not save the card.
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (address.trim() !== '') {
                run(call('cards:setMediaLink', { cardId: card.id, side, url: address }));
              }
            }}
          />
          <div className="form-actions">
            <button
              type="button"
              className="button small primary"
              disabled={off || address.trim() === ''}
              onClick={() => {
                run(call('cards:setMediaLink', { cardId: card.id, side, url: address }));
              }}
            >
              {m.saveLink}
            </button>
            <button
              type="button"
              className="button small"
              disabled={busy}
              onClick={() => {
                setLinking(false);
                setProblem(null);
              }}
            >
              {t().common.cancel}
            </button>
          </div>
          <p id={`${id}-hint`} className="hint left">
            {m.linkHint}
          </p>
        </div>
      ) : (
        <div className="media-add">
          <span className="muted">{m.sides[side]}:</span>
          <button
            type="button"
            className="text-link"
            disabled={off}
            title={m.fileHint}
            onClick={() => {
              run(call('cards:attachMedia', { cardId: card.id, side }));
            }}
          >
            {m.addFile}
          </button>
          <button
            type="button"
            className="text-link"
            disabled={off}
            onClick={() => {
              setLinking(true);
            }}
          >
            {m.addLink}
          </button>
        </div>
      )}
      {problem !== null && (
        <p className="notice warning" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
