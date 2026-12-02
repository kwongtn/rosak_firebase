import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { naiveMyt, SPEC_ZONES } from "../../../../testing/naive-myt";
import { isoToOccurredAtInput, occurredAtInputToIso } from "./link-occurred-at.util";

/**
 * The control holds Kuala Lumpur wall time (the link forms label it "Malaysia time (UTC+8)") and so
 * does the backend's naive column, so every expectation below is a literal Kuala Lumpur string and
 * none of them depends on the zone the runner is in. A `Z` fixture is right in every zone and
 * hides the 8-hour bugs a naive string shows, so the API's own shape (`naiveMyt`) comes first and
 * the offset forms are asserted next to it.
 *
 * Each case runs on the SSR server's zone (UTC), a Malaysian browser's, and a rider's in New York,
 * whose clock has DST: a reader that goes through `new Date(iso)` and the local getters passes
 * only in some of them.
 */
const ZONES = [...SPEC_ZONES, "America/New_York"] as const;

/** `Date.getTimezoneOffset()` on 1 October 2026 in each zone: UTC, UTC+8 and UTC-4 (EDT). */
const OFFSET_ON_1_OCTOBER: Record<(typeof ZONES)[number], number> = {
  UTC: 0,
  "Asia/Kuala_Lumpur": -480,
  "America/New_York": 240,
};

describe.each(ZONES)("isoToOccurredAtInput in %s", (tz) => {
  beforeEach(() => {
    vi.stubEnv("TZ", tz);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(OFFSET_ON_1_OCTOBER[tz]);
  });

  it("formats a naive API time as the same wall time in a datetime-local value", () => {
    // The backend's actual wire shape: naive, no offset. Must survive unshifted — this is the
    // case an 8-hour bug would break, in either direction.
    expect(isoToOccurredAtInput("2026-09-30T14:05:00")).toBe("2026-09-30T14:05");
    expect(isoToOccurredAtInput(naiveMyt("2026-10-24", "01:30:00", 123456))).toBe(
      "2026-10-24T01:30",
    );
  });

  it("drops seconds and sub-second precision the control cannot represent", () => {
    expect(isoToOccurredAtInput("2026-09-30T14:05:59")).toBe("2026-09-30T14:05");
    expect(isoToOccurredAtInput("2026-09-30T14:05:00.123456")).toBe("2026-09-30T14:05");
  });

  it("shows an instant with an offset on the Kuala Lumpur clock, not the viewer's", () => {
    // 01:30 MYT on the 24th is 17:30 on the 23rd in UTC, so both the date and the hour move.
    expect(isoToOccurredAtInput("2026-10-24T01:30:00+08:00")).toBe("2026-10-24T01:30");
    expect(isoToOccurredAtInput("2026-10-23T17:30:00Z")).toBe("2026-10-24T01:30");
    expect(isoToOccurredAtInput("2026-10-23T13:30:00-04:00")).toBe("2026-10-24T01:30");
    expect(isoToOccurredAtInput("2026-09-30T14:05:00Z")).toBe("2026-09-30T22:05");
    expect(isoToOccurredAtInput("2026-09-30T14:05:00+00:00")).toBe("2026-09-30T22:05");
  });

  it("does not move a naive time that the rider's own clock skips or repeats", () => {
    // 02:30 on 8 March 2026 never happens in New York, and 01:30 on 1 November happens twice.
    expect(isoToOccurredAtInput("2026-03-08T02:30:00")).toBe("2026-03-08T02:30");
    expect(isoToOccurredAtInput("2026-11-01T01:30:00")).toBe("2026-11-01T01:30");
  });

  it("saves a hydrated time back unchanged", () => {
    // Hydrate, then save without touching the box: the stored time must not drift.
    for (const stored of ["2026-03-08T02:30:00", "2026-10-24T01:30:00", "2026-10-24T00:00:00"]) {
      expect(occurredAtInputToIso(isoToOccurredAtInput(stored))).toBe(stored);
    }
    expect(occurredAtInputToIso(isoToOccurredAtInput("2026-10-24T01:30:00+08:00"))).toBe(
      "2026-10-24T01:30:00",
    );
  });

  it("reads a date with no time as that day's midnight", () => {
    expect(isoToOccurredAtInput("2026-10-24")).toBe("2026-10-24T00:00");
  });

  it("returns an empty string for unset and unparseable input so the control stays usable", () => {
    expect(isoToOccurredAtInput(null)).toBe("");
    expect(isoToOccurredAtInput(undefined)).toBe("");
    expect(isoToOccurredAtInput("")).toBe("");
    expect(isoToOccurredAtInput("not a datetime")).toBe("");
  });

  it("handles midnight and end-of-day boundaries without rolling over", () => {
    expect(isoToOccurredAtInput("2026-09-30T00:00:00")).toBe("2026-09-30T00:00");
    expect(isoToOccurredAtInput("2026-09-30T23:59:00")).toBe("2026-09-30T23:59");
    expect(isoToOccurredAtInput("2026-01-01T00:05:00")).toBe("2026-01-01T00:05");
    expect(isoToOccurredAtInput("2026-12-31T23:05:00")).toBe("2026-12-31T23:05");
  });

  it("zero-pads single-digit months, days, hours and minutes", () => {
    // Without padding the value is not a valid datetime-local value at all and the control
    // silently discards it.
    expect(isoToOccurredAtInput("2026-02-03T04:05:00")).toBe("2026-02-03T04:05");
  });
});

