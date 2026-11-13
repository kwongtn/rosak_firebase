import { describe, expect, it } from "vitest";

import { selectedUnder } from "../../../../testing/graphql-selection";
import { STATION_LINES_QUERY } from "./spotting.queries";

describe("STATION_LINES_QUERY", () => {
  it("selects the id and name a dropdown option needs and never internalRepresentation", () => {
    // `internalRepresentation` was selected on every station-line row and read by nothing (the
    // dropdowns show `displayName`), so re-adding it is a deliberate, red change.
    expect(selectedUnder(STATION_LINES_QUERY, "stationLines")).toEqual(["id", "displayName"]);
  });
});
