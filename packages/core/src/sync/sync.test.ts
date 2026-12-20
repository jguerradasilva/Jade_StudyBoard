import { describe, expect, it } from 'vitest';

import {
  createCards,
  createSource,
  deleteCard,
  getCard,
  listCards,
  setCardMedia,
  updateCard,
} from '../db/repositories/cards';
import {
  createCollection,
  deleteCollection,
  listCollections,
} from '../db/repositories/collections';
import { listReviewLogs } from '../db/repositories/review-logs';
import {
  appendStudyLog,
  createStudyItem,
  deleteStudyItem,
  listStudyItems,
  listStudyLogs,
  updateStudyItem,
} from '../db/repositories/study';
import * as tables from '../db/schema';
import { DEFAULT_SCHEDULING_PARAMS } from '../scheduling/params';
import {
  getCardSchedule,
  loadSchedulingParams,
  rateCard,
  saveSchedulingParams,
} from '../scheduling/reviews';
import type { CardContent } from '../schema/card';
import type { MediaFile } from '../schema/media';
import { createTestDatabase } from '../testing/db';
import { ulid } from '../testing/fixtures';
import { listPlaylists, removePlaylist, savePlaylist } from '../viewmodels/music';
import { parseSyncJson, SYNC_SCHEMA_VERSION, type SyncFile } from './file';
import { NO_CHANGES } from './merge';
import { readSnapshot, syncWithFile, type SyncResult, type ThisDevice } from './store';

function content(question: string): CardContent {
  return {
    question,
    options: [
      { id: 'a', text: 'Tools' },
      { id: 'b', text: 'Messages' },
      { id: 'c', text: 'The system prompt' },
    ],
    correctOptionIds: ['a'],
    explanation: 'Tools are rendered first.',
    source: { url: 'https://course.example/lesson', section: 'Caching', excerpt: 'Tools first.' },
    tags: ['caching'],
  };
}

function createDevice(number: number, platform: 'desktop' | 'android') {
  const database = createTestDatabase({ randomStart: number * 1_000_000 });
  const info: ThisDevice = {
    id: `dev_${ulid(number)}`,
    name: platform === 'desktop' ? 'Windows PC' : 'Pixel',
    platform,
  };
  return { ...database, info };
}

type Device = ReturnType<typeof createDevice>;

/** The shared file in the cloud folder, and a sync of one device against it. */
function createFolder() {
  const folder = { file: null as string | null, writes: 0 };
  const sync = (device: Device, others?: { name: string; text: string }[]): SyncResult => {
    const result = syncWithFile(device.context, {
      target: folder.file,
      others,
      device: device.info,
    });
    if (result.ok && result.fileText !== null) {
      folder.file = result.fileText;
      folder.writes += 1;
    }
    return result;
  };
  return { folder, sync };
}

function ok(result: SyncResult): Extract<SyncResult, { ok: true }> {
  if (!result.ok) throw new Error(`sync failed: ${result.reason} ${result.issues.join('; ')}`);
  return result;
}

function parsed(text: string | null): SyncFile {
  const result = parseSyncJson(text ?? '');
  if (!result.ok) throw new Error(result.message);
  return result.file;
}

const states = (device: Device) =>
  device.context.db.select().from(tables.cardState).orderBy(tables.cardState.cardId).all();

/** A desktop with a collection of two cards and a phone, after the first sync both ways. */
function pair() {
  const desktop = createDevice(1, 'desktop');
  const phone = createDevice(2, 'android');
  const { folder, sync } = createFolder();
  const collection = createCollection(desktop.context, { name: 'Claude Associate' });
  const source = createSource(desktop.context, {
    url: 'https://course.example/lesson',
    title: 'Prompt caching',
  });
  const [first, second] = createCards(
    desktop.context,
    collection.id,
    [content('What is cached first?'), content('What invalidates the cache?')],
    { sourceId: source.id },
  );
  if (!first || !second) throw new Error('cards were not created');
  ok(sync(desktop));
  ok(sync(phone));
  ok(sync(desktop));
  return { desktop, phone, folder, sync, collection, first, second };
}

