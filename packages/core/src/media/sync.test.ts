import { describe, expect, it } from 'vitest';

import { createCards, deleteCard } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import type { CardContent } from '../schema/card';
import type { MediaFile } from '../schema/media';
import { mediaFileName } from '../schema/media';
import { createTestDatabase } from '../testing/db';
import { makeMediaBytes, ulid } from '../testing/fixtures';
import type { ThisDevice } from '../sync/store';
import {
  createFolderSyncer,
  getSyncStatus,
  setSyncFolder,
  type SyncFolderAccess,
} from '../viewmodels/sync-folder';
import { saveCardMedia } from '../viewmodels/card-media';
import { attachMediaFile, createMemoryMediaStore } from './files';
import { syncMediaFiles, type SyncMediaAccess } from './sync';

const FOLDER = '/drive/Jade';

function content(question: string): CardContent {
  return {
    question,
    options: [
      { id: 'a', text: 'Hear' },
      { id: 'b', text: 'Here' },
    ],
    correctOptionIds: ['a'],
    explanation: 'The verb.',
    source: { url: null, section: '', excerpt: '' },
    tags: [],
  };
}

/** The sync folder of a cloud drive: the sync files and the `media` subfolder. */
function cloudFolder() {
  const texts = new Map<string, string>();
  const media = new Map<string, Uint8Array>();
  const access: SyncFolderAccess = {
    list: () => Promise.resolve([...texts].map(([name, text]) => ({ name, text }))),
    write: (_folder, name, text) => {
      texts.set(name, text);
      return Promise.resolve();
    },
  };
  const state = { failRead: false, failList: false };
  const mediaAccess: SyncMediaAccess = {
    list: () =>
      state.failList
        ? Promise.reject(new Error('offline'))
        : Promise.resolve([...media].map(([name, bytes]) => ({ name, bytes: bytes.length }))),
    read: (_folder, name) => {
      const bytes = media.get(name);
      return bytes && !state.failRead
        ? Promise.resolve(bytes)
        : Promise.reject(new Error('cannot read'));
    },
    write: (_folder, name, bytes) => {
      media.set(name, bytes);
      return Promise.resolve();
    },
  };
  return { texts, media, access, mediaAccess, state };
}

function device(number: number, cloud: ReturnType<typeof cloudFolder>) {
  const database = createTestDatabase({ randomStart: number * 1_000_000 });
  const info: ThisDevice = { id: `dev_${ulid(number)}`, name: 'Device', platform: 'desktop' };
  const store = createMemoryMediaStore();
  setSyncFolder(database.context, FOLDER);
  const syncer = createFolderSyncer({
    context: database.context,
    device: info,
    access: cloud.access,
    media: { access: cloud.mediaAccess, store },
    describeError: () => 'The folder cannot be read.',
  });
  const message = () => getSyncStatus(database.context, info.id).lastSync?.message ?? '';
  return { ...database, info, store, syncer, message };
}

async function cardWithAudio(
  target: ReturnType<typeof device>,
  seed: number,
): Promise<{ file: MediaFile; cardId: string }> {
  const collection = createCollection(target.context, { name: `Listening ${String(seed)}` });
  const [card] = createCards(target.context, collection.id, [content('Which word is said?')]);
  if (!card) throw new Error('the card was not created');
  const attached = await attachMediaFile(target.store, {
    name: 'word.mp3',
    bytes: makeMediaBytes('mp3', seed, 4096),
  });
  if (!attached.ok) throw new Error(attached.message);
  const saved = await saveCardMedia(target.context, target.store, {
    cardId: card.id,
    side: 'question',
    media: attached.media,
  });
  if (!saved.ok) throw new Error(saved.message);
  return { file: attached.media, cardId: card.id };
}

