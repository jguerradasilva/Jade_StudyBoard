import { join, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  APP_URL,
  CONTENT_SECURITY_POLICY,
  contentTypeOf,
  isAllowedWindowRequest,
  isAppUrl,
  resolveRendererFile,
} from './security';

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
