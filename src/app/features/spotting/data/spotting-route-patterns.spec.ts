import { describe, expect, it } from "vitest";
import {
  detailsRouteOf,
  isSpottingDetailsRoute,
  isSpottingLineRoute,
  isSpottingVehicleRoute,
  lineRouteOf,
  vehicleRouteOf,
} from "./spotting-route-patterns";

type RoutePredicate = (path: string) => boolean;

interface PatternCases {
  name: string;
  predicate: RoutePredicate;
  accepted: string[];
  rejected: string[];
}

const patternCases: PatternCases[] = [
  {
    name: "line overview",
    predicate: isSpottingLineRoute,
    accepted: ["/spotting/KL", "/spotting/North-South"],
    rejected: ["/spotting", "/spotting/KL/details", "/spotting/KL/vehicle/A", "/spotting/"],
  },
  {
    name: "line details",
    predicate: isSpottingDetailsRoute,
    accepted: ["/spotting/KL/details", "/spotting/KL/details/grid"],
    rejected: ["/spotting/KL", "/spotting/KL/detailsoup", "/spotting/KL/details/grid/extra"],
  },
  {
    name: "vehicle detail",
    predicate: isSpottingVehicleRoute,
    accepted: ["/spotting/KL/vehicle/A"],
    rejected: ["/spotting/KL/vehicle", "/spotting/KL/vehicle/A/history", "/spotting/KL/details/A"],
  },
];

describe("spotting-route-patterns", () => {
  for (const { name, predicate, accepted, rejected } of patternCases) {
    it(`accepts valid ${name} paths`, () => {
      for (const path of accepted) {
        expect(predicate(path), path).toBe(true);
      }
    });

    it(`rejects invalid ${name} paths`, () => {
      for (const path of rejected) {
        expect(predicate(path), path).toBe(false);
      }
    });
  }
});

describe("instance-aware route predicates", () => {
  it("lineRouteOf accepts only that line's overview", () => {
    const isMine = lineRouteOf(() => "4");

    expect(isMine("/spotting/4")).toBe(true);
    expect(isMine("/spotting/40")).toBe(false);
    expect(isMine("/spotting/5")).toBe(false);
    expect(isMine("/spotting/4/details")).toBe(false);
  });

  it("detailsRouteOf accepts only that line's details, with or without a tab", () => {
    const isMine = detailsRouteOf(() => "4");

    expect(isMine("/spotting/4/details")).toBe(true);
    expect(isMine("/spotting/4/details/situasi")).toBe(true);
    expect(isMine("/spotting/5/details")).toBe(false);
    expect(isMine("/spotting/40/details")).toBe(false);
    expect(isMine("/spotting/4")).toBe(false);
  });

  it("vehicleRouteOf compares the ids it was given and ignores the ones it was not", () => {
    expect(
      vehicleRouteOf({ lineId: () => "4", vehicleId: () => "126" })("/spotting/4/vehicle/126"),
    ).toBe(true);
    expect(
      vehicleRouteOf({ lineId: () => "4", vehicleId: () => "126" })("/spotting/4/vehicle/103"),
    ).toBe(false);
    expect(
      vehicleRouteOf({ lineId: () => "4", vehicleId: () => "126" })("/spotting/2/vehicle/126"),
    ).toBe(false);

    const byVehicle = vehicleRouteOf({ vehicleId: () => "126" });
    expect(byVehicle("/spotting/4/vehicle/126")).toBe(true);
    expect(byVehicle("/spotting/2/vehicle/126")).toBe(true);
    expect(byVehicle("/spotting/4/vehicle/103")).toBe(false);
    expect(byVehicle("/spotting/4")).toBe(false);
  });

  it("reads the id on every call, so a page whose input changed in place follows it", () => {
    let lineId = "4";
    const isMine = lineRouteOf(() => lineId);

    expect(isMine("/spotting/4")).toBe(true);
    lineId = "5";
    expect(isMine("/spotting/4")).toBe(false);
    expect(isMine("/spotting/5")).toBe(true);
  });
});
