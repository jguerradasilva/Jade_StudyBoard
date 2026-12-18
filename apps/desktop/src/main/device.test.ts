import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readOrCreateDeviceId } from './device';

const FIRST = 'dev_01JF0000000000000000000001';
const SECOND = 'dev_01JF0000000000000000000002';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'jade-device-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('readOrCreateDeviceId', () => {
  it('makes an id on the first run and gives the same one afterwards', () => {
    const file = join(directory, 'nested', 'device.json');
    expect(readOrCreateDeviceId(file, () => FIRST)).toBe(FIRST);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ deviceId: FIRST });
    expect(readOrCreateDeviceId(file, () => SECOND)).toBe(FIRST);
  });

  it('replaces a file that does not hold a device id', () => {
    const file = join(directory, 'device.json');
    for (const content of ['', 'not json', '{"deviceId":"card_01JF0000000000000000000001"}']) {
      writeFileSync(file, content);
      expect(readOrCreateDeviceId(file, () => SECOND)).toBe(SECOND);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ deviceId: SECOND });
    }
  });

  it('refuses to store something that is not a device id', () => {
    const file = join(directory, 'device.json');
    expect(() => readOrCreateDeviceId(file, () => 'laptop')).toThrow();
  });
});
