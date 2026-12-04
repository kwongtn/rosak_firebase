/** Spec fixtures for the station equipment board: naive Kuala Lumpur times, as the API sends them. */

import type {
  FaultAsset,
  FaultIssue,
  UnitStatus,
} from "../app/features/station-faults/data/fault.queries";

export function faultAsset(overrides: Partial<FaultAsset> = {}): FaultAsset {
  return {
    id: "a1",
    assetType: "LIFT",
    shortDescription: "KJ: Ticket level to platform 2",
    longDescription: "",
    officialid: null,
    lineId: null,
    levels: ["CONCOURSE", "PLATFORM"],
    floorLabels: [],
    platforms: ["2"],
    entrance: "",
    goingUp: null,
    insideGates: true,
    isVerified: true,
    source: "TEAM",
    ...overrides,
  };
}

export function faultIssue(overrides: Partial<FaultIssue> = {}): FaultIssue {
  return {
    id: "i1",
    state: "CONFIRMED",
    problem: "NOT_WORKING",
    riderCount: 4,
    stillBrokenCount: 4,
    worksCount: 0,
    mySide: null,
    openedAt: "2026-12-04T08:10:00.000000",
    lastBrokenAt: "2026-12-04T18:00:00.123456",
    lastEntryAt: "2026-12-04T18:00:00.123456",
    confirmedAt: "2026-12-04T08:50:00.000000",
    firstWorkingAt: null,
    myLastEntry: null,
    ...overrides,
  };
}

/** A unit with no reports; pass `openIssues: [faultIssue()]` and a code for one with a problem. */
export function unitStatus(overrides: Partial<UnitStatus> = {}): UnitStatus {
  return {
    asset: faultAsset(),
    code: "NO_CURRENT_REPORTS",
    teamMarkedAt: null,
    expectedBackOn: null,
    openIssues: [],
    lastClosed: null,
    myLastEntry: null,
    viewerCanSayBroken: true,
    viewerCanSayWorks: false,
    ...overrides,
  };
}
