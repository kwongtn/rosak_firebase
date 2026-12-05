/** Spec fixtures for the station equipment board: naive Kuala Lumpur times, as the API sends them. */

import type {
  FaultAsset,
  FaultIssue,
  TimelineEntry,
  TimelineIssue,
  UnitPageStatus,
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

/**
 * The timeline of product spec 9.2's unit page: reported Wed 2 Dec 08:10, confirmed 08:50, a rider
 * said it works Thu 17:50, confirmed again Thu 18:10, still open.
 */
export function timelineIssue(
  overrides: Partial<FaultIssue & TimelineIssue> = {},
): FaultIssue & TimelineIssue {
  return {
    ...faultIssue({
      openedAt: "2026-12-02T08:10:00",
      confirmedAt: "2026-12-02T08:50:00",
      lastBrokenAt: "2026-12-03T18:10:00.123456",
      lastEntryAt: "2026-12-03T18:10:00.123456",
    }),
    resolution: null,
    brokenReportCount: 5,
    closedAt: null,
    needsReview: null,
    phases: [
      phase("REPORTED", "2026-12-02T08:10:00", "2026-12-02T08:50:00", 1, 0),
      phase("CONFIRMED", "2026-12-02T08:50:00", "2026-12-03T17:50:00", 3, 0),
      phase("FIX_REPORTED", "2026-12-03T17:50:00", "2026-12-03T18:10:00", 0, 1),
      phase("CONFIRMED", "2026-12-03T18:10:00", null, 1, 0),
    ],
    oldest: [],
    entries: [],
    ...overrides,
  };
}

/** One claim of a timeline with a shown note; another rider's unless `isMine` says otherwise. */
export function noteEntry(overrides: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    id: "r:note-1",
    kind: "BROKEN",
    at: "2026-12-02T08:10:00",
    byModerator: false,
    isMine: false,
    note: "The door does not close.",
    noteState: "SHOWN",
    flaggedByMe: false,
    flags: null,
    ...overrides,
  };
}

export function phase(
  state: TimelineIssue["state"],
  startedAt: string,
  endedAt: string | null,
  brokenCount: number,
  worksCount: number,
): TimelineIssue["phases"][number] {
  return { state, startedAt, endedAt, brokenCount, worksCount, riderCount: brokenCount };
}

/** A unit as its own page reads it; with no overrides, a lift with no reports. */
export function unitPageStatus(overrides: Partial<UnitPageStatus> = {}): UnitPageStatus {
  return { ...unitStatus(), openIssues: [], lastClosed: null, ...overrides };
}
