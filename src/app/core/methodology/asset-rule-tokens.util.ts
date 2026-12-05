/**
 * The `assetRules` thresholds riders see, by GraphQL field name. The backend serves them
 * (`ASSET_RULES_QUERY`); none is mirrored in the frontend.
 */
export interface AssetThresholds {
  ridersToConfirm: number;
  ridersToClose: number;
  quietCloseHours: number;
  nudgeDaysReported: number;
  nudgeDaysConfirmed: number;
  unknownDaysReported: number;
  unknownDaysConfirmed: number;
  repeatHours: number;
  undoMinutes: number;
  newIssuesPerDay: number;
  entriesPerDay: number;
  minAccountAgeDays: number;
  closedShownHours: number;
  quietCloseShownDays: number;
  reviewAfterCloseHours: number;
  teamMarkReviewDays: number;
  noteMaxLength: number;
  flagsPerDay: number;
  flagAccountsToHide: number;
  noteHoldHours: number;
}

type Unit = readonly [one: string, many: string];

const RIDERS: Unit = ["rider", "riders"];
const HOURS: Unit = ["hour", "hours"];
const DAYS: Unit = ["day", "days"];

/** The unit each number is read with, so "1 day" and "2 riders" are English. */
const UNITS: Record<keyof AssetThresholds, Unit> = {
  ridersToConfirm: RIDERS,
  ridersToClose: RIDERS,
  quietCloseHours: HOURS,
  nudgeDaysReported: DAYS,
  nudgeDaysConfirmed: DAYS,
  unknownDaysReported: DAYS,
  unknownDaysConfirmed: DAYS,
  repeatHours: HOURS,
  undoMinutes: ["minute", "minutes"],
  newIssuesPerDay: ["new breakdown", "new breakdowns"],
  entriesPerDay: ["report or vote", "reports and votes"],
  minAccountAgeDays: DAYS,
  closedShownHours: HOURS,
  quietCloseShownDays: DAYS,
  reviewAfterCloseHours: HOURS,
  teamMarkReviewDays: DAYS,
  noteMaxLength: ["character", "characters"],
  flagsPerDay: ["flag", "flags"],
  flagAccountsToHide: ["account", "accounts"],
  noteHoldHours: HOURS,
};

/** `{{assetRules.<field>}}` values for `renderMethodologyCopy()`, from one backend answer. */
export function assetRuleTokens(rules: AssetThresholds): Record<string, string> {
  return Object.fromEntries(
    (Object.keys(UNITS) as (keyof AssetThresholds)[]).map((field) => [
      `assetRules.${field}`,
      `${rules[field]} ${UNITS[field][rules[field] === 1 ? 0 : 1]}`,
    ]),
  );
}
