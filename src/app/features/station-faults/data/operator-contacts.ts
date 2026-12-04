/**
 * Whom a rider can tell (product spec 7.12, owner decision Q7): this site does not send reports to
 * the operator. Keyed by `Line.code`. Numbers and hours as the spec's table, checked 4 Dec 2026;
 * recheck them before release. Phase 2 moves this table to the backend so the bot can show it.
 */

import { klDateTimeLocal } from "../../../core/time/kl-date";
import { dayText } from "./status-labels.util";

export type OperatorId = "rapid-kl" | "ktmb" | "erl";

export interface OperatorContact {
  id: OperatorId;
  /** "Ask Rapid KL before you travel." */
  name: string;
  /** As printed for riders. */
  phone: string;
  /** The `tel:` target, in international form. */
  tel: string;
  /** The `wa.me` number, where the operator has one. */
  whatsapp: string | null;
  hours: string;
}

export const OPERATORS: Readonly<Record<OperatorId, OperatorContact>> = {
  "rapid-kl": {
    id: "rapid-kl",
    name: "Rapid KL",
    phone: "03-7885 2585",
    tel: "+60378852585",
    // The spec notes it has had outages; the Call button sits beside it.
    whatsapp: "60378852585",
    hours: "6am to midnight daily",
  },
  ktmb: {
    id: "ktmb",
    name: "KTMB",
    phone: "03-9779 1200",
    tel: "+60397791200",
    whatsapp: null,
    hours: "7am to 10pm",
  },
  erl: {
    id: "erl",
    name: "ERL",
    phone: "03-2267 8000",
    tel: "+60322678000",
    whatsapp: null,
    hours: "Monday to Friday, 8.30am to 6pm",
  },
};

/**
 * `Line.code` to operator. Rapid Rail and Rapid Bus (BRT) riders contact Rapid KL. `Skypark`
 * (defunct) and `KTMB Loco` have no entry, so they show no contact.
 */
export const LINE_OPERATOR: Readonly<Record<string, OperatorId>> = {
  "LRT AGL": "rapid-kl",
  "LRT SPL": "rapid-kl",
  "LRT KJL": "rapid-kl",
  MRL: "rapid-kl",
  "MRT KGL": "rapid-kl",
  "MRT PYL": "rapid-kl",
  "LRT SAL": "rapid-kl",
  "BRT SBL": "rapid-kl",
  "KTMK-PKL": "ktmb",
  "KTMK-SRL": "ktmb",
  "KTMK-PBL": "ktmb",
  "KTMK-PRL": "ktmb",
  "KTM ETS": "ktmb",
  ERL: "erl",
};

export interface StationLineRef {
  id: string;
  code: string;
}

/**
 * The operators to show for units at a station, once each, in the station's line order. A unit on
 * a known line gives that line's operator (none for a line with no entry); a unit with no line
 * gives every operator serving the station.
 */
export function operatorsFor(
  lineIds: ReadonlyArray<string | null>,
  stationLines: readonly StationLineRef[],
): OperatorContact[] {
  const wanted = new Set<OperatorId>();
  const add = (code: string): void => {
    const id = LINE_OPERATOR[code];
    if (id) wanted.add(id);
  };
  for (const lineId of lineIds) {
    if (lineId === null) stationLines.forEach((line) => add(line.code));
    else {
      const line = stationLines.find((candidate) => candidate.id === lineId);
      if (line) add(line.code);
    }
  }
  const order: OperatorId[] = [];
  for (const line of stationLines) {
    const id = LINE_OPERATOR[line.code];
    if (id && wanted.has(id) && !order.includes(id)) order.push(id);
  }
  return order.map((id) => OPERATORS[id]);
}

/** "Rapid KL", "Rapid KL or KTMB", "Rapid KL, KTMB or ERL". */
export function operatorNames(operators: readonly OperatorContact[]): string {
  const names = operators.map((operator) => operator.name);
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/** A `wa.me` link that opens WhatsApp with `text` typed in, or `null` without a WhatsApp number. */
export function whatsappLink(operator: OperatorContact, text: string): string | null {
  return operator.whatsapp
    ? `https://wa.me/${operator.whatsapp}?text=${encodeURIComponent(text)}`
    : null;
}

/** "5 Dec 08:10", the Kuala Lumpur wall clock of an instant. */
function klStamp(ms: number): string {
  const local = klDateTimeLocal(ms);
  return `${dayText(local, ms)} ${local.slice(11, 16)}`;
}

/**
 * The prefilled message, naming station, unit and time. Before travelling it asks; after a report
 * it tells. `units` are the units' public names ("Lift KJ: Ticket level to platform 2").
 */
export function operatorMessage(
  kind: "ask" | "tell",
  station: string,
  units: readonly string[],
  at: number,
): string {
  const list = units.join("; ");
  const stamp = klStamp(at);
  if (kind === "tell") {
    return `Hello. At ${station} station, this is not working: ${list}. Seen ${stamp}.`;
  }
  return list
    ? `Hello. At ${station} station, is this working now: ${list}? Asked ${stamp}.`
    : `Hello. At ${station} station, are the lifts working now? Asked ${stamp}.`;
}
