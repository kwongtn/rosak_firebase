import { describe, expect, it } from "vitest";
import { canNest } from "../../../insiden/data/link-thread-selection.util";
import type { SocialMediaLinkRow } from "../data/insiden-console.queries";
import {
  canMoveDown,
  canMoveUp,
  canNestUnder,
  childCountOf,
  compareStoredSequence,
  computeDepths,
  depthRailsFor,
  groupRunsByParentId,
  isPubliclyVisible,
  moveBlockedReason,
  nestBlockedReason,
  renderedLinksOf,
  runOrderIsKnown,
  sequencePlacesOf,
  siblingsOf,
  withAncestorCountsAdjusted,
} from "./link-tree.util";

function makeRow(overrides: Partial<SocialMediaLinkRow> = {}): SocialMediaLinkRow {
  return {
    id: "link-1",
    url: "https://x.com/prasarana/status/1",
    title: "Service alert",
    created: "2026-08-01T09:00:00",
    occurredAt: "2026-08-01T08:30:00",
    parentId: null,
    isThreadRoot: true,
    sublinkCount: 0,
    position: 10,
    completed: false,
    completedAt: null,
    completedBy: null,
    status: "PENDING_APPROVAL",
    isAutomated: false,
    user: null,
    lines: [],
    vehicles: [],
    stations: [],
    categories: [],
    ...overrides,
  };
}

function withoutPosition(row: SocialMediaLinkRow): SocialMediaLinkRow {
  const copy = { ...row } as Record<string, unknown>;
  delete copy["position"];
  return copy as unknown as SocialMediaLinkRow;
}

