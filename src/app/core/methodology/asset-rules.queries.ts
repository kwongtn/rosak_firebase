import { gql } from "../graphql/gql";
import type { AssetThresholds } from "./asset-rule-tokens.util";

/**
 * Every lift and escalator number `/methodology` lists. Public and the same for everyone, so the
 * server render can hold it.
 */
export const ASSET_RULES_QUERY = gql`
  query AssetRules {
    assetRules {
      enabled
      ridersToConfirm
      ridersToClose
      quietCloseHours
      nudgeDaysReported
      nudgeDaysConfirmed
      unknownDaysReported
      unknownDaysConfirmed
      repeatHours
      undoMinutes
      newIssuesPerDay
      entriesPerDay
      minAccountAgeDays
      closedShownHours
      quietCloseShownDays
      reviewAfterCloseHours
      teamMarkReviewDays
      noteMaxLength
      flagsPerDay
      flagAccountsToHide
      noteHoldHours
    }
  }
`;

export interface AssetRulesQueryData {
  /** `enabled` is no threshold: the page offers the open-data download only while it is true. */
  assetRules: AssetThresholds & { enabled: boolean };
}
