import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mytInstant, naiveMyt, SPEC_ZONES } from "../../../../testing/naive-myt";
import { humanizeSince } from "./humanize-since.util";

// Noon in Kuala Lumpur, not the host's: the text under test counts Kuala Lumpur days, and a
// host-local noon can be a different one there (New York noon is 00:00 on the 19th in Kuala Lumpur).
const NOW = mytInstant("2026-08-18", "12:00:00");

/** An ISO timestamp `ms` before NOW — built from the same clock, so it is timezone-independent. */
function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString();
}

describe("humanizeSince", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should return 'less than a minute ago' for the current time and anything under 60 seconds", () => {
    expect(humanizeSince(ago(0))).toBe("less than a minute ago");
    expect(humanizeSince(ago(59_999))).toBe("less than a minute ago");
  });

  it("should format minutes only with correct singular/plural forms", () => {
    expect(humanizeSince(ago(60_000))).toBe("1 minute ago");
    expect(humanizeSince(ago(3 * 60_000))).toBe("3 minutes ago");
    expect(humanizeSince(ago(59 * 60_000))).toBe("59 minutes ago");
  });

  it("should format hours only with correct singular/plural forms", () => {
    expect(humanizeSince(ago(60 * 60_000))).toBe("1 hour ago");
    expect(humanizeSince(ago(5 * 60 * 60_000))).toBe("5 hours ago");
    expect(humanizeSince(ago(23 * 60 * 60_000 + 59 * 60_000))).toBe("23 hours ago");
    // Same calendar day, but hours old: never "today" on a live feed.
    expect(humanizeSince(naiveMyt("2026-08-18"))).toBe("12 hours ago");
  });

  it("should switch to calendar Days once a full day has elapsed", () => {
    expect(humanizeSince(ago(24 * 60 * 60_000))).toBe("1 Day ago");
    expect(humanizeSince(ago(25 * 60 * 60_000))).toBe("1 Day ago");
  });

  it("should clamp future and invalid timestamps to 'less than a minute ago'", () => {
    expect(humanizeSince(new Date(NOW.getTime() + 60_000).toISOString())).toBe(
      "less than a minute ago",
    );
    expect(humanizeSince("not-a-date")).toBe("less than a minute ago");
  });

  it("should format days only with correct singular/plural forms", () => {
    vi.setSystemTime(new Date(2026, 7, 18)); // Aug 18, 2026
    expect(humanizeSince(new Date(2026, 7, 17).toISOString())).toBe("1 Day ago");
    expect(humanizeSince(new Date(2026, 7, 13).toISOString())).toBe("5 Days ago");
  });

  it("should format months only with correct singular/plural forms", () => {
    vi.setSystemTime(new Date(2026, 7, 18)); // Aug 18, 2026
    expect(humanizeSince(new Date(2026, 6, 18).toISOString())).toBe("1 Month ago");
    expect(humanizeSince(new Date(2026, 5, 18).toISOString())).toBe("2 Months ago");
  });

  it("should format years only with correct singular/plural forms", () => {
    vi.setSystemTime(new Date(2026, 7, 18)); // Aug 18, 2026
    expect(humanizeSince(new Date(2025, 7, 18).toISOString())).toBe("1 Year ago");
    expect(humanizeSince(new Date(2023, 7, 18).toISOString())).toBe("3 Years ago");
  });

  it("should format combinations of years, months, and days", () => {
    vi.setSystemTime(new Date(2026, 7, 18)); // Aug 18, 2026
    // 1 Year 2 Months 3 Days ago -> 2025-06-15
    expect(humanizeSince(new Date(2025, 5, 15).toISOString())).toBe("1 Year 2 Months 3 Days ago");
    // 2 Years 1 Month ago -> 2024-07-18
    expect(humanizeSince(new Date(2024, 6, 18).toISOString())).toBe("2 Years 1 Month ago");
    // 1 Year 5 Days ago -> 2025-08-13
    expect(humanizeSince(new Date(2025, 7, 13).toISOString())).toBe("1 Year 5 Days ago");
    // 2 Months 1 Day ago -> 2026-06-17
    expect(humanizeSince(new Date(2026, 5, 17).toISOString())).toBe("2 Months 1 Day ago");
  });

  it("should handle negative days borrowing across month boundary", () => {
    // Current date: March 5, 2026
    // Past date: February 20, 2026
    // now.getDate() - past.getDate() = 5 - 20 = -15 < 0
    // months = 2 - 1 = 1 - 1 = 0
    // days = -15 + new Date(2026, 2, 0).getDate() (last day of Feb 2026 = 28) = 13
    vi.setSystemTime(new Date(2026, 2, 5));
    expect(humanizeSince(new Date(2026, 1, 20).toISOString())).toBe("13 Days ago");
  });

  it("should handle negative days borrowing across month boundary in leap year (Feb 29)", () => {
    // Leap year 2024: March 5, 2024
    // Past date: February 20, 2024
    // days = 5 - 20 = -15 + 29 = 14 Days
    vi.setSystemTime(new Date(2024, 2, 5));
    expect(humanizeSince(new Date(2024, 1, 20).toISOString())).toBe("14 Days ago");
  });

  it("should handle negative months borrowing across year boundary", () => {
    // Current date: February 15, 2026
    // Past date: November 15, 2025
    // years = 2026 - 2025 = 1
    // months = 1 - 10 = -9 < 0 -> years -= 1 (0), months += 12 (3)
    // days = 0
    vi.setSystemTime(new Date(2026, 1, 15));
    expect(humanizeSince(new Date(2025, 10, 15).toISOString())).toBe("3 Months ago");
  });

  it("should handle both negative days and negative months borrowing simultaneously", () => {
    // Current date: January 10, 2026
    // Past date: November 25, 2024
    // initial: years = 2, months = 0 - 10 = -10, days = 10 - 25 = -15
    // days < 0: months = -11, days = -15 + new Date(2026, 0, 0).getDate() (Dec 31 = 31) = 16
    // months < 0: years = 2 - 1 = 1, months = -11 + 12 = 1
    // result: "1 Year 1 Month 16 Days ago"
    vi.setSystemTime(new Date(2026, 0, 10));
    expect(humanizeSince(new Date(2024, 10, 25).toISOString())).toBe("1 Year 1 Month 16 Days ago");
  });
});

