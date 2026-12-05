/**
 * The unit page's words (product spec 7.6 and 9.2): the headline for the unit's state, "Reported
 * broken N times by M riders", the **What happened** list (phases named in words, durations written
 * out, the current one "so far", a **Closed** line with no duration) and the one line per earlier
 * issue. Pure, and on the Kuala Lumpur clock (`klInstant`), so the server and every browser agree.
 * Every threshold comes from the backend (`assetRules`).
 */

import { klDateKey, klDateTimeLocal, klInstant } from "../../../core/time/kl-date";
import type {
  FaultRules,
  IssuePhase,
  IssueResolution,
  IssueState,
  TimelineEntry,
  TimelineIssue,
  UnitPageStatus,
  UnitStatusCode,
} from "./fault.queries";
import { ageText, dayText, ridersText } from "./status-labels.util";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const OPEN_STATES: ReadonlySet<IssueState> = new Set(["REPORTED", "CONFIRMED", "FIX_REPORTED"]);

/** Codes that show a close: the page then leads with the last closed issue. */
const CLOSE_CODES: ReadonlySet<UnitStatusCode> = new Set<UnitStatusCode>([
  "CHECKED_WORKING",
  "RIDERS_SAY_WORKS",
  "REPORTER_SAYS_WORKS",
  "ONE_RIDER_SAYS_WORKS",
]);

