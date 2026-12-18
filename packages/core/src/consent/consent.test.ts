import { describe, expect, it } from 'vitest';

import { createTestClock, createTestDatabase } from '../testing/db';
import { confirmDomainConsent, domainOf, getDomainConsent, needsDomainConsent } from './consent';
import {
  checkRobots,
  describeRobots,
  evaluateRobots,
  normalizeRobotsPath,
  parseRobotsTxt,
  type HttpGetText,
} from './robots';

const ROBOTS = `
# Example file
User-agent: ExampleBot
Disallow: /

User-agent: *
User-agent: OtherBot
Disallow: /private/
Disallow: /courses/*/answers
Allow: /private/press/
Disallow: /*.pdf$
Disallow:
Sitemap: https://example.com/sitemap.xml

User-agent: *
Crawl-delay: 5
Disallow: /search?q=
`;

describe('parseRobotsTxt', () => {
  it('keeps the rules for every crawler and ignores the other groups', () => {
    expect(parseRobotsTxt(ROBOTS)).toEqual([
      { allow: false, pattern: '/private/' },
      { allow: false, pattern: '/courses/*/answers' },
      { allow: true, pattern: '/private/press/' },
      { allow: false, pattern: '/*.pdf$' },
      { allow: false, pattern: '/search?q=' },
    ]);
    expect(parseRobotsTxt('User-agent: ExampleBot\nDisallow: /')).toEqual([]);
    expect(parseRobotsTxt('<html>not a robots file</html>')).toEqual([]);
    expect(parseRobotsTxt('USER-AGENT: *\r\nDISALLOW: /a # comment\r\n')).toEqual([
      { allow: false, pattern: '/a' },
    ]);
  });
});

describe('evaluateRobots', () => {
  it.each([
    ['https://example.com/lesson/1', 'no-rule', null],
    ['https://example.com/private/notes', 'disallowed', 'Disallow: /private/'],
    ['https://example.com/private/press/2026', 'allowed', 'Allow: /private/press/'],
    ['https://example.com/courses/ml/answers', 'disallowed', 'Disallow: /courses/*/answers'],
    ['https://example.com/courses/ml/lessons', 'no-rule', null],
    ['https://example.com/files/guide.pdf', 'disallowed', 'Disallow: /*.pdf$'],
    ['https://example.com/files/guide.pdf.html', 'no-rule', null],
    ['https://example.com/search?q=caching', 'disallowed', 'Disallow: /search?q='],
    ['https://example.com/search', 'no-rule', null],
  ] as const)('%s is %s', (url, status, rule) => {
    expect(evaluateRobots(ROBOTS, url)).toEqual({ status, rule });
  });

  it('lets the longest rule decide, and Allow win a tie', () => {
    const text = 'User-agent: *\nDisallow: /\nAllow: /public\nDisallow: /public/drafts';
    expect(evaluateRobots(text, 'https://example.com/other').status).toBe('disallowed');
    expect(evaluateRobots(text, 'https://example.com/public/page').status).toBe('allowed');
    expect(evaluateRobots(text, 'https://example.com/public/drafts/1').status).toBe('disallowed');
    expect(
      evaluateRobots('User-agent: *\nDisallow: /page\nAllow: /page', 'https://example.com/page')
        .status,
    ).toBe('allowed');
  });
});

describe('evaluateRobots: percent-encoding', () => {
  const text = [
    'User-agent: *',
    'Disallow: /café',
    'Disallow: /private',
    'Disallow: /a%2fb',
    'Disallow: /caf%c3%a9-menu',
  ].join('\n');

  it.each([
    ['https://example.com/café', 'Disallow: /café'],
    ['https://example.com/caf%C3%A9/today', 'Disallow: /café'],
    ['https://example.com/%70rivate/notes', 'Disallow: /private'],
    ['https://example.com/a%2Fb', 'Disallow: /a%2fb'],
    ['https://example.com/café-menu', 'Disallow: /caf%c3%a9-menu'],
  ])('%s matches %s', (url, rule) => {
    expect(evaluateRobots(text, url)).toEqual({ status: 'disallowed', rule });
  });

  it('compares rules by their normalised length, so an equivalent Allow still wins the tie', () => {
    const rules = 'User-agent: *\nDisallow: /%70rivate\nAllow: /private';
    expect(evaluateRobots(rules, 'https://example.com/private')).toEqual({
      status: 'allowed',
      rule: 'Allow: /private',
    });
  });

  it('keeps an encoded slash different from a real one', () => {
    expect(evaluateRobots(text, 'https://example.com/a/b').status).toBe('no-rule');
    expect(normalizeRobotsPath('/a%2fb/%7Euser/caf\u00e9')).toBe('/a%2Fb/~user/caf%C3%A9');
  });
});

