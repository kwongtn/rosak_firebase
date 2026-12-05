import { describe, expect, it } from "vitest";

import {
  NEW_UNIT_KEY,
  newClientKey,
  pendingAt,
  withPending,
  withoutPending,
  type PendingSend,
} from "./pending-send.util";

function send(overrides: Partial<PendingSend> = {}): PendingSend {
  return {
    kind: "BROKEN",
    stationId: "7",
    unitKey: "42",
    unitText: "lift KJ: Ticket level to platform 2",
    assetType: "LIFT",
    input: { assetId: "42", issueId: "i1", clientKey: "k-1" },
    tappedAt: 1_000,
    ...overrides,
  };
}

describe("pending sends", () => {
  it("keeps one per unit per account, the latest tap winning", () => {
    let raw = withPending(null, "u1", send());
    raw = withPending(raw, "u1", send({ kind: "WORKS", tappedAt: 2_000 }));
    raw = withPending(raw, "u1", send({ unitKey: NEW_UNIT_KEY, tappedAt: 1_500 }));
    expect(pendingAt(raw, "u1", "7").map((s) => [s.unitKey, s.kind])).toEqual([
      [NEW_UNIT_KEY, "BROKEN"],
      ["42", "WORKS"],
    ]);
  });

  it("shows an account only its own sends, and only at that station", () => {
    let raw = withPending(null, "u1", send());
    raw = withPending(raw, "u2", send({ unitKey: "43" }));
    raw = withPending(raw, "u1", send({ stationId: "8" }));
    expect(pendingAt(raw, "u1", "7").map((s) => s.unitKey)).toEqual(["42"]);
    expect(pendingAt(raw, "u2", "7").map((s) => s.unitKey)).toEqual(["43"]);
    expect(pendingAt(raw, "u3", "7")).toEqual([]);
  });

  it("removes a send, and the whole value once nothing is left", () => {
    let raw: string | null = withPending(null, "u1", send());
    raw = withPending(raw, "u2", send());
    raw = withoutPending(raw, "u1", "7", "42");
    expect(pendingAt(raw, "u1", "7")).toEqual([]);
    expect(pendingAt(raw, "u2", "7")).toHaveLength(1);
    expect(withoutPending(raw, "u2", "7", "42")).toBeNull();
    expect(withoutPending(null, "u1", "7", "42")).toBeNull();
  });

  it.each([
    ["not JSON", "{oops"],
    ["not an object", "[1,2]"],
    [
      "an entry missing its client key",
      JSON.stringify({ u1: { "7/42": { ...send(), input: {} } } }),
    ],
    ["an unknown kind", JSON.stringify({ u1: { "7/42": { ...send(), kind: "MAYBE" } } })],
    ["a slot that does not match its entry", JSON.stringify({ u1: { "7/99": send() } })],
  ])("drops %s", (_, raw) => {
    expect(pendingAt(raw, "u1", "7")).toEqual([]);
  });

  it("builds a version 4 client key when crypto.randomUUID is missing", () => {
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      const keys = Array.from({ length: 50 }, () => newClientKey());
      expect(keys.every((key) => v4.test(key))).toBe(true);
      expect(new Set(keys).size).toBe(50);
    } finally {
      Reflect.deleteProperty(crypto, "randomUUID");
    }
    expect(newClientKey()).toMatch(v4);
  });

  it("round-trips the input unchanged, so a retry reuses the client key", () => {
    const raw = withPending(null, "u1", send());
    expect(pendingAt(raw, "u1", "7")[0]?.input).toEqual({
      assetId: "42",
      issueId: "i1",
      clientKey: "k-1",
    });
  });
});
