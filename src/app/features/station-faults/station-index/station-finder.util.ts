/**
 * The station finder's rules (product spec 9.2): what counts as a problem or as fixed, in what
 * order, the lines under a row and the stations kept on the device. Pure.
 */

import { klInstant } from "../../../core/time/kl-date";
import type { UnitStatus, UnitStatusCode } from "../data/fault.queries";
import {
  evidenceText,
  expectedBackLine,
  hasProblem,
  isLift,
  openIssue,
  twinIds,
  uncheckedLine,
  unitName,
  updatedLine,
} from "../data/status-labels.util";
import type { FinderUnit } from "./station-finder.queries";

export const RECENT_STATIONS_KEY = "rosak:asset-finder-recent:v1";
export const RECENT_STATIONS_MAX = 5;

export interface FinderLists {
  lifts: FinderUnit[];
  escalators: FinderUnit[];
  fixed: FinderUnit[];
}

/** "Fixed" lists only a moderator's, the reporter's and two riders' closes (spec 9.2). */
const FIXED_CODES: ReadonlySet<UnitStatusCode> = new Set<UnitStatusCode>([
  "CHECKED_WORKING",
  "RIDERS_SAY_WORKS",
  "REPORTER_SAYS_WORKS",
]);

const instant = (value: string | null | undefined): number => (value && klInstant(value)) || 0;

/** Fresh problems before "Status unknown" ones, then by name, so a rider can scan for a station. */
function byProblem(a: FinderUnit, b: FinderUnit): number {
  return (
    Number(a.code === "STATUS_UNKNOWN") - Number(b.code === "STATUS_UNKNOWN") ||
    a.asset.station.displayName.localeCompare(b.asset.station.displayName) ||
    unitName(a.asset).localeCompare(unitName(b.asset))
  );
}

export function finderLists(units: readonly FinderUnit[]): FinderLists {
  const listed = units.filter((unit) => isLift(unit.asset) || unit.asset.assetType === "ESCALATOR");
  const problems = listed.filter((unit) => hasProblem(unit.code)).sort(byProblem);
  return {
    lifts: problems.filter((unit) => isLift(unit.asset)),
    escalators: problems.filter((unit) => !isLift(unit.asset)),
    fixed: listed
      .filter((unit) => FIXED_CODES.has(unit.code))
      .sort((a, b) => instant(b.lastClosed?.closedAt) - instant(a.lastClosed?.closedAt)),
  };
}

/**
 * The text under a row's state: the rider numbers (the finder has no vote buttons, spec 9.1) or
 * the age, a team mark's expected date and "not checked yet".
 */
export function finderLines(unit: UnitStatus, now: number): string[] {
  const issue = openIssue(unit);
  let news: string | null;
  if (issue) {
    news = issue.riderCount === 0 ? updatedLine(unit, now) : evidenceText(unit, now);
  } else {
    // A team mark's label already carries its date.
    news = unit.code === "TEAM_MAINTENANCE" ? null : updatedLine(unit, now);
  }
  return [news, expectedBackLine(unit, now), uncheckedLine(unit.asset)].filter(
    (line) => line !== null,
  );
}

/** Units another unit of their class at the same station shares a name with (spec 6.3). */
export function hintedUnits(units: readonly FinderUnit[]): Set<string> {
  const stationIds = new Set(units.map((unit) => unit.asset.station.id));
  return new Set(
    [...stationIds].flatMap((id) => [
      ...twinIds(units.filter((unit) => unit.asset.station.id === id)),
    ]),
  );
}

/** The station ids kept on the device; anything else in that storage reads as none. */
export function parseRecentStations(raw: string | null): string[] {
  let stored: unknown;
  try {
    stored = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  const ids = stored.filter((id): id is string => typeof id === "string" && /^\d+$/.test(id));
  return [...new Set(ids)].slice(0, RECENT_STATIONS_MAX);
}

export function withRecentStation(ids: readonly string[], id: string): string[] {
  return [id, ...ids.filter((kept) => kept !== id)].slice(0, RECENT_STATIONS_MAX);
}
