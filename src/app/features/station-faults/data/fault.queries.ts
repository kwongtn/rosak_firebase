/**
 * GraphQL documents and hand-written types for station equipment faults (lifts and escalators):
 * the station board, the "Is it this one?" check and the three writes. Field names are the backend's
 * (`reporting/schema`, snapshot in `core/graphql/schema.graphql`); no codegen.
 *
 * Times: every `DateTime` is a naive Kuala Lumpur string; read it with `klInstant`. Send an issue's
 * `lastBrokenAt` back exactly as received (the server compares to the millisecond).
 */

import { gql } from "../../../core/graphql/gql";

export type UnitStatusCode =
  | "TEAM_MAINTENANCE"
  | "STATUS_UNKNOWN"
  | "MAYBE_BROKEN"
  | "STOPPED_WALKABLE"
  | "BROKEN_CONFIRMED"
  | "REPORTED_BROKEN"
  | "CHECKED_WORKING"
  | "RIDERS_SAY_WORKS"
  | "REPORTER_SAYS_WORKS"
  | "ONE_RIDER_SAYS_WORKS"
  | "PROBLEM_REPORTED"
  | "NO_CURRENT_REPORTS";

export type IssueState = "REPORTED" | "CONFIRMED" | "FIX_REPORTED" | "RESOLVED" | "DISMISSED";

export type IssueEntryKind = "BROKEN" | "WORKS" | "AUTO_CLOSE" | "DISMISS";

export type IssueResolution =
  | "REPORTER"
  | "RIDERS"
  | "ONE_RIDER"
  | "STAFF"
  | "NO_OBJECTION"
  | "EXPIRED"
  | "INVALID"
  | "DUPLICATE"
  | "WITHDRAWN";

export type StationLevel = "STREET" | "CONCOURSE" | "PLATFORM" | "LINK_BRIDGE" | "OTHER";

export type AssetSource = "TEAM" | "RIDER" | "OSM";

export type AssetKind = "LIFT" | "ESCALATOR";

export type AssetReportOutcome =
  "RECORDED" | "RECORDED_NOT_COUNTED" | "ALREADY_SENT" | "SENT_TO_MODERATORS";

export type AssetReportError =
  | "SIMILAR_UNIT"
  | "PROBLEM_REQUIRED"
  | "LIMIT_REACHED"
  | "UNDO_EXPIRED"
  | "UNDO_REFUSED"
  | "UNIT_GONE"
  | "DISABLED"
  | "BLOCKED"
  | "CHANGED";

export interface FaultAsset {
  id: string;
  /** `LIFT` or `ESCALATOR` in phase 1a; a `String!` in the schema. */
  assetType: string;
  shortDescription: string;
  /** The moderator's "how to find it"; shown only where two units would share a name. */
  longDescription: string;
  officialid: string | null;
  /** A `Line` id (never a `StationLine` id), or `null` when not known. */
  lineId: string | null;
  levels: StationLevel[];
  floorLabels: string[];
  platforms: string[];
  entrance: string;
  goingUp: boolean | null;
  insideGates: boolean | null;
  isVerified: boolean;
  source: AssetSource;
}

/** One claim; never names who made it. */
export interface FaultEntry {
  /** Opaque (`r:<uuid>` or `v:<n>`); passed unchanged to `retractAssetEntry`. */
  id: string;
  kind: IssueEntryKind;
  at: string;
}

export interface FaultIssue {
  id: string;
  state: IssueState;
  problem: string;
  /** Riders with a live "broken"; 0 means only a moderator reported it. */
  riderCount: number;
  /** The tally on **Still broken**. */
  stillBrokenCount: number;
  /** The tally on **It works now**: "works" counting towards closing since the latest "broken". */
  worksCount: number;
  /** The button the viewer is counted on; `null` signed out or when not counted. */
  mySide: IssueEntryKind | null;
  openedAt: string;
  /** Send back unchanged as `seenLastBrokenAt` (moderators). */
  lastBrokenAt: string;
  lastEntryAt: string;
  confirmedAt: string | null;
  firstWorkingAt: string | null;
  myLastEntry: FaultEntry | null;
}

export interface FaultClosedIssue {
  id: string;
  resolution: IssueResolution | null;
  closedAt: string | null;
}

export interface UnitStatus {
  asset: FaultAsset;
  code: UnitStatusCode;
  teamMarkedAt: string | null;
  /** A date (`2026-12-12`), set only with a team mark. */
  expectedBackOn: string | null;
  openIssues: FaultIssue[];
  lastClosed: FaultClosedIssue | null;
  /** The viewer's latest claim on the unit, team claims included. */
  myLastEntry: FaultEntry | null;
  /** False while a repeat would be ignored; true signed out and on escalators. */
  viewerCanSayBroken: boolean;
  /** False while a repeat would be ignored, and when nothing is open and there is no team mark. */
  viewerCanSayWorks: boolean;
}

export interface FaultRules {
  enabled: boolean;
  ridersToClose: number;
  quietCloseHours: number;
  /** Days after an open issue's latest entry before its row asks "Still broken?" (one report). */
  nudgeDaysReported: number;
  /** The same for an issue that was ever confirmed. */
  nudgeDaysConfirmed: number;
  undoMinutes: number;
}

export interface FaultProblem {
  code: string;
  label: string;
}

