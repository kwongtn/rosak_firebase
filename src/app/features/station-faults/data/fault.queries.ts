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
  | "NOTE_REJECTED"
  | "NOTE_HELD"
  | "LIMIT_REACHED"
  | "ACCOUNT_TOO_NEW"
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

/** `HIDDEN` reads "Note hidden", `REMOVED` "Note removed"; `NONE` is a claim without a note. */
export type NoteState = "NONE" | "SHOWN" | "HIDDEN" | "REMOVED";

export type NoteFlagReason = "PERSONAL_INFO" | "ABUSE" | "SPAM" | "WRONG";

/** One claim; never names who made it. */
export interface FaultEntry {
  /** Opaque (`r:<uuid>` or `v:<n>`); passed unchanged to `retractAssetEntry`. */
  id: string;
  kind: IssueEntryKind;
  at: string;
  /** Whether `addMyAssetNote` would take a note for it now (the board's `myLastEntry`s). */
  viewerCanAddNote?: boolean;
}

/** A claim as a timeline reads it, with its note as far as this viewer may read it. */
export interface TimelineEntry extends FaultEntry {
  byModerator: boolean;
  /** The viewer's own claim; false signed out. */
  isMine: boolean;
  /** Text to show only while `noteState` is `SHOWN`: moderators also get a hidden note's. */
  note: string | null;
  noteState: NoteState;
  flaggedByMe: boolean;
  /** Counts by reason, never who flagged; `null` for anyone but a moderator. */
  flags: NoteFlag[] | null;
}

export interface NoteFlag {
  reason: NoteFlagReason;
  count: number;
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
  /** The viewer's latest claim on it: tells a closing claim's note from a team claim's. */
  myLastEntry?: Pick<FaultEntry, "id"> | null;
}

/** One stretch of an open state, derived by the server from the live entries. */
export interface IssuePhase {
  state: IssueState;
  startedAt: string;
  /** `null` for the current phase of an open issue. */
  endedAt: string | null;
  /** "Broken" claims in the phase, moderators' included. */
  brokenCount: number;
  /** "Works" claims in the phase, those that changed nothing included. */
  worksCount: number;
  riderCount: number;
}

/** An issue as the unit page's timeline reads it: the open one, a recent close or an earlier one. */
export interface TimelineIssue {
  id: string;
  state: IssueState;
  problem: string;
  resolution: IssueResolution | null;
  /** Riders with a live "broken"; 0 means only a moderator reported it. */
  riderCount: number;
  /** Riders' "broken" reports and votes: "Reported broken N times by M riders". */
  brokenReportCount: number;
  openedAt: string;
  lastBrokenAt: string;
  confirmedAt: string | null;
  /** The first counted "works" since the latest "broken"; the end of "out of use" once closed. */
  firstWorkingAt: string | null;
  closedAt: string | null;
  /** The issue is marked for a moderator's review; `null` for anyone else. */
  needsReview: boolean | null;
  /** Open states only, oldest first; the web draws the **Closed** line from `closedAt`. */
  phases: IssuePhase[];
  /** The oldest claim's ID alone: tells whether `entries` holds them all. */
  oldest: Array<Pick<TimelineEntry, "id">>;
  /** The newest 200 claims, oldest first. */
  entries: TimelineEntry[];
}

