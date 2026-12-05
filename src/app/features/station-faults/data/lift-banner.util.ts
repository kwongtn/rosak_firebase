/**
 * The station's lift banner (product spec 9.1): lifts only until wide gates arrive. "Out" is a team
 * mark or a confirmed breakdown; "may not work" is unknown, one report or a fix claimed. It names
 * both, so neither hides the other. Pure.
 */

import type { UnitStatus } from "./fault.queries";
import {
  evidenceText,
  isLift,
  isOut,
  mayNotWork,
  teamMarkText,
  uncheckedLine,
  unitName,
} from "./status-labels.util";

export interface LiftBanner {
  /** `out` (red, octagon) when any lift is out of service, else `maybe` (amber, warning). */
  tone: "out" | "maybe";
  text: string;
  /** The named lift's evidence ("4 riders · updated 18 h ago"), when exactly one lift is named
   *  first; with "(not checked yet)" for a unit nobody has checked. */
  evidence: string | null;
  /** Every lift the banner counts, out first, for the operator contacts under it. */
  lifts: UnitStatus[];
}

const STAIRS = "You may need to use stairs.";
const CHECK = "Check before you travel.";

/** The banner for a station's units, or `null` when no lift is out or may not work. */
export function liftBanner(units: readonly UnitStatus[], now: number): LiftBanner | null {
  const lifts = units.filter((unit) => isLift(unit.asset));
  const out = lifts.filter((unit) => isOut(unit.code));
  const maybe = lifts.filter((unit) => mayNotWork(unit.code));
  if (out.length === 0 && maybe.length === 0) return null;

  const evidenceOf = (unit: UnitStatus): string | null => {
    // A team mark shows first (spec 9.1), also over riders' reports still open on the lift.
    const text =
      unit.code === "TEAM_MAINTENANCE" ? teamMarkText(unit, now) : evidenceText(unit, now);
    if (!text) return null;
    return uncheckedLine(unit.asset) ? `${text} (not checked yet)` : text;
  };

  let text: string;
  let named: UnitStatus | null = null;
  if (out.length === 1) {
    named = out[0];
    const first = `Lift out of service: ${unitName(named.asset)}.`;
    if (maybe.length === 0) text = `${first} ${STAIRS}`;
    else if (maybe.length === 1)
      text = `${first} May also not be working: ${unitName(maybe[0].asset)}. ${STAIRS}`;
    else text = `${first} ${maybe.length} more may not be working. ${STAIRS}`;
  } else if (out.length > 1) {
    const more = maybe.length > 0 ? ` ${maybe.length} more may not be working.` : "";
    text = `${out.length} lifts here are out of service.${more} ${STAIRS}`;
  } else if (maybe.length === 1) {
    named = maybe[0];
    text = `A lift here may not be working: ${unitName(named.asset)}. ${CHECK}`;
  } else {
    text = `${maybe.length} lifts here may not be working. ${CHECK}`;
  }

  return {
    tone: out.length > 0 ? "out" : "maybe",
    text,
    evidence: named ? evidenceOf(named) : null,
    lifts: [...out, ...maybe],
  };
}
