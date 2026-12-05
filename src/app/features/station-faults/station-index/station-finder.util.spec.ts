import { describe, expect, it } from "vitest";

import { faultIssue } from "../../../../testing/fault-fixtures";
import { AMPANG, KL_SENTRAL, PASAR_SENI, finderUnit } from "../../../../testing/finder-fixtures";
import { mytInstant } from "../../../../testing/naive-myt";
import type { UnitStatusCode } from "../data/fault.queries";
import type { FinderUnit } from "./station-finder.queries";
import {
  RECENT_STATIONS_MAX,
  finderLines,
  finderLists,
  hintedUnits,
  parseRecentStations,
  withRecentStation,
} from "./station-finder.util";

const NOW = mytInstant("2026-12-05", "12:00:00").getTime();

const closed = (closedAt: string) => ({ id: "c1", resolution: "RIDERS" as const, closedAt });

const ids = (units: FinderUnit[]): string[] => units.map((unit) => unit.asset.id);

describe("finderLists", () => {
  it("splits problems into lifts and escalators, and leaves other classes out", () => {
    const lists = finderLists([
      finderUnit(PASAR_SENI, { code: "BROKEN_CONFIRMED", asset: { id: "lift" } }),
      finderUnit(PASAR_SENI, {
        code: "STOPPED_WALKABLE",
        asset: { id: "escalator", assetType: "ESCALATOR" },
      }),
      finderUnit(PASAR_SENI, {
        code: "REPORTED_BROKEN",
        asset: { id: "gate", assetType: "WIDE_GATE" },
      }),
    ]);

    expect(ids(lists.lifts)).toEqual(["lift"]);
    expect(ids(lists.escalators)).toEqual(["escalator"]);
    expect(lists.fixed).toEqual([]);
  });

  it.each<UnitStatusCode>([
    "TEAM_MAINTENANCE",
    "STATUS_UNKNOWN",
    "MAYBE_BROKEN",
    "STOPPED_WALKABLE",
    "BROKEN_CONFIRMED",
    "REPORTED_BROKEN",
    "PROBLEM_REPORTED",
  ])("counts %s as a problem", (code) => {
    expect(ids(finderLists([finderUnit(PASAR_SENI, { code })]).lifts)).toEqual(["a1"]);
  });

  // Spec 9.2: "Fixed" lists only moderator, reporter and two-rider closes.
  it.each<UnitStatusCode>(["CHECKED_WORKING", "RIDERS_SAY_WORKS", "REPORTER_SAYS_WORKS"])(
    "lists a %s close as fixed, not as a problem",
    (code) => {
      const lists = finderLists([
        finderUnit(PASAR_SENI, { code, lastClosed: closed("2026-12-05T10:00:00") }),
      ]);

      expect(ids(lists.fixed)).toEqual(["a1"]);
      expect(lists.lifts).toEqual([]);
    },
  );

  it.each<UnitStatusCode>(["ONE_RIDER_SAYS_WORKS", "NO_CURRENT_REPORTS"])(
    "lists a %s unit nowhere",
    (code) => {
      const lists = finderLists([
        finderUnit(PASAR_SENI, { code, lastClosed: closed("2026-12-05T10:00:00") }),
      ]);

      expect(lists).toEqual({ lifts: [], escalators: [], fixed: [] });
    },
  );

  it("sorts problems before Status unknown ones, then by station and unit name", () => {
    const unit = (id: string, station = PASAR_SENI, code: UnitStatusCode, name = "Lift") =>
      finderUnit(station, { code, asset: { id, shortDescription: name } });

    const { lifts } = finderLists([
      unit("unknown-ampang", AMPANG, "STATUS_UNKNOWN"),
      unit("pasar-b", PASAR_SENI, "BROKEN_CONFIRMED", "B"),
      unit("pasar-a", PASAR_SENI, "REPORTED_BROKEN", "A"),
      unit("sentral", KL_SENTRAL, "TEAM_MAINTENANCE"),
      unit("unknown-sentral", KL_SENTRAL, "STATUS_UNKNOWN"),
    ]);

    expect(ids(lifts)).toEqual([
      "sentral",
      "pasar-a",
      "pasar-b",
      "unknown-ampang",
      "unknown-sentral",
    ]);
  });

  it("sorts escalators the same way", () => {
    const unit = (id: string, station = PASAR_SENI, code: UnitStatusCode) =>
      finderUnit(station, { code, asset: { id, assetType: "ESCALATOR" } });

    const { escalators } = finderLists([
      unit("unknown", AMPANG, "STATUS_UNKNOWN"),
      unit("fresh", PASAR_SENI, "MAYBE_BROKEN"),
    ]);

    expect(ids(escalators)).toEqual(["fresh", "unknown"]);
  });

  it("lists the newest close first among the fixed ones", () => {
    const unit = (id: string, closedAt: string) =>
      finderUnit(PASAR_SENI, {
        code: "RIDERS_SAY_WORKS",
        lastClosed: closed(closedAt),
        asset: { id },
      });

    const { fixed } = finderLists([
      unit("older", "2026-12-04T13:00:00.5"),
      unit("newest", "2026-12-05T11:00:00"),
      unit("middle", "2026-12-04T23:59:00.123456"),
    ]);

    expect(ids(fixed)).toEqual(["newest", "middle", "older"]);
  });
});

