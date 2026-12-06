/**
 * The moderators' reads and writes (B1 contract; `reporting/schema`). Imported by moderator code
 * only, which every page loads lazily. Nothing here says who wrote, voted or flagged.
 */

import { gql } from "../../../core/graphql/gql";
import type { AssetSource, TimelineEntry } from "../data/fault.queries";

export type ModerationReason =
  | "FLAGGED_NOTE"
  | "TEAM_MARK_CLAIM"
  | "NEEDS_REVIEW"
  | "STATUS_UNKNOWN"
  | "NEW_UNIT"
  | "OLD_TEAM_MARK";

export type DismissReason = "INVALID" | "DUPLICATE";

/** A claim as a moderator acts on it: a flagged note's, or a team claim. */
export type ModeratedEntry = Pick<
  TimelineEntry,
  "id" | "kind" | "at" | "byModerator" | "note" | "noteState" | "flags"
>;

export interface ModerationItem {
  reason: ModerationReason;
  /** The first flag not yet reviewed, the claim, the issue's last entry, the unit's creation or the
   *  team mark's date. */
  since: string;
  asset: {
    id: string;
    assetType: string;
    shortDescription: string;
    officialid: string | null;
    /** Where the details came from: OpenStreetMap is credited where its units show. */
    source: AssetSource;
    station: { id: string; displayName: string };
  };
  /** `null` also on a flagged note whose issue is dismissed or whose unit is hidden. */
  issue: { id: string } | null;
  entry: ModeratedEntry | null;
}

/** Whether to show a signed-in viewer anything about moderation at all. */
export const MODERATOR_GATE_QUERY = gql`
  query ModeratorGate {
    canModerateAssets
    assetRules {
      enabled
      notesEnabled
      teamMarkReviewDays
    }
  }
`;

export interface ModeratorGateData {
  canModerateAssets: boolean;
  assetRules: { enabled: boolean; notesEnabled: boolean; teamMarkReviewDays: number };
}

/** Moderators only: anyone else gets the error "Moderators only.". */
export const TO_REVIEW_QUERY = gql`
  query ToReview {
    assetModerationQueue {
      reason
      since
      asset {
        id
        assetType
        shortDescription
        officialid
        source
        station {
          id
          displayName
        }
      }
      issue {
        id
      }
      entry {
        id
        kind
        at
        byModerator
        note
        noteState
        flags {
          reason
          count
        }
      }
    }
  }
`;

export interface ToReviewData {
  assetModerationQueue: ModerationItem[];
}

/** The units **Same as…** can point at: the station's listed ones. */
export const MERGE_TARGETS_QUERY = gql`
  query MergeTargets($stationId: ID!) {
    unitBoard(stationId: $stationId) {
      asset {
        id
        assetType
        shortDescription
        longDescription
        officialid
        isVerified
        source
      }
    }
  }
`;

export interface MergeTarget {
  id: string;
  assetType: string;
  shortDescription: string;
  longDescription: string;
  officialid: string | null;
  isVerified: boolean;
  source: AssetSource;
}

export interface MergeTargetsData {
  unitBoard: Array<{ asset: MergeTarget }>;
}

export interface ModerateIssueInput {
  issueId: string;
  dismiss?: DismissReason;
  markReviewed?: boolean;
  seenLastBrokenAt?: string;
}

export interface ModerateEntryInput {
  entryId: string;
  /** Left out only to mark a team claim seen. */
  hideNote?: boolean;
}

/** Exactly one of `verify`, `hide` and `mergeIntoAssetId`. */
export interface ModerateUnitInput {
  assetId: string;
  verify?: boolean;
  hide?: boolean;
  mergeIntoAssetId?: string;
}

export const MODERATE_ISSUE_MUTATION = gql`
  mutation ModerateIssue($input: ModerateAssetIssueInput!) {
    moderateAssetIssue(input: $input) {
      outcome
      error
      entryId
      assetId
    }
  }
`;

export const MODERATE_ENTRY_MUTATION = gql`
  mutation ModerateEntry($input: ModerateAssetEntryInput!) {
    moderateAssetEntry(input: $input) {
      outcome
      error
      entryId
      assetId
    }
  }
`;

export const MODERATE_UNIT_MUTATION = gql`
  mutation ModerateUnit($input: ModerateAssetUnitInput!) {
    moderateAssetUnit(input: $input) {
      outcome
      error
      entryId
      assetId
    }
  }
`;
