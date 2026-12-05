/** What moderators read: fixed wording, the To review groups and why each entry is there. */

import type { NoteFlag } from "../data/fault.queries";
import { FLAG_REASONS, ageText } from "../data/status-labels.util";
import { noteClaimText } from "../data/timeline.util";
import type { ModerationItem, ModerationReason, ModeratorGateData } from "./moderation.queries";

/** The backend's most entries per reason (`QUEUE_CAP`), which it does not serve.
 *  shortcut: change it with the backend's, or read it once the API serves it. */
export const QUEUE_CAP = 50;

export const MOD_TEXT = {
  notSent: "Not sent. Check your connection and try again.",
  notModerator: "Nothing was changed. This account is not a moderator now.",
  withdrawn:
    "This note was withdrawn. Its text is in Django admin. Hide note takes it off this list; to keep it, use Django admin.",
} as const;

const HEADINGS: Readonly<Record<ModerationReason, string>> = {
  FLAGGED_NOTE: "Flagged notes",
  TEAM_MARK_CLAIM: "'It works now' on team-marked units",
  NEEDS_REVIEW: "Marked for review",
  STATUS_UNKNOWN: "Status unknown",
  NEW_UNIT: "Units added by riders",
  OLD_TEAM_MARK: "Old team marks",
};

/** "Flagged: names or describes a person (1), abusive (2).": counts only, never who. */
export function flagsText(flags: readonly NoteFlag[] | null): string | null {
  if (!flags?.length) return null;
  const parts = flags.map(({ reason, count }) => {
    const label = FLAG_REASONS.find((known) => known.code === reason)?.label ?? reason;
    return `${label.toLowerCase()} (${count})`;
  });
  return `Flagged: ${parts.join(", ")}.`;
}

export interface QueueGroup {
  reason: ModerationReason;
  heading: string;
  items: ModerationItem[];
  /** The group holds as many as the backend sends, so there may be more. */
  cut: boolean;
}

/** One group per reason, in the order served. Flagged notes wait while notes are switched off:
 *  then no note control or text shows anywhere (owner rule). */
export function queueGroups(items: readonly ModerationItem[], notesShown: boolean): QueueGroup[] {
  const byReason = new Map<ModerationReason, ModerationItem[]>();
  for (const item of items) {
    if (item.reason === "FLAGGED_NOTE" && !notesShown) continue;
    byReason.set(item.reason, [...(byReason.get(item.reason) ?? []), item]);
  }
  return [...byReason].map(([reason, list]) => ({
    reason,
    heading: HEADINGS[reason],
    items: list,
    cut: list.length >= QUEUE_CAP,
  }));
}

/** Why an entry is under To review. */
export function reasonLine(
  item: ModerationItem,
  rules: Pick<ModeratorGateData["assetRules"], "teamMarkReviewDays">,
  now: number,
): string {
  const age = ageText(item.since, now);
  switch (item.reason) {
    case "FLAGGED_NOTE":
      return `Note flagged ${age}.`;
    case "TEAM_MARK_CLAIM": {
      const claim = item.entry ? noteClaimText(item.entry, now) : `A rider says it works, ${age}`;
      return `${claim}. The team mark stays.`;
    }
    case "NEEDS_REVIEW":
      return `Marked for review. Last news ${age}.`;
    case "STATUS_UNKNOWN":
      return `Status unknown. Last news ${age}.`;
    case "NEW_UNIT":
      return `Added by a rider ${age}, not checked yet.`;
    case "OLD_TEAM_MARK":
      // No date: for a mark that has none, `since` is when the unit was listed.
      return `This team mark is over ${rules.teamMarkReviewDays} days old, has no date, or is past its expected date. Only the MLPTF team can clear it.`;
  }
}
