/**
 * What riders read about a unit: the state label of product spec 9.1, the lines under it, the vote
 * buttons' names and the result messages of 9.3. Pure, and anchored to Kuala Lumpur time, so the
 * same answer comes back in every zone. Every number a rider reads comes from the backend
 * (`assetRules`, the tallies); none is written here.
 */

import { klDateKey, klDateTimeLocal, klInstant } from "../../../core/time/kl-date";
import type { InfoPopoverLink } from "../../../ui/info-popover/info-popover";
import type {
  AssetReportError,
  AssetReportOutcome,
  FaultAsset,
  FaultIssue,
  FaultRules,
  NoteFlagReason,
  UnitStatus,
  UnitStatusCode,
} from "./fault.queries";

/** The badge colour. Green is used for exactly one state: `CHECKED_WORKING`. */
export type StatusTone = "red" | "amber" | "green" | "grey";

/** The badge icon, so a state never reads by colour alone. */
export type StatusIcon = "wrench" | "question" | "warning" | "octagon" | "tick" | "dashed" | "info";

export interface StatusLabel {
  text: string;
  tone: StatusTone;
  icon: StatusIcon;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Lift", "Escalator", or the raw type for a class this build does not know. */
export function classLabel(assetType: string): string {
  if (assetType === "LIFT") return "Lift";
  if (assetType === "ESCALATOR") return "Escalator";
  return assetType;
}

export const isLift = (asset: Pick<FaultAsset, "assetType">): boolean => asset.assetType === "LIFT";

/** The unit's public name: its short description, else its official id, else its class. */
export function unitName(
  asset: Pick<FaultAsset, "shortDescription" | "officialid" | "assetType">,
): string {
  return asset.shortDescription || asset.officialid || classLabel(asset.assetType);
}

/**
 * The ids of units whose class and name another unit at the station shares (spec 6.3): those show
 * the moderator's "how to find it" (`longDescription`) under the name, on rows and in "Which one?".
 */
export function twinIds(units: readonly UnitStatus[]): Set<string> {
  const key = (unit: UnitStatus): string => `${unit.asset.assetType}|${unitName(unit.asset)}`;
  const counts = new Map<string, number>();
  for (const unit of units) counts.set(key(unit), (counts.get(key(unit)) ?? 0) + 1);
  return new Set(
    units.filter((unit) => (counts.get(key(unit)) ?? 0) > 1).map((unit) => unit.asset.id),
  );
}

/**
 * The class word to put before the unit's name ("Lift"), or "" when the name already starts with
 * it, after an optional line prefix: the backend names a unit with no known floors "Lift, entrance
 * D" or "KJ: Lift, ..." (rosak_backend `operation/unit_names.py`).
 */
export function classWord(
  asset: Pick<FaultAsset, "shortDescription" | "officialid" | "assetType">,
): string {
  const label = classLabel(asset.assetType);
  return new RegExp(`^(?:[A-Z]+: )?${label}\\b`, "i").test(unitName(asset)) ? "" : label;
}

/** "Lift KJ: Ticket level to platform 2", or "KJ: Lift, entrance D". */
export function classedName(
  asset: Pick<FaultAsset, "shortDescription" | "officialid" | "assetType">,
): string {
  const word = classWord(asset);
  return word ? `${word} ${unitName(asset)}` : unitName(asset);
}

/** The unit as a screen reader names it after a button: "lift KJ: Ticket level to platform 2". */
export function spokenUnit(
  asset: Pick<FaultAsset, "shortDescription" | "officialid" | "assetType">,
): string {
  const word = classWord(asset).toLowerCase();
  return word ? `${word} ${unitName(asset)}` : unitName(asset);
}

/** Codes that mean something is wrong now (or nobody knows): they sort first and never collapse. */
const PROBLEM_CODES: ReadonlySet<UnitStatusCode> = new Set<UnitStatusCode>([
  "TEAM_MAINTENANCE",
  "STATUS_UNKNOWN",
  "MAYBE_BROKEN",
  "STOPPED_WALKABLE",
  "BROKEN_CONFIRMED",
  "REPORTED_BROKEN",
  "PROBLEM_REPORTED",
]);

export const hasProblem = (code: UnitStatusCode): boolean => PROBLEM_CODES.has(code);

/** A lift the banner calls "out of service": a team mark or a confirmed breakdown. */
export const isOut = (code: UnitStatusCode): boolean =>
  code === "TEAM_MAINTENANCE" || code === "BROKEN_CONFIRMED";

/** A lift the banner says "may not work": unknown, one report, or a fix claimed. */
export const mayNotWork = (code: UnitStatusCode): boolean =>
  code === "STATUS_UNKNOWN" || code === "REPORTED_BROKEN" || code === "MAYBE_BROKEN";

/** The open "cannot use" issue, if any (phase 1a has at most one per unit). */
export const openIssue = (unit: UnitStatus): FaultIssue | null => unit.openIssues[0] ?? null;

/** `YYYY`, month index, day, `HH:mm` of a backend value on the Kuala Lumpur clock; `null` if unreadable. */
function klParts(value: string): { year: string; month: number; day: number; hm: string } | null {
  const ms = klInstant(value);
  if (Number.isNaN(ms)) return null;
  const local = klDateTimeLocal(ms); // YYYY-MM-DDTHH:mm
  return {
    year: local.slice(0, 4),
    month: Number(local.slice(5, 7)) - 1,
    day: Number(local.slice(8, 10)),
    hm: local.slice(11, 16),
  };
}

/** "1 Dec", or "3 Nov 2025" outside the current Kuala Lumpur year; "" when unreadable. */
export function dayText(value: string, now: number): string {
  const parts = klParts(value);
  if (!parts) return "";
  const text = `${parts.day} ${MONTHS[parts.month]}`;
  return parts.year === klDateKey(now).slice(0, 4) ? text : `${text} ${parts.year}`;
}

/** "14:20" on the same Kuala Lumpur day, else "4 Dec 14:20"; "" when unreadable. */
export function timeText(value: string, now: number): string {
  const parts = klParts(value);
  if (!parts) return "";
  const sameDay = klDateKey(klInstant(value)) === klDateKey(now);
  return sameDay ? parts.hm : `${dayText(value, now)} ${parts.hm}`;
}

/** "just now", "20 min ago", "18 h ago", "1 day ago", "3 days ago". A future time reads "just now". */
export function ageText(value: string, now: number): string {
  const elapsed = now - klInstant(value);
  if (!Number.isFinite(elapsed) || elapsed < 60_000) return "just now";
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export const ridersText = (count: number): string => `${count} rider${count === 1 ? "" : "s"}`;

/**
 * The state label, badge colour and icon (product spec 9.1). The server picks the code, so the
 * website and Telegram agree; this only words it. `problemLabel` names a usable problem (phase 2).
 */
export function statusLabel(unit: UnitStatus, now: number, problemLabel = ""): StatusLabel {
  const issue = openIssue(unit);
  switch (unit.code) {
    case "TEAM_MAINTENANCE": {
      const day = unit.teamMarkedAt ? dayText(unit.teamMarkedAt, now) : "";
      return {
        text: `Under maintenance, marked by the MLPTF team${day ? `, ${day}` : ""}`,
        tone: "red",
        icon: "wrench",
      };
    }
    case "STATUS_UNKNOWN": {
      const day = issue ? dayText(issue.lastBrokenAt, now) : "";
      return {
        text: `Status unknown${day ? `, last reported broken ${day}` : ""}`,
        tone: "amber",
        icon: "question",
      };
    }
    case "MAYBE_BROKEN":
      return { text: "May still be broken. A rider says it works", tone: "amber", icon: "warning" };
    case "STOPPED_WALKABLE":
      return { text: "Stopped, can be walked", tone: "amber", icon: "warning" };
    case "BROKEN_CONFIRMED":
      return { text: "Broken, confirmed", tone: "red", icon: "octagon" };
    case "REPORTED_BROKEN":
      return { text: "Reported broken", tone: "amber", icon: "warning" };
    case "CHECKED_WORKING": {
      const time = unit.lastClosed?.closedAt ? timeText(unit.lastClosed.closedAt, now) : "";
      return { text: `Working, checked${time ? ` ${time}` : ""}`, tone: "green", icon: "tick" };
    }
    case "RIDERS_SAY_WORKS":
      return { text: "Riders say it works again", tone: "grey", icon: "tick" };
    case "REPORTER_SAYS_WORKS":
      return { text: "The reporter says it works again", tone: "grey", icon: "tick" };
    case "ONE_RIDER_SAYS_WORKS":
      return { text: "A rider says it works again, not confirmed", tone: "grey", icon: "dashed" };
    case "PROBLEM_REPORTED":
      return {
        text: problemLabel ? `Has a problem: ${problemLabel.toLowerCase()}` : "Has a problem",
        tone: "grey",
        icon: "info",
      };
    case "NO_CURRENT_REPORTS":
      return { text: "No current reports", tone: "grey", icon: "dashed" };
  }
}

/**
 * The line under the label: "Updated 20 min ago" for an open issue (or "Marked by a moderator" when
 * no rider reported it) and for a recent close; `null` otherwise (a team mark carries its date).
 */
export function updatedLine(unit: UnitStatus, now: number): string | null {
  const issue = openIssue(unit);
  if (issue) {
    return issue.riderCount === 0
      ? "Marked by a moderator"
      : `Updated ${ageText(issue.lastEntryAt, now)}`;
  }
  if (unit.code !== "NO_CURRENT_REPORTS" && unit.lastClosed?.closedAt) {
    return `Updated ${ageText(unit.lastClosed.closedAt, now)}`;
  }
  return null;
}

/** "Expected back 12 Dec", or "Was expected back 12 Dec" once that Kuala Lumpur day is over. */
export function expectedBackLine(unit: UnitStatus, now: number): string | null {
  if (unit.code !== "TEAM_MAINTENANCE" || !unit.expectedBackOn) return null;
  const day = dayText(unit.expectedBackOn, now);
  if (!day) return null;
  return unit.expectedBackOn < klDateKey(now) ? `Was expected back ${day}` : `Expected back ${day}`;
}

/** "Added by a rider, not checked yet" or "From OpenStreetMap, not checked yet"; `null` if checked. */
export function uncheckedLine(asset: Pick<FaultAsset, "isVerified" | "source">): string | null {
  if (asset.isVerified) return null;
  if (asset.source === "OSM") return "From OpenStreetMap, not checked yet";
  return "Added by a rider, not checked yet";
}

/**
 * The evidence as text, where no vote button carries the tally (the banner, reporting paused):
 * "4 riders · updated 18 h ago", "Updated 18 h ago" when the tally is nil, "Marked by the MLPTF team,
 * 1 Dec" for a team mark with nothing open; `null` when there is nothing to say.
 */
export function evidenceText(unit: UnitStatus, now: number): string | null {
  const issue = openIssue(unit);
  if (issue) {
    const age = ageText(issue.lastEntryAt, now);
    return issue.stillBrokenCount > 0
      ? `${ridersText(issue.stillBrokenCount)} · updated ${age}`
      : `Updated ${age}`;
  }
  return unit.code === "TEAM_MAINTENANCE" ? teamMarkText(unit, now) : null;
}

/** "Marked by the MLPTF team, 1 Dec": a team mark's evidence. */
export function teamMarkText(unit: Pick<UnitStatus, "teamMarkedAt">, now: number): string {
  const day = unit.teamMarkedAt ? dayText(unit.teamMarkedAt, now) : "";
  return `Marked by the MLPTF team${day ? `, ${day}` : ""}`;
}

/** The two vote buttons. */
export type VoteSide = "BROKEN" | "WORKS";

export const VOTE_TEXT: Readonly<Record<VoteSide, string>> = {
  BROKEN: "Still broken",
  WORKS: "It works now",
};

/** "Still broken · 4"; a side with no votes shows no number. */
export function voteText(side: VoteSide, count: number): string {
  return count > 0 ? `${VOTE_TEXT[side]} · ${count}` : VOTE_TEXT[side];
}

/** A moderator's words for the same two buttons on a unit's page (spec 7.10). */
export const MODERATOR_VOTE_TEXT: Readonly<Record<VoteSide, string>> = {
  BROKEN: "Confirm broken",
  WORKS: "Fixed, checked",
};

/** A moderator's tally, where the buttons say what they do instead of counting; `null` with none. */
export function tallyLine(
  issue: Pick<FaultIssue, "stillBrokenCount" | "worksCount">,
): string | null {
  const { stillBrokenCount: broken, worksCount: works } = issue;
  const parts: string[] = [];
  if (broken > 0) parts.push(`${ridersText(broken)} say${broken === 1 ? "s" : ""} it is broken`);
  if (works > 0) {
    parts.push(`${broken > 0 ? works : ridersText(works)} say${works === 1 ? "s" : ""} it works`);
  }
  return parts.length > 0 ? `Counted now: ${parts.join(", ")}.` : null;
}

/**
 * The button's accessible name: its visible text first, then the tally and the unit, and "your
 * vote" on the side the viewer is counted on: "Still broken, 4 riders, your vote, lift …".
 * `words` is the visible text where it is not the rider's.
 */
export function voteName(
  side: VoteSide,
  count: number,
  mine: boolean,
  asset: FaultAsset,
  words: string = VOTE_TEXT[side],
): string {
  return [
    words,
    ...(count > 0 ? [ridersText(count)] : []),
    ...(mine ? ["your vote"] : []),
    spokenUnit(asset),
  ].join(", ");
}

/**
 * What it takes to close, while at least one "works" stands (spec 9.2): "One more rider saying it
 * works will mark it working.", plus "So will 72 hours with no 'Still broken'." on an issue that was
 * never confirmed. Nothing on a team-marked unit (the mark stays) or with no "works" standing.
 */
export function worksNeededLine(
  issue: FaultIssue,
  rules: Pick<FaultRules, "ridersToClose" | "quietCloseHours">,
  teamMarked: boolean,
): string | null {
  const remaining = rules.ridersToClose - issue.worksCount;
  if (teamMarked || issue.worksCount < 1 || remaining < 1) return null;
  const who = remaining === 1 ? "One more rider" : `${remaining} more riders`;
  const line = `${who} saying it works will mark it working.`;
  return issue.confirmedAt === null
    ? `${line} So will ${rules.quietCloseHours} hours with no 'Still broken'.`
    : line;
}

/**
 * Whether the row asks "Still broken?" (spec 7.5, 8.7; build notes 5.3): the open issue's latest
 * entry is at least `nudgeDaysReported` days old, or `nudgeDaysConfirmed` for an issue that was
 * ever confirmed. Both numbers come from `assetRules`.
 */
export function stillBrokenDue(
  issue: Pick<FaultIssue, "confirmedAt" | "lastEntryAt">,
  rules: Pick<FaultRules, "nudgeDaysReported" | "nudgeDaysConfirmed">,
  now: number,
): boolean {
  const days = issue.confirmedAt ? rules.nudgeDaysConfirmed : rules.nudgeDaysReported;
  const quiet = now - klInstant(issue.lastEntryAt);
  return Number.isFinite(quiet) && quiet >= days * 86_400_000;
}

/** "Your vote, 3 h ago" under the side the viewer is counted on, from their latest claim's time. */
export function yourVoteLine(issue: FaultIssue, now: number): string | null {
  const entry = issue.myLastEntry;
  if (!issue.mySide || !entry || entry.kind !== issue.mySide) return null;
  return `Your vote, ${ageText(entry.at, now)}`;
}

/** Shown when the viewer's latest claim is a "works" the tally does not count. */
export function worksNotCounted(issue: FaultIssue): boolean {
  return issue.myLastEntry?.kind === "WORKS" && issue.mySide !== "WORKS";
}

/** The question "It works now" asks first (spec 7.4; moderators 7.10). */
export function worksQuestion(assetType: string, moderator: boolean, teamMarked: boolean): string {
  if (moderator) {
    return teamMarked
      ? "Did you or the operator check it? The team mark stays, so riders still see 'Under maintenance'. Only the MLPTF team can clear it."
      : "Did you or the operator check it? Riders will see it as working.";
  }
  return assetType === "ESCALATOR"
    ? "Did you just use this escalator, or see it running?"
    : "Did you just use this lift, or see it working?";
}

/** What a kept send was, for "Not sent: …" and its buttons: "'Broken' for lift KJ: …". */
export function keptSendText(send: { kind: VoteSide; unitText: string }): string {
  return `${send.kind === "WORKS" ? "'It works now'" : "'Broken'"} for ${send.unitText}`;
}

/** Fixed wording of the interface states (spec 9.3, 7.3, 7.4). */
export const FAULT_TEXT = {
  unitGone: "That unit is no longer listed.",
  sending: "Sending",
  signedOutHint: "Sign in with Google to vote. Other riders never see your name.",
  notSignedIn: "Not sent: you are not signed in.",
  copyLinkHint: "Inside Telegram or WhatsApp? Copy the link and open it in your browser.",
  linkCopied: "Link copied. Open it in your browser.",
  linkNotCopied: "Couldn't copy the link. Copy it from the address bar.",
  stillBrokenQuestion: "Is it still broken?",
  worksNotCounted: "Your earlier 'It works now' is not counted.",
  paused: "Reporting is paused. These may be out of date.",
  notRefreshed: "Couldn't refresh reports. These may be out of date.",
  pausedNoneListed: "Reporting is paused.",
  liftOnly: "Faults that do not stop you using it cannot be reported yet.",
  newUnitChecked: "A moderator will check the new entry.",
  undone: "Undone. Your report was removed.",
  notUndone: "Not undone. Check your connection and try Undo again.",
  changed: "This changed. Check again.",
  counted: "Sent. Your report is counted.",
  confirmed: "Confirmed broken.",
  fixedChecked: "Marked as fixed, checked.",
  issueHadClosed: "That issue had just closed, so your report starts a new one.",
  joinedAnother: "Sent. Another rider had just reported it too, so your report adds to theirs.",
  noteSwitchedOff: "Notes are switched off. Send again without one.",
  noteRefused: "Notes cannot contain links, @names or long numbers.",
  // After a moderator's hide nothing is waiting, so this does not say "waiting for a moderator".
  noteHeld: "A note of yours was hidden, so you cannot add one for now. Send without a note.",
  noteLabel: "Add a note (optional)",
  noteHint: "Everyone can read this. No names or phone numbers.",
  noteTeamHint: "Only moderators see this note.",
  noteAdded: "Your note is added.",
  noteToModerators: "Your note is sent to the moderators.",
  noteHasOne: "That report already has a note.",
  noteNotSent: "Not sent. Check your connection and send the note again.",
  noteLeft: "Your note was not sent.",
  noteEmpty: "Write a note first.",
  flagQuestion: "Why are you flagging this note?",
  flagChoose: "Choose why first.",
  flagSent: "Flag sent. A moderator will check the note.",
  flaggedAlready: "You already flagged this note.",
  flagged: "You flagged this note.",
  flagNotSent: "Not sent. Check your connection and try again.",
  removeQuestion: "Remove your note? You cannot undo this. Your report stays.",
  noteRemoved: "Your note is removed.",
  noteNotRemoved: "Not removed. Check your connection and try again.",
} as const;

/** Nothing but spaces and invisible (format) characters: the server counts that as no note. */
export const isBlankNote = (text: string): boolean => text.replace(/[\s\p{Cf}]/gu, "") === "";

/** The "How this is counted" link of the equipment popovers. */
export const EQUIPMENT_METHOD_LINK: InfoPopoverLink = {
  text: "How this is counted",
  routerLink: "/methodology",
  fragment: "equipment",
};

/** What a server answer tells the rider, by outcome or error (spec 9.3). */
export interface ResultContext {
  /** The viewer's earlier claim time, for "You already reported this 3 h ago." */
  earlierAt: string | null;
  now: number;
  rules:
    | (Pick<FaultRules, "undoMinutes"> & { notesEnabled?: boolean; minAccountAgeDays?: number })
    | null;
  /** `ASSET_CONTACT_ADDRESS`; left out of the sentence while empty. */
  contactAddress: string;
}

/** "for their first day", from the backend's `minAccountAgeDays`; "at first" while unread. */
function newAccountWait(rules: Pick<FaultRules, "minAccountAgeDays"> | null): string {
  if (!rules) return "at first";
  const days = rules.minAccountAgeDays;
  return days === 1 ? "for their first day" : `for their first ${days} days`;
}

export function outcomeText(
  outcome: AssetReportOutcome,
  ctx: Pick<ResultContext, "earlierAt" | "now"> & {
    rules: Pick<FaultRules, "minAccountAgeDays"> | null;
  },
): string {
  switch (outcome) {
    case "RECORDED":
      return "Sent. Thank you.";
    case "RECORDED_NOT_COUNTED":
      return `Recorded. New accounts cannot clear another rider's report ${newAccountWait(ctx.rules)}.`;
    case "ALREADY_SENT":
      return ctx.earlierAt
        ? `You already reported this ${ageText(ctx.earlierAt, ctx.now)}. Nothing new was sent.`
        : "You already reported this. Nothing new was sent.";
    case "SENT_TO_MODERATORS":
      return "Moderators have been told. Only the MLPTF team can remove the mark.";
  }
}

/** Why a note can be flagged (product spec 7.7). */
export const FLAG_REASONS: ReadonlyArray<{ code: NoteFlagReason; label: string }> = [
  { code: "PERSONAL_INFO", label: "Names or describes a person" },
  { code: "ABUSE", label: "Abusive" },
  { code: "SPAM", label: "Spam" },
  { code: "WRONG", label: "Wrong" },
];

/** "New accounts can flag after one day.", with where to write for a removal meanwhile. */
function accountTooNew(ctx: ResultContext): string {
  const days = ctx.rules?.minAccountAgeDays;
  const wait =
    days === undefined
      ? "New accounts cannot flag yet."
      : `New accounts can flag after ${days === 1 ? "one day" : `${days} days`}.`;
  return ctx.contactAddress
    ? `${wait} To have a note removed now, write to ${ctx.contactAddress}.`
    : wait;
}

/** As {@link errorText}, for a note added alone, where there is no report to send without it. */
export function addNoteErrorText(error: AssetReportError, ctx: ResultContext): string {
  if (error === "NOTE_HELD") return "A note of yours was hidden, so you cannot add one for now.";
  if (error === "NOTE_REJECTED" && ctx.rules?.notesEnabled === false) {
    return "Notes are switched off.";
  }
  return errorText(error, ctx);
}

export function errorText(error: AssetReportError, ctx: ResultContext): string {
  switch (error) {
    case "NOTE_REJECTED":
      return ctx.rules?.notesEnabled === false
        ? FAULT_TEXT.noteSwitchedOff
        : FAULT_TEXT.noteRefused;
    case "NOTE_HELD":
      return FAULT_TEXT.noteHeld;
    case "ACCOUNT_TOO_NEW":
      return accountTooNew(ctx);
    case "LIMIT_REACHED":
      return "You have reached the daily limit.";
    case "BLOCKED":
      return ctx.contactAddress
        ? `This account cannot report equipment. Questions: ${ctx.contactAddress}.`
        : "This account cannot report equipment.";
    case "DISABLED":
      return FAULT_TEXT.paused;
    case "UNDO_EXPIRED":
      return ctx.rules
        ? `Undo is only possible for ${ctx.rules.undoMinutes} minutes.`
        : "Undo is no longer possible.";
    case "UNDO_REFUSED":
      return "This unit already has a newer report.";
    case "UNIT_GONE":
      return FAULT_TEXT.unitGone;
    case "CHANGED":
      return "This changed. Check again.";
    case "PROBLEM_REQUIRED":
      return "Choose what is wrong first.";
    case "SIMILAR_UNIT":
      return "A listed unit may be the same one. Check the list.";
  }
}
