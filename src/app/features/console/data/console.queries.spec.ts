import { describe, expect, it } from "vitest";

import { selectedUnder } from "../../../../testing/graphql-selection";
import { CONSOLE_EVENTS_QUERY } from "./console.queries";

describe("CONSOLE_EVENTS_QUERY", () => {
  it("selects what a queue row renders", () => {
    expect(selectedUnder(CONSOLE_EVENTS_QUERY)).toEqual(["eventsCount", "events"]);
    expect(selectedUnder(CONSOLE_EVENTS_QUERY, "events", "reporter")).toEqual([
      "shortId",
      "nickname",
    ]);
    expect(selectedUnder(CONSOLE_EVENTS_QUERY, "events", "vehicle", "vehicleType")).toEqual([
      "internalName",
    ]);
    expect(selectedUnder(CONSOLE_EVENTS_QUERY, "events", "vehicle", "lines")).toEqual([
      "id",
      "code",
    ]);
  });

  it("asks for nothing the queue does not read: no isMine, no vehicle status", () => {
    // The row shows the spotting's own status, and the moderation queue has no "yours" tag. Both
    // rode every page of 20 rows (about 820 bytes). The lists are exact, so no other field slips in.
    expect(selectedUnder(CONSOLE_EVENTS_QUERY, "events")).toEqual([
      "id",
      "spottingDate",
      "notes",
      "created",
      "status",
      "type",
      "runNumber",
      "mediaCount",
      "wheelStatus",
      "vehicle",
      "reporter",
    ]);
    expect(selectedUnder(CONSOLE_EVENTS_QUERY, "events", "vehicle")).toEqual([
      "id",
      "identificationNo",
      "vehicleType",
      "lines",
    ]);
  });
});
