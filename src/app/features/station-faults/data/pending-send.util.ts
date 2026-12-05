/**
 * The send that did not reach the server (spec 9.3, "Send failed or offline"), kept in
 * `localStorage` so a killed tab still shows "Not sent. Retry · Discard". One per unit per account:
 * only the account that tapped can see or send it, and nothing is ever sent by itself. Pure parse
 * and update helpers; the service does the storage I/O.
 */

import type { ReportAssetProblemInput, ReportAssetWorkingInput } from "./fault.queries";

export const PENDING_SEND_KEY = "rosak:asset-fault-pending:v1";

/** `unitKey` of a unit being added (it has no id yet): one pending new unit per station. */
export const NEW_UNIT_KEY = "new";

export interface PendingSend {
  /** `BROKEN` goes to `reportAssetProblem`, `WORKS` to `reportAssetWorking`. */
  kind: "BROKEN" | "WORKS";
  stationId: string;
  /** The asset id, or {@link NEW_UNIT_KEY}. */
  unitKey: string;
  /** How the unit is named in "Not sent": "lift KJ: Ticket level to platform 2". */
  unitText: string;
  assetType: string;
  /** Sent again unchanged on Retry: the same `clientKey`, so a send that did land is not doubled. */
  input: ReportAssetProblemInput | ReportAssetWorkingInput;
  /** When the rider tapped (epoch ms): a "broken" over an hour old asks "Is it still broken?". */
  tappedAt: number;
}

/**
 * A version 4 UUID for a send's `clientKey`. `crypto.randomUUID` is missing in older in-app
 * browsers (and outside secure contexts); the tap must still send, so the same kind of key is built
 * from `crypto.getRandomValues` (RFC 9562, section 5.4).
 */
export function newClientKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type Store = Record<string, Record<string, PendingSend>>;

const slot = (stationId: string, unitKey: string): string => `${stationId}/${unitKey}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toPending(value: unknown): PendingSend | null {
  if (!isRecord(value)) return null;
  const { kind, stationId, unitKey, unitText, assetType, input, tappedAt } = value;
  if (
    (kind !== "BROKEN" && kind !== "WORKS") ||
    typeof stationId !== "string" ||
    typeof unitKey !== "string" ||
    typeof unitText !== "string" ||
    typeof assetType !== "string" ||
    typeof tappedAt !== "number" ||
    !isRecord(input) ||
    typeof input["clientKey"] !== "string"
  ) {
    return null;
  }
  // Checked above: an object with a clientKey; the server validates the rest on Retry.
  const sent = input as unknown as PendingSend["input"];
  return { kind, stationId, unitKey, unitText, assetType, input: sent, tappedAt };
}

function parse(raw: string | null): Store {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    // A corrupt entry is dropped, not fatal: it held at most one unsent tap per unit.
    return {};
  }
  if (!isRecord(value)) return {};
  const store: Store = {};
  for (const [uid, sends] of Object.entries(value)) {
    if (!isRecord(sends)) continue;
    for (const [key, send] of Object.entries(sends)) {
      const pending = toPending(send);
      if (pending && key === slot(pending.stationId, pending.unitKey)) {
        (store[uid] ??= {})[key] = pending;
      }
    }
  }
  return store;
}

/** The account's pending sends at a station, oldest first. */
export function pendingAt(raw: string | null, uid: string, stationId: string): PendingSend[] {
  return Object.values(parse(raw)[uid] ?? {})
    .filter((send) => send.stationId === stationId)
    .sort((a, b) => a.tappedAt - b.tappedAt);
}

/** The stored value with `send` as the account's one pending send for its unit. */
export function withPending(raw: string | null, uid: string, send: PendingSend): string {
  const store = parse(raw);
  (store[uid] ??= {})[slot(send.stationId, send.unitKey)] = send;
  return JSON.stringify(store);
}

/** The stored value without that unit's pending send; `null` once nothing is left. */
export function withoutPending(
  raw: string | null,
  uid: string,
  stationId: string,
  unitKey: string,
): string | null {
  const store = parse(raw);
  const sends = store[uid];
  if (sends) {
    delete sends[slot(stationId, unitKey)];
    if (Object.keys(sends).length === 0) delete store[uid];
  }
  return Object.keys(store).length === 0 ? null : JSON.stringify(store);
}
