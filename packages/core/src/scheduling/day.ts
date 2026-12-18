const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * The end of the local day that contains `now`: the next local midnight.
 *
 * `timezoneOffsetMinutes` has the meaning of `Date.prototype.getTimezoneOffset` (UTC minus local
 * time, in minutes) and defaults to the time zone of the device.
 */
export function endOfLocalDay(
  now: Date,
  timezoneOffsetMinutes: number = now.getTimezoneOffset(),
): Date {
  const offsetMs = timezoneOffsetMinutes * MINUTE_MS;
  const localMs = now.getTime() - offsetMs;
  const nextLocalMidnight = (Math.floor(localMs / DAY_MS) + 1) * DAY_MS;
  return new Date(nextLocalMidnight + offsetMs);
}
