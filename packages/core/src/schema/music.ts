// Study music (ADR 031): the addresses of YouTube Music and Spotify the app keeps as saved
// playlists. Only these two services, only HTTPS, and only the forms read here: what is stored
// is built again from the ids found in the address, never the text the user pasted.

export const MUSIC_SERVICES = ['youtubeMusic', 'spotify'] as const;
export type MusicService = (typeof MUSIC_SERVICES)[number];

export const MUSIC_KINDS = [
  'playlist',
  'album',
  'track',
  'artist',
  'podcast',
  'episode',
  'page',
] as const;
export type MusicKind = (typeof MUSIC_KINDS)[number];

export interface MusicLink {
  service: MusicService;
  kind: MusicKind;
  /** The address as the app stores and opens it. */
  url: string;
}

/** Where YouTube Music starts, for a player with nothing chosen yet. */
export const YOUTUBE_MUSIC_HOME = 'https://music.youtube.com/';

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const YOUTUBE_HOSTS = new Set([
  'music.youtube.com',
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
]);

const SPOTIFY_KINDS: Record<string, MusicKind> = {
  playlist: 'playlist',
  album: 'album',
  track: 'track',
  artist: 'artist',
  show: 'podcast',
  episode: 'episode',
};
/** How Spotify names each kind in an address. */
const SPOTIFY_PATHS: Partial<Record<MusicKind, string>> = {
  playlist: 'playlist',
  album: 'album',
  track: 'track',
  artist: 'artist',
  podcast: 'show',
  episode: 'episode',
};

const validId = (id: string | null | undefined): id is string =>
  typeof id === 'string' && YOUTUBE_ID.test(id);

function youtubeMusicLink(url: URL): MusicLink | null {
  const link = (kind: MusicKind, path: string): MusicLink => ({
    service: 'youtubeMusic',
    kind,
    url: `https://music.youtube.com/${path}`,
  });
  if (url.hostname === 'youtu.be') {
    const video = url.pathname.slice(1);
    return validId(video) ? link('track', `watch?v=${video}`) : null;
  }
  if (!YOUTUBE_HOSTS.has(url.hostname)) return null;
  const list = url.searchParams.get('list');
  const video = url.searchParams.get('v');
  if (url.pathname === '/playlist') {
    return validId(list) ? link('playlist', `playlist?list=${list}`) : null;
  }
  if (url.pathname === '/watch') {
    if (!validId(video)) return null;
    // A video opened inside a playlist keeps the playlist: that is what plays on.
    return validId(list)
      ? link('playlist', `watch?v=${video}&list=${list}`)
      : link('track', `watch?v=${video}`);
  }
  // Albums, artists and the user's own library pages, on YouTube Music only.
  const page = /^\/(browse|channel)\/([^/]+)\/?$/.exec(url.pathname);
  const id = page?.[2];
  if (url.hostname === 'music.youtube.com' && page && validId(id)) {
    return page[1] === 'channel' ? link('artist', `channel/${id}`) : link('page', `browse/${id}`);
  }
  return null;
}

function spotifyLink(kindInAddress: string | undefined, id: string | undefined): MusicLink | null {
  const kind = kindInAddress === undefined ? undefined : SPOTIFY_KINDS[kindInAddress];
  if (kind === undefined || id === undefined || !SPOTIFY_ID.test(id)) return null;
  return {
    service: 'spotify',
    kind,
    url: `https://open.spotify.com/${kindInAddress ?? ''}/${id}`,
  };
}

/**
 * Reads an address of YouTube Music (or of a YouTube video or playlist, which YouTube Music
 * plays) or of Spotify, as copied from the site or from the app's "share" menu. Null for
 * anything else.
 */
export function musicLinkOf(address: string): MusicLink | null {
  const text = address.trim();
  // What the Spotify app copies as a "Spotify URI".
  const uri = /^spotify:([a-z]+):([A-Za-z0-9]+)$/.exec(text);
  if (uri) return spotifyLink(uri[1], uri[2]);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;
  if (url.hostname === 'open.spotify.com') {
    // The site puts the language first for some countries: /intl-pt/playlist/….
    const parts = url.pathname.split('/').filter((part) => part !== '');
    if (/^intl-[a-z]{2,5}$/i.test(parts[0] ?? '')) parts.shift();
    return parts.length === 2 ? spotifyLink(parts[0], parts[1]) : null;
  }
  return youtubeMusicLink(url);
}

/**
 * The address that opens a Spotify link in the Spotify app directly, where one is installed:
 * `spotify:playlist:…`. Null for a link of another service.
 */
export function spotifyAppUri(link: MusicLink): string | null {
  if (link.service !== 'spotify') return null;
  const path = SPOTIFY_PATHS[link.kind];
  const id = link.url.split('/').pop();
  return path === undefined || id === undefined ? null : `spotify:${path}:${id}`;
}
