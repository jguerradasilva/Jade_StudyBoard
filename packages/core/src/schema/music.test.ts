import { describe, expect, it } from 'vitest';

import { musicLinkOf, spotifyAppUri } from './music';

const LIST = 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG';
const SPOTIFY = '37i9dQZF1DX8Uebhn9wzrS';

describe('musicLinkOf', () => {
  it('reads the addresses of YouTube Music', () => {
    expect(musicLinkOf(`https://music.youtube.com/playlist?list=${LIST}&si=abc`)).toEqual({
      service: 'youtubeMusic',
      kind: 'playlist',
      url: `https://music.youtube.com/playlist?list=${LIST}`,
    });
    expect(musicLinkOf(`https://music.youtube.com/watch?v=jfKfPfyJRdk&list=${LIST}`)?.url).toBe(
      `https://music.youtube.com/watch?v=jfKfPfyJRdk&list=${LIST}`,
    );
    expect(musicLinkOf('https://music.youtube.com/browse/MPREb_abcdefghijk')).toMatchObject({
      kind: 'page',
      url: 'https://music.youtube.com/browse/MPREb_abcdefghijk',
    });
    expect(musicLinkOf('https://music.youtube.com/channel/UCabcdefghijklmnopqrstuv')?.kind).toBe(
      'artist',
    );
  });

  it('turns a YouTube video or playlist into the address YouTube Music plays', () => {
    expect(musicLinkOf('https://www.youtube.com/watch?v=jfKfPfyJRdk&t=30s')).toEqual({
      service: 'youtubeMusic',
      kind: 'track',
      url: 'https://music.youtube.com/watch?v=jfKfPfyJRdk',
    });
    expect(musicLinkOf('https://youtu.be/jfKfPfyJRdk?si=x')?.url).toBe(
      'https://music.youtube.com/watch?v=jfKfPfyJRdk',
    );
    expect(musicLinkOf(`https://youtube.com/playlist?list=${LIST}`)?.kind).toBe('playlist');
  });

  it('reads the addresses and the URIs of Spotify', () => {
    expect(musicLinkOf(`https://open.spotify.com/playlist/${SPOTIFY}?si=123`)).toEqual({
      service: 'spotify',
      kind: 'playlist',
      url: `https://open.spotify.com/playlist/${SPOTIFY}`,
    });
    expect(musicLinkOf(`https://open.spotify.com/intl-pt/album/${SPOTIFY}`)?.url).toBe(
      `https://open.spotify.com/album/${SPOTIFY}`,
    );
    expect(musicLinkOf(`spotify:show:${SPOTIFY}`)).toEqual({
      service: 'spotify',
      kind: 'podcast',
      url: `https://open.spotify.com/show/${SPOTIFY}`,
    });
  });

  it('refuses everything else', () => {
    for (const address of [
      '',
      'lofi beats',
      `http://open.spotify.com/playlist/${SPOTIFY}`,
      `https://open.spotify.com.example.org/playlist/${SPOTIFY}`,
      'https://open.spotify.com/playlist/short',
      `https://open.spotify.com/user/someone/playlist/${SPOTIFY}`,
      `https://user:pass@open.spotify.com/playlist/${SPOTIFY}`,
      'https://music.youtube.com/',
      'https://music.youtube.com/playlist?list=a b',
      'https://www.youtube.com/browse/MPREb_abcdefghijk',
      'https://example.org/watch?v=jfKfPfyJRdk',
      `spotify:user:${SPOTIFY}`,
      'javascript:alert(1)',
    ]) {
      expect(musicLinkOf(address), address).toBeNull();
    }
  });

  it('stores an address it reads back as the same', () => {
    for (const address of [
      `https://music.youtube.com/watch?v=jfKfPfyJRdk&list=${LIST}`,
      'https://youtu.be/jfKfPfyJRdk',
      `spotify:episode:${SPOTIFY}`,
    ]) {
      const link = musicLinkOf(address);
      if (!link) throw new Error(`not read: ${address}`);
      expect(musicLinkOf(link.url)).toEqual(link);
    }
  });
});

describe('spotifyAppUri', () => {
  it('names a Spotify link for the Spotify app, and nothing else', () => {
    const show = musicLinkOf(`https://open.spotify.com/show/${SPOTIFY}`);
    const video = musicLinkOf('https://youtu.be/jfKfPfyJRdk');
    if (!show || !video) throw new Error('not read');
    expect(spotifyAppUri(show)).toBe(`spotify:show:${SPOTIFY}`);
    expect(spotifyAppUri(video)).toBeNull();
  });
});
