import { describe, expect, it } from 'vitest';

import {
  clampBounds,
  decodeDataUrl,
  fitSize,
  readLimited,
  sliceTile,
  visiblePart,
} from './geometry';
import { isAllowedCaptureNavigation, isWebUrl, toWebUrl } from '@jade/core';

import { browserUserAgent, isGoogleSignIn, isSignInRefusal, signInUserAgent } from './web-url';

describe('isWebUrl', () => {
  it('accepts http and https and nothing else', () => {
    expect(isWebUrl('https://example.com/lesson')).toBe(true);
    expect(isWebUrl('http://127.0.0.1:8080/')).toBe(true);
    for (const url of [
      'file:///etc/passwd',
      'jade://app/index.html',
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'chrome://settings',
      'about:blank',
      'ftp://example.com/',
      'not a url',
      '',
    ]) {
      expect(isWebUrl(url), url).toBe(false);
    }
  });
});

describe('toWebUrl', () => {
  it('keeps a full web address and completes a bare one with https', () => {
    expect(toWebUrl('  https://example.com/lesson?page=2 ')).toBe(
      'https://example.com/lesson?page=2',
    );
    expect(toWebUrl('http://localhost:5173')).toBe('http://localhost:5173/');
    expect(toWebUrl('example.com')).toBe('https://example.com/');
    expect(toWebUrl('course.example.com/unit-1/lesson#top')).toBe(
      'https://course.example.com/unit-1/lesson#top',
    );
    expect(toWebUrl('localhost:3000/x')).toBe('https://localhost:3000/x');
  });

  it('refuses everything that is not a web address', () => {
    for (const input of [
      '',
      '   ',
      'prompt caching',
      'lesson',
      'file:///etc/passwd',
      'jade://app/index.html',
      'javascript:alert(1)',
      'javascript://example.com/%0Aalert(1)',
      'data:text/html,hi',
      'view-source:https://example.com',
      'example.com/a b',
    ]) {
      expect(toWebUrl(input), input).toBeNull();
    }
  });
});

describe('isAllowedCaptureNavigation', () => {
  it('lets the page itself go to the web only', () => {
    expect(isAllowedCaptureNavigation('https://example.com/next', true)).toBe(true);
    for (const url of [
      'jade://app/index.html',
      'file:///etc/passwd',
      'about:blank',
      'data:text/html,<p>hi</p>',
      'blob:https://example.com/1',
      'chrome://settings',
      'javascript:alert(1)',
    ]) {
      expect(isAllowedCaptureNavigation(url, true), url).toBe(false);
    }
  });

  it('lets a frame show content the page made itself, and never a file or a page of the app', () => {
    for (const url of [
      'https://player.example.com/embed',
      'about:blank',
      'about:srcdoc',
      'data:text/html,<p>hi</p>',
      'blob:https://example.com/1',
    ]) {
      expect(isAllowedCaptureNavigation(url, false), url).toBe(true);
    }
    for (const url of [
      'jade://app/index.html',
      'file:///etc/passwd',
      'chrome://settings',
      'blob:jade://app/1',
      'javascript:alert(1)',
    ]) {
      expect(isAllowedCaptureNavigation(url, false), url).toBe(false);
    }
  });
});

describe('browserUserAgent', () => {
  it('keeps the browser and drops the names of the app and of Electron', () => {
    expect(
      browserUserAgent(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) JadeFlashcards/0.1.0 Chrome/140.0.0.0 Electron/45.8.2 Safari/537.36',
      ),
    ).toBe(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    );
    expect(
      browserUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) @jade/desktop/0.0.0 Chrome/140.0.0.0 Electron/45.8.2 Safari/537.36',
      ),
    ).toBe(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    );
  });
});

