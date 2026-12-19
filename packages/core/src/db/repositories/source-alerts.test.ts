import { describe, expect, it } from 'vitest';

import { captureFromText, type CapturedPage } from '../../capture/capture';
import { DEFAULT_GENERATION_PROFILE } from '../../schema/profile';
import { createTestDatabase } from '../../testing/db';
import { editCard, getCollectionCards } from '../../viewmodels/collection-cards';
import { createCards, deleteCard } from './cards';
import { createCollection } from './collections';
import {
  checkSourcesAgainstCapture,
  dismissSourceAlert,
  listSourceAlerts,
  pageKey,
} from './source-alerts';

const PAGE = 'https://course.example/lessons/caching';

function page(text: string, url: string | null = `${PAGE}/#part-2`): CapturedPage {
  const result = captureFromText({
    text,
    capturedAt: '2026-12-18T10:00:00.000Z',
    kind: 'share',
    title: 'Caching, updated',
    url,
  });
  if (!result.ok) throw new Error(result.error);
  return result.capture;
}

function setup() {
  const test = createTestDatabase();
  const collection = createCollection(test.context, {
    name: 'Caching',
    generationProfile: DEFAULT_GENERATION_PROFILE,
  });
  const card = (excerpt: string, url: string | null = PAGE) => ({
    question: `What does the page say about "${excerpt.slice(0, 20)}"?`,
    options: [
      { id: 'a', text: 'Yes' },
      { id: 'b', text: 'No' },
    ],
    correctOptionIds: ['a'],
    explanation: 'Because.',
    source: { url, section: '', excerpt },
    tags: [],
  });
  const made = createCards(test.context, collection.id, [
    card('A cache entry lives for five minutes.'),
    card('Each read renews the lifetime.'),
    card('Tools are rendered before the system prompt.', 'https://course.example/lessons/tools'),
    card('', PAGE),
    card('Pasted, with no address.', null),
  ]);
  return { ...test, collection, made };
}

describe('source alerts', () => {
  it('keys the addresses of one page alike', () => {
    expect(pageKey('https://Course.example/a/b/#x')).toBe('https://course.example/a/b');
    expect(pageKey('https://course.example/a/b?lesson=2')).toBe(
      'https://course.example/a/b?lesson=2',
    );
    expect(pageKey('ftp://course.example/a')).toBeNull();
    expect(pageKey('not an address')).toBeNull();
  });

  it('marks the cards of the page whose excerpt is not on it any more', () => {
    const { context, collection, made } = setup();
    const result = checkSourcesAgainstCapture(
      context,
      page('Each read renews   the LIFETIME.\n\nA cache entry now lives for one hour.'),
    );
    // Only the two cards of this page with an excerpt are looked at.
    expect(result).toEqual({ checked: 2, changed: 1 });
    const alerts = listSourceAlerts(context, collection.id);
    expect([...alerts.keys()]).toEqual([made[0]?.id]);
    expect(alerts.get(made[0]?.id ?? '')).toMatchObject({ pageTitle: 'Caching, updated' });

    const view = getCollectionCards(context, {
      collectionId: collection.id,
      dayEnd: new Date('2026-12-19T03:00:00.000Z'),
      filter: { sourceChanged: true },
    });
    expect(view?.sourceChangedCount).toBe(1);
    expect(view?.cards.map((entry) => entry.card.id)).toEqual([made[0]?.id]);
  });

  it('clears an alert when the excerpt is back, when the card is edited, or on request', () => {
    const { context, collection, made } = setup();
    const [first, second] = made;
    if (!first || !second) throw new Error('cards');
    checkSourcesAgainstCapture(context, page('Nothing of the old text.'));
    expect(listSourceAlerts(context, collection.id).size).toBe(2);

    checkSourcesAgainstCapture(context, page('A cache entry lives for five minutes.'));
    expect([...listSourceAlerts(context, collection.id).keys()]).toEqual([second.id]);

    const edited = editCard(context, second.id, {
      ...second,
      source: { ...second.source, excerpt: 'Each read renews it.' },
    });
    expect(edited.ok).toBe(true);
    expect(listSourceAlerts(context, collection.id).size).toBe(0);

    checkSourcesAgainstCapture(context, page('Nothing of the old text.'));
    dismissSourceAlert(context, first.id);
    expect([...listSourceAlerts(context, collection.id).keys()]).toEqual([second.id]);
    // A deleted card is not listed.
    deleteCard(context, second.id);
    expect(listSourceAlerts(context, collection.id).size).toBe(0);
  });

  it('tells pages apart by their query, unless the stored address had to be shortened', () => {
    const { context, collection } = setup();
    // Another lesson of the same path: the cards of the page without a query are not its own.
    expect(checkSourcesAgainstCapture(context, page('Nothing.', `${PAGE}?lesson=2`))).toEqual({
      checked: 0,
      changed: 0,
    });

    // An address too long to store was kept without its query: that card is the same page.
    const long = `${PAGE}?${'x'.repeat(2100)}`;
    const shortened = createCards(context, collection.id, [
      {
        question: 'What was on the long page?',
        options: [
          { id: 'a', text: 'Yes' },
          { id: 'b', text: 'No' },
        ],
        correctOptionIds: ['a'],
        explanation: 'Because.',
        source: { url: 'https://course.example/lessons/long', section: '', excerpt: 'Old text.' },
        tags: [],
      },
    ]);
    expect(
      checkSourcesAgainstCapture(context, page('New text.', long.replace('/caching?', '/long?'))),
    ).toEqual({ checked: 1, changed: 1 });
    expect([...listSourceAlerts(context, collection.id).keys()]).toEqual([shortened[0]?.id]);
  });

  it('checks nothing for pasted text or another page', () => {
    const { context, collection } = setup();
    expect(checkSourcesAgainstCapture(context, page('Nothing.', null))).toEqual({
      checked: 0,
      changed: 0,
    });
    expect(
      checkSourcesAgainstCapture(context, page('Nothing.', 'https://other.example/caching')),
    ).toEqual({ checked: 0, changed: 0 });
    expect(listSourceAlerts(context, collection.id).size).toBe(0);
  });
});