describe('media files in the sync folder', () => {
  it('carries a file from the device that attached it to the other', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    const phone = device(2, cloud);
    const { file } = await cardWithAudio(desktop, 1);

    await desktop.syncer.run();
    expect([...cloud.media.keys()]).toEqual([mediaFileName(file)]);
    expect(desktop.message()).toContain('Sent 1 media file.');

    await phone.syncer.run();
    expect(await phone.store.has(file)).toBe(true);
    expect(await phone.store.read(file)).toEqual(await desktop.store.read(file));
    expect(phone.message()).toContain('Received 1 media file.');

    // Nothing more to do on either side.
    await desktop.syncer.run();
    await phone.syncer.run();
    expect(desktop.message()).not.toContain('media');
    expect(phone.message()).not.toContain('media');
  });

  it('waits for a file that is not whole in the folder yet, and takes it once it is', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    const phone = device(2, cloud);
    const { file } = await cardWithAudio(desktop, 2);
    await desktop.syncer.run();
    const whole = cloud.media.get(mediaFileName(file));
    if (!whole) throw new Error('the file was not sent');

    // The provider has only uploaded a part: the length is not the one the card says.
    cloud.media.set(mediaFileName(file), whole.subarray(0, 1000));
    await phone.syncer.run();
    expect(await phone.store.has(file)).toBe(false);
    expect(phone.message()).toContain('1 media file of the cards is not in the folder yet.');

    // The right length with other bytes is not the file either.
    const wrong = whole.slice();
    wrong[2000] = (wrong[2000] ?? 0) ^ 0xff;
    cloud.media.set(mediaFileName(file), wrong);
    await phone.syncer.run();
    expect(await phone.store.has(file)).toBe(false);

    cloud.media.set(mediaFileName(file), whole);
    await phone.syncer.run();
    expect(await phone.store.has(file)).toBe(true);
  });

  it('puts a file back when the subfolder was emptied, from any device that has it', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    const phone = device(2, cloud);
    const { file } = await cardWithAudio(desktop, 3);
    await desktop.syncer.run();
    await phone.syncer.run();

    cloud.media.clear();
    await phone.syncer.run();
    expect([...cloud.media.keys()]).toEqual([mediaFileName(file)]);
  });

  it('writes a file again over a copy of another length left by a failed upload', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    const phone = device(2, cloud);
    const { file } = await cardWithAudio(desktop, 6);
    await desktop.syncer.run();
    const whole = cloud.media.get(mediaFileName(file));
    if (!whole) throw new Error('the file was not sent');

    cloud.media.set(mediaFileName(file), whole.subarray(0, 1000));
    await desktop.syncer.run();
    expect(cloud.media.get(mediaFileName(file))).toEqual(whole);
    expect(desktop.message()).toContain('Sent 1 media file.');

    await phone.syncer.run();
    expect(await phone.store.has(file)).toBe(true);
  });

  it('leaves the files of deleted cards alone and never removes from the folder', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    const { file, cardId } = await cardWithAudio(desktop, 4);
    await desktop.syncer.run();
    cloud.media.set('notes.txt', new Uint8Array([1, 2, 3]));
    deleteCard(desktop.context, cardId);

    const counts = await syncMediaFiles(desktop.context, {
      folder: FOLDER,
      access: cloud.mediaAccess,
      store: desktop.store,
    });
    expect(counts).toEqual({ received: 0, sent: 0, waiting: 0 });
    expect([...cloud.media.keys()].sort()).toEqual([mediaFileName(file), 'notes.txt'].sort());
  });

  it('keeps the data sync when the media cannot be copied', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    const phone = device(2, cloud);
    const { file } = await cardWithAudio(desktop, 5);
    await desktop.syncer.run();

    cloud.state.failRead = true;
    await phone.syncer.run();
    expect(getSyncStatus(phone.context, phone.info.id).lastSync?.ok).toBe(true);
    expect(phone.message()).toContain('1 media file of the cards is not in the folder yet.');

    cloud.state.failRead = false;
    cloud.state.failList = true;
    await phone.syncer.run();
    expect(getSyncStatus(phone.context, phone.info.id).lastSync?.ok).toBe(true);
    expect(phone.message()).toContain('The media files could not be copied this time.');

    cloud.state.failList = false;
    await phone.syncer.run();
    expect(await phone.store.has(file)).toBe(true);
  });

  it('does not ask the folder for anything when no card has a media file', async () => {
    const cloud = cloudFolder();
    const desktop = device(1, cloud);
    cloud.state.failList = true;
    createCollection(desktop.context, { name: 'Plain' });
    await desktop.syncer.run();
    expect(desktop.message()).not.toContain('media');
  });
});
