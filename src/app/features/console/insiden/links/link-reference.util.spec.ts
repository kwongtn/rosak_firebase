import { describe, expect, it } from "vitest";
import type { InsidenReferenceQueryData } from "../../../insiden/data/insiden.queries";
import { filterStationOptionsOf, filterVehicleOptionsOf } from "./link-reference.util";

const data: InsidenReferenceQueryData = {
  lines: [
    {
      id: "l1",
      code: "KJL",
      displayName: "Kelana Jaya Line",
      vehicleTypes: [
        {
          id: "vt1",
          displayName: "Type A",
          vehicles: [{ id: "v1", identificationNo: "V-100" }],
        },
      ],
    },
    {
      id: "l2",
      code: "MRL",
      displayName: "Putrajaya Line",
      vehicleTypes: [
        {
          id: "vt2",
          displayName: "Type B",
          vehicles: [{ id: "v1", identificationNo: "V-100" }],
        },
      ],
    },
  ],
  stations: [
    { id: "s1", displayName: "KL Sentral", lines: [{ id: "l1", code: "KJL" }] },
    { id: "s2", displayName: "Subang Jaya", lines: [{ id: "l2", code: "MRL" }] },
  ],
  calendarIncidentCategories: [{ id: "c1", name: "Disruption" }],
};

/** The lookups the links page passes in; `InsidenReferenceStore` builds them from the same data. */
const linesById = new Map(data.lines.map((line) => [line.id, line]));
const parentCodes = new Map([["v1", ["KJL", "MRL"]]]);

describe("link-reference.util", () => {
  it("tolerates the pre-load undefined data", () => {
    expect(filterStationOptionsOf(undefined, "")).toEqual([]);
    expect(filterVehicleOptionsOf(undefined, "", new Map(), new Map())).toEqual([]);
  });

  it("lists every vehicle once when no filter line is set", () => {
    expect(filterVehicleOptionsOf(data, "", linesById, parentCodes)).toEqual([
      { id: "v1", label: "V-100", parentCodes: ["KJL", "MRL"] },
    ]);
  });

  it("filters vehicles and stations by the filter line", () => {
    expect(filterVehicleOptionsOf(data, "l1", linesById, parentCodes)).toHaveLength(1);
    expect(filterStationOptionsOf(data, "l1")).toEqual([
      { id: "s1", label: "KL Sentral", parentCodes: ["KJL"] },
    ]);
    expect(filterStationOptionsOf(data, "")).toHaveLength(2);
  });
});