describe("occurredAtInputToIso", () => {
  it("normalises a datetime-local value to a full naive ISO wall time", () => {
    expect(occurredAtInputToIso("2026-09-30T14:05")).toBe("2026-09-30T14:05:00");
    expect(occurredAtInputToIso("2026-09-30T14:05:30")).toBe("2026-09-30T14:05:30");
  });

  it("never adds an offset or converts to UTC", () => {
    // The single most important assertion in this file: a `Z` or a +08:00 here would move every
    // stored event time by 8 hours, because the backend column is naive local wall time.
    const sent = occurredAtInputToIso("2026-09-30T14:05");
    expect(sent).not.toContain("Z");
    expect(sent).not.toContain("+");
    // And the value the server parses is the same wall clock the user typed.
    expect(new Date(sent as string).getHours()).toBe(14);
    expect(new Date(sent as string).getMinutes()).toBe(5);
  });

  it("maps an empty value to null — 'unset', which the backend reads as the submission instant", () => {
    expect(occurredAtInputToIso("")).toBeNull();
    expect(occurredAtInputToIso("   ")).toBeNull();
  });

  it("maps null/undefined input to null too (strictNullChecks is OFF, so guard explicitly)", () => {
    expect(occurredAtInputToIso(null)).toBeNull();
    expect(occurredAtInputToIso(undefined)).toBeNull();
  });

  it("passes an unrecognised value through instead of silently resetting the timestamp", () => {
    // `null` is destructive on update (it resets occurred_at to the row's created), so a typo
    // must surface as a DateTime rejection, never as a quiet reset.
    expect(occurredAtInputToIso("30/09/2026")).toBe("30/09/2026");
    expect(occurredAtInputToIso("2026-09-30")).toBe("2026-09-30");
    expect(occurredAtInputToIso("2026-09-30T14:05:00Z")).toBe("2026-09-30T14:05:00Z");
  });

  it("round-trips with isoToOccurredAtInput for every value a control can hold", () => {
    // Hydrate an existing row, save it untouched: the instant must not drift.
    for (const apiIso of [
      "2026-09-30T14:05:00",
      "2026-09-30T00:00:00",
      "2026-09-30T23:59:00",
      "2026-01-01T00:05:00",
      "2026-12-31T23:05:00",
    ]) {
      expect(occurredAtInputToIso(isoToOccurredAtInput(apiIso))).toBe(apiIso);
    }
  });
});
