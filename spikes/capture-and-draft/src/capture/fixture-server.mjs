// Local pages for the selftest. Two servers on different hosts (127.0.0.1 and localhost), so the
// embedded frame is cross-origin and cross-site, as it is on real course platforms.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures');

/** A small PNG with stripes, built by hand so no binary file is committed. */
export function makePng(width, height, [red, green, blue]) {
  const row = Buffer.alloc(1 + width * 3);
  const raw = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y += 1) {
    row[0] = 0;
    for (let x = 0; x < width; x += 1) {
      const dark = Math.floor(x / 40) % 2 === 0 ? 1 : 0.8;
      row[1 + x * 3] = Math.round(red * dark);
      row[2 + x * 3] = Math.round(green * dark);
      row[3 + x * 3] = Math.round(blue * dark);
    }
    row.copy(raw, y * row.length);
  }
  const chunk = (type, data) => {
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

function listen(server, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      resolve(server.address().port);
    });
  });
}

export async function startFixtureServers() {
  const frameServer = http.createServer((request, response) => {
    if (request.url === '/frame.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(readFileSync(path.join(fixtures, 'frame.html')));
      return;
    }
    response.writeHead(404).end();
  });
  const framePort = await listen(frameServer, '127.0.0.1');
  const frameUrl = `http://localhost:${String(framePort)}/frame.html`;

  const png = (response, bytes) => {
    response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    response.end(bytes);
  };
  const pageServer = http.createServer((request, response) => {
    const route = (request.url || '/').split('?')[0];
    if (route === '/lesson.html') {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'set-cookie': 'fixture_session=signed-in; HttpOnly; Path=/',
      });
      response.end(
        readFileSync(path.join(fixtures, 'lesson.html'), 'utf8').replace('__FRAME_URL__', frameUrl),
      );
    } else if (route === '/hostile.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(readFileSync(path.join(fixtures, 'hostile.html')));
    } else if (route === '/wide.png') {
      png(response, makePng(2400, 600, [15, 118, 110]));
    } else if (route === '/lazy.png') {
      png(response, makePng(300, 120, [180, 83, 9]));
    } else if (route === '/pixel.png') {
      png(response, makePng(1, 1, [255, 255, 255]));
    } else if (route === '/lazy-real.png') {
      png(response, makePng(320, 128, [22, 101, 52]));
    } else if (route === '/hidden-figure.png') {
      png(response, makePng(200, 80, [67, 56, 202]));
    } else if (route === '/private.png') {
      // Stands in for an image behind a sign-in.
      if ((request.headers.cookie || '').includes('fixture_session=signed-in')) {
        png(response, makePng(300, 120, [190, 24, 93]));
      } else {
        response.writeHead(403).end();
      }
    } else {
      response.writeHead(404).end();
    }
  });
  const pagePort = await listen(pageServer, '127.0.0.1');
  const base = `http://127.0.0.1:${String(pagePort)}`;
  return {
    lessonUrl: `${base}/lesson.html`,
    hostileUrl: `${base}/hostile.html`,
    frameUrl,
    close: () => {
      pageServer.close();
      frameServer.close();
    },
  };
}
