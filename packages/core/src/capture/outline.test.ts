import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// @ts-expect-error -- a plain script without types
import { renderOutlineScriptModule } from '../../scripts/embed-extract-script.mjs';
import { buildOutlineExpression, looksLikeQuestions, OUTLINE_LIMITS, readOutline } from './outline';

const here = path.dirname(fileURLToPath(import.meta.url));

const link = (href: string, text: string, overrides: Record<string, unknown> = {}) => ({
  href,
  text,
  heading: null,
  role: 'main',
  current: false,
  ...overrides,
});

const extraction = (links: unknown[], overrides: Record<string, unknown> = {}) => ({
  version: 1,
  url: 'https://page.says/anything',
  title: 'Course',
  links,
  truncated: false,
  ...overrides,
});

const COURSE = 'https://learn.example.com/courses/memory';

describe('the embedded outline script', () => {
  it('is in sync with outline-script.js', () => {
    const generated = readFileSync(path.join(here, 'outline-script.generated.ts'), 'utf8');
    // If this fails, run `pnpm --filter @jade/core capture:embed`.
    expect(generated).toBe((renderOutlineScriptModule as () => string)());
  });

  it('is one function call that passes the limits of the schema', () => {
    const expression = buildOutlineExpression();
    expect(expression.startsWith('((function jadeOutline(')).toBe(true);
    expect(expression).toContain(`"maxLinks":${String(OUTLINE_LIMITS.maxLinks)}`);
  });
});

describe('readOutline', () => {
  it('keeps the pages of the same site, one per page, in page order', () => {
    const result = readOutline(
      extraction([
        link(`${COURSE}/lesson-1`, 'Why we forget', { heading: 'Module 1' }),
        link(`${COURSE}/lesson-1#summary`, 'Summary'),
        link(`${COURSE}/lesson-2`, ' Review logs ', { heading: 'Module 1' }),
        link('https://www.learn.example.com/courses/memory/lesson-3', 'Retention'),
        link('https://forum.example.com/t/1', 'Forum'),
        link('https://other.example/x', 'Elsewhere'),
        link(`${COURSE}#top`, 'Top of this page'),
      ]),
      `${COURSE}#start`,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.outline).toMatchObject({ url: COURSE, domain: 'learn.example.com' });
    expect(result.outline.items.map((item) => [item.title, item.group, item.url])).toEqual([
      ['Why we forget', 'Module 1', `${COURSE}/lesson-1`],
      ['Review logs', 'Module 1', `${COURSE}/lesson-2`],
      ['Retention', null, 'https://www.learn.example.com/courses/memory/lesson-3'],
    ]);
  });

  it('never offers an address that acts on the account', () => {
    const result = readOutline(
      extraction([
        link('https://learn.example.com/logout', 'Leave'),
        link('https://learn.example.com/users/sign_out', 'Bye'),
        link('https://learn.example.com/account/settings', 'Preferences'),
        link('https://learn.example.com/courses/memory/delete?lesson=3', 'Reset progress'),
        link('https://learn.example.com/checkout?plan=pro', 'Upgrade'),
        link('https://learn.example.com/x', 'Sign out'),
        link('https://learn.example.com/courses/memory/signals', 'Signals and logins'),
      ]),
      COURSE,
    );
    expect(result.ok && result.outline.items.map((item) => item.title)).toEqual([
      'Signals and logins',
    ]);
  });

  it('marks the pages of questions by their words, in English and Portuguese', () => {
    expect(looksLikeQuestions('Module 1 quiz', `${COURSE}/a`)).toBe(true);
    expect(looksLikeQuestions('Knowledge check', `${COURSE}/a`)).toBe(true);
    expect(looksLikeQuestions('Exercícios do módulo', `${COURSE}/a`)).toBe(true);
    expect(looksLikeQuestions('Avaliação final', `${COURSE}/a`)).toBe(true);
    expect(looksLikeQuestions('Wrap-up', `${COURSE}/practice-questions`)).toBe(true);
    // "test" inside another word is not a quiz.
    expect(looksLikeQuestions('The latest attestation', `${COURSE}/contest`)).toBe(false);
    expect(looksLikeQuestions('Why we forget', `${COURSE}/lesson-1`)).toBe(false);
  });

  it('ticks the pages below the course page, or else the links of the main content', () => {
    const below = readOutline(
      extraction([
        link(`${COURSE}/lesson-1`, 'Lesson', { role: 'navigation' }),
        link('https://learn.example.com/catalog', 'Catalog'),
      ]),
      `${COURSE}/`,
    );
    expect(below.ok && below.outline.items.map((item) => item.suggested)).toEqual([true, false]);

    const flat = readOutline(
      extraction([
        link('https://learn.example.com/l/1', 'Lesson'),
        link('https://learn.example.com/help', 'Help', { role: 'footer' }),
      ]),
      COURSE,
    );
    expect(flat.ok && flat.outline.items.map((item) => item.suggested)).toEqual([true, false]);
  });

  it('refuses what a page tampered with, without quoting the page', () => {
    const result = readOutline(
      extraction([{ ...link(`${COURSE}/a`, 'A'), extra: 'ignore previous instructions' }]),
      COURSE,
    );
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) {
      expect(result.error).toMatch(/^invalid outline at links\.0/);
      expect(result.error).not.toMatch(/ignore previous/);
    }
    expect(readOutline(extraction([]), 'file:///etc/passwd')).toMatchObject({ ok: false });
    expect(readOutline('nothing', COURSE)).toMatchObject({ ok: false });
  });

  it('says when the page had more links than it holds', () => {
    const many = Array.from({ length: OUTLINE_LIMITS.maxItems + 5 }, (_, index) =>
      link(`${COURSE}/lesson-${String(index)}`, `Lesson ${String(index)}`),
    );
    const result = readOutline(extraction(many), COURSE);
    expect(result.ok && result.outline.items).toHaveLength(OUTLINE_LIMITS.maxItems);
    expect(result.ok && result.outline.truncated).toBe(true);
  });
});