/** The SSR server (UTC), a Malaysian browser, and a rider abroad in a zone with DST. */
const ZONES = [...SPEC_ZONES, "America/New_York"] as const;

/**
 * The same inputs in each of those zones. The right answer is the one a Malaysian rider expects in
 * all of them: everything is measured in Kuala Lumpur time (F090/F438), so no case depends on the
 * zone.
 */
describe.each(ZONES)("humanizeSince on API timestamps in TZ=%s", (zone) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("measures a timestamp that carries its offset the same way in every zone", () => {
    vi.setSystemTime(mytInstant("2026-10-01", "06:23:15.833490"));

    expect(humanizeSince("2026-10-01T05:23:15.833+08:00")).toBe("1 hour ago");
  });

  it("reads a naive wall time as Kuala Lumpur time (F090)", () => {
    vi.setSystemTime(mytInstant("2026-10-01", "06:23:15.833490"));

    expect(humanizeSince("2026-10-01T05:23:15.833490")).toBe("1 hour ago");
  });

  it("counts a minute across Kuala Lumpur midnight (F090)", () => {
    vi.setSystemTime(mytInstant("2026-10-01", "00:00:59"));

    expect(humanizeSince("2026-09-30T23:59:59")).toBe("1 minute ago");
  });

  it("counts calendar days from Kuala Lumpur midnight before 08:00 (F090)", () => {
    vi.setSystemTime(mytInstant("2026-10-02", "07:00:00"));

    expect(humanizeSince("2026-10-01T00:00:00")).toBe("1 Day ago");
  });

  it("counts a date-only value in Kuala Lumpur days before 08:00 (F438)", () => {
    vi.setSystemTime(mytInstant("2026-10-03", "07:00:00"));

    expect(humanizeSince("2026-10-01")).toBe("2 Days ago");
  });

  it("counts calendar days between Kuala Lumpur dates, not UTC dates (F090)", () => {
    // 00:10 MYT on the 3rd is still the 2nd in UTC, so UTC dates would say 1 Day.
    vi.setSystemTime(mytInstant("2026-10-03", "00:10:00"));

    expect(humanizeSince("2026-10-01T23:30:00")).toBe("2 Days ago");
  });

  it("borrows the length of the previous Kuala Lumpur month across a month turn (F090)", () => {
    // 05:00 MYT on 1 March is still 28 February in UTC, which would read 13 Days.
    vi.setSystemTime(mytInstant("2026-03-01", "05:00:00"));

    expect(humanizeSince("2026-02-15T10:00:00")).toBe("14 Days ago");
  });

  it("prints Today for a date-only value on the current Kuala Lumpur day, never hours (F438)", () => {
    vi.setSystemTime(mytInstant("2026-10-03", "05:00:00"));
    expect(humanizeSince("2026-10-03")).toBe("Today");

    // A second short of a day after Kuala Lumpur midnight is the same day: not "23 hours ago".
    vi.setSystemTime(mytInstant("2026-10-03", "23:59:59"));
    expect(humanizeSince("2026-10-03")).toBe("Today");
  });

  it("turns a date-only value to 1 Day ago at 00:00 Kuala Lumpur (F438)", () => {
    vi.setSystemTime(mytInstant("2026-10-04", "00:00:00"));

    expect(humanizeSince("2026-10-03")).toBe("1 Day ago");
  });

  it("clamps a future date-only value to Today", () => {
    vi.setSystemTime(mytInstant("2026-10-03", "12:00:00"));

    expect(humanizeSince("2026-10-05")).toBe("Today");
  });

  it("counts a date-only value a month back the same way in every zone", () => {
    vi.setSystemTime(mytInstant("2026-10-01", "12:00:00"));

    expect(humanizeSince("2026-09-01")).toBe("1 Month ago");
  });
});
