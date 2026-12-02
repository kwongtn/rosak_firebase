import { klDateKey, klInstant } from "../../../core/time/kl-date";

/** A date-only value (`2026-10-01`): a Kuala Lumpur calendar day with no time of day to measure. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * "X Years Y Months Z Days ago" — calendar-accurate (not a flat /365 or /30 division), and only
 * as granular as needed: a leading zero unit is dropped (e.g. "5 Days ago" with no "0 Months").
 *
 * Anchored to Kuala Lumpur, like every backend timestamp: the past instant is `klInstant(iso)` (a
 * naive wall time is KL, a date-only value is KL midnight) and both calendar days are the KL days of
 * now and of that instant. Nothing reads the process zone, so the text is the same on the UTC SSR
 * server and in a browser anywhere.
 *
 * Anything under a day is measured from the real elapsed time instead of calendar days, so a live
 * feed reads "5 minutes ago" / "3 hours ago" rather than "today". A date-only value has no time of
 * day, so it is always counted in calendar days: "Today", "1 Day ago", "5 Days ago". A future
 * timestamp (clock skew) or an unparseable one clamps to the freshest string ("Today" for a
 * date-only value) — never a negative or NaN age.
 */
export function humanizeSince(iso: string): string {
  const nowMs = Date.now();
  const pastMs = klInstant(iso);
  const elapsedMs = nowMs - pastMs;
  const dateOnly = DATE_ONLY.test(iso);

  if (!Number.isFinite(elapsedMs) || (!dateOnly && elapsedMs < 60_000)) {
    return "less than a minute ago";
  }

  if (!dateOnly) {
    const minutes = Math.floor(elapsedMs / 60_000);
    if (minutes < 60) {
      return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
    }

    const hours = Math.floor(elapsedMs / 3_600_000);
    if (hours < 24) {
      return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    }
  }

  const nowKey = klDateKey(nowMs);
  const pastKey = klDateKey(pastMs);
  // The same Kuala Lumpur day, or a future date-only value: no calendar unit to print.
  if (pastKey >= nowKey) {
    return "Today";
  }

  const [nowYear, nowMonth, nowDay] = nowKey.split("-").map(Number);
  const [pastYear, pastMonth, pastDay] = pastKey.split("-").map(Number);
  let years = nowYear - pastYear;
  let months = nowMonth - pastMonth;
  let days = nowDay - pastDay;

  if (days < 0) {
    months -= 1;
    // Day 0 of this month is the last day of the previous one (`nowMonth` is 1-based here).
    days += new Date(Date.UTC(nowYear, nowMonth - 1, 0)).getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} Year${years === 1 ? "" : "s"}`);
  if (months > 0) parts.push(`${months} Month${months === 1 ? "" : "s"}`);
  if (days > 0) parts.push(`${days} Day${days === 1 ? "" : "s"}`);

  return `${parts.join(" ")} ago`;
}
