import { klDateKey, klInstant } from "../../../../core/time/kl-date";

/**
 * Day bounds for the console links queue date-range filters.
 *
 * The controls are native `<input type="date">` (value `YYYY-MM-DD`, the same "Occurred between"
 * pattern as the spotting console). The picked day is a Kuala Lumpur calendar day for every admin,
 * whatever zone their browser is in. The backend's `socialMediaLinks` resolver takes
 * `occurredAfter`/`occurredBefore` as `DateTime`, compares them as given
 * (`get_social_media_links` is a bare `queryset.filter(occurred_at__gte=…)`), and reads a naive
 * string as Kuala Lumpur wall time (`USE_TZ = False`). So each bound is the naive string of the
 * day's first or last moment. No `Date` is built and no offset is added, so nothing in the
 * browser's zone can move the window.
 *
 * `new Date("<day>T00:00:00").toISOString()` would read the day in the browser's zone and send
 * another window to every admin outside UTC+8 (a UTC browser's "24 October" would start at
 * 08:00 Kuala Lumpur time and run into the 25th).
 */

/**
 * The picked value when it is a real `YYYY-MM-DD` day, else `undefined`. A real day reads back as
 * itself; an impossible one (`2026-02-30`), a time or a zone does not.
 */
function pickedDay(value: string): string | undefined {
  const instant = klInstant(value);
  return !Number.isNaN(instant) && klDateKey(instant) === value ? value : undefined;
}

/** Start of the picked Kuala Lumpur day (00:00:00), for `occurredAfter`. */
export function dateInputToIsoStart(value: string): string | undefined {
  const day = pickedDay(value);
  return day === undefined ? undefined : `${day}T00:00:00`;
}

/**
 * End of the picked Kuala Lumpur day, to the last microsecond the API stores, so a `to` date is
 * inclusive.
 */
export function dateInputToIsoEnd(value: string): string | undefined {
  const day = pickedDay(value);
  return day === undefined ? undefined : `${day}T23:59:59.999999`;
}
