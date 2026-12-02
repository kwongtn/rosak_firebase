import { describe, expect, it } from "vitest";
import type { LineIncidentRef } from "../../../insiden/data/insiden.queries";
import { incidentIdsFilter, orderLineIncidents } from "./insiden-section.util";

function ref(id: string, startDatetime: string, endDatetime: string | null): LineIncidentRef {
  return { id, startDatetime, endDatetime };
}

describe("orderLineIncidents", () => {
  it("sorts ongoing incidents before resolved ones", () => {
    const result = orderLineIncidents([
      ref("resolved-old", "2026-08-02T00:00:00Z", "2026-08-03T00:00:00Z"),
      ref("ongoing", "2026-08-01T00:00:00Z", null),
      ref("resolved-new", "2026-08-04T00:00:00Z", "2026-08-05T00:00:00Z"),
    ]);

    expect(result.map((i) => i.id)).toEqual(["ongoing", "resolved-new", "resolved-old"]);
  });

  it("sorts resolved incidents newest-first by startDatetime", () => {
    const result = orderLineIncidents([
      ref("older", "2026-08-01T00:00:00Z", "2026-08-05T00:00:00Z"),
      ref("newer", "2026-08-04T00:00:00Z", "2026-08-06T00:00:00Z"),
    ]);

    expect(result.map((i) => i.id)).toEqual(["newer", "older"]);
  });

  it("sorts several ongoing incidents newest-first too", () => {
    const result = orderLineIncidents([
      ref("ongoing-old", "2026-07-01T00:00:00Z", null),
      ref("ongoing-new", "2026-08-01T00:00:00Z", null),
    ]);

    expect(result.map((i) => i.id)).toEqual(["ongoing-new", "ongoing-old"]);
  });

  it("returns an empty array for empty input", () => {
    expect(orderLineIncidents([])).toEqual([]);
  });

  it("does not mutate the input array", () => {
    const input = [
      ref("resolved-old", "2026-08-02T00:00:00Z", "2026-08-03T00:00:00Z"),
      ref("ongoing", "2026-08-01T00:00:00Z", null),
    ];
    const idsBefore = input.map((i) => i.id);

    orderLineIncidents(input);

    expect(input.map((i) => i.id)).toEqual(idsBefore);
  });
});

describe("incidentIdsFilter", () => {
  it("is undefined for no ids, so the caller makes no request", () => {
    expect(incidentIdsFilter([])).toBeUndefined();
  });

  it("is a plain id filter for one id", () => {
    expect(incidentIdsFilter(["7"])).toEqual({ id: "7" });
  });

  it("chains the ids with OR, in order", () => {
    expect(incidentIdsFilter(["7", "8", "9"])).toEqual({
      id: "7",
      OR: { id: "8", OR: { id: "9" } },
    });
  });
});
