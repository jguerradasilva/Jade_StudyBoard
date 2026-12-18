// Runs the extraction script in a real Chromium, on local fixture pages.
import { readFileSync } from 'node:fs';

import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startFixtureServers, type FixtureServers } from '../testing/fixture-server';
import { assembleCapture, type CapturedPage, type FrameInput, type ImageSource } from './capture';
import { selectImagesForDraft, toPromptText } from './linearize';
import { parseFrameExtraction } from './payload';
import { buildExtractExpression } from './script';

const PAGE_PROBE = readFileSync(new URL('../testing/page-probe.js', import.meta.url), 'utf8');

let browser: Browser;
let servers: FixtureServers;

async function extractFrames(page: Page): Promise<FrameInput[]> {
  const expression = buildExtractExpression();
  const inputs: FrameInput[] = [];
  for (const frame of page.frames()) {
    inputs.push({
      url: frame.url(),
      isMain: frame === page.mainFrame(),
      raw: await frame.evaluate<unknown>(expression),
    });
  }
  return inputs;
}

async function openLesson(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  await page.goto(servers.lessonUrl, { waitUntil: 'load' });
  await page.waitForFunction("document.documentElement.dataset.ready === 'yes'");
  await page.frameLocator('iframe').locator('h2').waitFor();
  return page;
}

beforeAll(async () => {
  servers = await startFixtureServers();
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
  servers.close();
});

