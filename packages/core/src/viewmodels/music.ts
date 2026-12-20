// Study music (MVP 4, ADR 031): the playlists of YouTube Music and Spotify the user keeps at
// hand while studying. A saved playlist is a study item (ADR 026), so it reaches the other
// device with the sync. The apps play or open them; nothing of the music itself is stored.
import {
  createStudyItem,
  deleteStudyItem,
  getStudyItem,
  listStudyItems,
  updateStudyItem,
} from '../db/repositories/study';
import type { DbContext } from '../db/database';
import { coreMessages } from '../i18n/index';
import {
  musicLinkOf,
  spotifyAppUri,
  type MusicKind,
  type MusicLink,
  type MusicService,
} from '../schema/music';
import { STUDY_LIMITS, type StudyItemOf } from '../schema/study';

/** More than anyone studies to; it bounds the list and so the sync file. */
export const MAX_SAVED_PLAYLISTS = 100;
export const MAX_PLAYLIST_TITLE_LENGTH = STUDY_LIMITS.maxTitleLength;
/** The longest address read: a real one is far shorter. */
export const MAX_MUSIC_ADDRESS_LENGTH = 500;

export interface SavedPlaylist {
  id: string;
  title: string;
  service: MusicService;
  kind: MusicKind;
  /** The address on the web: what plays in the app, or what another app is asked to open. */
  url: string;
  /** For Spotify: the address that opens the Spotify app itself, where it is installed. */
  appUri: string | null;
  /** "YouTube Music playlist", "Spotify album": the line under the title. */
  label: string;
}

export type PlaylistResult = { ok: true; playlist: SavedPlaylist } | { ok: false; message: string };

function describe(link: MusicLink): string {
  const say = coreMessages().music;
  return say.untitled(say.services[link.service], say.kinds[link.kind]);
}

function viewOf(item: StudyItemOf<'playlist'>): SavedPlaylist | null {
  const link = musicLinkOf(item.data.url);
  if (link === null) return null;
  return {
    id: item.id,
    title: item.data.title,
    service: link.service,
    kind: link.kind,
    url: link.url,
    appUri: spotifyAppUri(link),
    label: describe(link),
  };
}

/** The saved playlists, the newest first. */
export function listPlaylists(context: DbContext): SavedPlaylist[] {
  return listStudyItems(context, 'playlist')
    .sort((a, b) =>
      a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1,
    )
    .map(viewOf)
    .filter((playlist): playlist is SavedPlaylist => playlist !== null);
}

/**
 * Saves an address the user pasted, under the name they gave or, without one, under what the
 * address is ("Spotify playlist"). The same address is kept once: saving it again answers with
 * the playlist that is there, under its new name when one was given.
 */
export function savePlaylist(
  context: DbContext,
  input: { address: string; title?: string },
): PlaylistResult {
  const say = coreMessages().music;
  const link = input.address.length > MAX_MUSIC_ADDRESS_LENGTH ? null : musicLinkOf(input.address);
  if (link === null) return { ok: false, message: say.notAccepted };
  const typed = (input.title ?? '').trim().slice(0, MAX_PLAYLIST_TITLE_LENGTH);
  const all = listStudyItems(context, 'playlist');
  const existing = all.find((item) => item.data.url === link.url);
  if (existing) {
    const item =
      typed === '' || typed === existing.data.title
        ? existing
        : updateStudyItem(context, 'playlist', existing.id, { ...existing.data, title: typed });
    const playlist = viewOf(item);
    return playlist ? { ok: true, playlist } : { ok: false, message: say.notAccepted };
  }
  if (all.length >= MAX_SAVED_PLAYLISTS) {
    return { ok: false, message: say.limit(MAX_SAVED_PLAYLISTS) };
  }
  const created = viewOf(
    createStudyItem(context, 'playlist', {
      title: typed === '' ? describe(link) : typed,
      url: link.url,
    }),
  );
  return created ? { ok: true, playlist: created } : { ok: false, message: say.notAccepted };
}

/** One saved playlist, or null when it is gone. */
export function getPlaylist(context: DbContext, id: string): SavedPlaylist | null {
  const item = getStudyItem(context, 'playlist', id);
  return item && item.deletedAt === null ? viewOf(item) : null;
}

/** Takes a playlist off the list. Returns false when it was already gone. */
export function removePlaylist(context: DbContext, id: string): boolean {
  return deleteStudyItem(context, 'playlist', id);
}