describe('syncWithFile: first sync', () => {
  it('writes the file from one device and fills the other from it', () => {
    const desktop = createDevice(1, 'desktop');
    const phone = createDevice(2, 'android');
    const { folder, sync } = createFolder();
    const collection = createCollection(desktop.context, { name: 'Claude Associate' });
    createCards(desktop.context, collection.id, [content('What is cached first?')]);

    const up = ok(sync(desktop));
    expect(up.fileText).not.toBeNull();
    expect(up.pushed).toMatchObject({ collections: 1, cards: 1, devices: 1 });
    expect(up.pulled).toEqual(NO_CHANGES);

    const down = ok(sync(phone));
    expect(down.pulled).toMatchObject({ collections: 1, cards: 1, devices: 1 });
    expect(listCollections(phone.context).map((entry) => entry.name)).toEqual(['Claude Associate']);
    expect(listCards(phone.context, collection.id).map((entry) => entry.question)).toEqual([
      'What is cached first?',
    ]);

    const file = parsed(folder.file);
    expect(file.syncSchemaVersion).toBe(SYNC_SCHEMA_VERSION);
    expect(file.writtenBy).toBe(phone.info.id);
    expect(file.devices.map((entry) => entry.name).sort()).toEqual(['Pixel', 'Windows PC']);
  });

  it('changes nothing and writes nothing when run again', () => {
    const { desktop, phone, folder, sync } = pair();
    const writes = folder.writes;
    const before = readSnapshot(desktop.context);
    for (const device of [desktop, phone, desktop]) {
      const again = ok(sync(device));
      expect(again.fileText).toBeNull();
      expect(again.pulled).toEqual(NO_CHANGES);
      expect(again.statesRebuilt).toBe(0);
    }
    expect(folder.writes).toBe(writes);
    expect(readSnapshot(desktop.context)).toEqual(before);
    expect(readSnapshot(phone.context)).toEqual(before);
  });
});