/** A unit on its own page: the board's fields, with the timeline on its open and last issue. */
export interface UnitPageStatus extends UnitStatus {
  openIssues: Array<FaultIssue & TimelineIssue>;
  lastClosed: (FaultClosedIssue & TimelineIssue) | null;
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
  /** Days an account must be old before its "It works now" clears another rider's report. */
  minAccountAgeDays: number;
  noteMaxLength: number;
  /** The `ASSET_NOTES` switch: while false, no note control, text or placeholder shows. */
  notesEnabled: boolean;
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
export const UNIT_STATUS_FIELDS = gql`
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
 * Which of the viewer's claims can take a note: only the boards' rows offer one, so the finder and
 * "Is it this one?" read nothing of it.
 */
const NOTE_TARGET_FIELDS = gql`
  fragment NoteTargetFields on UnitStatus {
    myLastEntry {
      viewerCanAddNote
    }
    openIssues {
      myLastEntry {
        viewerCanAddNote
      }
    }
    lastClosed {
      myLastEntry {
        id
      }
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
      minAccountAgeDays
      noteMaxLength
      notesEnabled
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
      ...NoteTargetFields
    }
  }
  ${UNIT_STATUS_FIELDS}
  ${NOTE_TARGET_FIELDS}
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

/**
 * The unit page's server-rendered read (`/station/:id/unit/:assetId`): the station, its lines (for
 * the operator to ask) and the unit's identity. Nothing live and nothing per viewer: its HTML is
 * cached for every visitor. The unit is found only at the route's station, so an empty `assets` is
 * a unit that is gone, hidden or elsewhere.
 */
export const UNIT_PAGE_QUERY = gql`
  query UnitPage($stationId: ID!, $assetId: ID!) {
    stations(filters: { id: $stationId }) {
      id
      displayName
      lines {
        id
        code
        displayName
      }
    }
    assets(filters: { id: $assetId, station: { id: $stationId } }) {
      id
      assetType
      shortDescription
      longDescription
      officialid
      lineId
      insideGates
      source
    }
  }
`;

export interface UnitPageQueryVars {
  stationId: string;
  assetId: string;
}

export type UnitIdentity = Pick<
  FaultAsset,
  | "id"
  | "assetType"
  | "shortDescription"
  | "longDescription"
  | "officialid"
  | "lineId"
  | "insideGates"
  | "source"
>;

export interface UnitPageQueryData {
  stations: Array<{
    id: string;
    displayName: string;
    lines: Array<{ id: string; code: string; displayName: string }>;
  }>;
  assets: UnitIdentity[];
}

const TIMELINE_FIELDS = gql`
  fragment TimelineFields on AssetIssue {
    id
    state
    problem
    resolution
    riderCount
    brokenReportCount
    openedAt
    lastBrokenAt
    confirmedAt
    firstWorkingAt
    closedAt
    # null unless the viewer is a moderator
    needsReview
    phases {
      state
      startedAt
      endedAt
      brokenCount
      worksCount
      riderCount
    }
    oldest: entries(first: 1) {
      id
    }
    entries(last: 200) {
      id
      kind
      at
      byModerator
      isMine
      note
      noteState
      flaggedByMe
      # counts by reason; null unless the viewer is a moderator
      flags {
        reason
        count
      }
    }
  }
`;

/**
 * The unit page's browser read: the station board's fields for this one unit, the timeline of its
 * open and last closed issue, and the first page of its issues (the backend's default page of 20;
 * the connection has no total, so more is "N+" and **Show older issues** reads `UNIT_ISSUES_QUERY`).
 * Signed in it is read with the viewer's token, like the station board. Never select the unit's
 * `station` here.
 */
export const UNIT_BOARD_QUERY = gql`
  query UnitBoard($assetId: ID!) {
    assetRules {
      enabled
      ridersToClose
      quietCloseHours
      nudgeDaysReported
      nudgeDaysConfirmed
      undoMinutes
      minAccountAgeDays
      noteMaxLength
      notesEnabled
    }
    assetClasses {
      code
      label
      problems {
        code
        label
      }
    }
    canModerateAssets
    unitBoard(assetId: $assetId) {
      ...UnitStatusFields
      ...NoteTargetFields
      openIssues {
        ...TimelineFields
      }
      lastClosed {
        ...TimelineFields
      }
    }
    assetIssues(assetId: $assetId, first: 20) {
      edges {
        node {
          ...TimelineFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
  ${UNIT_STATUS_FIELDS}
  ${NOTE_TARGET_FIELDS}
  ${TIMELINE_FIELDS}
`;

/** **Show older issues** on the unit page: the next page of the unit's issues, newest first. */
export const UNIT_ISSUES_QUERY = gql`
  query UnitIssues($assetId: ID!, $after: String!) {
    assetIssues(assetId: $assetId, first: 20, after: $after) {
      edges {
        node {
          ...TimelineFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
  ${TIMELINE_FIELDS}
`;

export interface UnitIssuesQueryVars {
  assetId: string;
  after: string;
}

/** A page of a unit's issues. The connection has no total count. */
export interface IssuePage {
  edges: Array<{ node: TimelineIssue }>;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

export interface UnitIssuesQueryData {
  assetIssues: IssuePage;
}

export interface UnitBoardQueryVars {
  assetId: string;
}

export interface UnitBoardQueryData extends StationBoardQueryData {
  /** One unit, or none when it is gone or hidden. */
  unitBoard: UnitPageStatus[];
  assetIssues: IssuePage;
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
  /** Public rider text; sent only while notes are on. */
  note?: string;
  clientKey: string;
}

export interface ReportAssetWorkingInput {
  assetId: string;
  issueId?: string;
  /** Moderators: the issue's `lastBrokenAt` as shown; a newer "broken" answers `CHANGED`. */
  seenLastBrokenAt?: string;
  /** On a team-marked unit's box, a note only moderators see. */
  note?: string;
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

/** A note on the viewer's own claim, added after it. Its `entryId` answer is the note's own. */
export const ADD_MY_ASSET_NOTE_MUTATION = gql`
  mutation AddMyAssetNote($entryId: ID!, $note: String!, $clientKey: UUID!) {
    addMyAssetNote(entryId: $entryId, note: $note, clientKey: $clientKey) {
      ...ReportResultFields
    }
  }
  ${REPORT_RESULT_FIELDS}
`;

export interface AddMyAssetNoteData {
  addMyAssetNote: AssetReportResult;
}

/** Flags another rider's note, which can hide it at once. */
export const FLAG_ASSET_NOTE_MUTATION = gql`
  mutation FlagAssetNote($entryId: ID!, $reason: NoteFlagReason!) {
    flagAssetNote(entryId: $entryId, reason: $reason) {
      ...ReportResultFields
    }
  }
  ${REPORT_RESULT_FIELDS}
`;

export interface FlagAssetNoteData {
  flagAssetNote: AssetReportResult;
}

/** **Remove my note**: the claim stays. Cannot be undone. */
export const REMOVE_MY_ASSET_NOTE_MUTATION = gql`
  mutation RemoveMyAssetNote($entryId: ID!) {
    removeMyAssetNote(entryId: $entryId) {
      ...ReportResultFields
    }
  }
  ${REPORT_RESULT_FIELDS}
`;

export interface RemoveMyAssetNoteData {
  removeMyAssetNote: AssetReportResult;
}