describe("link-tree.util", () => {
  describe("compareStoredSequence", () => {
    it("orders by position ASC", () => {
      const a = makeRow({ id: "a", position: 20 });
      const b = makeRow({ id: "b", position: 10 });
      expect(compareStoredSequence(a, b)).toBeGreaterThan(0);
    });

    it("breaks a position tie by numeric id, not lexicographically", () => {
      const nine = makeRow({ id: "9", position: 10 });
      const ten = makeRow({ id: "10", position: 10 });
      expect(compareStoredSequence(nine, ten)).toBeLessThan(0);
    });

    it("falls back to a code-unit compare for non-decimal ids", () => {
      const a = makeRow({ id: "abc", position: 10 });
      const b = makeRow({ id: "abd", position: 10 });
      expect(compareStoredSequence(a, b)).toBeLessThan(0);
    });
  });

  describe("groupRunsByParentId", () => {
    it("groups roots under the null key and sorts each run in stored order", () => {
      const rows = [
        makeRow({ id: "b", position: 20 }),
        makeRow({ id: "a", position: 10 }),
        makeRow({ id: "c", position: 15, parentId: "a" }),
      ];
      const runs = groupRunsByParentId(rows);
      expect(runs.get(null)?.map((row) => row.id)).toEqual(["a", "b"]);
      expect(runs.get("a")?.map((row) => row.id)).toEqual(["c"]);
    });

    it("does not mutate the input array", () => {
      const rows = [makeRow({ id: "b", position: 20 }), makeRow({ id: "a", position: 10 })];
      groupRunsByParentId(rows);
      expect(rows.map((row) => row.id)).toEqual(["b", "a"]);
    });

    it("treats an absent parentId as the root run", () => {
      const copy = { ...makeRow({ id: "x" }) } as Record<string, unknown>;
      delete copy["parentId"];
      const runs = groupRunsByParentId([copy as unknown as SocialMediaLinkRow]);
      expect(runs.get(null)?.length).toBe(1);
    });
  });

  describe("computeDepths", () => {
    it("walks the loaded parent chain", () => {
      const rows = [
        makeRow({ id: "root", parentId: null }),
        makeRow({ id: "child", parentId: "root" }),
        makeRow({ id: "grand", parentId: "child" }),
      ];
      const depths = computeDepths(rows);
      expect(depths.get("root")).toBe(0);
      expect(depths.get("child")).toBe(1);
      expect(depths.get("grand")).toBe(2);
    });

    it("treats a row whose parent is not loaded as a root", () => {
      const depths = computeDepths([makeRow({ id: "orphan", parentId: "absent" })]);
      expect(depths.get("orphan")).toBe(0);
    });

    it("terminates and treats a cycle member as depth 0 for the start row", () => {
      const rows = [makeRow({ id: "a", parentId: "b" }), makeRow({ id: "b", parentId: "a" })];
      const depths = computeDepths(rows);
      expect(depths.get("a")).toBe(1);
      expect(depths.get("b")).toBe(1);
    });
  });

  it("depthRailsFor returns one entry per level", () => {
    expect(depthRailsFor(0)).toEqual([]);
    expect(depthRailsFor(3)).toHaveLength(3);
  });

  describe("sibling run helpers", () => {
    const rows = [
      makeRow({ id: "a", position: 10 }),
      makeRow({ id: "b", position: 20 }),
      makeRow({ id: "c", position: 30 }),
    ];
    const runs = groupRunsByParentId(rows);

    it("childCountOf counts loaded children only", () => {
      const withChild = groupRunsByParentId([...rows, makeRow({ id: "d", parentId: "a" })]);
      expect(childCountOf(withChild, rows[0])).toBe(1);
      expect(childCountOf(runs, rows[0])).toBe(0);
    });

    it("sequencePlacesOf places every row in its STORED run", () => {
      const places = sequencePlacesOf(runs);
      expect(places.get("a")).toEqual({ index: 0, length: 3, orderKnown: true });
      expect(places.get("c")).toEqual({ index: 2, length: 3, orderKnown: true });
      expect(places.has("absent")).toBe(false);
    });

    it("sequencePlacesOf answers exactly what a scan of the row's own run answers", () => {
      // Three runs, one of them with an unreadable order, the root run unsorted on arrival.
      const mixed = [
        makeRow({ id: "r3", position: 30 }),
        makeRow({ id: "r1", position: 10 }),
        makeRow({ id: "r2", position: 20 }),
        makeRow({ id: "c2", parentId: "r1", position: 20 }),
        makeRow({ id: "c1", parentId: "r1", position: 10 }),
        makeRow({ id: "g1", parentId: "r2", position: 10 }),
        withoutPosition(makeRow({ id: "g2", parentId: "r2" })),
      ];
      const mixedRuns = groupRunsByParentId(mixed);
      const places = sequencePlacesOf(mixedRuns);
      expect(places.size).toBe(mixed.length);
      for (const row of mixed) {
        const run = siblingsOf(mixedRuns, row);
        expect(places.get(row.id)).toEqual({
          index: run.findIndex((sibling) => sibling.id === row.id),
          length: run.length,
          orderKnown: runOrderIsKnown(mixedRuns, row),
        });
      }
    });

    it("runOrderIsKnown is false when any sibling lacks position", () => {
      const broken = groupRunsByParentId([rows[0], withoutPosition(rows[1])]);
      expect(runOrderIsKnown(broken, rows[0])).toBe(false);
    });

    it("canMoveUp/canMoveDown respect the run ends and the queue gate", () => {
      const places = sequencePlacesOf(runs);
      expect(canMoveUp(places, rows[0], true)).toBe(false);
      expect(canMoveUp(places, rows[1], true)).toBe(true);
      expect(canMoveDown(places, rows[1], true)).toBe(true);
      expect(canMoveDown(places, rows[2], true)).toBe(false);
      expect(canMoveUp(places, rows[1], false)).toBe(false);
      expect(canMoveDown(places, rows[1], false)).toBe(false);
    });

    it("offers neither move for a row that is in no loaded run", () => {
      const places = sequencePlacesOf(runs);
      const absent = makeRow({ id: "absent" });
      expect(canMoveUp(places, absent, true)).toBe(false);
      expect(canMoveDown(places, absent, true)).toBe(false);
    });

    it("moveBlockedReason returns the reason or null when available", () => {
      const places = sequencePlacesOf(runs);
      expect(moveBlockedReason(places, rows[1], "up", true)).toBeNull();
      expect(moveBlockedReason(places, rows[0], "up", true)).toContain("Already first");
      expect(moveBlockedReason(places, rows[2], "down", true)).toContain("Already last");
      expect(moveBlockedReason(places, rows[1], "up", false)).toContain("Show all links");
      const broken = sequencePlacesOf(groupRunsByParentId([rows[0], withoutPosition(rows[1])]));
      expect(moveBlockedReason(broken, rows[1], "up", true)).toContain("stored order");
    });
  });

  describe("nest helpers", () => {
    // The host answers `canNest` once per change to the selection and hands the ticks in as a Set;
    // these go through the same pair so the helpers are judged on what the host really passes.
    const ticks = (ids: string[]) => [canNest(ids), new Set(ids)] as const;

    it("canNestUnder needs one tick and refuses the target itself", () => {
      const link = makeRow({ id: "target" });
      expect(canNestUnder(...ticks([]), link)).toBe(false);
      expect(canNestUnder(...ticks(["a"]), link)).toBe(true);
      expect(canNestUnder(...ticks(["target"]), link)).toBe(false);
      expect(canNestUnder(...ticks(["a", "target"]), link)).toBe(false);
    });

    it("nestBlockedReason names the cycle then the empty tick", () => {
      const link = makeRow({ id: "target" });
      expect(nestBlockedReason(...ticks(["target"]), link)).toContain("tick");
      expect(nestBlockedReason(...ticks([]), link)).toContain("Tick a link first");
      expect(nestBlockedReason(...ticks(["a"]), link)).toBeNull();
    });

    it("answers the same for a duplicated tick as for a single one", () => {
      const link = makeRow({ id: "target" });
      expect(canNestUnder(...ticks(["a", "a"]), link)).toBe(true);
      expect(nestBlockedReason(...ticks(["a", "a"]), link)).toBeNull();
    });
  });

  describe("renderedLinksOf", () => {
    const rows = [
      makeRow({ id: "root", parentId: null }),
      makeRow({ id: "child", parentId: "root", position: 20 }),
      makeRow({ id: "child2", parentId: "root", position: 10 }),
    ];
    const runs = groupRunsByParentId(rows);

    it("collapses children by default", () => {
      expect(renderedLinksOf(rows, new Set(), runs).map((row) => row.id)).toEqual(["root"]);
    });

    it("emits an expanded row's children directly beneath it in stored order", () => {
      const rendered = renderedLinksOf(rows, new Set(["root"]), runs);
      expect(rendered.map((row) => row.id)).toEqual(["root", "child2", "child"]);
    });

    it("appends unreachable cyclic rows after the walk", () => {
      const cyclic = [makeRow({ id: "a", parentId: "b" }), makeRow({ id: "b", parentId: "a" })];
      const rendered = renderedLinksOf(cyclic, new Set(), groupRunsByParentId(cyclic));
      expect(rendered.map((row) => row.id)).toEqual(["a", "b"]);
    });

    it("does not append a child hidden only by a collapsed ancestor", () => {
      const rendered = renderedLinksOf(rows, new Set(), runs);
      expect(rendered.map((row) => row.id)).toEqual(["root"]);
    });
  });

  describe("isPubliclyVisible", () => {
    it("hides a HIDDEN row and an automated capture nobody has approved", () => {
      expect(isPubliclyVisible(makeRow({ status: "HIDDEN" }))).toBe(false);
      expect(isPubliclyVisible(makeRow({ status: "PENDING_APPROVAL", isAutomated: true }))).toBe(
        false,
      );
    });

    it("shows a LIVE row and a community link still awaiting approval", () => {
      expect(isPubliclyVisible(makeRow({ status: "LIVE" }))).toBe(true);
      expect(isPubliclyVisible(makeRow({ status: "LIVE", isAutomated: true }))).toBe(true);
      expect(isPubliclyVisible(makeRow({ status: "PENDING_APPROVAL" }))).toBe(true);
    });
  });

  describe("withAncestorCountsAdjusted", () => {
    // root > mid > leaf, with `mid` carrying a second leaf: root counts 3, mid counts 2.
    const root = makeRow({ id: "root", status: "LIVE", sublinkCount: 3 });
    const mid = makeRow({ id: "mid", parentId: "root", status: "LIVE", sublinkCount: 2 });
    const leaf = makeRow({ id: "leaf", parentId: "mid", status: "LIVE" });
    const other = makeRow({ id: "other", parentId: "mid", status: "LIVE" });
    const rows = [root, mid, leaf, other];
    const countsOf = (list: readonly SocialMediaLinkRow[]) =>
      Object.fromEntries(list.map((row) => [row.id, row.sublinkCount]));

    it("takes a hidden leaf out of every ancestor's count", () => {
      const next = withAncestorCountsAdjusted(rows, leaf, { ...leaf, status: "HIDDEN" });
      expect(countsOf(next)).toEqual({ root: 2, mid: 1, leaf: 0, other: 0 });
    });

    it("takes the row's own visible subtree out with it", () => {
      const hidden = { ...mid, status: "HIDDEN" as const };
      const next = withAncestorCountsAdjusted(rows, mid, hidden);
      // `mid` and its two leaves leave the root's count; `mid`'s own count is untouched.
      expect(countsOf(next)).toEqual({ root: 0, mid: 2, leaf: 0, other: 0 });
    });

    it("puts them back when the row is unhidden", () => {
      const hiddenLeaf = { ...leaf, status: "HIDDEN" as const };
      const hiddenRows = [
        { ...root, sublinkCount: 2 },
        { ...mid, sublinkCount: 1 },
        hiddenLeaf,
        other,
      ];
      const next = withAncestorCountsAdjusted(hiddenRows, hiddenLeaf, leaf);
      expect(countsOf(next)).toEqual({ root: 3, mid: 2, leaf: 0, other: 0 });
    });

    it("stops after the first ancestor the public cannot see", () => {
      // `mid` is hidden, so the root never counted `leaf`: only `mid` loses it.
      const hiddenMid = { ...mid, status: "HIDDEN" as const };
      const tree = [root, hiddenMid, leaf, other];
      const next = withAncestorCountsAdjusted(tree, leaf, { ...leaf, status: "HIDDEN" });
      expect(countsOf(next)).toEqual({ root: 3, mid: 1, leaf: 0, other: 0 });
    });

    it("walks up to an ancestor that is not loaded and no further", () => {
      // `gone` is not in the queue (a filtered page), so `grand` above it is out of reach: the
      // documented shortcut, which leaves its count stale until the next load.
      const grand = makeRow({ id: "grand", status: "LIVE", sublinkCount: 3 });
      const below = makeRow({ id: "below", parentId: "gone", status: "LIVE", sublinkCount: 2 });
      const bottom = makeRow({ id: "bottom", parentId: "below", status: "LIVE" });
      const next = withAncestorCountsAdjusted([grand, below, bottom], bottom, {
        ...bottom,
        status: "HIDDEN",
      });
      expect(countsOf(next)).toEqual({ grand: 3, below: 1, bottom: 0 });
    });

    it("counts an approved automated capture, which was not visible before", () => {
      const capture = makeRow({
        id: "capture",
        parentId: "root",
        status: "PENDING_APPROVAL",
        isAutomated: true,
      });
      const tree = [{ ...root, sublinkCount: 0 }, capture];
      const next = withAncestorCountsAdjusted(tree, capture, { ...capture, status: "LIVE" });
      expect(countsOf(next)).toEqual({ root: 1, capture: 0 });
    });

    it("leaves every count alone when visibility does not change", () => {
      // A completion, and a community link's approval (visible before and after).
      expect(withAncestorCountsAdjusted(rows, leaf, { ...leaf, completed: true })).toBe(rows);
      const pending = makeRow({ id: "pending", parentId: "root", status: "PENDING_APPROVAL" });
      expect(
        withAncestorCountsAdjusted([root, pending], pending, { ...pending, status: "LIVE" }),
      ).toEqual([root, pending]);
    });

    it("never takes a count below zero", () => {
      // A count that is already short of the row's weight (a stale chip) clamps instead of going negative.
      const parent = makeRow({ id: "parent", status: "LIVE", sublinkCount: 1 });
      const child = makeRow({ id: "child", parentId: "parent", status: "LIVE", sublinkCount: 2 });
      const next = withAncestorCountsAdjusted([parent, child], child, {
        ...child,
        status: "HIDDEN",
      });
      expect(countsOf(next)).toEqual({ parent: 0, child: 2 });
    });

    it("returns new rows and leaves its input as it was", () => {
      const next = withAncestorCountsAdjusted(rows, leaf, { ...leaf, status: "HIDDEN" });
      expect(countsOf(next)).toEqual({ root: 2, mid: 1, leaf: 0, other: 0 });
      expect(next).not.toBe(rows);
      expect(rows.map((row) => row.sublinkCount)).toEqual([3, 2, 0, 0]);
      expect(rows[1]).toBe(mid);
    });

    it("stops when the parent chain loops back to the changed row", () => {
      const a = makeRow({ id: "a", parentId: "b", sublinkCount: 0 });
      const b = makeRow({ id: "b", parentId: "a", sublinkCount: 2 });
      const next = withAncestorCountsAdjusted([a, b], a, { ...a, status: "HIDDEN" });
      expect(countsOf(next)).toEqual({ a: 0, b: 1 });
    });

    it("stops when the parent chain loops among ancestors, each counted once", () => {
      // `leaf` hangs under a cycle it is not part of: c -> d -> c.
      const c = makeRow({ id: "c", parentId: "d", sublinkCount: 3 });
      const d = makeRow({ id: "d", parentId: "c", sublinkCount: 3 });
      const below = makeRow({ id: "below", parentId: "c" });
      const next = withAncestorCountsAdjusted([c, d, below], below, { ...below, status: "HIDDEN" });
      expect(countsOf(next)).toEqual({ c: 2, d: 2, below: 0 });
    });
  });
});
