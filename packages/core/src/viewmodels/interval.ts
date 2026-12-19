import { coreMessages, formatNumber } from '../i18n/index';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A short label for the time from `from` to `to`, as shown on the rating buttons: "<1m", "10m",
 * "2h", "3d", "2mo", "1.5y".
 */
export function describeInterval(from: string | Date, to: string | Date): string {
  const ms = Math.max(0, new Date(to).getTime() - new Date(from).getTime());
  const say = coreMessages().interval;
  if (ms < MINUTE) return say({ unit: 'lt-minute', value: '' });
  if (ms < HOUR) return say({ unit: 'm', value: String(Math.round(ms / MINUTE)) });
  if (ms < DAY) return say({ unit: 'h', value: String(Math.round(ms / HOUR)) });
  const days = ms / DAY;
  if (days < 30.5) return say({ unit: 'd', value: String(Math.round(days)) });
  if (days < 365) return say({ unit: 'mo', value: String(Math.round(days / 30.4375)) });
  const years = Math.round((days / 365.25) * 10) / 10;
  return say({ unit: 'y', value: formatNumber(years) });
}
