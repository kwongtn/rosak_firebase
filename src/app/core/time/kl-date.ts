/** Malaysia has no DST, so Asia/Kuala_Lumpur is a fixed UTC+8. */
const KL_OFFSET_MS = 8 * 3_600_000;

/**
 * Every shape a backend datetime comes in, one capture per part: `YYYY-MM-DD`, then optionally
 * `THH:mm[:ss[.fraction]]` and a zone (`Z`, or `±hh[[:]mm]`). A date-only value takes no zone.
 */
const BACKEND_DATETIME =
  /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-]\d{2})(?::?(\d{2}))?)?)?$/;

/**
 * Epoch milliseconds of a backend value, read in the Asia/Kuala_Lumpur frame the API writes in. A
 * naive `YYYY-MM-DDTHH:mm[:ss[.fraction]]` (what Strawberry sends for every `DateTime`) is KL wall
 * clock, so it resolves at +08:00; the fraction is cut to milliseconds, since the API sends 6-digit
 * microseconds. A date-only `YYYY-MM-DD` is midnight KL. A string that carries `Z` or an offset
 * (an AI extraction's `+08:00`, a `toISOString()`) keeps it. Anything else, including a date-only
 * value with a zone, returns `NaN`.
 *
 * Never `new Date(naive)` or `Date.parse(naive)`: they read a naive string in the process zone, so
 * the instant is off by that zone's distance from KL (8 h on the UTC SSR server) and every "x ago",
 * elapsed time and window built on it differs between server and browser. Here the answer is the
 * same in every zone, DST ones included, because the instant is composed from the string's own
 * fields and an explicit offset, never from the process zone's rules.
 *
 * `NaN` is the unparseable signal, as with `Date.parse`: check it before handing the result to
 * `klDateKey` or `klDateTimeLocal`, which throw a `RangeError` on it.
 */
export function klInstant(value: string): number {
  const match = BACKEND_DATETIME.exec(value);
  if (!match) {
    return NaN;
  }
  const [, day, hm = "00:00", sec = "00", fraction = "", utc, hh, mm = "00"] = match;
  const zone = utc ?? (hh === undefined ? "+08:00" : `${hh}:${mm}`);
  // Date.parse gets the one form every engine accepts: ES `.sss` milliseconds and `Z` or `±hh:mm`.
  return Date.parse(`${day}T${hm}:${sec}.${fraction.padEnd(3, "0").slice(0, 3)}${zone}`);
}

/**
 * `YYYY-MM-DDTHH:mm` of an instant on the Asia/Kuala_Lumpur wall clock: the value of a
 * `datetime-local` control, and a naive `DateTime` string the backend stores as given (it reads
 * naive values as KL). Seconds and below are dropped, not rounded, so a minute never shows early.
 * Same +8 h shift as `klDateKey`, so the SSR server and a browser in any zone print the same.
 * `now` must be a real instant: a `NaN` (an unparseable `klInstant`) throws a `RangeError`.
 */
export function klDateTimeLocal(now: number = Date.now()): string {
  return new Date(now + KL_OFFSET_MS).toISOString().slice(0, 16);
}

/**
 * `YYYY-MM-DD` of an instant on the Asia/Kuala_Lumpur wall clock — the frame every backend
 * datetime is in (`USE_TZ = False`, `TIME_ZONE = Asia/Kuala_Lumpur`). Shifts by the fixed +8 h and
 * reads the UTC fields, so the answer is identical whatever zone the process runs in (the UTC SSR
 * server, a Malaysian browser, a roaming rider's browser): "today" never differs between server and
 * client, and never lags a day behind between 00:00 and 08:00 MYT the way a UTC date does.
 */
export function klDateKey(now: number = Date.now()): string {
  return new Date(now + KL_OFFSET_MS).toISOString().slice(0, 10);
}
