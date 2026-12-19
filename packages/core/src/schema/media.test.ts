import { describe, expect, it } from 'vitest';

import { makeMediaBytes } from '../testing/fixtures';
import {
  cardMediaSchema,
  hasMedia,
  linkPlayerOf,
  MEDIA_FORMATS,
  mediaFileName,
  mediaFilesOf,
  mediaFormatOfName,
  mediaLinkSchema,
  mediaSchema,
  mediaTypeOf,
  noMedia,
  parseMediaFileName,
  sniffMediaFormats,
  type MediaFile,
} from './media';

const SHA = 'ab'.repeat(32);
const file: MediaFile = { kind: 'file', format: 'mp3', sha256: SHA, bytes: 1200, name: 'verb.mp3' };

describe('linkPlayerOf', () => {
  it('reads a YouTube video in its usual forms, and plays it without cookies', () => {
    const embed = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1';
    for (const address of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/watch?v=dQw4w9WgXcQ&list=PL123',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/live/dQw4w9WgXcQ',
    ]) {
      expect(linkPlayerOf(address), address).toEqual({
        player: 'youtube',
        videoId: 'dQw4w9WgXcQ',
        embedUrl: embed,
      });
    }
  });

  it('keeps the moment a YouTube address starts at', () => {
    const startOf = (address: string) => {
      const player = linkPlayerOf(address);
      return player?.player === 'youtube'
        ? new URL(player.embedUrl).searchParams.get('start')
        : undefined;
    };
    expect(startOf('https://youtu.be/dQw4w9WgXcQ?t=90')).toBe('90');
    expect(startOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s')).toBe('90');
    expect(startOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s')).toBe('3723');
    expect(startOf('https://www.youtube.com/embed/dQw4w9WgXcQ?start=45')).toBe('45');
    expect(startOf('https://youtu.be/dQw4w9WgXcQ?t=soon')).toBeNull();
    expect(startOf('https://youtu.be/dQw4w9WgXcQ?t=0')).toBeNull();
  });

  it('reads an address of a media file by its extension', () => {
    expect(linkPlayerOf('https://cdn.example/clips/intro.MP4?token=1')).toEqual({
      player: 'file',
      type: 'video',
      url: 'https://cdn.example/clips/intro.MP4?token=1',
    });
    expect(linkPlayerOf('https://cdn.example/a.mp3')).toMatchObject({ type: 'audio' });
    expect(linkPlayerOf('https://cdn.example/a.webm')).toMatchObject({ type: 'video' });
  });

  it('refuses anything else', () => {
    for (const address of [
      '',
      'not an address',
      'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'http://cdn.example/a.mp3',
      'https://user:secret@cdn.example/a.mp3',
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
      'https://www.youtube.com/channel/UC123',
      'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
      'https://example.com/page.html',
      'https://example.com/video',
      'file:///C:/clips/a.mp4',
      'javascript:alert(1)//.mp4',
    ]) {
      expect(linkPlayerOf(address), address).toBeNull();
    }
  });
});

describe('media of a card', () => {
  it('accepts a file, a link, or nothing on each side', () => {
    const link = { kind: 'link', url: 'https://youtu.be/dQw4w9WgXcQ' };
    expect(cardMediaSchema.parse({ question: file, explanation: link })).toEqual({
      question: file,
      explanation: link,
    });
    expect(cardMediaSchema.parse(noMedia())).toEqual({ question: null, explanation: null });
  });

  it('refuses a link the app cannot play, with a sentence that says what it takes', () => {
    const result = mediaLinkSchema.safeParse({ kind: 'link', url: 'https://example.com/page' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/YouTube address/);
  });

  it('refuses a file that is too large, has no size, or a name that is not a hash', () => {
    expect(mediaSchema.safeParse({ ...file, bytes: 50 * 1024 * 1024 + 1 }).success).toBe(false);
    expect(mediaSchema.safeParse({ ...file, bytes: 0 }).success).toBe(false);
    expect(mediaSchema.safeParse({ ...file, sha256: '../../etc/passwd' }).success).toBe(false);
    expect(mediaSchema.safeParse({ ...file, sha256: SHA.toUpperCase() }).success).toBe(false);
    expect(mediaSchema.safeParse({ ...file, format: 'exe' }).success).toBe(false);
    expect(mediaSchema.safeParse({ kind: 'image', url: 'https://example.com/a.png' }).success).toBe(
      false,
    );
  });

  it('tells which cards have media and which files they name', () => {
    const link = { kind: 'link' as const, url: 'https://youtu.be/dQw4w9WgXcQ' };
    expect(hasMedia(undefined)).toBe(false);
    expect(hasMedia(noMedia())).toBe(false);
    expect(hasMedia({ question: null, explanation: link })).toBe(true);
    expect(mediaFilesOf({ question: file, explanation: link })).toEqual([file]);
    expect(mediaFilesOf(undefined)).toEqual([]);
  });
});

describe('media file names', () => {
  it('names a file by its hash and format, and reads the name back', () => {
    expect(mediaFileName(file)).toBe(`${SHA}.mp3`);
    expect(parseMediaFileName(`${SHA}.mp3`)).toEqual({ sha256: SHA, format: 'mp3' });
    for (const name of [`${SHA}.exe`, SHA, `../${SHA}.mp3`, `${SHA}.mp3.part`, 'verb.mp3']) {
      expect(parseMediaFileName(name), name).toBeNull();
    }
  });

  it('reads the format a name ends in', () => {
    expect(mediaFormatOfName('Lesson 4.MP4')).toBe('mp4');
    expect(mediaFormatOfName('a.tar.ogg')).toBe('ogg');
    expect(mediaFormatOfName('a.mov')).toBeNull();
    expect(mediaFormatOfName('mp3')).toBeNull();
    expect(mediaTypeOf('webm')).toBe('video');
    expect(mediaTypeOf('m4a')).toBe('audio');
  });
});

describe('sniffMediaFormats', () => {
  it('tells every accepted format by its first bytes', () => {
    for (const format of MEDIA_FORMATS) {
      expect(sniffMediaFormats(makeMediaBytes(format)), format).toContain(format);
    }
    // An MPEG audio frame without an ID3 tag.
    expect(sniffMediaFormats(new Uint8Array([0xff, 0xfb, 0x90, 0x00]))).toEqual(['mp3']);
  });

  it('knows nothing of other files, whatever their name', () => {
    const text = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    expect(sniffMediaFormats(text)).toEqual([]);
    expect(sniffMediaFormats(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toEqual([]);
    expect(sniffMediaFormats(new Uint8Array(0))).toEqual([]);
  });
});