describe('Google sign-in pages (ADR 032)', () => {
  it('knows the sign-in host over https and nothing else', () => {
    expect(isGoogleSignIn('https://accounts.google.com/v3/signin/identifier?x=1')).toBe(true);
    expect(isGoogleSignIn('https://accounts.google.com/o/oauth2/v2/auth?client_id=1')).toBe(true);
    for (const url of [
      'http://accounts.google.com/signin',
      'https://www.google.com/accounts',
      'https://gemini.google.com/app',
      'https://music.youtube.com/',
      'https://accounts.google.com.evil.example/signin',
      'https://evil.example/?next=https://accounts.google.com/',
      'https://accounts.google.com@evil.example/',
      'not a url',
      '',
    ]) {
      expect(isGoogleSignIn(url), url).toBe(false);
    }
  });

  it('knows the page of a refused sign-in', () => {
    expect(
      isSignInRefusal(
        'https://accounts.google.com/v3/signin/rejected?access_type=offline&app_domain=https%3A%2F%2Fclaude.ai',
      ),
    ).toBe(true);
    expect(isSignInRefusal('https://accounts.google.com/v3/signin/identifier')).toBe(false);
    expect(isSignInRefusal('https://example.com/v3/signin/rejected')).toBe(false);
  });

  it('names the browser without the Chrome token, and without the app and Electron', () => {
    const own =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) JadeStudyBoard/0.4.0 Chrome/140.0.0.0 Electron/45.8.2 Safari/537.36';
    const plain =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36';
    expect(signInUserAgent(own)).toBe(plain);
    expect(signInUserAgent(browserUserAgent(own))).toBe(plain);
    expect(signInUserAgent(plain)).toBe(plain);
  });
});

