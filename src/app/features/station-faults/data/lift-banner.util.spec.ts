import { describe, expect, it } from "vitest";

import { faultAsset, faultIssue, unitStatus } from "../../../../testing/fault-fixtures";
import { mytInstant } from "../../../../testing/naive-myt";
import type { UnitStatus, UnitStatusCode } from "./fault.queries";
import { liftBanner } from "./lift-banner.util";

const NOW = mytInstant("2026-12-05", "12:00:00").getTime();

function lift(id: string, name: string, code: UnitStatusCode, extra: Partial<UnitStatus> = {}) {
  const issue =
    code === "TEAM_MAINTENANCE" || code === "NO_CURRENT_REPORTS"
      ? []
      : [faultIssue({ id: `i${id}`, lastEntryAt: "2026-12-04T18:00:00" })];
  return unitStatus({
    asset: faultAsset({ id, shortDescription: name }),
    code,
    openIssues: issue,
    ...extra,
  });
}

const A = (code: UnitStatusCode, extra?: Partial<UnitStatus>) => lift("1", "Lift A", code, extra);
const B = (code: UnitStatusCode) => lift("2", "Lift B", code);
const C = (code: UnitStatusCode) => lift("3", "Lift C", code);
const D = (code: UnitStatusCode) => lift("4", "Lift D", code);

describe("liftBanner: the wording of spec 9.1", () => {
  it.each([
    [
      "one out",
      [A("BROKEN_CONFIRMED")],
      "out",
      "Lift out of service: Lift A. You may need to use stairs.",
      "4 riders · updated 18 h ago",
    ],
    [
      "one out, another maybe",
      [A("BROKEN_CONFIRMED"), B("REPORTED_BROKEN")],
      "out",
      "Lift out of service: Lift A. May also not be working: Lift B. You may need to use stairs.",
      "4 riders · updated 18 h ago",
    ],
    [
      "one out, two maybe",
      [B("MAYBE_BROKEN"), A("TEAM_MAINTENANCE"), C("STATUS_UNKNOWN")],
      "out",
      "Lift out of service: Lift A. 2 more may not be working. You may need to use stairs.",
      "Marked by the MLPTF team",
    ],
    [
      "two out",
      [A("BROKEN_CONFIRMED"), B("TEAM_MAINTENANCE")],
      "out",
      "2 lifts here are out of service. You may need to use stairs.",
      null,
    ],
    [
      "two out, one maybe",
      [A("BROKEN_CONFIRMED"), B("TEAM_MAINTENANCE"), C("REPORTED_BROKEN")],
      "out",
      "2 lifts here are out of service. 1 more may not be working. You may need to use stairs.",
      null,
    ],
    [
      "none out, one maybe",
      [A("REPORTED_BROKEN"), B("NO_CURRENT_REPORTS")],
      "maybe",
      "A lift here may not be working: Lift A. Check before you travel.",
      "4 riders · updated 18 h ago",
    ],
    [
      "none out, three maybe",
      [A("REPORTED_BROKEN"), B("MAYBE_BROKEN"), C("STATUS_UNKNOWN"), D("RIDERS_SAY_WORKS")],
      "maybe",
      "3 lifts here may not be working. Check before you travel.",
      null,
    ],
  ])("%s", (_, units, tone, text, evidence) => {
    expect(liftBanner(units, NOW)).toMatchObject({ tone, text, evidence });
  });

  it("names out lifts and maybe lifts together, neither hiding the other", () => {
    const banner = liftBanner([B("REPORTED_BROKEN"), A("BROKEN_CONFIRMED")], NOW);
    expect(banner?.lifts.map((unit) => unit.asset.id)).toEqual(["1", "2"]);
  });

  it("is quiet when no lift has a problem, and never for escalators", () => {
    expect(liftBanner([A("NO_CURRENT_REPORTS"), B("CHECKED_WORKING")], NOW)).toBeNull();
    const escalator = unitStatus({
      asset: faultAsset({ assetType: "ESCALATOR" }),
      code: "BROKEN_CONFIRMED",
      openIssues: [faultIssue()],
    });
    expect(liftBanner([escalator], NOW)).toBeNull();
    expect(liftBanner([], NOW)).toBeNull();
  });

  it("marks an unchecked unit's evidence, and drops a nil tally", () => {
    const unchecked = unitStatus({
      asset: faultAsset({ shortDescription: "Lift A", isVerified: false, source: "RIDER" }),
      code: "BROKEN_CONFIRMED",
      openIssues: [faultIssue({ stillBrokenCount: 0, lastEntryAt: "2026-12-04T18:00:00" })],
    });
    expect(liftBanner([unchecked], NOW)?.evidence).toBe("Updated 18 h ago (not checked yet)");
  });

  it("gives a team-marked lift the team mark as its evidence, also with riders' reports open", () => {
    const marked = A("TEAM_MAINTENANCE", {
      teamMarkedAt: "2026-12-01T09:00:00",
      openIssues: [faultIssue({ stillBrokenCount: 4, lastEntryAt: "2026-12-04T18:00:00" })],
    });
    expect(liftBanner([marked], NOW)?.evidence).toBe("Marked by the MLPTF team, 1 Dec");
  });
});
