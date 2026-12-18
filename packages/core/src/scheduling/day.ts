const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * The end of the local day that contains `now`: the next local midnight.
 *
 * Without an offset, the time zone of the device is used, with its rules: a change of offset
 * before midnight (daylight saving time) is taken into account. With `timezoneOffsetMinutes`,
 * which has the meaning of `Date.prototype.getTimezoneOffset` (UTC minus local time, in minutes),
 * the offset is fixed.
 */
export function endOfLocalDay(now: Date, timezoneOffsetMinutes?: number): Date {
  if (timezoneOffsetMinutes === undefined) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  }
  const offsetMs = timezoneOffsetMinutes * MINUTE_MS;
  const localMs = now.getTime() - offsetMs;
  const nextLocalMidnight = (Math.floor(localMs / DAY_MS) + 1) * DAY_MS;
  return new Date(nextLocalMidnight + offsetMs);
}
