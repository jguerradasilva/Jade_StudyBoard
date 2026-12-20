import { mediaPlayerOf, MEDIA_PLAYER_REFERRER, type Media } from '@jade/core';
import { describe, expect, it } from 'vitest';

import { allowsPlayerLoad, hostOf, playerPageOf } from './player-page';

const FOLDER = 'file:///data/user/0/app/files/media/';
const SHA = 'ab'.repeat(32);

const file: Media = { kind: 'file', format: 'mp4', sha256: SHA, bytes: 2048, name: 'clip.mp4' };
const audio: Media = { kind: 'file', format: 'mp3', sha256: SHA, bytes: 2048, name: 'word.mp3' };
const youtube: Media = { kind: 'link', url: 'https://youtu.be/dQw4w9WgXcQ?t=30' };
const remote: Media = { kind: 'link', url: 'https://example.org/a/b.mp3?x=1&y="2"' };

describe('playerPageOf', () => {
  it('plays a file of the app from the media directory, without scripts', () => {
    const page = playerPageOf(mediaPlayerOf(file), FOLDER);
    expect(page).toMatchObject({ baseUrl: FOLDER, scripts: false, localFiles: true });
    expect(page.type).toBe('video');
    expect(page.html).toContain(`<video controls playsinline preload="metadata" src="${SHA}.mp4">`);
    expect(playerPageOf(mediaPlayerOf(audio), FOLDER).html).toContain(`<audio controls`);
  });

  it('plays a file on the web without scripts and without the files of the phone', () => {
    const page = playerPageOf(mediaPlayerOf(remote), FOLDER);
    expect(page).toMatchObject({ scripts: false, localFiles: false, type: 'audio' });
    expect(page.baseUrl).toBe(`${MEDIA_PLAYER_REFERRER}/`);
    // The address is the user's text: it goes into the page as text, never as markup.
    expect(page.html).toContain('src="https://example.org/a/b.mp3?x=1&amp;y=%222%22"');
    expect(page.html).not.toContain('"2"');
  });

  it('frames the YouTube player on its domain without cookies', () => {
    const page = playerPageOf(mediaPlayerOf(youtube), FOLDER);
    expect(page).toMatchObject({ scripts: true, localFiles: false, type: 'video' });
    expect(page.html).toContain('<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?');
    expect(page.html).toContain('start=30');
  });
});

describe('allowsPlayerLoad', () => {
  it('keeps the page where it is and frames on HTTPS', () => {
    const tube = playerPageOf(mediaPlayerOf(youtube), FOLDER);
    expect(allowsPlayerLoad(tube, { url: tube.baseUrl })).toBe(true);
    expect(allowsPlayerLoad(tube, { url: 'https://www.youtube.com/watch?v=x' })).toBe(false);
    expect(
      allowsPlayerLoad(tube, { url: 'https://www.youtube-nocookie.com/x', isTopFrame: false }),
    ).toBe(true);
    expect(allowsPlayerLoad(tube, { url: 'http://example.org/', isTopFrame: false })).toBe(false);
    expect(allowsPlayerLoad(tube, { url: 'intent://x', isTopFrame: false })).toBe(false);

    const local = playerPageOf(mediaPlayerOf(file), FOLDER);
    expect(allowsPlayerLoad(local, { url: FOLDER })).toBe(true);
    expect(allowsPlayerLoad(local, { url: 'file:///data/user/0/app/databases/x' })).toBe(false);
    expect(allowsPlayerLoad(local, { url: 'https://example.org/', isTopFrame: false })).toBe(false);
  });
});

describe('hostOf', () => {
  it('names the site of a link', () => {
    expect(hostOf('https://www.youtube.com/watch?v=x')).toBe('youtube.com');
    expect(hostOf('https://media.example.org/a.mp3')).toBe('media.example.org');
  });
});
