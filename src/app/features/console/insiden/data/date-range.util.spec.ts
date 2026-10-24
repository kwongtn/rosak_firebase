import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { klInstant } from "../../../../core/time/kl-date";
import { mytInstant, SPEC_ZONES } from "../../../../../testing/naive-myt";
import { dateInputToIsoEnd, dateInputToIsoStart } from "./date-range.util";

/**
 * The picked day is a Kuala Lumpur day for every admin. The bounds are literal strings, so a util
 * that reads the day in the browser's zone (UTC on the SSR server, anywhere for a roaming admin)
 * cannot pass by recomputing its own answer.
 */
describe.each(SPEC_ZONES)("date-range.util in TZ=%s", (zone) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(zone === "UTC" ? 0 : -480);
  });

  it("opens the picked day at Kuala Lumpur midnight for occurredAfter", () => {
    expect(dateInputToIsoStart("2026-08-01")).toBe("2026-08-01T00:00:00");
    expect(dateInputToIsoStart("2026-10-24")).toBe("2026-10-24T00:00:00");
  });

  it("closes the picked day on its last microsecond for occurredBefore", () => {
    expect(dateInputToIsoEnd("2026-08-03")).toBe("2026-08-03T23:59:59.999999");
    expect(dateInputToIsoEnd("2026-10-24")).toBe("2026-10-24T23:59:59.999999");
  });

  it("sends no offset, so the backend reads the bounds as Kuala Lumpur wall time", () => {
    for (const bound of [dateInputToIsoStart("2026-10-24"), dateInputToIsoEnd("2026-10-24")]) {
      expect(bound).not.toMatch(/Z|[+-]\d{2}:?\d{2}$/);
    }
  });

  it("spans exactly the Kuala Lumpur day, from 00:00 to the last millisecond before the next", () => {
    const start = klInstant(dateInputToIsoStart("2026-10-24") ?? "");
    const end = klInstant(dateInputToIsoEnd("2026-10-24") ?? "");

    expect(start).toBe(mytInstant("2026-10-24").getTime());
    expect(end).toBe(mytInstant("2026-10-25").getTime() - 1);
  });

  it("keeps a month and a year boundary on the calendar", () => {
    expect(dateInputToIsoStart("2026-11-01")).toBe("2026-11-01T00:00:00");
    expect(dateInputToIsoEnd("2026-10-31")).toBe("2026-10-31T23:59:59.999999");
    expect(dateInputToIsoEnd("2026-12-31")).toBe("2026-12-31T23:59:59.999999");
    expect(dateInputToIsoStart("2028-02-29")).toBe("2028-02-29T00:00:00");
  });

  it("treats an empty value as an unbounded bound", () => {
    expect(dateInputToIsoStart("")).toBeUndefined();
    expect(dateInputToIsoEnd("")).toBeUndefined();
  });

  it("returns undefined for anything that is not a real day instead of sending it", () => {
    for (const value of [
      "not-a-date",
      "2026-13-99",
      "2026-02-30",
      "2026-10-24T10:00",
      "2026-10-24T00:00:00Z",
      "2026-10-24 ",
    ]) {
      expect(dateInputToIsoStart(value), value).toBeUndefined();
      expect(dateInputToIsoEnd(value), value).toBeUndefined();
    }
  });
});
