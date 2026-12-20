import { describe, expect, it } from 'vitest';

import { setLocale } from '../i18n/index';
import { createTestDatabase } from '../testing/db';
import {
  getPlaylist,
  listPlaylists,
  MAX_SAVED_PLAYLISTS,
  removePlaylist,
  savePlaylist,
} from './music';

const SPOTIFY = '37i9dQZF1DX8Uebhn9wzrS';

describe('saved playlists', () => {
  it('saves an address under a name, the newest first', () => {
    const { context, clock } = createTestDatabase();
    const first = savePlaylist(context, {
      address: `https://open.spotify.com/playlist/${SPOTIFY}?si=1`,
      title: '  Deep focus ',
    });
    clock.advance(1000);
    const second = savePlaylist(context, { address: 'https://youtu.be/jfKfPfyJRdk' });
    if (!first.ok || !second.ok) throw new Error('not saved');

    expect(first.playlist).toMatchObject({
      title: 'Deep focus',
      service: 'spotify',
      kind: 'playlist',
      url: `https://open.spotify.com/playlist/${SPOTIFY}`,
      appUri: `spotify:playlist:${SPOTIFY}`,
      label: 'Spotify playlist',
    });
    // Without a name, the playlist is called what it is.
    expect(second.playlist).toMatchObject({
      title: 'YouTube Music track',
      service: 'youtubeMusic',
      appUri: null,
    });
    expect(listPlaylists(context).map((playlist) => playlist.id)).toEqual([
      second.playlist.id,
      first.playlist.id,
    ]);
  });

  it('keeps the same address once, and takes a new name for it', () => {
    const { context } = createTestDatabase();
    const first = savePlaylist(context, { address: `spotify:album:${SPOTIFY}`, title: 'Bach' });
    const again = savePlaylist(context, { address: `https://open.spotify.com/album/${SPOTIFY}` });
    const renamed = savePlaylist(context, {
      address: `https://open.spotify.com/intl-pt/album/${SPOTIFY}`,
      title: 'Goldberg',
    });
    if (!first.ok || !again.ok || !renamed.ok) throw new Error('not saved');
    expect(again.playlist).toEqual(first.playlist);
    expect(renamed.playlist).toMatchObject({ id: first.playlist.id, title: 'Goldberg' });
    expect(listPlaylists(context)).toHaveLength(1);
  });

  it('says why an address is not saved', () => {
    const { context } = createTestDatabase();
    const refused = savePlaylist(context, { address: 'https://example.org/playlist/1' });
    expect(refused).toEqual({
      ok: false,
      message: expect.stringMatching(/YouTube Music/) as string,
    });
    expect(savePlaylist(context, { address: `https://youtu.be/${'a'.repeat(600)}` }).ok).toBe(
      false,
    );
    expect(listPlaylists(context)).toEqual([]);
  });

  it('stops at the limit', () => {
    const { context } = createTestDatabase();
    for (let index = 0; index < MAX_SAVED_PLAYLISTS; index += 1) {
      const id = `video${String(index).padStart(6, '0')}`;
      expect(savePlaylist(context, { address: `https://youtu.be/${id}` }).ok).toBe(true);
    }
    const over = savePlaylist(context, { address: 'https://youtu.be/jfKfPfyJRdk' });
    expect(over).toEqual({ ok: false, message: expect.stringMatching(/100/) as string });
  });

  it('removes a playlist once', () => {
    const { context } = createTestDatabase();
    const saved = savePlaylist(context, { address: 'https://youtu.be/jfKfPfyJRdk' });
    if (!saved.ok) throw new Error('not saved');
    expect(getPlaylist(context, saved.playlist.id)?.title).toBe('YouTube Music track');
    expect(removePlaylist(context, saved.playlist.id)).toBe(true);
    expect(removePlaylist(context, saved.playlist.id)).toBe(false);
    expect(getPlaylist(context, saved.playlist.id)).toBeNull();
    expect(listPlaylists(context)).toEqual([]);
  });

  it('names an untitled playlist in the language of the interface', () => {
    const { context } = createTestDatabase();
    setLocale('pt-BR');
    try {
      const saved = savePlaylist(context, { address: `spotify:album:${SPOTIFY}` });
      expect(saved.ok && saved.playlist.title).toBe('Álbum do Spotify');
    } finally {
      setLocale('en');
    }
  });
});
