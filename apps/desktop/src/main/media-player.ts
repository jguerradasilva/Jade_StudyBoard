// The player of a media link (ADR 030): a small window of its own for a YouTube video or a media
// file on the web. The app window has no network at all, so a link never plays inside it. The
// player has a session of its own, kept in memory, without preload and without any way back to
// the app; it opens only when the user asks for it.
import { MEDIA_PLAYER_REFERRER } from '@jade/core';
import { BrowserWindow, session } from 'electron';
import type { Session, WebContents } from 'electron';

/** In memory (no `persist:` prefix): cookies and cache end with the app. */
const PLAYER_PARTITION = 'media-player';

/**
 * YouTube asks an embedded player to say which app embeds it, with the `Referer` header; without
 * one the player answers with a configuration error. A desktop app has no site, so it sends its
 * application id as an address, as the player's rules ask of apps.
 */
export const PLAYER_REFERRER = MEDIA_PLAYER_REFERRER;

export interface LinkPlayerTarget {
  kind: 'youtube' | 'remote';
  /** The embed address of a YouTube video, or the address of a media file. */
  url: string;
}

export interface LinkPlayerWindow {
  play: (target: LinkPlayerTarget) => void;
  close: () => void;
}

let playerSession: Session | null = null;

function sessionOfPlayer(): Session {
  if (playerSession) return playerSession;
  const target = session.fromPartition(PLAYER_PARTITION);
  // Every session starts with no permissions (see `restrictSession`). A video may fill the
  // screen; nothing else is allowed.
  target.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'fullscreen');
  });
  target.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen');
  playerSession = target;
  return target;
}

export function isPlayerContents(contents: WebContents): boolean {
  return playerSession !== null && contents.session === playerSession;
}

/**
 * Navigation rules for the player, from the app-wide `web-contents-created` handler: it shows
 * the address it was given and goes nowhere else. A redirect is followed over HTTPS only, as a
 * media file often sits behind one.
 */
export function guardPlayerContents(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  contents.on('will-redirect', (event, url) => {
    if (!url.startsWith('https://')) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

export function createLinkPlayer(options: {
  parent: () => BrowserWindow | null;
  title: string;
}): LinkPlayerWindow {
  let window: BrowserWindow | null = null;

  const open = (): BrowserWindow => {
    if (window && !window.isDestroyed()) return window;
    const parent = options.parent();
    const created = new BrowserWindow({
      width: 720,
      height: 450,
      minWidth: 360,
      minHeight: 240,
      ...(parent && !parent.isDestroyed() ? { parent } : {}),
      title: options.title,
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      webPreferences: {
        session: sessionOfPlayer(),
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: false,
        spellcheck: false,
      },
    });
    created.removeMenu();
    // The page names itself; the window keeps the name of the app.
    created.on('page-title-updated', (event) => {
      event.preventDefault();
    });
    created.on('closed', () => {
      if (window === created) window = null;
    });
    window = created;
    return created;
  };

  return {
    play: (target) => {
      const player = open();
      if (target.kind === 'youtube') {
        // The user asked for the video by clicking Play: it starts at once.
        const url = new URL(target.url);
        url.searchParams.set('autoplay', '1');
        void player.loadURL(url.toString(), { httpReferrer: PLAYER_REFERRER });
      } else {
        void player.loadURL(target.url);
      }
      player.show();
      player.focus();
    },
    close: () => {
      if (window && !window.isDestroyed()) window.close();
      window = null;
    },
  };
}
