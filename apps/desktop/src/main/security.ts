// The security rules of the app window that can be stated without Electron, so they are tested
// as plain functions. src/main/index.ts applies them.
import { extname, isAbsolute, relative, resolve } from 'node:path';

import { MEDIA_PATH } from '../shared/media';

/** The renderer is served from this scheme instead of `file:`, so it cannot read other files. */
export const APP_SCHEME = 'jade';
export const APP_HOST = 'app';
export const APP_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;

/**
 * Sent with every file of the renderer. Scripts and styles only from the app itself, no inline
 * script, no network at all: every request for data goes through the IPC contract.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  // The video and audio of the cards (ADR 030), served by the app itself at /media/.
  "media-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/**
 * True for a page of the app itself. `devServerUrl` is the Vite server of `pnpm dev`; it is never
 * set in a packaged app.
 */
export function isAppUrl(url: string, devServerUrl?: string): boolean {
  const parsed = parse(url);
  if (!parsed) return false;
  if (parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST) return true;
  const dev = devServerUrl ? parse(devServerUrl) : null;
  return dev !== null && parsed.protocol === dev.protocol && parsed.host === dev.host;
}

/**
 * True for a request the app window may make: its own files, and in development the Vite server
 * with its WebSocket. Everything else is cancelled before it leaves the machine.
 */
export function isAllowedWindowRequest(url: string, devServerUrl?: string): boolean {
  const parsed = parse(url);
  if (!parsed) return false;
  if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return true;
  if (parsed.protocol === 'devtools:') return true;
  if (isAppUrl(url, devServerUrl)) return true;
  const dev = devServerUrl ? parse(devServerUrl) : null;
  return (
    dev !== null &&
    (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') &&
    parsed.host === dev.host
  );
}

/**
 * The file of the built renderer that a URL path asks for, or null when the path leaves the
 * renderer directory.
 */
export function resolveRendererFile(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`);
  const inside = relative(root, file);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) return null;
  return file;
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function contentTypeOf(file: string): string {
  return CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/** The name of the media file a URL path asks for, or null when the path is not under /media/. */
export function mediaNameOf(pathname: string): string | null {
  if (!pathname.startsWith(MEDIA_PATH)) return null;
  const name = pathname.slice(MEDIA_PATH.length);
  // What the name must look like is the store's business; here only that it is one segment.
  return /^[A-Za-z0-9.]{1,100}$/.test(name) ? name : null;
}

export type ByteRange = { start: number; end: number } | 'unsatisfiable' | null;

/**
 * The part of a file a `Range` header asks for: one range, in bytes, as a player sends it when
 * the user seeks. Null for no header or one this server does not read (the whole file is sent).
 */
export function parseByteRange(header: string | null, size: number): ByteRange {
  if (header === null) return null;
  const match = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header.trim());
  if (!match) return null;
  const [first, last] = [match[1] ?? '', match[2] ?? ''];
  if (first === '' && last === '') return null;
  if (first === '') {
    // The last N bytes.
    const length = Number(last);
    if (length === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(first);
  if (start >= size) return 'unsatisfiable';
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1);
  return end < start ? 'unsatisfiable' : { start, end };
}
