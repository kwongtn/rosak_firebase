import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { naiveMyt, SPEC_ZONES } from "../../../../testing/naive-myt";
import type { CalendarIncident } from "../data/insiden.queries";
import { emptyChronology } from "./chronology-list.util";
import { incidentToForm } from "./incident-to-form.util";

/** Complete incident fixture — `categories` and `version` are optional on the interface, so
 * overrides can exercise the null-ish cases. Its times are the API's own shape: naive Kuala Lumpur
 * wall time with no `Z`, which is what the form's datetime-local inputs hold. */
function incident(overrides: Partial<CalendarIncident> = {}): CalendarIncident {
  return {
    id: "7",
    startDatetime: naiveMyt("2026-08-22", "09:30:00"),
    endDatetime: naiveMyt("2026-08-22", "11:00:00"),
    severity: "MAJOR",
    title: "KL Sentral flood",
    brief: "Platform 3 underwater",
    details: "Water over the platforms.",
    hasDetails: true,
    impactFactor: 1,
    longTerm: false,
    inaccurate: true,
    lastUpdated: naiveMyt("2026-08-22", "10:00:00"),
    lines: [{ id: "L1", code: "KJL", displayName: "Kelana Jaya Line" }],
    vehicles: [{ id: "V1", identificationNo: "C243" }],
    stations: [{ id: "S1", displayName: "KL Sentral" }],
    chronologies: [
      {
        order: 2,
        indicator: "RED",
        datetime: naiveMyt("2026-08-22", "10:30:00"),
        content: "Clearing",
        sourceUrl: null,
      },
      {
        order: 1,
        indicator: "GREEN",
        datetime: naiveMyt("2026-08-22", "09:30:00"),
        content: "Started",
        sourceUrl: "https://x.com/a/1",
      },
    ],
    voteScore: 0,
    voteBreakdown: { upvotes: 0, downvotes: 0 },
    userVote: 0,
    medias: [],
    ...overrides,
  } as CalendarIncident;
}

describe("incidentToForm", () => {
  it("maps the flat model fields and the affected-asset id arrays", () => {
    const result = incidentToForm(
      incident({
        categories: [{ id: "C1", name: "Just Reporting" }],
      }),
    );

    expect(result.model).toEqual({
      title: "KL Sentral flood",
      brief: "Platform 3 underwater",
      details: "Water over the platforms.",
      startDatetime: "2026-08-22T09:30",
      endDatetime: "2026-08-22T11:00",
      severity: "MAJOR",
      longTerm: false,
      inaccurate: true,
    });
    expect(result.selectedLineIds).toEqual(["L1"]);
    expect(result.selectedVehicleIds).toEqual(["V1"]);
    expect(result.selectedStationIds).toEqual(["S1"]);
    expect(result.selectedCategoryIds).toEqual(["C1"]);
  });

  it("sorts chronologies by their backend order", () => {
    const result = incidentToForm(incident());
    expect(result.chronologies.map((c) => c.content)).toEqual(["Started", "Clearing"]);
  });

  it("keys chronologies from startKey sequentially and keeps them collapsed", () => {
    const result = incidentToForm(incident(), 5);
    expect(result.chronologies.map((c) => c.key)).toEqual([5, 6]);
    expect(result.chronologies.every((c) => c.collapsed === false)).toBe(true);
  });

  it("converts chronology datetimes for datetime-local inputs and nulls source URLs to empty strings", () => {
    const result = incidentToForm(incident());
    expect(result.chronologies[0]!.datetime).toBe("2026-08-22T09:30");
    expect(result.chronologies[0]!.sourceUrl).toBe("https://x.com/a/1");
    expect(result.chronologies[1]!.sourceUrl).toBe("");
  });

  it("tolerates empty/null-ish fields", () => {
    const result = incidentToForm(
      incident({
        endDatetime: null,
        details: "",
        longTerm: false,
        inaccurate: false,
        chronologies: [],
        lines: [],
        vehicles: [],
        stations: [],
        categories: [],
      }),
    );

    expect(result.model.endDatetime).toBe("");
    expect(result.model.details).toBe("");
    expect(result.model.longTerm).toBe(false);
    expect(result.model.inaccurate).toBe(false);
    expect(result.chronologies).toEqual([]);
    expect(result.selectedLineIds).toEqual([]);
    expect(result.selectedVehicleIds).toEqual([]);
    expect(result.selectedStationIds).toEqual([]);
    expect(result.selectedCategoryIds).toEqual([]);
  });

  it("falls back to empty strings and arrays for missing optional data (no categories fetched)", () => {
    const result = incidentToForm(incident({ categories: undefined }));

    expect(result.selectedCategoryIds).toEqual([]);
    expect(result.selectedLineIds).toEqual(["L1"]);
  });

  it("maps a single omitted datetime to an empty string without throwing", () => {
    const result = incidentToForm(incident({ endDatetime: null }));
    expect(result.model.endDatetime).toBe("");
    expect(result.model.startDatetime).not.toBe("");
  });

  it("is a pure projection — the source incident is untouched", () => {
    const source = incident();
    const beforeOrder = source.chronologies.map((c) => c.order);
    incidentToForm(source, 3);
    expect(source.chronologies.map((c) => c.order)).toEqual(beforeOrder);
    expect(source.title).toBe("KL Sentral flood");
  });
});

describe("incidentToForm draft shape", () => {
  it("produces drafts shaped like the rest of the chronology editor", () => {
    const [draft] = incidentToForm(incident(), 2).chronologies;
    expect(typeof draft?.key).toBe("number");
    expect(draft?.indicator).toBe("GREEN");
    expect("datetime" in (draft ?? emptyChronology(0))).toBe(true);
    expect(typeof draft?.content).toBe("string");
    expect(draft?.collapsed).toBe(false);
  });
});

describe.each(SPEC_ZONES)("incidentToForm's times in %s", (tz) => {
  beforeEach(() => {
    vi.stubEnv("TZ", tz);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(tz === "UTC" ? 0 : -480);
  });

  it("holds the API's naive Kuala Lumpur times as the wall time the inputs show", () => {
    // 09:30 MYT is 01:30 in UTC, so a hydrate that shifted by the zone's offset would show it.
    const { model, chronologies } = incidentToForm(incident());

    expect(model.startDatetime).toBe("2026-08-22T09:30");
    expect(model.endDatetime).toBe("2026-08-22T11:00");
    expect(chronologies.map((c) => c.datetime)).toEqual(["2026-08-22T09:30", "2026-08-22T10:30"]);
  });
});