export interface FaultClass {
  code: string;
  label: string;
  problems: FaultProblem[];
}

/** One unit's status, everything a row, the banner and the report sheet read. */
const UNIT_STATUS_FIELDS = gql`
  fragment UnitStatusFields on UnitStatus {
    asset {
      id
      assetType
      shortDescription
      longDescription
      officialid
      lineId
      levels
      floorLabels
      platforms
      entrance
      goingUp
      insideGates
      isVerified
      source
    }
    code
    teamMarkedAt
    expectedBackOn
    viewerCanSayBroken
    viewerCanSayWorks
    myLastEntry {
      id
      kind
      at
    }
    openIssues {
      id
      state
      problem
      riderCount
      stillBrokenCount
      worksCount
      mySide
      openedAt
      lastBrokenAt
      lastEntryAt
      confirmedAt
      firstWorkingAt
      myLastEntry {
        id
        kind
        at
      }
    }
    lastClosed {
      id
      resolution
      closedAt
    }
  }
`;

/**
 * The station board, read in the browser only (the server HTML says "Checking rider reports…" and
 * is cached, so it must never hold a state). Signed in it is read with the viewer's token for
 * `mySide`, `myLastEntry` and `viewerCanSay…`. The station id is the only variable.
 */
export const STATION_BOARD_QUERY = gql`
  query StationBoard($stationId: ID!) {
    assetRules {
      enabled
      ridersToClose
      quietCloseHours
      nudgeDaysReported
      nudgeDaysConfirmed
      undoMinutes
    }
    assetClasses {
      code
      label
      problems {
        code
        label
      }
    }
    # false signed out; true with the ASSET_MODERATOR clearance
    canModerateAssets
    unitBoard(stationId: $stationId) {
      ...UnitStatusFields
    }
  }
  ${UNIT_STATUS_FIELDS}
`;

export interface StationBoardQueryVars {
  stationId: string;
}

export interface StationBoardQueryData {
  assetRules: FaultRules;
  assetClasses: FaultClass[];
  canModerateAssets: boolean;
  unitBoard: UnitStatus[];
}

/** The details a rider gives for a unit that is not listed. Empty `levels` means "not sure". */
export interface NewUnitInput {
  stationId: string;
  kind: AssetKind;
  levels: StationLevel[];
  floorLabels?: string[];
  locationHint?: string;
  lineId?: string;
  platforms?: string[];
  entrance?: string;
  goingUp?: boolean;
  insideGates?: boolean;
  isDifferentUnit?: boolean;
}

/** "Is it this one?": listed units the details do not rule out, before anything is written. */
export const SIMILAR_UNITS_QUERY = gql`
  query SimilarUnits($input: NewUnitInput!) {
    similarAssets(input: $input) {
      ...UnitStatusFields
    }
  }
  ${UNIT_STATUS_FIELDS}
`;

export interface SimilarUnitsQueryData {
  similarAssets: UnitStatus[];
}

export interface ReportAssetProblemInput {
  assetId?: string;
  newUnit?: NewUnitInput;
  /** Sent whenever the screen shows an open issue. */
  issueId?: string;
  problem?: string;
  labelSeen?: string;
  clientKey: string;
}

export interface ReportAssetWorkingInput {
  assetId: string;
  issueId?: string;
  /** Moderators: the issue's `lastBrokenAt` as shown; a newer "broken" answers `CHANGED`. */
  seenLastBrokenAt?: string;
  clientKey: string;
}

/** Exactly one of `outcome` and `error` is set. */
export interface AssetReportResult {
  outcome: AssetReportOutcome | null;
  error: AssetReportError | null;
  joinedExisting: boolean;
  entryId: string | null;
  assetId: string | null;
  similarAssetIds: string[];
}

const REPORT_RESULT_FIELDS = gql`
  fragment ReportResultFields on AssetReportResult {
    outcome
    error
    joinedExisting
    entryId
    assetId
    similarAssetIds
  }
`;

/** "Report broken", "Still broken" (with `issueId`) and a new unit (with `newUnit`). */
export const REPORT_ASSET_PROBLEM_MUTATION = gql`
  mutation ReportAssetProblem($input: ReportAssetProblemInput!) {
    reportAssetProblem(input: $input) {
      ...ReportResultFields
    }
  }
  ${REPORT_RESULT_FIELDS}
`;

export interface ReportAssetProblemData {
  reportAssetProblem: AssetReportResult;
}

/** "It works now". */
export const REPORT_ASSET_WORKING_MUTATION = gql`
  mutation ReportAssetWorking($input: ReportAssetWorkingInput!) {
    reportAssetWorking(input: $input) {
      ...ReportResultFields
    }
  }
  ${REPORT_RESULT_FIELDS}
`;

export interface ReportAssetWorkingData {
  reportAssetWorking: AssetReportResult;
}

/** Undo, within `undoMinutes`, on the viewer's own entry only. */
export const RETRACT_ASSET_ENTRY_MUTATION = gql`
  mutation RetractAssetEntry($entryId: ID!) {
    retractAssetEntry(entryId: $entryId) {
      ...ReportResultFields
    }
  }
  ${REPORT_RESULT_FIELDS}
`;

export interface RetractAssetEntryData {
  retractAssetEntry: AssetReportResult;
}
