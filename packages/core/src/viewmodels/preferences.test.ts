import { describe, expect, it } from 'vitest';

import { DEFAULT_DRAFT_MODEL } from '../claude/draft';
import { createCards } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import {
  DEFAULT_REMINDER,
  getDevicePreferences,
  setDraftModel,
  setDraftVia,
  interfaceLanguage,
  setLanguage,
  planReminder,
  planReminders,
  setReminder,
  takeDueReminder,
} from './preferences';

// São Paulo: UTC-3, so `getTimezoneOffset` gives 180.
const SAO_PAULO = 180;

function withCards(count: number) {
  const test = createTestDatabase();
  const collection = createCollection(test.context, {
    name: 'Caching',
    generationProfile: DEFAULT_GENERATION_PROFILE,
  });
  createCards(
    test.context,
    collection.id,
    Array.from({ length: count }, (_, index) => ({
      question: `Question ${String(index + 1)}?`,
      options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Because.',
      source: { url: null, section: 'Intro', excerpt: 'Yes.' },
      tags: [],
    })),
  );
  return test;
}

describe('device preferences', () => {
  it('starts with the default model and the reminder off', () => {
    const { context } = createTestDatabase();
    expect(getDevicePreferences(context)).toEqual({
      draftModel: DEFAULT_DRAFT_MODEL,
      draftVia: 'api',
      language: null,
      reminder: DEFAULT_REMINDER,
    });
    expect(DEFAULT_REMINDER.enabled).toBe(false);
  });

  it('keeps a model from the tested list and refuses any other', () => {
    const { context } = createTestDatabase();
    expect(setDraftModel(context, 'claude-opus-5-5').draftModel).toBe('claude-opus-5-5');
    expect(() => setDraftModel(context, 'some-other-model')).toThrow();
    expect(getDevicePreferences(context).draftModel).toBe('claude-opus-5-5');
  });

  it('drafts with the API key or through the Claude chat, and refuses anything else', () => {
    const { context } = createTestDatabase();
    expect(setDraftVia(context, 'chat').draftVia).toBe('chat');
    expect(() => setDraftVia(context, 'email')).toThrow();
    expect(getDevicePreferences(context).draftVia).toBe('chat');
    expect(setDraftVia(context, 'api').draftVia).toBe('api');
  });

  it('keeps the chosen interface language, or follows the system (ADR 023)', () => {
    const { context } = createTestDatabase();
    expect(interfaceLanguage(context, 'pt-BR')).toBe('pt-BR');
    expect(interfaceLanguage(context, 'de-DE')).toBe('en');
    expect(setLanguage(context, 'en').language).toBe('en');
    expect(interfaceLanguage(context, 'pt-BR')).toBe('en');
    expect(() => setLanguage(context, 'fr')).toThrow();
    expect(setLanguage(context, null).language).toBeNull();
    expect(interfaceLanguage(context, 'pt')).toBe('pt-BR');
  });

  it('keeps a reminder time on a 24-hour clock and refuses anything else', () => {
    const { context } = createTestDatabase();
    expect(setReminder(context, { enabled: true, time: '07:30' }).reminder).toEqual({
      enabled: true,
      time: '07:30',
    });
    for (const time of ['7:30', '24:00', '12:60', 'noon', '']) {
      expect(() => setReminder(context, { enabled: true, time })).toThrow();
    }
    expect(getDevicePreferences(context).reminder.time).toBe('07:30');
  });
});

describe('daily reminder (F21)', () => {
  it('stays quiet while it is off', () => {
    const { context } = withCards(2);
    expect(takeDueReminder(context, SAO_PAULO)).toBeNull();
  });

  it('shows once a local day, from the chosen time on, while cards are waiting', () => {
    const { context, clock } = withCards(2);
    setReminder(context, { enabled: true, time: '09:00' });

    clock.set('2026-12-18T11:59:00.000Z'); // 08:59 in São Paulo
    expect(takeDueReminder(context, SAO_PAULO)).toBeNull();

    clock.set('2026-12-18T12:00:00.000Z'); // 09:00
    expect(takeDueReminder(context, SAO_PAULO)).toEqual({
      count: 2,
      title: 'Time to review',
      body: '2 cards are waiting for you today.',
    });
    clock.set('2026-12-18T20:00:00.000Z');
    expect(takeDueReminder(context, SAO_PAULO)).toBeNull();

    // 01:00 UTC on the 19th is still the 18th in São Paulo.
    clock.set('2026-12-19T01:00:00.000Z');
    expect(takeDueReminder(context, SAO_PAULO)).toBeNull();

    clock.set('2026-12-19T12:30:00.000Z');
    expect(takeDueReminder(context, SAO_PAULO)?.count).toBe(2);
  });

  it('waits for a day with cards to study', () => {
    const { context, clock } = withCards(0);
    setReminder(context, { enabled: true, time: '09:00' });
    clock.set('2026-12-18T13:00:00.000Z');
    expect(takeDueReminder(context, SAO_PAULO)).toBeNull();
  });

  it('says "card" for one card', () => {
    const { context, clock } = withCards(1);
    setReminder(context, { enabled: true, time: '00:00' });
    clock.set('2026-12-18T13:00:00.000Z');
    expect(takeDueReminder(context, SAO_PAULO)?.body).toBe('1 card is waiting for you today.');
  });
});

describe('planned reminder (F21 on Android)', () => {
  it('plans nothing while it is off or while no card will be waiting', () => {
    const { context } = withCards(2);
    expect(planReminder(context, SAO_PAULO)).toBeNull();
    const empty = withCards(0);
    setReminder(empty.context, { enabled: true, time: '09:00' });
    expect(planReminder(empty.context, SAO_PAULO)).toBeNull();
  });

  it('plans today at the chosen time, or tomorrow once it has passed or was shown', () => {
    const { context, clock } = withCards(2);
    setReminder(context, { enabled: true, time: '09:00' });

    clock.set('2026-12-18T10:00:00.000Z'); // 07:00 in São Paulo
    expect(planReminder(context, SAO_PAULO)).toEqual({
      at: new Date('2026-12-18T12:00:00.000Z'),
      count: 2,
      title: 'Time to review',
      body: '2 cards are waiting for you today.',
    });

    clock.set('2026-12-18T12:30:00.000Z'); // 09:30
    expect(planReminder(context, SAO_PAULO)?.at).toEqual(new Date('2026-12-19T12:00:00.000Z'));

    // Shown on the desktop timer today: the phone's next one is tomorrow.
    clock.set('2026-12-18T12:00:00.000Z');
    takeDueReminder(context, SAO_PAULO);
    clock.set('2026-12-18T11:00:00.000Z');
    expect(planReminder(context, SAO_PAULO)?.at).toEqual(new Date('2026-12-19T12:00:00.000Z'));
  });

  it('plans a week of reminders ahead, so they keep coming while the app stays closed', () => {
    const { context, clock } = withCards(2);
    setReminder(context, { enabled: true, time: '09:00' });
    clock.set('2026-12-18T10:00:00.000Z'); // 07:00 in São Paulo
    const planned = planReminders(context, 7, SAO_PAULO);
    expect(planned).toHaveLength(7);
    expect(planned[0]).toEqual(planReminder(context, SAO_PAULO));
    expect(planned.map((entry) => entry.at.toISOString())).toEqual(
      Array.from({ length: 7 }, (_, day) => `2026-12-${String(18 + day)}T12:00:00.000Z`),
    );
    expect(planned.every((entry) => entry.count === 2)).toBe(true);
    expect(planReminders(withCards(0).context, 7, SAO_PAULO)).toEqual([]);
  });
});