describe('fitSize', () => {
  it('leaves a small image alone and scales a large one to the long edge', () => {
    expect(fitSize({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
    expect(fitSize({ width: 3136, height: 1568 })).toEqual({ width: 1568, height: 784 });
    expect(fitSize({ width: 1000, height: 4000 })).toEqual({ width: 392, height: 1568 });
    expect(fitSize({ width: 100_000, height: 10 })).toEqual({ width: 1568, height: 1 });
  });
});

describe('sliceTile', () => {
  const page = { viewportHeight: 800, pageHeight: 2000 };

  it('takes whole viewports while the page can scroll that far', () => {
    expect(sliceTile({ ...page, wantedY: 0, scrollY: 0 })).toEqual({ skip: 0, rows: 800 });
    expect(sliceTile({ ...page, wantedY: 800, scrollY: 800 })).toEqual({ skip: 0, rows: 800 });
  });

  it('cuts the part of the last screenshot that the previous tile has already', () => {
    // The page ends at 2000, so the browser stops at 1200 when asked for 1600.
    expect(sliceTile({ ...page, wantedY: 1600, scrollY: 1200 })).toEqual({ skip: 400, rows: 400 });
  });

  it('covers a whole page with no gap and no overlap', () => {
    for (const pageHeight of [1, 799, 800, 801, 2000, 2399, 2400, 7777]) {
      let y = 0;
      let tiles = 0;
      while (y < pageHeight) {
        const scrollY = Math.min(y, Math.max(0, pageHeight - 800));
        const { skip, rows } = sliceTile({ wantedY: y, scrollY, viewportHeight: 800, pageHeight });
        expect(rows).toBeGreaterThan(0);
        // The rows kept from the screenshot are exactly the page rows from y on.
        expect(scrollY + skip).toBe(y);
        y += rows;
        tiles += 1;
      }
      expect(y).toBe(pageHeight);
      expect(tiles).toBe(Math.ceil(pageHeight / 800));
    }
  });

  it('says the page is covered when there is nothing left', () => {
    expect(sliceTile({ ...page, wantedY: 2000, scrollY: 1200 }).rows).toBeLessThanOrEqual(0);
  });
});

describe('decodeDataUrl', () => {
  it('reads base64 and percent-encoded data', () => {
    const png = decodeDataUrl('data:image/png;base64,iVBORw0KGgo=');
    expect(png?.mediaType).toBe('image/png');
    expect([...(png?.bytes ?? [])].slice(0, 4)).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const svg = decodeDataUrl('data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E');
    expect(svg?.mediaType).toBe('image/svg+xml');
    expect(Buffer.from(svg?.bytes ?? []).toString()).toBe('<svg></svg>');
  });

  it('gives null for what it cannot read', () => {
    expect(decodeDataUrl('https://example.com/a.png')).toBeNull();
    expect(decodeDataUrl('data:image/png')).toBeNull();
    expect(decodeDataUrl('data:text/plain,%E0%A4%A')).toBeNull();
  });
});

describe('clampBounds', () => {
  const window = { width: 1440, height: 900 };

  it('keeps bounds inside the window', () => {
    expect(clampBounds({ x: 224, y: 60, width: 860, height: 840 }, window)).toEqual({
      x: 224,
      y: 60,
      width: 860,
      height: 840,
    });
    expect(clampBounds({ x: 1000.4, y: 500.6, width: 900, height: 900 }, window)).toEqual({
      x: 1000,
      y: 501,
      width: 440,
      height: 399,
    });
    expect(clampBounds({ x: -50, y: -10, width: 100, height: 100 }, window)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it('gives null when nothing would be visible', () => {
    expect(clampBounds({ x: 2000, y: 0, width: 100, height: 100 }, window)).toBeNull();
    expect(clampBounds({ x: 0, y: 0, width: 0, height: 100 }, window)).toBeNull();
    expect(clampBounds({ x: 0, y: 0, width: 100, height: -5 }, window)).toBeNull();
  });
});

describe('visiblePart', () => {
  const viewport = { width: 900, height: 600 };

  it('keeps an element that is inside the viewport as it is', () => {
    expect(visiblePart({ x: 40, y: 50, width: 240, height: 120 }, viewport)).toEqual({
      x: 40,
      y: 50,
      width: 240,
      height: 120,
    });
  });

  it('drops the part above or left of the viewport instead of shifting the cut', () => {
    expect(visiblePart({ x: -100, y: -20, width: 240, height: 120 }, viewport)).toEqual({
      x: 0,
      y: 0,
      width: 140,
      height: 100,
    });
  });

  it('stops at the right and bottom edges', () => {
    expect(visiblePart({ x: 800, y: 550, width: 240, height: 120 }, viewport)).toEqual({
      x: 800,
      y: 550,
      width: 100,
      height: 50,
    });
  });

  it('is null when nothing of the element is in the viewport', () => {
    expect(visiblePart({ x: -300, y: 10, width: 240, height: 120 }, viewport)).toBeNull();
    expect(visiblePart({ x: 10, y: 700, width: 240, height: 120 }, viewport)).toBeNull();
  });
});

describe('readLimited', () => {
  function streamOf(chunks: number[], endless = false) {
    let reads = 0;
    let cancelled = false;
    const response = {
      body: {
        getReader: () => ({
          read: () => {
            const size = endless ? (chunks[0] ?? 1) : chunks[reads];
            reads += 1;
            return Promise.resolve(
              size === undefined
                ? { done: true }
                : { done: false, value: new Uint8Array(size).fill(reads) },
            );
          },
          cancel: () => {
            cancelled = true;
            return Promise.resolve();
          },
        }),
      },
    };
    return { response, reads: () => reads, cancelled: () => cancelled };
  }

  it('returns a body that fits whole', async () => {
    const stream = streamOf([3, 2]);
    const result = await readLimited(stream.response, 10);
    expect(result.complete).toBe(true);
    expect([...result.bytes]).toEqual([1, 1, 1, 2, 2]);
    expect(stream.cancelled()).toBe(false);
  });

  it('stops reading at the limit, even when the body never ends', async () => {
    const stream = streamOf([4], true);
    const result = await readLimited(stream.response, 10);
    expect(result.complete).toBe(false);
    expect(result.bytes).toHaveLength(10);
    expect(stream.reads()).toBe(3);
    expect(stream.cancelled()).toBe(true);
  });

  it('treats a body of exactly the limit as complete', async () => {
    const result = await readLimited(streamOf([5, 5]).response, 10);
    expect(result.complete).toBe(true);
    expect(result.bytes).toHaveLength(10);
  });

  it('reads a response without a body as empty', async () => {
    expect(await readLimited({ body: null }, 10)).toEqual({
      bytes: new Uint8Array(0),
      complete: true,
    });
  });
});