describe('the extraction script on the lesson fixture', () => {
  let capture: CapturedPage;
  let imageSources: ImageSource[];

  beforeAll(async () => {
    const page = await openLesson();
    const result = assembleCapture({
      capturedAt: '2026-12-18T10:00:00.000Z',
      frames: await extractFrames(page),
    });
    await page.close();
    if (!result.ok) throw new Error(result.error);
    capture = result.capture;
    imageSources = result.imageSources;
  });

  const blocks = () => capture.frames.flatMap((frame) => frame.blocks);
  const find = (needle: string) => {
    const block = blocks().find((candidate) => candidate.text.includes(needle));
    if (!block) throw new Error(`no block contains "${needle}"`);
    return block;
  };

  it('reads the page as one capture with its embedded frame', () => {
    expect(capture).toMatchObject({
      kind: 'page',
      url: servers.lessonUrl,
      title: 'Fixture lesson: prompt caching',
      lang: 'en',
      problems: [],
    });
    expect(capture.frames.map((frame) => [frame.isMain, frame.url])).toEqual([
      [true, servers.lessonUrl],
      [false, servers.frameUrl],
    ]);
  });

  it.each([
    ['What is the lifetime of a cache entry', null],
    ['A cache entry lives for five minutes', 'backface'],
    ['Tools are rendered first', null],
    ['Which part of the request is cached first', 'backface'],
    ['Any change to the bytes', 'display-none'],
    ['The usage object reports', 'opacity-zero'],
    ['Minimum length', null],
    ['A prefix shorter than the minimum', 'details-closed'],
    ['Collapsed panels keep', 'collapsed'],
    ['Cache writes cost more', null],
    ['A request can hold up to four', 'display-none'],
    ['Invisible paragraphs', 'visibility-hidden'],
    ['Screen reader text', 'collapsed'],
    ['Text inside an open shadow root', null],
    ['Slotted text is read', null],
    ['This paragraph is written by a script', null],
    ['Hidden answers inside a frame', 'display-none'],
  ])('reads "%s" with hidden reason %s', (needle, reason) => {
    const block = find(needle);
    expect(block.hiddenReason).toBe(reason);
    expect(block.hidden).toBe(reason !== null);
  });

  it('separates navigation and footer from the lesson', () => {
    expect(find('Course home').role).toBe('navigation');
    expect(find('Fixture footer').role).toBe('footer');
    expect(find('Prompt caching stores').role).toBe('main');
  });

  it('keeps headings, their level and the heading each block is under', () => {
    expect(find('Prompt caching basics')).toMatchObject({ kind: 'heading', level: 1 });
    expect(find('A cache entry lives for five minutes').heading).toBe('Flip cards');
    expect(find('Content served from another origin').heading).toBe('Lesson inside a frame');
  });

  it('reads a table row as one block and keeps buttons apart', () => {
    expect(find('Cache read').text).toBe('Cache read | One tenth of the input price');
    expect(find('Pricing').text).toBe('Pricing Limits');
  });

  it('reports long text held in data attributes', () => {
    expect(capture.frames[0]?.attributeTexts).toEqual([
      {
        tag: 'p',
        attribute: 'data-tooltip',
        value: 'A tooltip that only appears on hover can hold a full sentence of study content.',
      },
    ]);
  });

  it('lists the images with where they are and how to get them', () => {
    const byAlt = (alt: string) => {
      const image = capture.images.find((candidate) => candidate.alt === alt);
      if (!image) throw new Error(`no image "${alt}"`);
      return image;
    };
    const base = new URL(servers.lessonUrl).origin;
    expect(byAlt('Wide diagram of the request prefix')).toMatchObject({
      kind: 'img',
      sourceUrl: `${base}/wide.png`,
      hidden: false,
      lazy: false,
      heading: 'Images',
    });
    expect(byAlt('Figure inside a closed accordion')).toMatchObject({ hidden: true });
    expect(byAlt('Lazy image that never loaded')).toMatchObject({
      sourceUrl: `${base}/lazy.png`,
      lazy: true,
    });
    expect(byAlt('Lazy image behind a placeholder')).toMatchObject({
      sourceUrl: `${base}/lazy-real.png`,
      lazy: true,
    });
    expect(capture.images.map((image) => image.kind)).toEqual([
      'img',
      'img',
      'img',
      'img',
      'img',
      'svg',
      'canvas',
    ]);
    expect(capture.images.map((image) => image.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    const svg = imageSources.find((source) => source.kind === 'svg');
    expect(svg).toMatchObject({ src: null, rect: { width: 240, height: 120 } });
    expect(imageSources).toHaveLength(capture.images.length);
  });

  it('renders the same prompt text every time, with hidden content marked', () => {
    const attached = new Set(selectImagesForDraft(capture, 3).map((image) => image.id));
    const text = toPromptText(capture, { attachedImageIds: attached });
    expect(toPromptText(capture, { attachedImageIds: attached })).toBe(text);
    expect(text).toContain('# Prompt caching basics');
    expect(text).toContain('[hidden] A cache entry lives for five minutes');
    expect(text).toContain('[image 2: Wide diagram of the request prefix]');
    expect(text).toContain(`--- Embedded frame: ${servers.frameUrl} ---`);
    expect(text).not.toContain('Course home');
    expect(text).not.toContain('Fixture footer');
    expect(toPromptText(capture, { includeChrome: true })).toContain('Course home');
  });
});

describe('graphics hidden with visibility', () => {
  it('flags an image, an SVG and a frame hidden by their own or an inherited visibility', async () => {
    const circle = '<circle cx="60" cy="60" r="50"></circle>';
    const page = await browser.newPage();
    await page.setContent(`<main>
      <h1>Graphics</h1>
      <p>Text so that the page has a block to read.</p>
      <div style="visibility: hidden">
        <svg id="inherited" width="120" height="120">${circle}</svg>
        <svg id="shown-again" width="120" height="120" style="visibility: visible">${circle}</svg>
        <iframe title="hidden frame" srcdoc="<p>Framed</p>" width="200" height="100"></iframe>
      </div>
      <svg id="own" width="120" height="120" style="visibility: hidden">${circle}</svg>
      <svg id="visible" width="120" height="120">${circle}</svg>
      <iframe title="visible frame" srcdoc="<p>Framed</p>" width="200" height="100"></iframe>
    </main>`);
    const raw = await page.mainFrame().evaluate<unknown>(buildExtractExpression());
    await page.close();

    const parsed = parseFrameExtraction(raw);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.images.map((image) => [image.kind, image.hidden])).toEqual([
      ['svg', true],
      ['svg', false],
      ['svg', true],
      ['svg', false],
    ]);
    expect(parsed.value.frames.map((frame) => [frame.title, frame.hidden])).toEqual([
      ['hidden frame', true],
      ['visible frame', false],
    ]);
  });
});

describe('the extraction script only reads', () => {
  it('does not click, dispatch events, change the page, scroll, navigate or use the network', async () => {
    const page = await openLesson();
    await page.evaluate('window.scrollTo(0, 300)');

    // Count every way a script could act on the page or the network.
    await page.evaluate(PAGE_PROBE);

    let requests = 0;
    let navigations = 0;
    page.on('request', () => (requests += 1));
    page.on('framenavigated', () => (navigations += 1));
    const serverRequestsBefore = servers.requests.length;
    const cookiesBefore = await page.context().cookies();

    const frames = await extractFrames(page);
    expect(frames.every((frame) => parseFrameExtraction(frame.raw).ok)).toBe(true);

    const after = await page.evaluate<{ counts: Record<string, number>; scrollY: number }>(
      'window.jadeProbe.read()',
    );
    expect(after.counts).toEqual({});
    expect(after.scrollY).toBe(300);
    expect(requests).toBe(0);
    expect(navigations).toBe(0);
    expect(servers.requests.length).toBe(serverRequestsBefore);
    expect(await page.context().cookies()).toEqual(cookiesBefore);
    await page.close();
  });
});

describe('a page that tampers with the result', () => {
  it('is refused by the host instead of being trusted', async () => {
    const page = await browser.newPage();
    await page.goto(servers.hostileUrl, { waitUntil: 'load' });
    const frames = await extractFrames(page);
    await page.close();

    const parsed = parseFrameExtraction(frames[0]?.raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toMatch(/^invalid payload at blocks\.0/);
      // The reason names the place and the rule, never text from the page.
      expect(parsed.error).not.toMatch(/ignore previous|system/);
    }
    expect(assembleCapture({ capturedAt: '2026-12-18T10:00:00.000Z', frames })).toMatchObject({
      ok: false,
    });
  });
});
