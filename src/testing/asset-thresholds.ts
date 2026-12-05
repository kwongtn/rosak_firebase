import type { AssetThresholds } from "../app/core/methodology/asset-rule-tokens.util";

/**
 * Backend numbers for specs. None equals the backend's real value, so a number typed into copy
 * cannot pass for one that was read.
 */
export const SAMPLE_THRESHOLDS: AssetThresholds = {
  ridersToConfirm: 3,
  ridersToClose: 4,
  quietCloseHours: 48,
  nudgeDaysReported: 5,
  nudgeDaysConfirmed: 9,
  unknownDaysReported: 17,
  unknownDaysConfirmed: 33,
  repeatHours: 10,
  undoMinutes: 20,
  newIssuesPerDay: 6,
  entriesPerDay: 40,
  minAccountAgeDays: 2,
  closedShownHours: 36,
  quietCloseShownDays: 8,
  reviewAfterCloseHours: 30,
  teamMarkReviewDays: 21,
  noteMaxLength: 150,
  flagsPerDay: 7,
  flagAccountsToHide: 3,
  noteHoldHours: 12,
};
