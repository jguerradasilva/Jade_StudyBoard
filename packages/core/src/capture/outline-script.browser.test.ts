// Runs the course outline script in a real Chromium, on the local fixture course (ADR 034).
import { readFileSync } from 'node:fs';

import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startFixtureServers, type FixtureServers } from '../testing/fixture-server';
import { buildOutlineExpression, readOutline } from './outline';

const PAGE_PROBE = readFileSync(new URL('../testing/page-probe.js', import.meta.url), 'utf8');

let browser: Browser;
let servers: FixtureServers;

async function openCourse(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  await page.goto(servers.courseUrl, { waitUntil: 'load' });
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

describe('the outline script on the fixture course', () => {
  it('lists the pages of the course under their modules, open or closed', async () => {
    const page = await openCourse();
    const raw = await page.evaluate<unknown>(buildOutlineExpression());
    await page.close();

    const result = readOutline(raw, servers.courseUrl);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const base = servers.courseUrl.replace('/index.html', '');
    expect(result.outline.title).toBe('Spaced Repetition Basics');
    // The catalog, the settings, the sign-out, the reset, the forum and the second link to
    // lesson 1 are not pages to read. The terms page is offered, unticked.
    expect(
      result.outline.items.map((item) => [item.title, item.group, item.kind, item.suggested]),
    ).toEqual([
      ['Catalog', null, 'lesson', false],
      ['Why we forget', 'Module 1: Memory', 'lesson', true],
      ['Review logs', 'Module 1: Memory', 'lesson', true],
      ['Module 1 quiz', 'Module 1: Memory', 'questions', true],
      ['Desired retention', 'Module 2: Scheduling', 'lesson', true],
      ['Welcome video', 'Module 2: Scheduling', 'lesson', true],
      ['Check what you learned', 'Module 2: Scheduling', 'questions', true],
      ['Members lesson', 'Module 2: Scheduling', 'lesson', true],
      ['Terms', 'Module 2: Scheduling', 'lesson', false],
    ]);
    expect(result.outline.items[1]?.url).toBe(`${base}/lesson-1.html`);
  });

  it('does not click, dispatch events, change the page, scroll, navigate or use the network', async () => {
    const page = await openCourse();
    await page.evaluate(PAGE_PROBE);

    let requests = 0;
    let navigations = 0;
    page.on('request', () => (requests += 1));
    page.on('framenavigated', () => (navigations += 1));
    const serverRequestsBefore = servers.requests.length;

    const raw = await page.evaluate<unknown>(buildOutlineExpression());
    expect(readOutline(raw, servers.courseUrl).ok).toBe(true);

    const after = await page.evaluate<{ counts: Record<string, number> }>(
      'window.jadeProbe.read()',
    );
    expect(after.counts).toEqual({});
    expect(requests).toBe(0);
    expect(navigations).toBe(0);
    expect(servers.requests.length).toBe(serverRequestsBefore);
    await page.close();
  });
});