describe('syncWithFile: what the file holds', () => {
  it('holds the synced records only: no drafts, captures, consents, card states or device settings', () => {
    const { desktop, collection, first, folder, sync } = pair();
    const { db } = desktop.context;
    const now = '2026-12-18T10:00:00.000Z';
    db.insert(tables.captures)
      .values({
        id: `cap_${ulid(1)}`,
        collectionId: collection.id,
        kind: 'paste',
        url: null,
        title: 'SECRET-CAPTURE',
        payload: {
          version: 1,
          kind: 'paste',
          url: null,
          title: 'SECRET-CAPTURE',
          lang: null,
          capturedAt: now,
          frames: [],
          images: [],
          problems: [],
        },
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(tables.drafts)
      .values({
        id: `draft_${ulid(1)}`,
        captureId: `cap_${ulid(1)}`,
        position: 0,
        card: { ...content('SECRET-DRAFT?'), source: { section: '', excerpt: 'x' } },
        decision: 'undecided',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(tables.domainConsents)
      .values({ domain: 'secret-consent.example', confirmedAt: now, robots: null })
      .run();
    db.insert(tables.settings)
      .values({ key: 'ui.theme', value: 'SECRET-SETTING', updatedAt: now })
      .run();
    rateCard(desktop.context, { cardId: first.id, rating: 'Good', deviceId: desktop.info.id });
    ok(sync(desktop));

    const text = folder.file ?? '';
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual([
      'cards',
      'collections',
      'devices',
      'reviewLogs',
      'schedulingParams',
      'sources',
      'studyItems',
      'studyLogs',
      'syncSchemaVersion',
      'writtenAt',
      'writtenBy',
    ]);
    expect(text).not.toMatch(/SECRET|secret-consent|apiKey/);
    // No derived scheduling state: the other device computes it from the review logs.
    expect(text).not.toMatch(/"(stability|due|scheduledDays|lapses|reps)"/);
    expect(parsed(text).reviewLogs).toHaveLength(1);
  });

  it('is not written when a text of this device looks like an API key, and nothing is merged', () => {
    const { desktop, phone, first, sync } = pair();
    updateCard(desktop.context, first.id, content('Edited on the desktop?'));
    ok(sync(desktop));
    createCards(phone.context, first.collectionId, [
      { ...content('Leaky?'), explanation: 'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz012345' },
    ]);
    const before = readSnapshot(phone.context);

    const result = sync(phone);
    expect(result).toMatchObject({ ok: false, reason: 'contains-api-key' });
    if (!result.ok) expect(result.message).not.toContain('sk-ant-');
    expect(readSnapshot(phone.context)).toEqual(before);
    expect(getCard(phone.context, first.id)?.question).toBe('What is cached first?');
  });
});

describe('syncWithFile: edits on two devices', () => {
  it('keeps the later edit of the same card on both devices', () => {
    const { desktop, phone, first, sync } = pair();
    updateCard(desktop.context, first.id, content('Edited on the desktop?'));
    phone.clock.advance(60_000);
    updateCard(phone.context, first.id, content('Edited on the phone?'));

    ok(sync(desktop));
    const onPhone = ok(sync(phone));
    expect(onPhone.pulled.cards).toBe(0);
    expect(onPhone.pushed.cards).toBe(1);
    expect(ok(sync(desktop)).pulled.cards).toBe(1);
    for (const device of [desktop, phone]) {
      expect(getCard(device.context, first.id)?.question).toBe('Edited on the phone?');
    }
    expect(readSnapshot(desktop.context)).toEqual(readSnapshot(phone.context));
  });

  it('lets a wrong clock pick the older edit without breaking anything', () => {
    const { desktop, phone, first, sync } = pair();
    desktop.clock.advance(30 * 60_000);
    updateCard(desktop.context, first.id, content('Edited first, on the desktop?'));
    // The phone edits later in real time, but its clock is an hour behind.
    phone.clock.set('2026-12-18T09:00:00.000Z');
    updateCard(phone.context, first.id, content('Edited later, on the phone?'));
    const stamped = getCard(phone.context, first.id)?.updatedAt ?? '';
    // Even with the clock behind, a write is never dated before the version it replaces.
    expect(stamped > first.updatedAt).toBe(true);

    ok(sync(phone));
    ok(sync(desktop));
    ok(sync(phone));
    const winner = getCard(desktop.context, first.id)?.question;
    expect(winner).toBe('Edited first, on the desktop?');
    expect(getCard(phone.context, first.id)?.question).toBe(winner);
    expect(readSnapshot(desktop.context)).toEqual(readSnapshot(phone.context));
    expect(parseSyncJson(createFolderText(desktop)).ok).toBe(true);
  });

  it('deleted on one device and edited later on the other: the edit wins and the card is back', () => {
    const { desktop, phone, first, sync } = pair();
    deleteCard(desktop.context, first.id);
    phone.clock.advance(60_000);
    updateCard(phone.context, first.id, content('Edited after the deletion?'));
    ok(sync(desktop));
    ok(sync(phone));
    ok(sync(desktop));
    for (const device of [desktop, phone]) {
      expect(getCard(device.context, first.id)?.question).toBe('Edited after the deletion?');
    }
  });

  it('edited on one device and deleted later on the other: the card is deleted on both', () => {
    const { desktop, phone, first, second, collection, sync } = pair();
    updateCard(phone.context, first.id, content('Edited before the deletion?'));
    desktop.clock.advance(60_000);
    deleteCard(desktop.context, first.id);
    ok(sync(phone));
    ok(sync(desktop));
    ok(sync(phone));
    for (const device of [desktop, phone]) {
      expect(getCard(device.context, first.id)).toBeNull();
      expect(listCards(device.context, collection.id).map((entry) => entry.id)).toEqual([
        second.id,
      ]);
    }
    // The deleted card stays in the file, so a third device learns about the deletion.
    const tablet = createDevice(3, 'android');
    ok(sync(tablet));
    expect(getCard(tablet.context, first.id)).toBeNull();
    expect(readSnapshot(tablet.context).cards).toHaveLength(2);
  });

  it('carries a deleted collection, with its cards, to the other device', () => {
    const { desktop, phone, collection, sync } = pair();
    desktop.clock.advance(1000);
    deleteCollection(desktop.context, collection.id);
    ok(sync(desktop));
    ok(sync(phone));
    expect(listCollections(phone.context)).toEqual([]);
    expect(listCards(phone.context, collection.id)).toEqual([]);
  });
});

function createFolderText(device: Device): string {
  const result = syncWithFile(device.context, { target: null, device: device.info });
  if (!result.ok || result.fileText === null) throw new Error('no file text');
  return result.fileText;
}

describe('syncWithFile: reviews', () => {
  it('joins the reviews of both devices and gives both the same schedule', () => {
    const { desktop, phone, first, second, sync } = pair();
    rateCard(desktop.context, { cardId: first.id, rating: 'Good', deviceId: desktop.info.id });
    phone.clock.advance(5 * 60_000);
    rateCard(phone.context, { cardId: first.id, rating: 'Again', deviceId: phone.info.id });
    rateCard(phone.context, { cardId: second.id, rating: 'Easy', deviceId: phone.info.id });

    ok(sync(desktop));
    const onPhone = ok(sync(phone));
    expect(onPhone.pulled.reviewLogs).toBe(1);
    expect(onPhone.pushed.reviewLogs).toBe(2);
    expect(onPhone.statesRebuilt).toBe(1);
    const onDesktop = ok(sync(desktop));
    expect(onDesktop.pulled.reviewLogs).toBe(2);
    expect(onDesktop.statesRebuilt).toBe(2);

    expect(listReviewLogs(desktop.context, first.id).map((log) => log.rating)).toEqual([
      'Good',
      'Again',
    ]);
    expect(listReviewLogs(phone.context, first.id)).toEqual(
      listReviewLogs(desktop.context, first.id),
    );
    expect(states(desktop)).toHaveLength(2);
    expect(states(phone)).toEqual(states(desktop));
    expect(getCardSchedule(phone.context, first.id)?.reps).toBe(2);
  });

  it('keeps the reviews of a card that the other device deleted', () => {
    const { desktop, phone, first, sync } = pair();
    rateCard(phone.context, { cardId: first.id, rating: 'Good', deviceId: phone.info.id });
    desktop.clock.advance(60_000);
    deleteCard(desktop.context, first.id);
    ok(sync(desktop));
    ok(sync(phone));
    ok(sync(desktop));
    expect(getCard(phone.context, first.id)).toBeNull();
    expect(listReviewLogs(desktop.context, first.id)).toHaveLength(1);
    expect(readSnapshot(desktop.context)).toEqual(readSnapshot(phone.context));
  });

  it('carries new scheduling parameters over and recomputes the schedules with them', () => {
    const { desktop, phone, first, sync } = pair();
    rateCard(phone.context, { cardId: first.id, rating: 'Good', deviceId: phone.info.id });
    phone.clock.advance(60_000);
    rateCard(phone.context, { cardId: first.id, rating: 'Good', deviceId: phone.info.id });
    ok(sync(phone));
    ok(sync(desktop));
    const before = getCardSchedule(phone.context, first.id);

    desktop.clock.advance(120_000);
    saveSchedulingParams(desktop.context, { ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 0.75 });
    ok(sync(desktop));
    const onPhone = ok(sync(phone));
    expect(onPhone.paramsChanged).toBe(true);
    expect(onPhone.statesRebuilt).toBe(1);
    expect(loadSchedulingParams(phone.context).desiredRetention).toBe(0.75);
    expect(states(phone)).toEqual(states(desktop));
    expect(getCardSchedule(phone.context, first.id)?.due).not.toBe(before?.due);
  });

  it('does not let the defaults of a new device replace parameters that were chosen', () => {
    const desktop = createDevice(1, 'desktop');
    const { sync } = createFolder();
    saveSchedulingParams(desktop.context, { ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 0.8 });
    ok(sync(desktop));

    // The phone is set up a day later, and reading the parameters stores the defaults there.
    const phone = createDevice(2, 'android');
    phone.clock.advance(24 * 60 * 60_000);
    expect(loadSchedulingParams(phone.context).desiredRetention).toBe(0.9);
    ok(sync(phone));
    ok(sync(desktop));
    expect(loadSchedulingParams(phone.context).desiredRetention).toBe(0.8);
    expect(loadSchedulingParams(desktop.context).desiredRetention).toBe(0.8);
  });
});

describe('syncWithFile: other files in the folder', () => {
  it('merges a conflict copy and a duplicate, and leaves out a file that is not valid', () => {
    const { desktop, phone, first, second, folder, sync } = pair();
    // Both devices write while offline: the cloud provider keeps one file and makes a copy.
    const base = folder.file;
    updateCard(desktop.context, first.id, content('Desktop edit while offline?'));
    ok(sync(desktop));
    const desktopFile = folder.file ?? '';
    folder.file = base;
    phone.clock.advance(60_000);
    updateCard(phone.context, second.id, content('Phone edit while offline?'));
    ok(sync(phone));

    const result = ok(
      sync(desktop, [
        { name: 'jade-sync (conflict copy).json', text: desktopFile },
        { name: 'jade-sync (1).json', text: folder.file ?? '' },
        { name: 'notes.json', text: '{"hello":"world"}' },
        { name: 'broken.json', text: '{' },
      ]),
    );
    expect(result.skipped).toEqual([
      { name: 'notes.json', problem: 'invalid' },
      { name: 'broken.json', problem: 'not-json' },
    ]);
    ok(sync(phone, [{ name: 'jade-sync (conflict copy).json', text: desktopFile }]));
    for (const device of [desktop, phone]) {
      expect(getCard(device.context, first.id)?.question).toBe('Desktop edit while offline?');
      expect(getCard(device.context, second.id)?.question).toBe('Phone edit while offline?');
    }
    expect(readSnapshot(desktop.context)).toEqual(readSnapshot(phone.context));
  });
});

describe('syncWithFile: card media (ADR 030)', () => {
  const file: MediaFile = {
    kind: 'file',
    format: 'mp3',
    sha256: 'ab'.repeat(32),
    bytes: 1200,
    name: 'word.mp3',
  };
  const link = { kind: 'link' as const, url: 'https://youtu.be/dQw4w9WgXcQ' };

  it('carries what a card says about its media, and its removal', () => {
    const { desktop, phone, sync, first } = pair();
    setCardMedia(desktop.context, first.id, 'question', file);
    setCardMedia(desktop.context, first.id, 'explanation', link);
    ok(sync(desktop));
    ok(sync(phone));
    expect(getCard(phone.context, first.id)?.media).toEqual({ question: file, explanation: link });

    phone.clock.advance(60_000);
    setCardMedia(phone.context, first.id, 'question', null);
    ok(sync(phone));
    ok(sync(desktop));
    expect(getCard(desktop.context, first.id)?.media).toEqual({
      question: null,
      explanation: link,
    });
    expect(readSnapshot(desktop.context)).toEqual(readSnapshot(phone.context));
  });

  it('reads a file written before cards had media', () => {
    const { phone, folder, first } = pair();
    const old = JSON.parse(folder.file ?? '') as {
      syncSchemaVersion: number;
      cards: Record<string, unknown>[];
    };
    old.syncSchemaVersion = 1;
    for (const card of old.cards) delete card.media;
    const result = syncWithFile(phone.context, { target: JSON.stringify(old), device: phone.info });
    expect(result.ok).toBe(true);
    expect(getCard(phone.context, first.id)?.media).toEqual({ question: null, explanation: null });
    // What this device writes back is the current format.
    if (result.ok && result.fileText !== null) {
      expect(parsed(result.fileText).syncSchemaVersion).toBe(SYNC_SCHEMA_VERSION);
    }
  });
});

describe('syncWithFile: files that are refused', () => {
  function refusedWith(text: string) {
    const { phone, first } = pair();
    updateCard(phone.context, first.id, content('Local edit?'));
    const before = readSnapshot(phone.context);
    const result = syncWithFile(phone.context, { target: text, device: phone.info });
    expect(readSnapshot(phone.context)).toEqual(before);
    if (result.ok) throw new Error('the file was accepted');
    return result;
  }

  function validFile(): Record<string, unknown> {
    const { folder } = pair();
    return JSON.parse(folder.file ?? '') as Record<string, unknown>;
  }

  it('refuses a file from a newer version of the app, and writes nothing', () => {
    const result = refusedWith(JSON.stringify({ ...validFile(), syncSchemaVersion: 3, extra: [] }));
    expect(result.reason).toBe('newer-version');
    expect(result.message).toMatch(/newer version of the app/);
    expect('fileText' in result).toBe(false);
  });

  it('refuses text that is not JSON', () => {
    expect(refusedWith('<html>Sign in to your cloud drive</html>').reason).toBe('not-json');
    expect(refusedWith('').reason).toBe('not-json');
  });

  it('refuses a file with one record that is not valid, saying where and not what', () => {
    const file = validFile();
    const cards = file.cards as Record<string, unknown>[];
    cards[1] = { ...cards[1], question: '', explanation: 'PRIVATE-TEXT' };
    const result = refusedWith(JSON.stringify(file));
    expect(result.reason).toBe('invalid');
    expect(result.issues).toEqual(['cards[1].question: must not be blank']);
    expect(JSON.stringify(result)).not.toContain('PRIVATE-TEXT');
  });

  it('refuses a file whose records point at records that are not in it', () => {
    const file = validFile();
    const result = refusedWith(JSON.stringify({ ...file, collections: [] }));
    expect(result.reason).toBe('invalid');
    expect(result.issues[0]).toBe(
      'cards[0].collectionId: refers to a collection that is not in the file',
    );

    const logs = [
      {
        id: `rev_${ulid(9)}`,
        cardId: `card_${ulid(9)}`,
        rating: 'Good',
        reviewedAt: '2026-12-18T10:00:00.000Z',
        deviceId: `dev_${ulid(1)}`,
      },
    ];
    expect(refusedWith(JSON.stringify({ ...file, reviewLogs: logs })).issues).toEqual([
      'reviewLogs[0].cardId: refers to a card that is not in the file',
    ]);
  });

  it('refuses a file with the wrong shape or an older version number', () => {
    expect(refusedWith('{"hello":"world"}').reason).toBe('invalid');
    expect(refusedWith('[]').reason).toBe('invalid');
    expect(refusedWith(JSON.stringify({ ...validFile(), syncSchemaVersion: 0 })).reason).toBe(
      'invalid',
    );
  });

  it('drops fields the format does not define instead of storing them', () => {
    const { phone, folder } = pair();
    const file = JSON.parse(folder.file ?? '') as Record<string, unknown>;
    const collections = file.collections as Record<string, unknown>[];
    collections[0] = { ...collections[0], apiKey: 'not-part-of-the-format' };
    const result = ok(
      syncWithFile(phone.context, {
        target: JSON.stringify({ ...file, apiKey: 'not-part-of-the-format' }),
        device: phone.info,
      }),
    );
    expect(result.pulled.collections).toBe(0);
    expect(JSON.stringify(readSnapshot(phone.context))).not.toContain('not-part-of-the-format');
  });

  it('refuses a device id that is not one', () => {
    const { phone } = pair();
    expect(() =>
      syncWithFile(phone.context, { target: null, device: { ...phone.info, id: 'my-phone' } }),
    ).toThrow();
  });
});

describe('syncWithFile: study records (ADR 026)', () => {
  const NOTE = { text: 'Read chapter 3', color: 'yellow', order: 1, collectionId: null } as const;

  it('carries notes and session logs to the other device, and the later edit of a note wins', () => {
    const { desktop, phone, sync } = pair();
    const note = createStudyItem(desktop.context, 'note', NOTE);
    const session = appendStudyLog(desktop.context, {
      kind: 'pomodoro',
      data: { minutes: 25, collectionId: null },
      deviceId: desktop.info.id,
    });
    ok(sync(desktop));
    const pulled = ok(sync(phone)).pulled;

    expect(pulled.studyItems).toBe(1);
    expect(pulled.studyLogs).toBe(1);
    expect(listStudyItems(phone.context, 'note')).toEqual([note]);
    expect(listStudyLogs(phone.context, 'pomodoro')).toEqual([session]);

    phone.clock.advance(60_000);
    const edited = updateStudyItem(phone.context, 'note', note.id, { ...NOTE, text: 'Done' });
    ok(sync(phone));
    ok(sync(desktop));
    expect(listStudyItems(desktop.context, 'note')).toEqual([edited]);

    desktop.clock.advance(120_000);
    deleteStudyItem(desktop.context, 'note', note.id);
    ok(sync(desktop));
    ok(sync(phone));
    expect(listStudyItems(phone.context, 'note')).toEqual([]);
  });

  it('carries a saved playlist to the other device, and its removal (ADR 031)', () => {
    const { desktop, phone, sync } = pair();
    const saved = savePlaylist(desktop.context, {
      address: 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS',
      title: 'Deep focus',
    });
    if (!saved.ok) throw new Error(saved.message);
    ok(sync(desktop));
    ok(sync(phone));
    expect(listPlaylists(phone.context)).toEqual([saved.playlist]);

    phone.clock.advance(60_000);
    removePlaylist(phone.context, saved.playlist.id);
    ok(sync(phone));
    ok(sync(desktop));
    expect(listPlaylists(desktop.context)).toEqual([]);
  });

  it('refuses a saved playlist whose address is not one the app builds', () => {
    const { desktop, sync } = pair();
    const saved = savePlaylist(desktop.context, { address: 'https://youtu.be/jfKfPfyJRdk' });
    if (!saved.ok) throw new Error(saved.message);
    const written = ok(sync(desktop)).fileText ?? '';
    const tampered = written.replace(
      'https://music.youtube.com/watch?v=jfKfPfyJRdk',
      'https://example.org/watch?v=jfKfPfyJRdk',
    );
    expect(tampered).not.toBe(written);
    expect(parseSyncJson(tampered).ok).toBe(false);
    expect(parseSyncJson(written).ok).toBe(true);
  });

  it('joins the session logs of both devices', () => {
    const { desktop, phone, sync } = pair();
    const log = (device: Device, minutes: number) =>
      appendStudyLog(device.context, {
        kind: 'pomodoro',
        data: { minutes, collectionId: null },
        deviceId: device.info.id,
      });
    log(desktop, 25);
    log(phone, 50);
    ok(sync(desktop));
    ok(sync(phone));
    ok(sync(desktop));

    const minutes = (device: Device) =>
      listStudyLogs(device.context, 'pomodoro')
        .map((entry) => entry.data.minutes)
        .sort();
    expect(minutes(desktop)).toEqual([25, 50]);
    expect(minutes(phone)).toEqual([25, 50]);
  });

  it('reads a file written before the study records as having none', () => {
    const { desktop, folder } = pair();
    createStudyItem(desktop.context, 'note', NOTE);
    const old = JSON.parse(folder.file ?? '') as Record<string, unknown>;
    delete old['studyItems'];
    delete old['studyLogs'];

    const file = parsed(JSON.stringify(old));
    expect(file.studyItems).toEqual([]);
    expect(file.studyLogs).toEqual([]);
    // The note of this device is still here after merging the older file.
    const result = ok(
      syncWithFile(desktop.context, { target: JSON.stringify(old), device: desktop.info }),
    );
    expect(result.pushed.studyItems).toBe(1);
    expect(listStudyItems(desktop.context, 'note')).toHaveLength(1);
  });

  it('refuses a file with a study record that is not valid', () => {
    const { desktop, folder } = pair();
    const file = JSON.parse(folder.file ?? '') as Record<string, unknown>;
    file['studyItems'] = [
      {
        id: `item_${ulid(7)}`,
        kind: 'note',
        data: { text: 'x', color: 'teal', order: 1, collectionId: null },
        createdAt: '2026-12-19T10:00:00.000Z',
        updatedAt: '2026-12-19T10:00:00.000Z',
        deletedAt: null,
      },
    ];
    const result = syncWithFile(desktop.context, {
      target: JSON.stringify(file),
      device: desktop.info,
    });
    expect(result.ok).toBe(false);
    expect(listStudyItems(desktop.context, 'note')).toEqual([]);
  });
});
