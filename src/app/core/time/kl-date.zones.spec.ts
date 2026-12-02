import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { mytInstant, naiveMyt, SPEC_ZONES } from "../../../testing/naive-myt";
import { klDateTimeLocal, klInstant } from "./kl-date";

/** The SSR server (UTC), a Malaysian browser, and a rider abroad in a zone with DST: New York is
 * UTC-4 in summer and UTC-5 in winter, skips 02:00-03:00 on 8 March 2026 and repeats 01:00-02:00
 * on 1 November 2026. */
const ZONES = [...SPEC_ZONES, "America/New_York"] as const;
/** `getTimezoneOffset()` on 1 October 2026 in each zone of the matrix. */
const OFFSET_MINUTES: Record<(typeof ZONES)[number], number> = {
  UTC: 0,
  "Asia/Kuala_Lumpur": -480,
  "America/New_York": 240,
};

describe.each(ZONES)("klInstant in TZ=%s", (zone) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(OFFSET_MINUTES[zone]);
  });

  it("reads a naive datetime as Kuala Lumpur wall clock", () => {
    // The API's own shapes: microseconds, the last second of a day, midnight, and no seconds.
    expect(klInstant(naiveMyt("2026-10-01", "05:23:15", 833490))).toBe(
      Date.parse("2026-09-30T21:23:15.833Z"),
    );
    expect(klInstant(naiveMyt("2026-09-30", "23:59:59"))).toBe(Date.parse("2026-09-30T15:59:59Z"));
    expect(klInstant(naiveMyt("2026-10-01"))).toBe(mytInstant("2026-10-01").getTime());
    expect(klInstant("2026-10-01T05:23")).toBe(Date.parse("2026-09-30T21:23:00Z"));
  });

  it("cuts a fraction to milliseconds, never rounding up, and pads a short one", () => {
    const second = Date.parse("2026-09-30T21:23:15Z");

    expect(klInstant("2026-10-01T05:23:15.999999")).toBe(second + 999);
    expect(klInstant("2026-10-01T05:23:15.5")).toBe(second + 500);
    expect(klInstant("2026-10-01T05:23:15.05")).toBe(second + 50);
  });

  it("reads a date-only value as midnight in Kuala Lumpur", () => {
    expect(klInstant("2026-10-01")).toBe(Date.parse("2026-09-30T16:00:00Z"));
    expect(klInstant("2028-02-29")).toBe(Date.parse("2028-02-28T16:00:00Z"));
  });

  it("keeps the zone a string carries", () => {
    const instant = Date.parse("2026-09-30T21:23:15.833Z");

    expect(klInstant("2026-09-30T21:23:15.833Z")).toBe(instant);
    expect(klInstant("2026-10-01T05:23:15.833+08:00")).toBe(instant);
    expect(klInstant("2026-10-01T05:23:15.833490+08:00")).toBe(instant);
    expect(klInstant("2026-10-01T05:23:15.833+0800")).toBe(instant);
    expect(klInstant("2026-10-01T05:23:15.833+08")).toBe(instant);
    expect(klInstant("2026-09-30T16:23:15.833-05:00")).toBe(instant);
    expect(klInstant("2026-10-01T02:53:15.833+05:30")).toBe(instant);
    expect(klInstant("2026-09-30T21:23Z")).toBe(Date.parse("2026-09-30T21:23:00Z"));
  });

  it("returns NaN for anything that is not a backend datetime", () => {
    const unparseable = [
      "",
      "not-a-date",
      "2026-13-45T00:00:00",
      "2026-10-01T25:00:00",
      "2026-10-01T05",
      "2026-10-01T05:23:15.",
      "2026-10-01T05:23:15+08:",
      "2026-10-01Z",
      "2026-10-01 05:23:15",
      "Sep 28, 2026 15:46",
    ];

    for (const value of unparseable) {
      expect(klInstant(value), value).toBeNaN();
    }
  });

  it("is not moved by the zone's DST", () => {
    // 02:30 on 8 March 2026 does not exist in New York, and 01:30 on 1 November happens twice.
    expect(klInstant("2026-03-08T02:30:00")).toBe(Date.parse("2026-03-07T18:30:00Z"));
    expect(klInstant("2026-11-01T01:30:00")).toBe(Date.parse("2026-10-31T17:30:00Z"));
    // A Kuala Lumpur day is 24 h even when New York's, over the same wall times, is 23 h.
    expect(klInstant("2026-03-09T02:30:00") - klInstant("2026-03-08T02:30:00")).toBe(86_400_000);
  });
});

describe.each(ZONES)("klDateTimeLocal in TZ=%s", (zone) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => vi.useRealTimers());

  it("runs in the zone it names", () => {
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(OFFSET_MINUTES[zone]);
  });

  it("rolls to the next Kuala Lumpur day while UTC is still on the previous one", () => {
    // 03:30 MYT on the 21st is 19:30 on the 20th in UTC.
    expect(klDateTimeLocal(Date.parse("2026-10-20T19:30:00Z"))).toBe("2026-10-21T03:30");
  });

  it("flips exactly at 00:00 MYT (16:00 UTC)", () => {
    expect(klDateTimeLocal(Date.parse("2026-10-20T15:59:00Z"))).toBe("2026-10-20T23:59");
    expect(klDateTimeLocal(Date.parse("2026-10-20T16:00:00Z"))).toBe("2026-10-21T00:00");
  });

  it("drops seconds and milliseconds without rounding up", () => {
    expect(klDateTimeLocal(Date.parse("2026-10-20T15:59:59.999Z"))).toBe("2026-10-20T23:59");
  });

  it("carries across month and year boundaries", () => {
    expect(klDateTimeLocal(Date.parse("2026-12-31T16:00:00Z"))).toBe("2027-01-01T00:00");
    expect(klDateTimeLocal(Date.parse("2026-02-28T16:00:00Z"))).toBe("2026-03-01T00:00");
    expect(klDateTimeLocal(Date.parse("2028-02-28T16:00:00Z"))).toBe("2028-02-29T00:00");
  });

  it("round-trips a naive time through klInstant, DST gap and overlap included", () => {
    for (const naive of [
      "2026-10-01T00:00",
      "2026-10-01T05:23",
      "2026-12-31T23:59",
      "2026-03-08T02:30",
      "2026-11-01T01:30",
    ]) {
      expect(klDateTimeLocal(klInstant(naive)), naive).toBe(naive);
    }
  });

  it("defaults to the current instant", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 01:30 MYT on the 24th is still the 23rd, 17:30, in UTC.
    vi.setSystemTime(mytInstant("2026-10-24", "01:30:45"));

    expect(klDateTimeLocal()).toBe("2026-10-24T01:30");
  });

  it("throws on an instant that is not one, as klDateKey does", () => {
    expect(() => klDateTimeLocal(klInstant("not-a-date"))).toThrow(RangeError);
  });
});
