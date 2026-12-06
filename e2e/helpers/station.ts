/**
 * Stubs for the station page and the unit page: Pasar Seni and its lifts and escalator, shaped as
 * the backend answers them. Units come from the unit specs' fixtures; times are relative to now,
 * as naive Kuala Lumpur strings, so ages read the same on any day.
 */
import type { Page } from "@playwright/test";

import {
  faultAsset,
  faultIssue,
  phase,
  timelineIssue,
  unitPageStatus,
  unitStatus,
} from "../../src/testing/fault-fixtures";
import { expect } from "./mock-graphql";

export { faultAsset, faultIssue, phase, timelineIssue, unitPageStatus, unitStatus };

/** A naive Kuala Lumpur time `minutes` before now, as the API sends it. */
export function klAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000 + 8 * 3_600_000).toISOString().slice(0, 19);
}

export const STATION = {
  id: "7",
  displayName: "Pasar Seni",
  lines: [
    {
      id: "4",
      code: "LRT KJL",
      displayName: "LRT Kelana Jaya Line",
      status: "ACTIVE",
      passengerStatus: null,
    },
    {
      id: "9",
      code: "MRT KGL",
      displayName: "MRT Kajang Line",
      status: "ACTIVE",
      passengerStatus: null,
    },
  ],
};

export const RULES = {
  enabled: true,
  ridersToClose: 2,
  quietCloseHours: 72,
  nudgeDaysReported: 3,
  nudgeDaysConfirmed: 7,
  undoMinutes: 15,
  minAccountAgeDays: 1,
  noteMaxLength: 280,
  notesEnabled: false,
};

/** `ASSET_FAULTS` as the station pages read it: on. Override with `false` for the other side. */
export const FLAG_ON = { assetRules: { enabled: true } };

export const CLASSES = [
  { code: "LIFT", label: "Lift", problems: [{ code: "NOT_WORKING", label: "Not working" }] },
  {
    code: "ESCALATOR",
    label: "Escalator",
    problems: [
      { code: "STOPPED", label: "Stopped, can be walked" },
      { code: "CLOSED_OFF", label: "Closed off" },
    ],
  },
];

export const KJ_LIFT = faultAsset({
  id: "42",
  lineId: "4",
  shortDescription: "KJ: Ticket level to platform 2",
  longDescription: "Left lift as you face the doors",
  platforms: ["2"],
});

export const STREET_LIFT = faultAsset({
  id: "43",
  lineId: "4",
  shortDescription: "Street to ticket level",
  longDescription: "Beside entrance A",
  levels: ["STREET", "CONCOURSE"],
  platforms: [],
  insideGates: false,
});

export const ESCALATOR = faultAsset({
  id: "51",
  assetType: "ESCALATOR",
  lineId: "4",
  shortDescription: "Concourse to platform 1",
  platforms: ["1"],
});

export type Unit = ReturnType<typeof unitStatus>;

/** A confirmed broken lift: four riders on **Still broken**, reported about a day ago. */
export function brokenLift(over: Partial<Unit> = {}): Unit {
  return unitStatus({
    asset: KJ_LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [
      faultIssue({
        openedAt: klAgo(26 * 60),
        confirmedAt: klAgo(25 * 60),
        lastBrokenAt: klAgo(18 * 60),
        lastEntryAt: klAgo(18 * 60),
      }),
    ],
    viewerCanSayWorks: true,
    ...over,
  });
}

/** A lift with one report: amber "Reported broken". */
export function reportedLift(over: Partial<Unit> = {}): Unit {
  return unitStatus({
    asset: STREET_LIFT,
    code: "REPORTED_BROKEN",
    openIssues: [
      faultIssue({
        id: "i2",
        state: "REPORTED",
        riderCount: 1,
        stillBrokenCount: 1,
        confirmedAt: null,
        openedAt: klAgo(120),
        lastBrokenAt: klAgo(120),
        lastEntryAt: klAgo(120),
      }),
    ],
    viewerCanSayWorks: true,
    ...over,
  });
}

export const quietLift = (over: Partial<Unit> = {}): Unit =>
  unitStatus({ asset: STREET_LIFT, ...over });

