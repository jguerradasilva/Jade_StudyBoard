const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A short label for the time from `from` to `to`, as shown on the rating buttons: "<1m", "10m",
 * "2h", "3d", "2mo", "1.5y".
 */
export function describeInterval(from: string | Date, to: string | Date): string {
  const ms = Math.max(0, new Date(to).getTime() - new Date(from).getTime());
  if (ms < MINUTE) return '<1m';
  if (ms < HOUR) return `${String(Math.round(ms / MINUTE))}m`;
  if (ms < DAY) return `${String(Math.round(ms / HOUR))}h`;
  const days = ms / DAY;
  if (days < 30.5) return `${String(Math.round(days))}d`;
  if (days < 365) return `${String(Math.round(days / 30.4375))}mo`;
  const years = Math.round((days / 365.25) * 10) / 10;
  return `${String(years)}y`;
}
