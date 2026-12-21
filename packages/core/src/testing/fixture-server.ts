// Serves the capture fixtures for the browser tests. Two servers on different hosts (127.0.0.1
// and localhost), so the embedded frame is cross-origin and cross-site, as on course platforms.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../capture/fixtures');

/** A PNG of one colour, built by hand so that no binary file is committed. */
export function makePng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x += 1) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body) >>> 0, 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

const IMAGES: Record<string, [number, number]> = {
  '/wide.png': [1200, 300],
  '/private.png': [300, 120],
  '/lazy.png': [300, 120],
  '/pixel.png': [1, 1],
  '/lazy-real.png': [320, 128],
  '/hidden-figure.png': [200, 80],
};

/** The pages of the fixture course, by name: nothing else of the folder is served. */
const COURSE_PAGE = /^\/course\/(index|lesson-[123]|video|quiz-1|knowledge-check)\.html$/;

export interface FixtureServers {
  lessonUrl: string;
  hostileUrl: string;
  /** The page of a small course: lessons, a video page and two pages of questions (ADR 034). */
  courseUrl: string;
  frameUrl: string;
  /** Paths requested from the page server, in order. */
  requests: string[];
  /** Paths the page server drops the connection on, as a site that is down does. */
  failing: Set<string>;
  close(): void;
}

export async function startFixtureServers(): Promise<FixtureServers> {
  const html = (response: http.ServerResponse, body: string) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(body);
  };
  const read = (name: string) => readFileSync(path.join(fixtures, name), 'utf8');

  const frameServer = http.createServer((request, response) => {
    if (request.url === '/frame.html') html(response, read('frame.html'));
    else response.writeHead(404).end();
  });
  const framePort = await listen(frameServer);
  const frameUrl = `http://localhost:${String(framePort)}/frame.html`;

  const requests: string[] = [];
  const failing = new Set<string>();
  const pageServer = http.createServer((request, response) => {
    const route = (request.url ?? '/').split('?')[0] ?? '/';
    requests.push(route);
    if (failing.has(route)) {
      request.socket.destroy();
      return;
    }
    const image = IMAGES[route];
    if (route === '/lesson.html') {
      html(response, read('lesson.html').replace('__FRAME_URL__', frameUrl));
    } else if (route === '/hostile.html') {
      html(response, read('hostile.html'));
    } else if (route === '/course/locked.html') {
      // A lesson the course does not show without a sign-in on another site (ADR 034).
      response.writeHead(302, { location: frameUrl }).end();
    } else if (COURSE_PAGE.test(route)) {
      html(response, read(route.slice(1)));
    } else if (image) {
      response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      response.end(makePng(image[0], image[1], [15, 118, 110]));
    } else {
      response.writeHead(404).end();
    }
  });
  const pagePort = await listen(pageServer);
  const base = `http://127.0.0.1:${String(pagePort)}`;
  return {
    lessonUrl: `${base}/lesson.html`,
    hostileUrl: `${base}/hostile.html`,
    courseUrl: `${base}/course/index.html`,
    frameUrl,
    requests,
    failing,
    close: () => {
      pageServer.close();
      frameServer.close();
    },
  };
}