export const quietEscalator = (over: Partial<Unit> = {}): Unit =>
  unitStatus({ asset: ESCALATOR, ...over });

export function board(units: Unit[], over: Record<string, unknown> = {}) {
  return {
    assetRules: RULES,
    assetClasses: CLASSES,
    canModerateAssets: false,
    unitBoard: units,
    ...over,
  };
}

/** Everything the station page asks for, with `units` on the equipment board. */
export function stationStubs(
  units: Unit[],
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    AssetFlag: FLAG_ON,
    StationPage: { stations: [STATION], current: [], history: [] },
    StationReports: { line0: { edges: [] }, line1: { edges: [] } },
    StationBoard: board(units),
    ...over,
  };
}

/** A write's answer. */
export function result(over: Record<string, unknown> = {}) {
  return {
    outcome: "RECORDED",
    error: null,
    joinedExisting: false,
    entryId: "r:11111111-1111-4111-8111-111111111111",
    assetId: "42",
    similarAssetIds: [],
    ...over,
  };
}

/** A unit page's history item: the timeline of product spec 9.2, relative to now. */
export function openTimeline() {
  return timelineIssue({
    openedAt: klAgo(50 * 60),
    confirmedAt: klAgo(49 * 60),
    lastBrokenAt: klAgo(16 * 60),
    lastEntryAt: klAgo(16 * 60),
    phases: [
      phase("REPORTED", klAgo(50 * 60), klAgo(49 * 60), 1, 0),
      phase("CONFIRMED", klAgo(49 * 60), klAgo(17 * 60), 3, 0),
      phase("FIX_REPORTED", klAgo(17 * 60), klAgo(16 * 60), 0, 1),
      phase("CONFIRMED", klAgo(16 * 60), null, 1, 0),
    ],
  });
}

/** An earlier, closed issue from some weeks ago. */
export function closedTimeline(id: string, daysAgo: number) {
  const at = (hours: number) => klAgo(daysAgo * 24 * 60 - hours * 60);
  return timelineIssue({
    id,
    state: "RESOLVED",
    resolution: "RIDERS",
    stillBrokenCount: 0,
    openedAt: at(0),
    confirmedAt: at(1),
    lastBrokenAt: at(1),
    lastEntryAt: at(6),
    firstWorkingAt: at(5),
    closedAt: at(6),
    phases: [
      phase("REPORTED", at(0), at(1), 1, 0),
      phase("CONFIRMED", at(1), at(5), 2, 0),
      phase("FIX_REPORTED", at(5), at(6), 0, 2),
    ],
  });
}

export const issuePage = (issues: ReturnType<typeof timelineIssue>[], hasNextPage = false) => ({
  edges: issues.map((node) => ({ node })),
  pageInfo: { hasNextPage, endCursor: issues.length ? `after-${issues.at(-1)!.id}` : null },
});

/** Everything the unit page of lift 42 asks for. */
export function unitStubs(
  unit: ReturnType<typeof unitPageStatus>,
  history: ReturnType<typeof timelineIssue>[] = [],
  hasNextPage = false,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    AssetFlag: FLAG_ON,
    UnitPage: {
      stations: [
        {
          id: STATION.id,
          displayName: STATION.displayName,
          lines: STATION.lines.map(({ id, code, displayName }) => ({ id, code, displayName })),
        },
      ],
      assets: [
        {
          id: "42",
          assetType: "LIFT",
          shortDescription: KJ_LIFT.shortDescription,
          longDescription: KJ_LIFT.longDescription,
          officialid: null,
          lineId: "4",
          insideGates: true,
          source: unit.asset.source,
        },
      ],
    },
    UnitBoard: {
      ...board([], {}),
      unitBoard: [unit],
      assetIssues: issuePage(history, hasNextPage),
    },
    ...over,
  };
}

/** The station page's lift row for unit `id`. */
export const row = (page: Page, id: string) => page.locator(`[data-unit="${id}"]`);

/** Opens the station page and waits for the board. */
export async function openStation(page: Page, path = `/station/${STATION.id}`): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId("station-equipment")).toBeVisible();
  await expect(page.getByTestId("equipment-checking")).toHaveCount(0);
}