const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? "" : "s"}`;

/**
 * "40 minutes", "5 hours 20 minutes", "1 day 9 hours": the two largest units, cut (never rounded
 * up, so nothing reads longer than it was). Under a minute, or unreadable: "less than a minute".
 */
export function durationText(ms: number): string {
  if (!Number.isFinite(ms) || ms < MINUTE) return "less than a minute";
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (days > 0)
    return hours > 0 ? `${plural(days, "day")} ${plural(hours, "hour")}` : plural(days, "day");
  if (hours > 0) {
    return minutes > 0
      ? `${plural(hours, "hour")} ${plural(minutes, "minute")}`
      : plural(hours, "hour");
  }
  return plural(minutes, "minute");
}

/** "about 2 days 4 hours", or "less than a minute". */
const aboutText = (ms: number): string =>
  ms < MINUTE ? "less than a minute" : `about ${durationText(ms)}`;

/** Milliseconds from `from` to `to` (backend strings or epoch ms), never below zero. */
function between(from: string, to: string | number): number {
  const end = typeof to === "number" ? to : klInstant(to);
  return Math.max(0, end - klInstant(from));
}

/**
 * The phases in words: Reported, Confirmed, May still be broken; a state that comes back reads
 * "Confirmed again" or "Reported again".
 */
export function phaseLabels(states: readonly IssueState[]): string[] {
  const seen = new Set<IssueState>();
  return states.map((state) => {
    const again = seen.has(state);
    seen.add(state);
    switch (state) {
      case "REPORTED":
        return again ? "Reported again" : "Reported";
      case "CONFIRMED":
        return again ? "Confirmed again" : "Confirmed";
      case "FIX_REPORTED":
        return "May still be broken";
      case "RESOLVED":
        return "Closed";
      case "DISMISSED":
        return "Withdrawn";
    }
  });
}

/** "3 said broken · 1 said it works"; `null` when nobody said anything in the phase. */
export function phaseCountsText(
  phase: Pick<IssuePhase, "brokenCount" | "worksCount">,
): string | null {
  const parts = [
    ...(phase.brokenCount > 0 ? [`${phase.brokenCount} said broken`] : []),
    ...(phase.worksCount > 0 ? [`${phase.worksCount} said it works`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Days since the epoch of the Kuala Lumpur calendar day an instant falls on. */
const klDayNumber = (ms: number): number => Date.parse(klDateKey(ms)) / DAY;

/**
 * When a phase started: "Wed 2 Dec 08:10" for the issue's first phase, then the weekday alone
 * ("Thu 17:50") while it names one day of the week that follows; from a week on, the date again.
 * "" when unreadable.
 */
export function phaseTimeText(value: string, first: string, now: number): string {
  const ms = klInstant(value);
  if (Number.isNaN(ms)) return "";
  const weekday = WEEKDAYS[new Date(klDateKey(ms)).getUTCDay()];
  const hm = klDateTimeLocal(ms).slice(11, 16);
  const firstMs = klInstant(first);
  const days = klDayNumber(ms) - klDayNumber(firstMs);
  const short = value !== first && !Number.isNaN(firstMs) && days >= 0 && days < 7;
  return short ? `${weekday} ${hm}` : `${weekday} ${dayText(value, now)} ${hm}`;
}

/** How an issue closed, for its **Closed** line; "" when the backend did not say. */
export function closedHow(
  resolution: IssueResolution | null,
  rules: Pick<FaultRules, "quietCloseHours"> | null,
): string {
  switch (resolution) {
    case "REPORTER":
      return "The reporter said it works";
    case "RIDERS":
      return "Riders said it works";
    case "ONE_RIDER":
      return "A rider said it works";
    case "STAFF":
      return "A moderator checked it works";
    case "NO_OBJECTION":
      return rules
        ? `A rider said it works, and nobody said otherwise for ${rules.quietCloseHours} hours`
        : "A rider said it works, and nobody said otherwise";
    case "EXPIRED":
      return "Closed with no news";
    case "INVALID":
      return "Removed by a moderator";
    case "DUPLICATE":
      return "Merged with another report";
    case "WITHDRAWN":
      return "Every report was undone";
    case null:
      return "";
  }
}

/** One line of **What happened**: "Confirmed · Wed 08:50" over "1 day 9 hours · 3 said broken". */
export interface TimelineRow {
  title: string;
  detail: string;
  /** The open issue's phase now: a filled dot, and its time "so far". */
  current: boolean;
  /** The **Closed** line. */
  closed: boolean;
  /** A moderator checked it works (`STAFF`): the only close drawn green. */
  checked: boolean;
  /** The claims of the phase that have a note, or had one (hidden, removed), oldest first. */
  notes: TimelineEntry[];
}

/** The row a claim belongs to: **Closed** from `closedAt` on, else the phase running at its time
 *  (the first for one from before it). */
function rowOf(at: string, phases: readonly IssuePhase[], closedAt: string | null): number {
  const ms = klInstant(at);
  if (closedAt && ms >= klInstant(closedAt)) return phases.length;
  return Math.max(0, phases.filter((phase) => klInstant(phase.startedAt) <= ms).length - 1);
}

/**
 * **What happened**, oldest first: one row per open phase, its start, how long it lasted (the
 * current one "so far") and its counts; a closed issue ends with **Closed**, when and how, and no
 * duration. Each row holds the notes of its claims; the page decides whether to show them.
 */
export function timelineRows(
  issue: TimelineIssue,
  now: number,
  rules: Pick<FaultRules, "quietCloseHours"> | null,
): TimelineRow[] {
  const isOpen = OPEN_STATES.has(issue.state);
  const phases = issue.phases.filter((phase) => OPEN_STATES.has(phase.state));
  const first = phases[0]?.startedAt ?? issue.openedAt;
  const labels = phaseLabels(phases.map((phase) => phase.state));
  const rows = phases.map((phase, i): TimelineRow => {
    const current = isOpen && phase.endedAt === null && i === phases.length - 1;
    const end = phase.endedAt ?? (isOpen ? now : (issue.closedAt ?? now));
    const lasted = durationText(between(phase.startedAt, end));
    const detail = [current ? `${lasted} so far` : lasted, phaseCountsText(phase)];
    return {
      title: `${labels[i]} · ${phaseTimeText(phase.startedAt, first, now)}`,
      detail: detail.filter((part): part is string => !!part).join(" · "),
      current,
      closed: false,
      checked: false,
      notes: [],
    };
  });
  const closedAt = isOpen ? null : issue.closedAt;
  if (closedAt) {
    rows.push({
      title: `Closed · ${phaseTimeText(closedAt, first, now)}`,
      detail: closedHow(issue.resolution, rules),
      current: false,
      closed: true,
      checked: issue.resolution === "STAFF",
      notes: [],
    });
  }
  for (const entry of issue.entries) {
    if (entry.noteState !== "NONE") rows[rowOf(entry.at, phases, closedAt)]?.notes.push(entry);
  }
  return rows;
}

/** "A rider says it's broken, 2 h ago": who claimed what, and how long ago (spec 7.7). */
export function noteClaimText(
  entry: Pick<TimelineEntry, "kind" | "byModerator" | "at">,
  now: number,
): string {
  const who = entry.byModerator ? "A moderator" : "A rider";
  const claim = entry.kind === "WORKS" ? "it works" : "it's broken";
  return `${who} says ${claim}, ${ageText(entry.at, now)}`;
}

/** `entries` holds the newest claims only: whether the issue's oldest one is not among them. */
export function olderEntriesHidden(issue: Pick<TimelineIssue, "oldest" | "entries">): boolean {
  const first = issue.oldest[0];
  return !!first && !issue.entries.some((entry) => entry.id === first.id);
}

/** Out of use: the first report to now; once closed, to the first counted "works", else the close. */
export function outOfUseMs(issue: TimelineIssue, now: number): number {
  if (OPEN_STATES.has(issue.state)) return between(issue.openedAt, now);
  return between(issue.openedAt, issue.firstWorkingAt ?? issue.closedAt ?? now);
}

/** "Stopped" for an escalator whose latest report says so, else "out of use". */
const outWord = (issue: TimelineIssue): string =>
  issue.problem === "STOPPED" ? "stopped" : "out of use";

const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The issue the page leads with: the open one, else a close the unit still shows. */
export function topIssue(unit: UnitPageStatus): TimelineIssue | null {
  return unit.openIssues[0] ?? (CLOSE_CODES.has(unit.code) ? unit.lastClosed : null);
}

/**
 * The headline under the state (spec 9.2): "Out of use for about 2 days 4 hours" ("Stopped for
 * about …"), "First reported 5 hours ago", "A rider says it works, 2 h ago", "Last reported broken
 * 3 Nov. No news since.", "Was out of use for about 1 day 2 hours", and for a unit with no reports
 * "A lift with no reports may still be broken.". `null` for a team mark with nothing open.
 */
export function headline(unit: UnitPageStatus, now: number): string | null {
  const issue = topIssue(unit);
  if (!issue) {
    if (unit.code !== "NO_CURRENT_REPORTS") return null;
    return unit.asset.assetType === "ESCALATOR"
      ? "An escalator with no reports may still be broken."
      : "A lift with no reports may still be broken.";
  }
  if (!OPEN_STATES.has(issue.state)) {
    return `Was ${outWord(issue)} for ${aboutText(outOfUseMs(issue, now))}`;
  }
  if (unit.code === "STATUS_UNKNOWN") {
    return `Last reported broken ${dayText(issue.lastBrokenAt, now)}. No news since.`;
  }
  switch (issue.state) {
    case "FIX_REPORTED": {
      const since = issue.firstWorkingAt ?? issue.phases.at(-1)?.startedAt ?? issue.lastBrokenAt;
      return `A rider says it works, ${ageText(since, now)}`;
    }
    case "REPORTED": {
      const elapsed = between(issue.openedAt, now);
      return `First reported ${elapsed < MINUTE ? "just now" : `${durationText(elapsed)} ago`}`;
    }
    default:
      return `${capitalised(outWord(issue))} for ${aboutText(outOfUseMs(issue, now))}`;
  }
}

/** "Reported broken 5 times by 4 riders"; `null` when no rider reported it (a moderator did). */
export function reportCountLine(
  issue: Pick<TimelineIssue, "brokenReportCount" | "riderCount">,
): string | null {
  const { brokenReportCount: reports, riderCount: riders } = issue;
  if (reports < 1 || riders < 1) return null;
  return `Reported broken ${reports === 1 ? "once" : `${reports} times`} by ${ridersText(riders)}`;
}

/** "12 Nov: out of use 3 days, 6 reports", the line that opens an earlier issue. */
export function earlierIssueLine(issue: TimelineIssue, now: number): string {
  const day = dayText(issue.openedAt, now);
  const reports =
    issue.brokenReportCount > 0
      ? `${issue.brokenReportCount} report${issue.brokenReportCount === 1 ? "" : "s"}`
      : "marked by a moderator";
  const line = `${outWord(issue)} ${durationText(outOfUseMs(issue, now))}, ${reports}`;
  return day ? `${day}: ${line}` : capitalised(line);
}

/**
 * Of the issues **Show older issues** read earlier, those a fresh first page (newest opened first)
 * says nothing about: not on it, and opened no later than its last. A newer one it leaves out is
 * gone (withdrawn, dismissed or merged), and when that page is the whole list so is every other.
 * shortcut: an issue gone from further down than the first page stays listed until a reload.
 */
export function beyondFirstPage<T extends { id: string; openedAt: string }>(
  older: readonly T[],
  page: readonly T[],
  hasNextPage: boolean,
): T[] {
  const last = page.at(-1);
  if (!last || !hasNextPage) return [];
  const onPage = new Set(page.map((issue) => issue.id));
  const cutoff = klInstant(last.openedAt);
  return older.filter((issue) => !onPage.has(issue.id) && klInstant(issue.openedAt) <= cutoff);
}

/** The unit's listed issues (newest first, as the backend sends them) but the one the page leads with. */
export function earlierIssues<T extends { id: string }>(
  history: readonly T[],
  top: { id: string } | null,
): T[] {
  return history.filter((issue) => issue.id !== top?.id);
}
