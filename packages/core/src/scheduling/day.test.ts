import { describe, expect, it } from 'vitest';

import { endOfLocalDay } from './day';

describe('endOfLocalDay', () => {
  it('gives the next local midnight west of UTC', () => {
    // UTC-3: local midnight is 03:00 UTC.
    const end = (iso: string) => endOfLocalDay(new Date(iso), 180).toISOString();
    expect(end('2026-12-18T10:00:00.000Z')).toBe('2026-12-19T03:00:00.000Z');
    expect(end('2026-12-19T02:59:59.999Z')).toBe('2026-12-19T03:00:00.000Z');
    expect(end('2026-12-19T03:00:00.000Z')).toBe('2026-12-20T03:00:00.000Z');
  });

  it('gives the next local midnight east of UTC', () => {
    // UTC+9: local midnight is 15:00 UTC.
    const end = (iso: string) => endOfLocalDay(new Date(iso), -540).toISOString();
    expect(end('2026-12-18T10:00:00.000Z')).toBe('2026-12-18T15:00:00.000Z');
    expect(end('2026-12-18T15:00:00.000Z')).toBe('2026-12-19T15:00:00.000Z');
  });

  it('uses the time zone of the device by default', () => {
    const now = new Date('2026-12-18T10:00:00.000Z');
    const end = endOfLocalDay(now);
    expect(end.getTime()).toBeGreaterThan(now.getTime());
    expect(end.getTime() - now.getTime()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
    expect([end.getHours(), end.getMinutes(), end.getSeconds()]).toEqual([0, 0, 0]);
  });
});
