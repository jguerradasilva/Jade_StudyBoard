// The page the phone's player shows (ADR 030), written by the app: one video or audio element,
// or the frame of a YouTube video. Kept apart from the component so it can be tested without a
// phone. Nothing of the user goes into a page but the address they stored on the card.
import { MEDIA_PLAYER_REFERRER, type MediaPlayerView, type MediaType } from '@jade/core';
import { COLORS } from '@jade/core/design';

export interface PlayerPage {
  html: string;
  /** Where the page says it comes from: the media directory, or the app's name for the web. */
  baseUrl: string;
  /** Only the YouTube player needs scripts; a media element has its controls without them. */
  scripts: boolean;
  /** Only a file of the app is read from the phone. */
  localFiles: boolean;
  type: MediaType;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? character);
}

function page(type: MediaType, body: string): string {
  const background = type === 'video' ? COLORS.text : COLORS.surface;
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>html,body{margin:0;height:100%;overflow:hidden;background:${background}}`,
    'video,audio,iframe{display:block;width:100%;height:100%;border:0}</style>',
    `</head><body>${body}</body></html>`,
  ].join('');
}

function element(type: MediaType, source: string): string {
  return `<${type} controls playsinline preload="metadata" src="${escapeHtml(source)}"></${type}>`;
}

const WEB_BASE = `${MEDIA_PLAYER_REFERRER}/`;

/**
 * The page for one media item. `folderUri` is the address of the media directory, with its
 * closing slash; a file is named relative to it.
 */
export function playerPageOf(view: MediaPlayerView, folderUri: string): PlayerPage {
  if (view.kind === 'file') {
    return {
      html: page(view.type, element(view.type, view.fileName)),
      baseUrl: folderUri,
      scripts: false,
      localFiles: true,
      type: view.type,
    };
  }
  if (view.kind === 'remote') {
    return {
      html: page(view.type, element(view.type, view.url)),
      baseUrl: WEB_BASE,
      scripts: false,
      localFiles: false,
      type: view.type,
    };
  }
  // The frame is on another site than the page, so the player gets no cookie of the phone's
  // browser views (third-party cookies are off in the player), and the page's address is the
  // `Referer` that player asks of apps.
  const frame = [
    `<iframe src="${escapeHtml(view.embedUrl)}"`,
    ' allow="autoplay; encrypted-media; fullscreen; picture-in-picture"',
    ' referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>',
  ].join('');
  return {
    html: page('video', frame),
    baseUrl: WEB_BASE,
    scripts: true,
    localFiles: false,
    type: 'video',
  };
}

/**
 * Whether the player may load an address. The page itself never goes anywhere else: a tap on a
 * link inside the YouTube player is refused, and "Open in another app" is the way out. Frames
 * load over HTTPS only.
 */
export function allowsPlayerLoad(
  player: PlayerPage,
  request: { url: string; isTopFrame?: boolean },
): boolean {
  if (request.isTopFrame ?? true) {
    return request.url === player.baseUrl || request.url === 'about:blank';
  }
  return player.scripts && request.url.startsWith('https://');
}

/** The site of a link, for the line under its kind: "youtube.com". */
export function hostOf(url: string): string {
  const match = /^https:\/\/([^/?#]+)/.exec(url);
  return (match?.[1] ?? url).replace(/^www\./, '');
}