describe("finderLines", () => {
  const lines = (overrides: Parameters<typeof finderUnit>[1]) =>
    finderLines(finderUnit(PASAR_SENI, overrides), NOW);

  it("gives the rider numbers as text, with the news' age", () => {
    expect(
      lines({
        code: "BROKEN_CONFIRMED",
        openIssues: [faultIssue({ stillBrokenCount: 4, lastEntryAt: "2026-12-04T18:00:00" })],
      }),
    ).toEqual(["4 riders · updated 18 h ago"]);
  });

  it("says only the age while no rider is counted on Still broken", () => {
    expect(
      lines({
        code: "MAYBE_BROKEN",
        openIssues: [
          faultIssue({ stillBrokenCount: 0, riderCount: 1, lastEntryAt: "2026-12-05T10:00:00" }),
        ],
      }),
    ).toEqual(["Updated 2 h ago"]);
  });

  it("says a moderator marked a breakdown no rider reported", () => {
    expect(
      lines({
        code: "BROKEN_CONFIRMED",
        openIssues: [faultIssue({ riderCount: 0, stillBrokenCount: 0 })],
      }),
    ).toEqual(["Marked by a moderator"]);
  });

  it("adds nothing to a team mark's own date, but says when it is expected back", () => {
    expect(
      lines({
        code: "TEAM_MAINTENANCE",
        teamMarkedAt: "2026-12-01T09:00:00",
        expectedBackOn: "2026-12-12",
        lastClosed: closed("2026-12-01T08:00:00"),
      }),
    ).toEqual(["Expected back 12 Dec"]);
  });

  it("says when a fixed one closed", () => {
    expect(lines({ code: "RIDERS_SAY_WORKS", lastClosed: closed("2026-12-05T09:00:00") })).toEqual([
      "Updated 3 h ago",
    ]);
  });

  it("says an entry nobody has checked", () => {
    expect(
      lines({
        code: "REPORTED_BROKEN",
        openIssues: [faultIssue({ stillBrokenCount: 1, lastEntryAt: "2026-12-05T11:40:00" })],
        asset: { isVerified: false, source: "RIDER" },
      }),
    ).toEqual(["1 rider · updated 20 min ago", "Added by a rider, not checked yet"]);
  });
});

describe("hintedUnits", () => {
  const lift = (id: string, station = PASAR_SENI) =>
    finderUnit(station, { asset: { id, shortDescription: "Street to concourse" } });

  it("hints units of one class that share a name at one station, and no others", () => {
    expect(hintedUnits([lift("1"), lift("2"), lift("3", KL_SENTRAL)])).toEqual(new Set(["1", "2"]));
  });

  it("does not hint the same name at different stations", () => {
    expect(hintedUnits([lift("1"), lift("2", KL_SENTRAL)])).toEqual(new Set());
  });
});

describe("recent stations", () => {
  it.each([[null], [""], ["{"], ["{}"], ['"7"'], ["[1, 2]"], ['["x", "7a", ""]']])(
    "reads %s as no recent stations",
    (raw) => {
      expect(parseRecentStations(raw)).toEqual([]);
    },
  );

  it("keeps station ids only, once each, up to the limit", () => {
    const raw = JSON.stringify(["7", 8, "17", "7", "3", "4", "5", "6", "<b>"]);

    expect(parseRecentStations(raw)).toEqual(["7", "17", "3", "4", "5"]);
    expect(parseRecentStations(raw)).toHaveLength(RECENT_STATIONS_MAX);
  });

  it("puts the newest pick first, without repeats, up to the limit", () => {
    expect(withRecentStation(["7", "17"], "3")).toEqual(["3", "7", "17"]);
    expect(withRecentStation(["7", "17", "3"], "17")).toEqual(["17", "7", "3"]);
    expect(withRecentStation(["1", "2", "3", "4", "5"], "6")).toEqual(["6", "1", "2", "3", "4"]);
  });
});
