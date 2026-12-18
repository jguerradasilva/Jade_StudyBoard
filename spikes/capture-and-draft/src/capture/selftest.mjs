// Captures the local fixtures and checks the result. Needs no network and no account.
// It proves the mechanics (hidden content, frames, images, tiles, isolation); it says nothing
// about a real course platform, which is what the manual runs are for.
import { nativeImage } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatReport, parseChecklist, scoreCoverage } from '../score/coverage.mjs';
import { listBlocks } from '../shared/linearize.mjs';
import { capturePage, MAX_IMAGE_EDGE } from './capture.mjs';
import { startFixtureServers } from './fixture-server.mjs';

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures');

async function load(view, url, readyExpression) {
  await view.webContents.loadURL(url);
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await view.webContents.mainFrame.executeJavaScript(readyExpression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`fixture did not become ready: ${url}`);
}

export async function runSelftest({ view, toolbar, resultsDir }) {
  const servers = await startFixtureServers();
  const failures = [];
  const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
    if (!ok) failures.push(name);
  };

  try {
    // 1. The lesson page.
    await load(view, servers.lessonUrl, "document.documentElement.dataset.ready === 'yes'");
    // Give the cross-site frame time to load.
    await new Promise((resolve) => setTimeout(resolve, 800));
    const { outDir, capture } = await capturePage({
      view,
      resultsDir: path.join(resultsDir, 'selftest'),
      tiles: true,
    });
    console.log(`Capture written to ${outDir}`);

    const score = scoreCoverage(
      capture,
      parseChecklist(readFileSync(path.join(fixtures, 'lesson.gold.txt'), 'utf8')),
    );
    console.log(formatReport(score));
    check('every checklist sentence is captured', score.found === score.total);
    check(
      'every flip-card back is captured and flagged hidden',
      score.backFound === score.backTotal && score.backFlaggedHidden === score.backTotal,
    );

    const blocks = listBlocks(capture);
    const find = (needle) => blocks.find((entry) => entry.block.text.includes(needle));
    const expectHidden = (needle, reason) => {
      const entry = find(needle);
      check(
        `"${needle}" is ${reason ?? 'visible'}`,
        Boolean(entry) && entry.block.hiddenReason === reason,
        entry ? String(entry.block.hiddenReason) : 'not found',
      );
    };
    expectHidden('A cache entry lives for five minutes', 'backface');
    expectHidden('What is the lifetime of a cache entry', null);
    expectHidden('Tools are rendered first', null);
    expectHidden('Which part of the request is cached first', 'backface');
    expectHidden('Any change to the bytes', 'display-none');
    expectHidden('The usage object reports', 'opacity-zero');
    expectHidden('A prefix shorter than the minimum', 'details-closed');
    expectHidden('Minimum length', null);
    expectHidden('Collapsed panels keep', 'collapsed');
    expectHidden('Cache writes cost more', null);
    expectHidden('A request can hold up to four', 'display-none');
    expectHidden('Invisible paragraphs', 'visibility-hidden');
    expectHidden('Screen reader text', 'collapsed');
    expectHidden('Text inside an open shadow root', null);

    check('navigation is labelled', find('Course home')?.block.role === 'navigation');
    check('footer is labelled', find('Fixture footer')?.block.role === 'footer');
    check('lesson text is labelled main', find('Prompt caching stores')?.block.role === 'main');
    check(
      'heading context is kept',
      find('A cache entry lives for five minutes')?.block.heading === 'Flip cards',
    );
    const framed = find('Content served from another origin');
    check('cross-site frame is captured as its own frame', Boolean(framed) && !framed.isMainFrame);
    check(
      'no frame failed',
      capture.stats.framesFailed === 0,
      `${String(capture.stats.frames)} frame(s)`,
    );
    const main = capture.frames.find((frame) => frame.isMain).result;
    check(
      'long data-* text is reported',
      main.attributeTexts.some((item) => item.value.startsWith('A tooltip that only appears')),
    );

    const probe = find('probe ')?.block.text ?? '';
    check(
      'the page sees no Node or app API',
      /require=undefined process=undefined module=undefined electron=undefined spike=undefined ipcRenderer=undefined/.test(
        probe,
      ),
      probe,
    );
    check('permission requests are denied', probe.includes('notification=denied'), probe);

    const image = (alt) => capture.images.find((item) => item.alt === alt);
    const kind = (name) => capture.images.find((item) => item.kind === name);
    const wide = image('Wide diagram of the request prefix');
    check(
      'a large image is fetched and downscaled to 1568 px',
      wide?.method === 'fetch' && wide.width === MAX_IMAGE_EDGE,
      wide ? `${String(wide.width)}x${String(wide.height)} ${String(wide.method)}` : 'missing',
    );
    const privateImage = image('Figure that needs the session cookie');
    check(
      'an image behind the session cookie is fetched',
      privateImage?.method === 'fetch',
      privateImage?.error ?? '',
    );
    const lazy = image('Lazy image that never loaded');
    check('a lazy image is fetched from data-src', lazy?.method === 'fetch' && lazy.lazy === true);
    const placeholder = image('Lazy image behind a placeholder');
    check(
      'a lazy image behind a placeholder is fetched from data-src',
      placeholder?.method === 'fetch' && placeholder.lazy === true && placeholder.width === 320,
      placeholder ? `${String(placeholder.width)}px ${String(placeholder.method)}` : 'missing',
    );
    const hiddenImage = image('Figure inside a closed accordion');
    check(
      'an image in a closed accordion is fetched',
      hiddenImage?.method === 'fetch' && hiddenImage.hidden === true,
    );
    check('an inline SVG is clipped from the page', kind('svg')?.method === 'clip');
    check('a canvas is clipped from the page', kind('canvas')?.method === 'clip');
    const svgFile = kind('svg')?.file;
    if (svgFile) {
      const size = nativeImage.createFromPath(path.join(outDir, svgFile)).getSize();
      check('the clipped SVG has the size of the element', size.width >= 230 && size.height >= 110);
    }
    check(
      'all images are saved',
      capture.stats.imagesSaved === capture.stats.imagesFound,
      `${String(capture.stats.imagesSaved)}/${String(capture.stats.imagesFound)}`,
    );

    const covered = capture.tiles.reduce((sum, tile) => sum + tile.pageHeight, 0);
    const contiguous = capture.tiles.every(
      (tile, index) =>
        tile.pageY ===
        (index === 0 ? 0 : capture.tiles[index - 1].pageY + capture.tiles[index - 1].pageHeight),
    );
    check(
      'tiles cover the full page with no gap',
      capture.tiles.length >= 2 && contiguous && covered === capture.scrollHeight,
      `${String(capture.tiles.length)} tiles, ${String(covered)}/${String(capture.scrollHeight)} px, ${String(capture.timings.tilesMs)} ms`,
    );
    check(
      'tiles are at most 1568 px on the long edge',
      capture.tiles.every((tile) => Math.max(tile.width, tile.height) <= MAX_IMAGE_EDGE),
    );
    const scrollAfter = await view.webContents.mainFrame.executeJavaScript('window.scrollY');
    check('the scroll position is restored', scrollAfter === 0, String(scrollAfter));

    // 2. The same capture through the toolbar button: preload, IPC and status line.
    const inToolbar = (code) => toolbar.webContents.executeJavaScript(code);
    await inToolbar("document.getElementById('capture').click()");
    let status = '';
    for (let attempt = 0; attempt < 100 && !status.startsWith('Saved to'); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      status = await inToolbar("document.getElementById('status').textContent");
    }
    check('the Capture page button saves a capture', status.startsWith('Saved to'), status);

    // 3. A page that tampers with the result.
    await load(view, servers.hostileUrl, "document.readyState === 'complete'");
    const hostile = await capturePage({ view, resultsDir: path.join(resultsDir, 'selftest') });
    const hostileFrame = hostile.capture.frames[0];
    check(
      'a tampered result is rejected by the host',
      hostileFrame.result === null && /invalid payload/.test(hostileFrame.error ?? ''),
      hostileFrame.error ?? 'accepted',
    );
  } finally {
    servers.close();
  }

  console.log(
    failures.length === 0
      ? '\nSelftest passed.'
      : `\nSelftest FAILED: ${String(failures.length)} check(s).`,
  );
  return failures.length === 0;
}