describe('checkRobots', () => {
  const clock = createTestClock('2026-12-18T10:00:00.000Z');
  const serving = (status: number, text = ''): HttpGetText & { urls: string[] } => {
    const urls: string[] = [];
    const get = (url: string) => {
      urls.push(url);
      return Promise.resolve({ status, text });
    };
    return Object.assign(get, { urls });
  };

  it('reads robots.txt at the root of the site of the page', async () => {
    const get = serving(200, ROBOTS);
    const info = await checkRobots(get, 'https://Example.com:8443/private/notes?x=1#top', clock);
    expect(get.urls).toEqual(['https://example.com:8443/robots.txt']);
    expect(info).toEqual({
      status: 'disallowed',
      rule: 'Disallow: /private/',
      checkedAt: '2026-12-18T10:00:00.000Z',
    });
  });

  it('reports a site without robots.txt as having no rule', async () => {
    expect((await checkRobots(serving(404), 'https://example.com/a', clock)).status).toBe(
      'no-rule',
    );
    expect((await checkRobots(serving(403), 'https://example.com/a', clock)).status).toBe(
      'no-rule',
    );
  });

  it('reports a server error, a failed connection or a strange address as unreachable', async () => {
    expect((await checkRobots(serving(503), 'https://example.com/a', clock)).status).toBe(
      'unreachable',
    );
    const offline: HttpGetText = () => Promise.reject(new Error('offline'));
    expect(await checkRobots(offline, 'https://example.com/a', clock)).toEqual({
      status: 'unreachable',
      rule: null,
      checkedAt: '2026-12-18T10:00:00.000Z',
    });
    const never = serving(200, ROBOTS);
    expect((await checkRobots(never, 'file:///etc/passwd', clock)).status).toBe('unreachable');
    expect((await checkRobots(never, 'not an address', clock)).status).toBe('unreachable');
    expect(never.urls).toEqual([]);
  });

  it('describes each result in one sentence', () => {
    expect(describeRobots({ status: 'disallowed', rule: 'Disallow: /private/' })).toBe(
      "The site's robots.txt asks automated readers not to read this page (Disallow: /private/).",
    );
    expect(describeRobots({ status: 'allowed', rule: 'Allow: /' })).toContain('allows');
    expect(describeRobots({ status: 'no-rule', rule: null })).toBe(
      "The site's robots.txt has no rule for this page.",
    );
    expect(describeRobots({ status: 'unreachable', rule: null })).toBe(
      "The site's robots.txt could not be read.",
    );
  });
});

describe('domain consent', () => {
  it('names the domain of an address', () => {
    expect(domainOf('https://WWW.Example.com:8443/a?b#c')).toBe('example.com');
    expect(domainOf('http://learn.example.com./x')).toBe('learn.example.com');
    expect(domainOf('file:///home/user/page.html')).toBeNull();
    expect(domainOf('about:blank')).toBeNull();
    expect(domainOf('not an address')).toBeNull();
  });

  it('asks once per domain, and not at all for pasted text', () => {
    const { context, clock } = createTestDatabase();
    expect(needsDomainConsent(context, null)).toBe(false);
    expect(needsDomainConsent(context, 'https://www.example.com/lesson/1')).toBe(true);

    const robots = {
      status: 'disallowed' as const,
      rule: 'Disallow: /lesson/',
      checkedAt: '2026-12-18T10:00:00.000Z',
    };
    const consent = confirmDomainConsent(context, {
      url: 'https://www.example.com/lesson/1',
      robots,
    });
    expect(consent).toEqual({
      domain: 'example.com',
      confirmedAt: '2026-12-18T10:00:00.000Z',
      robots,
    });

    // Later captures of the same domain need no network and no question.
    expect(needsDomainConsent(context, 'https://example.com/lesson/2')).toBe(false);
    expect(needsDomainConsent(context, 'http://www.example.com/')).toBe(false);
    expect(needsDomainConsent(context, 'https://learn.example.com/')).toBe(true);
    expect(needsDomainConsent(context, 'https://example.org/')).toBe(true);

    clock.advance(60_000);
    expect(confirmDomainConsent(context, { url: 'https://example.com/other' })).toEqual(consent);
    expect(getDomainConsent(context, 'example.com')).toEqual(consent);
  });

  it('stores a confirmation without a robots.txt result, and refuses an address without a domain', () => {
    const { context } = createTestDatabase();
    expect(confirmDomainConsent(context, { url: 'https://example.com/' }).robots).toBeNull();
    expect(needsDomainConsent(context, 'file:///page.html')).toBe(true);
    expect(() => confirmDomainConsent(context, { url: 'file:///page.html' })).toThrow();
  });
});
