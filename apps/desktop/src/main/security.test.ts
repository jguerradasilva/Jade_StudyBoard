import { join, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  APP_URL,
  CONTENT_SECURITY_POLICY,
  contentTypeOf,
  isAllowedWindowRequest,
  isAppUrl,
  mediaNameOf,
  parseByteRange,
  resolveRendererFile,
} from './security';
import { mediaUrlOf } from '../shared/media';

const DEV = 'http://localhost:5173';

describe('isAppUrl', () => {
  it('accepts the pages of the app and nothing else', () => {
    expect(isAppUrl(APP_URL)).toBe(true);
    expect(isAppUrl('jade://app/assets/index.js')).toBe(true);
    expect(isAppUrl('jade://other/index.html')).toBe(false);
    expect(isAppUrl('https://app/index.html')).toBe(false);
    expect(isAppUrl('https://example.com/')).toBe(false);
    expect(isAppUrl('file:///etc/passwd')).toBe(false);
    expect(isAppUrl('javascript:alert(1)')).toBe(false);
    expect(isAppUrl('not a url')).toBe(false);
  });

  it('accepts the development server only when one is given', () => {
    expect(isAppUrl(`${DEV}/index.html`)).toBe(false);
    expect(isAppUrl(`${DEV}/index.html`, DEV)).toBe(true);
    expect(isAppUrl('http://localhost:9999/', DEV)).toBe(false);
    expect(isAppUrl('https://localhost:5173/', DEV)).toBe(false);
    expect(isAppUrl('http://localhost.example.com:5173/', DEV)).toBe(false);
  });
});

describe('isAllowedWindowRequest', () => {
  it('lets the window load its own files and blocks the network', () => {
    expect(isAllowedWindowRequest('jade://app/assets/index.css')).toBe(true);
    expect(isAllowedWindowRequest('data:image/png;base64,AAAA')).toBe(true);
    expect(isAllowedWindowRequest('https://example.com/pixel.gif')).toBe(false);
    expect(isAllowedWindowRequest('http://localhost:5173/')).toBe(false);
    expect(isAllowedWindowRequest('ws://localhost:5173/')).toBe(false);
    expect(isAllowedWindowRequest('file:///etc/passwd')).toBe(false);
  });

  it('adds the development server and its socket in development', () => {
    expect(isAllowedWindowRequest('http://localhost:5173/src/main.tsx', DEV)).toBe(true);
    expect(isAllowedWindowRequest('ws://localhost:5173/', DEV)).toBe(true);
    expect(isAllowedWindowRequest('ws://example.com/', DEV)).toBe(false);
    expect(isAllowedWindowRequest('https://example.com/', DEV)).toBe(false);
  });
});

describe('resolveRendererFile', () => {
  const root = join(sep, 'opt', 'app', 'out', 'renderer');

  it('maps a path of the app to a file of the renderer', () => {
    expect(resolveRendererFile(root, '/')).toBe(join(root, 'index.html'));
    expect(resolveRendererFile(root, '/index.html')).toBe(join(root, 'index.html'));
    expect(resolveRendererFile(root, '/assets/index-1a2b.js')).toBe(
      join(root, 'assets', 'index-1a2b.js'),
    );
    expect(resolveRendererFile(root, '/assets/my%20file.png')).toBe(
      join(root, 'assets', 'my file.png'),
    );
  });

  it('refuses every path that leaves the renderer directory', () => {
    for (const path of [
      '/../main/index.js',
      '/assets/../../main/index.js',
      '/..%2F..%2Fpackage.json',
      '/%2e%2e/%2e%2e/etc/passwd',
      '//etc/passwd/../../../../etc/passwd',
      '/assets/%00.js',
      '/%E0%A4%A',
      '/.',
    ]) {
      expect(resolveRendererFile(root, path), path).toBeNull();
    }
  });
});

describe('content security policy', () => {
  it('allows no inline or evaluated script and no network', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe');
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*/);
  });
});

describe('contentTypeOf', () => {
  it('knows the files of the renderer', () => {
    expect(contentTypeOf('/x/index.html')).toBe('text/html; charset=utf-8');
    expect(contentTypeOf('/x/assets/a.JS')).toBe('text/javascript; charset=utf-8');
    expect(contentTypeOf('/x/assets/a.css')).toBe('text/css; charset=utf-8');
    expect(contentTypeOf('/x/assets/a.bin')).toBe('application/octet-stream');
  });
});

describe('media of the cards', () => {
  const name = `${'ab'.repeat(32)}.mp4`;

  it('is allowed by the policy from the app itself only', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("media-src 'self'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/media-src[^;]*https?:/);
    expect(isAllowedWindowRequest(mediaUrlOf(name))).toBe(true);
    expect(isAppUrl(mediaUrlOf(name))).toBe(true);
    expect(mediaNameOf(new URL(mediaUrlOf(name)).pathname)).toBe(name);
  });

  it('reads the name of a media file from a path, one segment and no more', () => {
    expect(mediaNameOf(`/media/${name}`)).toBe(name);
    expect(mediaNameOf('/index.html')).toBeNull();
    expect(mediaNameOf('/media/')).toBeNull();
    expect(mediaNameOf('/media/../jade.db')).toBeNull();
    expect(mediaNameOf(`/media/sub/${name}`)).toBeNull();
    expect(mediaNameOf('/media/%2e%2e%2fjade.db')).toBeNull();
    expect(mediaNameOf(`/media/${name}\0.html`)).toBeNull();
  });

  it('reads the range a player asks for', () => {
    expect(parseByteRange(null, 1000)).toBeNull();
    expect(parseByteRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange('bytes=200-299', 1000)).toEqual({ start: 200, end: 299 });
    expect(parseByteRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange('bytes=1000-', 1000)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=300-200', 1000)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=-0', 1000)).toBe('unsatisfiable');
    // Several ranges, other units and nonsense: the whole file is sent.
    expect(parseByteRange('bytes=0-10,20-30', 1000)).toBeNull();
    expect(parseByteRange('items=0-10', 1000)).toBeNull();
    expect(parseByteRange('bytes=-', 1000)).toBeNull();
    expect(parseByteRange('bytes=a-b', 1000)).toBeNull();
  });
});
