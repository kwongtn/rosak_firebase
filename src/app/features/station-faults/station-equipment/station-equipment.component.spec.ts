import { ErrorHandler } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import { faultAsset, faultIssue, unitStatus } from "../../../../testing/fault-fixtures";
import {
  STATION,
  board,
  createEquipment,
  fakeAuth,
  result,
  textOf,
  type Harness,
} from "../../../../testing/fault-harness";
import { AUTH_SESSION } from "../../../core/http/auth.interceptor";
import type { UnitStatus } from "../data/fault.queries";
import { NEW_UNIT_KEY, PENDING_SEND_KEY, type PendingSend } from "../data/pending-send.util";

/** 19:00 in Kuala Lumpur on 4 Dec 2026: the fixtures' issue was last reported an hour ago. */
const NOW = new Date("2026-12-04T19:00:00+08:00");

const brokenLift = (over: Partial<UnitStatus> = {}): UnitStatus =>
  unitStatus({
    asset: faultAsset({
      id: "a1",
      lineId: "4",
      shortDescription: "KJ: Ticket level to platform 2",
    }),
    code: "BROKEN_CONFIRMED",
    openIssues: [faultIssue()],
    viewerCanSayWorks: true,
    ...over,
  });
const quietLift = unitStatus({
  asset: faultAsset({ id: "a2", shortDescription: "Ticket level to platform 1" }),
});
const quietEscalator = unitStatus({
  asset: faultAsset({
    id: "e1",
    assetType: "ESCALATOR",
    shortDescription: "Street to ticket level",
  }),
});
const stoppedEscalator = unitStatus({
  asset: faultAsset({
    id: "e2",
    assetType: "ESCALATOR",
    shortDescription: "Ticket level to platform",
  }),
  code: "STOPPED_WALKABLE",
  openIssues: [
    faultIssue({ id: "i2", problem: "STOPPED", state: "REPORTED", stillBrokenCount: 1 }),
  ],
});

let h: Harness;
/** Whether this test already built its harness (with its own auth); `open` builds one otherwise. */
let built = false;

function use(harness: Harness): void {
  h = harness;
  built = true;
}

beforeEach(() => {
  built = false;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

afterEach(() => {
  h?.http.verify();
  vi.useRealTimers();
});

async function open(units: UnitStatus[], over: Parameters<typeof board>[1] = {}): Promise<void> {
  if (!built) use(createEquipment());
  await h.settle();
  h.expectOp("StationBoard").flush({ data: board(units, over) });
  await h.settle();
}

function row(id: string): HTMLElement {
  const el = h.root().querySelector<HTMLElement>(`[data-testid="unit-row"][data-unit="${id}"]`);
  if (!el) throw new Error(`no row for ${id}`);
  return el;
}

function inRow(id: string, testId: string): HTMLElement | null {
  return row(id).querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

/** A keyboard user's tap: the button has focus when it is pressed. */
async function press(el: HTMLElement | null): Promise<void> {
  el?.focus();
  await h.click(el);
}

/** A send kept by account u1 at station 7, as a reload finds it; tapped ten minutes ago. */
function keep(send: Omit<PendingSend, "stationId" | "tappedAt"> & { tappedAt?: number }): void {
  const pending: PendingSend = { stationId: "7", tappedAt: NOW.getTime() - 600_000, ...send };
  localStorage.setItem(
    PENDING_SEND_KEY,
    JSON.stringify({ u1: { [`7/${pending.unitKey}`]: pending } }),
  );
}

// Cached HTML, or a flag switched off while the page is open: the page reads ASSET_FAULTS again.
describe("StationEquipmentComponent: telling the page", () => {
  it("says once that reporting is off, and nothing while it is on", async () => {
    use(createEquipment());
    const off = vi.fn();
    h.fixture.componentInstance.reportingOff.subscribe(off);
    await open([quietLift]);
    expect(off).not.toHaveBeenCalled();

    const paused = board([quietLift], { assetRules: { ...board([]).assetRules, enabled: false } });
    for (let read = 0; read < 2; read++) {
      document.dispatchEvent(new Event("visibilitychange"));
      await h.settle();
      h.expectOp("StationBoard").flush({ data: paused });
      await h.settle();
    }

    expect(off).toHaveBeenCalledTimes(1);
  });
});

describe("StationEquipmentComponent: before the board arrives", () => {
  it("renders only 'Checking rider reports…' on the server, and reads nothing there", async () => {
    h = createEquipment({ platform: "server" });
    await h.settle();

    expect(textOf(h.byTestId("equipment-checking"))).toBe("Checking rider reports…");
    expect(textOf(h.byTestId("station-equipment"))).not.toContain("No current reports");
    expect(h.byTestId("trapped-toggle")).not.toBeNull();
    h.http.expectNone(() => true);
  });

  it("reads the board in the browser, for this station, and says 'Checking' until it lands", async () => {
    h = createEquipment();
    await h.settle();

    expect(textOf(h.byTestId("equipment-checking"))).toBe("Checking rider reports…");
    const request = h.expectOp("StationBoard");
    expect(request.request.body.variables).toEqual({ stationId: "7" });
    request.flush({ data: board([quietLift]) });
    await h.settle();
    expect(h.byTestId("equipment-checking")).toBeNull();
  });

  it("never falls back to 'No current reports' when the board fails", async () => {
    h = createEquipment();
    await h.settle();
    h.expectOp("StationBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    expect(textOf(h.root().querySelector("app-retry-banner"))).toContain("Couldn't load reports.");
    expect(textOf(h.byTestId("station-equipment"))).not.toContain("No current reports");
  });

  it("says the reports may be out of date when a re-read fails, and keeps them", async () => {
    await open([brokenLift(), quietLift]);
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("StationBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    const banner = h.root().querySelector("app-retry-banner")!;
    expect(textOf(banner)).toContain("Couldn't refresh reports. These may be out of date.");
    // Above the states it is about, which stay.
    const after = banner.compareDocumentPosition(row("a1")) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after).toBeTruthy();
    expect(textOf(row("a2"))).toContain("No current reports");

    await h.click(banner.querySelector("button"));
    h.expectOp("StationBoard").flush({ data: board([brokenLift(), quietLift]) });
    await h.settle();
    expect(h.root().querySelector("app-retry-banner")).toBeNull();
  });

  it("keeps Trapped in a lift? when the board fails to load", async () => {
    h = createEquipment();
    await h.settle();
    h.expectOp("StationBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    const toggle = h.byTestId("trapped-toggle");
    expect(toggle).not.toBeNull();
    await h.click(toggle);
    expect(h.byTestId("trapped-call")?.getAttribute("href")).toBe("tel:999");
  });
});

describe("StationEquipmentComponent: the board", () => {
  it("lists lifts first with problems first, and collapses quiet escalators", async () => {
    await open([stoppedEscalator, quietEscalator, quietLift, brokenLift()]);

    const lifts = h.byTestId("lifts")!;
    const liftNames = [...lifts.querySelectorAll('[data-testid="unit-name"]')].map(textOf);
    expect(liftNames).toEqual(["KJ: Ticket level to platform 2", "Ticket level to platform 1"]);

    const escalators = h.byTestId("escalators")!;
    expect(textOf(escalators.querySelector("h3"))).toBe(
      "Escalators (not for wheelchairs or prams)",
    );
    expect(escalators.querySelectorAll('[data-testid="unit-row"]')).toHaveLength(1);
    const toggle = h.byTestId("escalators-toggle")!;
    expect(textOf(toggle)).toBe("Show 1 with no current reports");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    await h.click(toggle);
    expect(escalators.querySelectorAll('[data-testid="unit-row"]')).toHaveLength(2);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(textOf(h.byTestId("equipment-incomplete"))).toBe("This list may be incomplete.");
  });

  it("credits OpenStreetMap once under a list that shows its units, verified ones too", async () => {
    const mapped = (id: string, over: Partial<UnitStatus["asset"]>): UnitStatus =>
      unitStatus({ asset: faultAsset({ id, source: "OSM", ...over }) });
    await open([
      quietLift,
      mapped("o1", { isVerified: false }),
      mapped("o2", { isVerified: true }),
    ]);

    expect(h.root().querySelectorAll('[data-testid="osm-credit"]')).toHaveLength(1);
  });

  it("credits OpenStreetMap for a unit folded away among the quiet escalators", async () => {
    await open([
      quietLift,
      unitStatus({
        asset: faultAsset({ id: "o1", assetType: "ESCALATOR", source: "OSM" }),
      }),
    ]);

    expect(h.byTestId("escalators-toggle")).not.toBeNull();
    expect(h.byTestId("osm-credit")?.getAttribute("href")).toBe(
      "https://www.openstreetmap.org/copyright",
    );
  });

  it("credits nobody where every unit is the team's or a rider's", async () => {
    await open([quietLift, unitStatus({ asset: faultAsset({ id: "r1", source: "RIDER" }) })]);

    expect(h.byTestId("osm-credit")).toBeNull();
  });

  it("collapses only escalators with no current reports, not recently closed ones", async () => {
    const closed = (id: string, code: UnitStatus["code"]): UnitStatus =>
      unitStatus({
        asset: faultAsset({ id, assetType: "ESCALATOR", shortDescription: `Escalator ${id}` }),
        code,
        lastClosed: { id: `c-${id}`, resolution: "RIDERS", closedAt: "2026-12-04T12:00:00" },
      });
    await open([
      quietEscalator,
      closed("e3", "RIDERS_SAY_WORKS"),
      closed("e4", "CHECKED_WORKING"),
      closed("e5", "ONE_RIDER_SAYS_WORKS"),
    ]);

    const escalators = h.byTestId("escalators")!;
    const shown = [...escalators.querySelectorAll<HTMLElement>('[data-testid="unit-row"]')];
    expect(shown.map((el) => el.getAttribute("data-unit"))).toEqual(["e3", "e4", "e5"]);
    expect(textOf(h.byTestId("escalators-toggle"))).toBe("Show 1 with no current reports");
  });

  it("points the escalator toggle only at a list that is on the page", async () => {
    await open([quietLift, quietEscalator]);
    const toggle = h.byTestId("escalators-toggle")!;
    expect(h.root().querySelector("#station-escalator-list")).toBeNull();
    expect(toggle.hasAttribute("aria-controls")).toBe(false);

    await h.click(toggle);
    expect(toggle.getAttribute("aria-controls")).toBe("station-escalator-list");
    expect(h.root().querySelector("#station-escalator-list")).not.toBeNull();
  });

  it("keeps the sticky report bar solid and clear of the phone's home indicator", async () => {
    await open([quietLift]);
    // Solid: nothing under **Report a problem** may show through it.
    expect(h.byTestId("report-bar")?.classList).toContain("bg-background");
    expect(h.byTestId("report-bar")?.className).toContain(
      "pb-[calc(env(safe-area-inset-bottom)+0.75rem)]",
    );
    expect(document.documentElement.style.scrollPaddingBottom).toBe(
      "calc(5.5rem + env(safe-area-inset-bottom))",
    );
    // Nor does the sticky nav: a focused control is scrolled clear of it too.
    expect(document.documentElement.style.scrollPaddingTop).toBe("4.5rem");

    h.fixture.destroy();
    expect(document.documentElement.style.scrollPaddingTop).toBe("");
    expect(document.documentElement.style.scrollPaddingBottom).toBe("");
  });

  it("names the lifts out and the lifts that may not work together, with the operator to ask", async () => {
    const maybe = unitStatus({
      asset: faultAsset({ id: "a3", lineId: "4", shortDescription: "Street to ticket level" }),
      code: "REPORTED_BROKEN",
      openIssues: [faultIssue({ id: "i3", state: "REPORTED", stillBrokenCount: 1 })],
    });
    const out2 = brokenLift({
      asset: faultAsset({ id: "a4", lineId: "4", shortDescription: "B" }),
    });
    await open([brokenLift(), out2, maybe]);

    const banner = h.byTestId("lift-banner")!;
    expect(banner.getAttribute("data-tone")).toBe("out");
    expect(textOf(h.byTestId("lift-banner-text"))).toBe(
      "2 lifts here are out of service. 1 more may not be working. You may need to use stairs.",
    );
    expect(textOf(banner.querySelector('[data-testid="operator-contact"]'))).toContain(
      "Ask Rapid KL before you travel. At the station now? Ask staff for help.",
    );
    expect(banner.querySelector('[data-testid="operator-call"]')?.getAttribute("href")).toBe(
      "tel:+60378852585",
    );
    expect(banner.querySelector("app-operator-contact")?.classList).not.toContain("hidden");
  });

  it("leaves no empty block in the banner for a line with no known operator", async () => {
    await open([
      brokenLift({ asset: faultAsset({ id: "a5", lineId: "99", shortDescription: "Bridge" }) }),
    ]);

    // Hidden, not only empty: an empty flex item still takes the banner's gap.
    const block = h.byTestId("lift-banner")!.querySelector("app-operator-contact")!;
    expect(block.classList).toContain("hidden");
  });

  it("has no banner while every lift is quiet", async () => {
    await open([quietLift]);
    expect(h.byTestId("lift-banner")).toBeNull();
  });

  it("says no lifts are listed when only escalators are", async () => {
    await open([quietEscalator]);
    expect(textOf(h.byTestId("lifts-none"))).toBe("No lifts are listed here yet.");
  });

  it("says the station is not listed yet, with Trapped and 'Report a broken one'", async () => {
    await open([]);

    expect(textOf(h.byTestId("equipment-none"))).toContain(
      "We have not listed this station's lifts and escalators yet, so we cannot tell you if they work.",
    );
    expect(
      h.byTestId("equipment-none")?.querySelector('[data-testid="trapped-toggle"]'),
    ).not.toBeNull();
    expect(textOf(h.byTestId("report-broken-one"))).toBe("Report a broken one");
    expect(h.byTestId("equipment-incomplete")).toBeNull();
  });

  it("shows the lifts heading with its ⓘ, Trapped in a lift? and the caveat", async () => {
    await open([quietLift]);

    const lifts = h.byTestId("lifts")!;
    expect(textOf(lifts.querySelector("h3"))).toBe("Lifts");
    const info = lifts.querySelector<HTMLElement>("app-info-popover button")!;
    await h.click(info);
    const popover = h.byTestId("lifts-popover")!;
    expect(textOf(popover)).toContain(
      "'No current reports' means nobody has told us anything, not that the lift works.",
    );
    expect(popover.querySelector("a")?.getAttribute("href")).toBe("/methodology#equipment");
    await h.click(info);
    expect(textOf(lifts)).toContain(
      "Reported by riders, not the operator. A lift with no reports may still be broken.",
    );
    const toggle = lifts.querySelector<HTMLElement>('[data-testid="trapped-toggle"]')!;
    const panel = lifts.querySelector<HTMLElement>('[data-testid="trapped-panel"]')!;
    expect(panel.hidden).toBe(true);
    await h.click(toggle);
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.querySelector('[data-testid="trapped-call"]')?.getAttribute("href")).toBe(
      "tel:999",
    );
  });

  it("hides every rider button while reporting is paused, and shows the numbers as text", async () => {
    await open([brokenLift(), quietLift], {
      assetRules: { ...board([]).assetRules, enabled: false },
    });

    expect(textOf(h.byTestId("equipment-paused"))).toBe(
      "Reporting is paused. These may be out of date.",
    );
    expect(h.allByTestId("vote-broken")).toHaveLength(0);
    expect(h.allByTestId("report-broken")).toHaveLength(0);
    expect(h.byTestId("report-problem")).toBeNull();
    expect(textOf(inRow("a1", "unit-info"))).toMatch(/4 riders/);
    // The history stays readable (product spec 7.6).
    expect(h.allByTestId("unit-history")).toHaveLength(2);
  });

  it("says only that reporting is paused when nothing is listed to be out of date", async () => {
    await open([], { assetRules: { ...board([]).assetRules, enabled: false } });

    expect(textOf(h.byTestId("equipment-paused"))).toBe("Reporting is paused.");
    expect(h.byTestId("report-broken-one")).toBeNull();
  });

  it("does not repeat a team mark's words under its label while paused", async () => {
    const marked = unitStatus({
      code: "TEAM_MAINTENANCE",
      teamMarkedAt: "2026-12-01T09:00:00.000000",
      expectedBackOn: "2026-12-12",
    });
    await open([marked], { assetRules: { ...board([]).assetRules, enabled: false } });
    const lines = [...row("a1").querySelectorAll('[data-testid="unit-info"]')].map(textOf);
    expect(lines).toEqual(["Expected back 12 Dec"]);
  });

  it("moves a row's age on without re-creating its lines", async () => {
    await open([brokenLift()]);
    const before = textOf(inRow("a1", "unit-info"));
    const warn = vi.spyOn(console, "warn");

    vi.setSystemTime(new Date(NOW.getTime() + 3_600_000));
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();

    expect(textOf(inRow("a1", "unit-info"))).not.toBe(before);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("NG0956");
    warn.mockRestore();
  });

  it("keeps the buttons for a moderator while reporting is paused", async () => {
    await open([brokenLift()], {
      assetRules: { ...board([]).assetRules, enabled: false },
      canModerateAssets: true,
    });
    expect(h.byTestId("vote-broken")).not.toBeNull();
    expect(h.byTestId("report-problem")).not.toBeNull();
  });

  it("has no structural accessibility violation", async () => {
    await open([brokenLift(), quietLift, stoppedEscalator, quietEscalator]);
    await expectNoAxeViolations(h.fixture);
  });
});

describe("StationEquipmentComponent: a unit named after its class", () => {
  // operation/unit_names.py: with no known floors a unit is "Lift, entrance D" or "KJ: Lift, ...".
  it("does not say 'Lift' twice to a screen reader or to the operator", async () => {
    await open([
      brokenLift({
        asset: faultAsset({ id: "a1", lineId: "4", shortDescription: "KJ: Lift, entrance D" }),
      }),
    ]);

    expect(inRow("a1", "vote-broken")?.getAttribute("aria-label")).toBe(
      "Still broken, 4 riders, KJ: Lift, entrance D",
    );
    expect(inRow("a1", "unit-history")?.getAttribute("aria-label")).toBe(
      "History of KJ: Lift, entrance D",
    );
    const whatsapp = h.byTestId("lift-banner")!.querySelector('[data-testid="operator-whatsapp"]');
    expect(decodeURIComponent(whatsapp?.getAttribute("href") ?? "")).toContain(
      "is this working now: KJ: Lift, entrance D?",
    );
  });
});

describe("StationEquipmentComponent: a unit's row", () => {
  it.each([
    ["CHECKED_WORKING", "green"],
    ["RIDERS_SAY_WORKS", "grey"],
    ["REPORTER_SAYS_WORKS", "grey"],
    ["ONE_RIDER_SAYS_WORKS", "grey"],
    ["NO_CURRENT_REPORTS", "grey"],
    ["BROKEN_CONFIRMED", "red"],
    ["REPORTED_BROKEN", "amber"],
  ] as const)("colours %s %s: only a checked unit is green", async (code, tone) => {
    await open([unitStatus({ code })]);
    expect(inRow("a1", "unit-state")?.getAttribute("data-tone")).toBe(tone);
  });

  it("links every row to its unit page with History, named for the unit", async () => {
    await open([brokenLift(), quietLift, quietEscalator]);
    await h.click(h.byTestId("escalators-toggle"));

    const links = h.allByTestId("unit-history");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/station/7/unit/a1",
      "/station/7/unit/a2",
      "/station/7/unit/e1",
    ]);
    expect(textOf(links[0])).toBe("History");
    expect(links[0].getAttribute("aria-label")).toBe(
      "History of lift KJ: Ticket level to platform 2",
    );
  });

  it("shows the server's tallies on the buttons and the viewer's side selected", async () => {
    await open([
      brokenLift({
        openIssues: [
          faultIssue({
            stillBrokenCount: 4,
            worksCount: 1,
            mySide: "BROKEN",
            myLastEntry: { id: "v:9", kind: "BROKEN", at: "2026-12-04T16:00:00.000000" },
          }),
        ],
      }),
    ]);

    const broken = inRow("a1", "vote-broken")!;
    const works = inRow("a1", "vote-works")!;
    expect(textOf(broken)).toBe("Still broken · 4");
    expect(textOf(works)).toBe("It works now · 1");
    expect(broken.getAttribute("aria-pressed")).toBe("true");
    expect(works.getAttribute("aria-pressed")).toBe("false");
    expect(textOf(inRow("a1", "your-vote"))).toBe("Your vote, 3 h ago");
    expect(broken.getAttribute("aria-label")).toMatch(/^Still broken, 4 riders, your vote, lift /);
    expect(broken.getAttribute("aria-describedby")).toContain(inRow("a1", "your-vote")!.id);
  });

  it("reads each line with its own button: 'Your vote' only with the selected side", async () => {
    await open([
      brokenLift({
        openIssues: [
          faultIssue({
            worksCount: 1,
            confirmedAt: null,
            mySide: "BROKEN",
            myLastEntry: { id: "v:9", kind: "BROKEN", at: "2026-12-04T16:00:00.000000" },
          }),
        ],
      }),
    ]);
    const ids = (testId: string): string[] =>
      (inRow("a1", testId)?.getAttribute("aria-describedby") ?? "").split(" ");
    const yourVote = inRow("a1", "your-vote")!.id;
    const needed = inRow("a1", "works-needed")!.id;
    const status = inRow("a1", "unit-status-line")!.id;

    expect(ids("vote-broken")).toContain(yourVote);
    expect(ids("vote-works")).not.toContain(yourVote);
    expect(ids("vote-works")).toContain(needed);
    expect(ids("vote-broken")).not.toContain(needed);
    expect(ids("vote-broken")).toContain(status);
    expect(ids("vote-works")).toContain(status);
  });

  describe("'Still broken?' after a quiet spell (spec 7.5, from assetRules)", () => {
    const quietFor = (over: Partial<UnitStatus> = {}, issue = {}): UnitStatus =>
      brokenLift({
        code: "REPORTED_BROKEN",
        openIssues: [
          faultIssue({
            state: "REPORTED",
            confirmedAt: null,
            stillBrokenCount: 1,
            lastEntryAt: "2026-12-01T10:00:00",
            ...issue,
          }),
        ],
        ...over,
      });

    it("asks on the row, above the vote buttons, once the backend's days have passed", async () => {
      await open([quietFor()]);
      const prompt = inRow("a1", "still-broken-nudge")!;
      expect(textOf(prompt)).toBe("Still broken?");
      expect(
        prompt.compareDocumentPosition(inRow("a1", "vote-buttons")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("uses the confirmed number for a confirmed issue", async () => {
      await open([quietFor({ code: "BROKEN_CONFIRMED" }, { confirmedAt: "2026-11-30T10:00:00" })]);
      expect(inRow("a1", "still-broken-nudge")).toBeNull();
    });

    it("waits for the backend's number of days", async () => {
      await open([quietFor()], {
        assetRules: { ...board([]).assetRules, nudgeDaysReported: 5 },
      });
      expect(inRow("a1", "still-broken-nudge")).toBeNull();
    });

    it("does not ask a viewer who cannot answer", async () => {
      await open([
        quietFor({ viewerCanSayBroken: false, viewerCanSayWorks: false }),
        quietFor({ asset: faultAsset({ id: "a5", shortDescription: "Street to ticket level" }) }),
      ]);
      expect(inRow("a1", "still-broken-nudge")).toBeNull();
      expect(inRow("a5", "still-broken-nudge")).not.toBeNull();
    });

    it("does not ask while reporting is paused", async () => {
      await open([quietFor()], { assetRules: { ...board([]).assetRules, enabled: false } });
      expect(inRow("a1", "still-broken-nudge")).toBeNull();
    });
  });

  it("says when an earlier 'It works now' is not counted, and leaves that side unselected", async () => {
    await open([
      brokenLift({
        openIssues: [
          faultIssue({
            mySide: null,
            myLastEntry: { id: "v:8", kind: "WORKS", at: "2026-12-04T18:30:00.000000" },
          }),
        ],
      }),
    ]);
    expect(inRow("a1", "vote-works")?.getAttribute("aria-pressed")).toBe("false");
    expect(textOf(inRow("a1", "works-not-counted"))).toBe(
      "Your earlier 'It works now' is not counted.",
    );
  });

  it("marks a button aria-disabled, still focusable, while a tap would be ignored", async () => {
    await open([brokenLift({ viewerCanSayBroken: false })]);
    const broken = inRow("a1", "vote-broken")!;
    expect(broken.getAttribute("aria-disabled")).toBe("true");
    expect(broken.hasAttribute("disabled")).toBe(false);
    await h.click(broken);
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
  });

  it("sends 'Still broken' with the open issue, and changes the tally only when the server answers", async () => {
    await open([brokenLift()]);
    const broken = inRow("a1", "vote-broken")!;

    await h.click(broken);
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toEqual({
      assetId: "a1",
      issueId: "i1",
      clientKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Sending");
    expect(inRow("a1", "vote-broken")?.getAttribute("aria-disabled")).toBe("true");
    expect(textOf(inRow("a1", "vote-broken"))).toBe("Still broken · 4");

    sent.flush({ data: { reportAssetProblem: result({ joinedExisting: true }) } });
    await h.settle();
    expect(textOf(inRow("a1", "vote-broken"))).toBe("Still broken · 4");
    h.expectOp("StationBoard").flush({
      data: board([
        brokenLift({ openIssues: [faultIssue({ stillBrokenCount: 5, mySide: "BROKEN" })] }),
      ]),
    });
    await h.settle();
    expect(textOf(inRow("a1", "vote-broken"))).toBe("Still broken · 5");
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Sent. Your report is counted.");
  });

  it("still sends from an old in-app browser without crypto.randomUUID", async () => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      await open([brokenLift()]);
      await h.click(inRow("a1", "vote-broken"));
      const sent = h.expectOp("ReportAssetProblem");
      expect(sent.request.body.variables.input.clientKey).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      sent.flush({ data: { reportAssetProblem: result({ joinedExisting: true }) } });
      await h.settle();
      h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
      await h.settle();
    } finally {
      // The own property hid the prototype's method; removing it brings the method back.
      Reflect.deleteProperty(crypto, "randomUUID");
    }
  });

  it("says a new issue started when the shown issue had just closed", async () => {
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ joinedExisting: false }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe(
      "That issue had just closed, so your report starts a new one.",
    );
  });

  it("asks before 'It works now', moves focus to the question and back on 'No'", async () => {
    await open([brokenLift()]);
    const works = inRow("a1", "vote-works")!;

    await h.click(works);
    const question = inRow("a1", "works-question")!;
    expect(textOf(question)).toBe("Did you just use this lift, or see it working?");
    expect(document.activeElement).toBe(question);
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));

    // "Yes" first: It works now was on the right (spec 7.4).
    const answers = question.parentElement!.querySelectorAll("button");
    expect([...answers].map(textOf)).toEqual(["Yes, it works", "No, go back"]);

    await h.click(inRow("a1", "works-no"));
    expect(inRow("a1", "works-question")).toBeNull();
    expect(document.activeElement).toBe(inRow("a1", "vote-works"));

    await h.click(inRow("a1", "vote-works"));
    await h.click(inRow("a1", "works-yes"));
    const sent = h.expectOp("ReportAssetWorking");
    expect(sent.request.body.variables.input).toEqual({
      assetId: "a1",
      issueId: "i1",
      clientKey: expect.any(String),
    });
    sent.flush({ data: { reportAssetWorking: result() } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
  });

  it("a moderator's 'It works now' carries the lastBrokenAt it was shown", async () => {
    await open([brokenLift()], { canModerateAssets: true });
    await h.click(inRow("a1", "vote-works"));
    expect(textOf(inRow("a1", "works-question"))).toBe(
      "Did you or the operator check it? Riders will see it as working.",
    );
    await h.click(inRow("a1", "works-yes"));
    const sent = h.expectOp("ReportAssetWorking");
    expect(sent.request.body.variables.input.seenLastBrokenAt).toBe("2026-12-04T18:00:00.123456");
    sent.flush({ data: { reportAssetWorking: result() } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
  });

  it("a moderator's 'It works now' carries no lastBrokenAt for an issue it was not asked about", async () => {
    const marked = { code: "TEAM_MAINTENANCE", teamMarkedAt: "2026-12-01T10:00:00" } as const;
    const markedLift = brokenLift({ ...marked, openIssues: [] });
    await open([markedLift], { canModerateAssets: true });
    await h.click(inRow("a1", "vote-works"));

    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("StationBoard").flush({
      data: board([brokenLift(marked)], { canModerateAssets: true }),
    });
    await h.settle();
    await h.click(inRow("a1", "works-yes"));

    const sent = h.expectOp("ReportAssetWorking");
    expect(sent.request.body.variables.input).toMatchObject({ assetId: "a1", issueId: "i1" });
    expect(sent.request.body.variables.input).not.toHaveProperty("seenLastBrokenAt");
    sent.flush({
      data: { reportAssetWorking: result({ outcome: null, error: "CHANGED", entryId: null }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({
      data: board([brokenLift(marked)], { canModerateAssets: true }),
    });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("This changed. Check again.");
  });

  it("keeps a send that got no answer as 'Not sent', and Retry reuses its key", async () => {
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));
    const first = h.expectOp("ReportAssetProblem");
    const key = first.request.body.variables.input.clientKey;
    first.error(new ProgressEvent("error"));
    await h.settle();

    expect(textOf(inRow("a1", "unit-status-line"))).toBe(
      "Not sent: 'Broken' for lift KJ: Ticket level to platform 2.",
    );
    expect(localStorage.getItem(PENDING_SEND_KEY)).toContain(key);
    expect(inRow("a1", "retry")?.getAttribute("aria-label")).toBe(
      "Retry: 'Broken' for lift KJ: Ticket level to platform 2",
    );

    await h.click(inRow("a1", "retry"));
    const again = h.expectOp("ReportAssetProblem");
    expect(again.request.body.variables.input.clientKey).toBe(key);
    again.flush({ data: { reportAssetProblem: result({ joinedExisting: true }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
  });

  it("Discard drops a kept send", async () => {
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();
    await h.click(inRow("a1", "discard"));
    expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
    expect(inRow("a1", "retry")).toBeNull();
  });

  it("drops another account's 'Not sent' when the account changes, and keeps it for its owner", async () => {
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();
    expect(inRow("a1", "retry")).not.toBeNull();

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(inRow("a1", "retry")).toBeNull();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("");

    h.auth.user.set({ uid: "u1" });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(inRow("a1", "retry")).not.toBeNull();
  });

  it.each([
    ["signs out", null],
    ["switches account", { uid: "u2" }],
  ])("shows no answer line of the previous account once it %s", async (_, next) => {
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ joinedExisting: true }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Sent. Your report is counted.");

    h.auth.isLoggedIn.set(next !== null);
    h.auth.user.set(next);
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("");
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("");
  });

  it("shows no Undo answer to an account that took over while it was out", async () => {
    const mine = { id: "r:abc", kind: "BROKEN" as const, at: "2026-12-04T18:55:00.000000" };
    await open([brokenLift({ myLastEntry: mine })]);
    await h.click(inRow("a1", "undo"));
    const undo = h.expectOp("RetractAssetEntry");

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    undo.flush({ data: { retractAssetEntry: result({ entryId: null }) } });
    await h.settle();

    expect(textOf(inRow("a1", "unit-status-line"))).toBe("");
  });

  // Signing in is not leaving an account: what a signed-out rider's tap left must stay.
  it("keeps 'not signed in' when the rider signs in another way", async () => {
    const auth = fakeAuth(false);
    auth.login.mockResolvedValue(undefined);
    use(createEquipment({ auth }));
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));

    auth.isLoggedIn.set(true);
    auth.user.set({ uid: "u1" });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();

    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Not sent: you are not signed in.");
    expect(inRow("a1", "try-again")).not.toBeNull();
  });

  it("keeps 'Signing in…' while the session arrives before the popup answers", async () => {
    const auth = fakeAuth(false);
    let answer!: (user: { uid: string }) => void;
    auth.login.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    use(createEquipment({ auth }));
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));

    auth.isLoggedIn.set(true);
    auth.user.set({ uid: "u1" });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Signing in…");

    answer({ uid: "u1" });
    await h.settle();
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ joinedExisting: true }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Sent. Your report is counted.");
  });

  it("drops the previous viewer's side, Undo and moderator buttons at sign-out, even if the re-read fails", async () => {
    await open(
      [
        brokenLift({
          viewerCanSayBroken: false,
          openIssues: [
            faultIssue({
              mySide: "BROKEN",
              myLastEntry: { id: "r:abc", kind: "BROKEN", at: "2026-12-04T18:55:00.000000" },
            }),
          ],
          myLastEntry: { id: "r:abc", kind: "BROKEN", at: "2026-12-04T18:55:00.000000" },
        }),
      ],
      { assetRules: { ...board([]).assetRules, enabled: false }, canModerateAssets: true },
    );
    expect(inRow("a1", "vote-broken")?.getAttribute("aria-pressed")).toBe("true");
    expect(inRow("a1", "undo")).not.toBeNull();

    h.auth.isLoggedIn.set(false);
    h.auth.user.set(null);
    await h.settle();
    // Before the re-read lands: reporting is paused for a signed-out rider, and nothing of the
    // moderator who signed out is left.
    expect(textOf(h.byTestId("equipment-paused"))).toBe(
      "Reporting is paused. These may be out of date.",
    );
    expect(h.byTestId("vote-broken")).toBeNull();
    expect(h.byTestId("undo")).toBeNull();
    expect(h.byTestId("your-vote")).toBeNull();

    h.expectOp("StationBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    expect(h.byTestId("vote-broken")).toBeNull();
    expect(h.byTestId("undo")).toBeNull();
  });

  it("drops the previous account's side and Undo at an account change, until the re-read lands", async () => {
    const mineAt = "2026-12-04T18:55:00.000000";
    await open([
      brokenLift({
        viewerCanSayBroken: false,
        openIssues: [
          faultIssue({
            mySide: "BROKEN",
            myLastEntry: { id: "r:abc", kind: "BROKEN", at: mineAt },
          }),
        ],
        myLastEntry: { id: "r:abc", kind: "BROKEN", at: mineAt },
      }),
    ]);

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    const broken = inRow("a1", "vote-broken")!;
    expect(broken.getAttribute("aria-pressed")).toBe("false");
    expect(broken.hasAttribute("aria-disabled")).toBe(false);
    expect(inRow("a1", "undo")).toBeNull();
    expect(inRow("a1", "your-vote")).toBeNull();

    const theirs = brokenLift({
      openIssues: [
        faultIssue({ mySide: "BROKEN", myLastEntry: { id: "v:7", kind: "BROKEN", at: mineAt } }),
      ],
      myLastEntry: { id: "v:7", kind: "BROKEN", at: mineAt },
    });
    h.expectOp("StationBoard").flush({ data: board([theirs]) });
    await h.settle();
    expect(inRow("a1", "vote-broken")?.getAttribute("aria-pressed")).toBe("true");
    expect(inRow("a1", "undo")).not.toBeNull();
  });

  it("keeps a moderator's buttons when the next moderator's board reads the same", async () => {
    const paused = {
      assetRules: { ...board([]).assetRules, enabled: false },
      canModerateAssets: true,
    };
    await open([brokenLift()], paused);
    h.auth.user.set({ uid: "u2" });
    await h.settle();
    expect(h.byTestId("vote-broken")).toBeNull();

    h.expectOp("StationBoard").flush({ data: board([brokenLift()], paused) });
    await h.settle();
    expect(h.byTestId("vote-broken")).not.toBeNull();
  });

  it("brings back a kept send after a reload, and asks 'Is it still broken?' when it is over an hour old", async () => {
    localStorage.setItem(
      PENDING_SEND_KEY,
      JSON.stringify({
        u1: {
          "7/a1": {
            kind: "BROKEN",
            stationId: "7",
            unitKey: "a1",
            unitText: "lift KJ: Ticket level to platform 2",
            assetType: "LIFT",
            input: { assetId: "a1", issueId: "i1", clientKey: "k-old" },
            tappedAt: NOW.getTime() - 2 * 3_600_000,
          },
        },
      }),
    );
    await open([brokenLift()]);

    await h.click(inRow("a1", "retry"));
    expect(textOf(inRow("a1", "still-broken-question"))).toBe("Is it still broken?");
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
    await h.click(inRow("a1", "still-broken-yes"));
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input.clientKey).toBe("k-old");
    sent.flush({ data: { reportAssetProblem: result({ joinedExisting: true }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
  });

  it("hides Retry and Discard while a retried send asks its question", async () => {
    keep({
      kind: "WORKS",
      unitKey: "a1",
      unitText: "lift KJ: Ticket level to platform 2",
      assetType: "LIFT",
      input: { assetId: "a1", issueId: "i1", clientKey: "k-works" },
    });
    await open([brokenLift()]);

    await h.click(inRow("a1", "retry"));
    expect(textOf(inRow("a1", "works-question"))).toBe(
      "Did you just use this lift, or see it working?",
    );
    expect(inRow("a1", "retry")).toBeNull();
    expect(inRow("a1", "discard")).toBeNull();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe(
      "Not sent: 'It works now' for lift KJ: Ticket level to platform 2.",
    );

    await h.click(inRow("a1", "works-no"));
    expect(inRow("a1", "retry")).not.toBeNull();
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
  });

  it("sends nothing when the kept tap under a question is gone, even for another account", async () => {
    keep({
      kind: "BROKEN",
      unitKey: "a1",
      unitText: "lift KJ: Ticket level to platform 2",
      assetType: "LIFT",
      input: { assetId: "a1", issueId: "i1", clientKey: "k-old" },
      tappedAt: NOW.getTime() - 2 * 3_600_000,
    });
    await open([brokenLift()]);
    await h.click(inRow("a1", "retry"));
    expect(inRow("a1", "still-broken-question")).not.toBeNull();

    // Another account signs in on this phone while the question is open.
    h.auth.user.set({ uid: "u2" });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();

    await h.click(inRow("a1", "still-broken-yes"));
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
    expect(inRow("a1", "still-broken-question")).toBeNull();
    // u1's kept tap is untouched, for u1 to see again.
    expect(localStorage.getItem(PENDING_SEND_KEY)).toContain("k-old");
  });

  it("never folds away a quiet escalator whose kept send comes back after a reload", async () => {
    keep({
      kind: "BROKEN",
      unitKey: "e1",
      unitText: "escalator Street to ticket level",
      assetType: "ESCALATOR",
      input: { assetId: "e1", problem: "STOPPED", clientKey: "k-e1" },
    });
    await open([quietLift, quietEscalator]);

    expect(h.byTestId("escalators-toggle")).toBeNull();
    expect(textOf(inRow("e1", "unit-status-line"))).toBe(
      "Not sent: 'Broken' for escalator Street to ticket level.",
    );
    expect(inRow("e1", "retry")).not.toBeNull();
  });

  it("keeps a kept send for a unit no longer listed on screen until it is discarded", async () => {
    keep({
      kind: "WORKS",
      unitKey: "gone",
      unitText: "lift Old lift",
      assetType: "LIFT",
      input: { assetId: "gone", issueId: "i9", clientKey: "k-gone" },
    });
    await open([quietLift]);

    const gone = h.byTestId("gone-send")!;
    expect(textOf(gone)).toContain(
      "Not sent: 'It works now' for lift Old lift. That unit is no longer listed.",
    );
    const discard = h.byTestId("gone-send-discard")!;
    expect(discard.getAttribute("aria-label")).toBe("Discard: 'It works now' for lift Old lift");

    await h.click(discard);
    expect(h.byTestId("gone-send")).toBeNull();
    expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
    expect(document.activeElement?.id).toBe("station-equipment-heading");
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
  });

  describe("what the row tells the rider (spec 9.3)", () => {
    const mutation = (r: { body?: { query?: string } }): boolean =>
      r.body?.query?.includes("mutation") ?? false;

    async function answered(units: UnitStatus[]): Promise<void> {
      await h.settle();
      h.expectOp("StationBoard").flush({ data: board(units) });
      await h.settle();
    }

    it("shows no button while the sign-in state is unknown, then the signed-out hint", async () => {
      let ready = (): void => undefined;
      const auth = {
        ...fakeAuth(false),
        whenReady: new Promise<void>((resolve) => (ready = resolve)),
      };
      use(createEquipment({ auth }));
      await h.settle();

      // The board waits for Firebase, so no row (and no popup) can come before it knows.
      expect(textOf(h.byTestId("equipment-checking"))).toBe("Checking rider reports…");
      expect(h.byTestId("report-problem")).toBeNull();
      h.http.expectNone(() => true);

      ready();
      await open([brokenLift()]);
      expect(inRow("a1", "vote-broken")?.getAttribute("aria-disabled")).toBeNull();
      expect(textOf(inRow("a1", "signed-out-hint"))).toBe(
        "Sign in with Google to vote. Other riders never see your name.",
      );
      expect(auth.login).not.toHaveBeenCalled();
    });

    it.each([
      ["the daily limit", "LIMIT_REACHED", "You have reached the daily limit."],
      ["a blocked account", "BLOCKED", "This account cannot report equipment."],
    ] as const)("words %s, keeps nothing and offers no Retry", async (_, error, text) => {
      await open([brokenLift()]);
      await h.click(inRow("a1", "vote-broken"));
      h.expectOp("ReportAssetProblem").flush({
        data: { reportAssetProblem: result({ outcome: null, error, entryId: null }) },
      });
      await answered([brokenLift()]);

      expect(textOf(inRow("a1", "unit-status-line"))).toBe(text);
      expect(inRow("a1", "retry")).toBeNull();
      expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
    });

    it("tells a new account its 'It works now' is recorded but not counted", async () => {
      await open([brokenLift()]);
      await h.click(inRow("a1", "vote-works"));
      await h.click(inRow("a1", "works-yes"));
      h.expectOp("ReportAssetWorking").flush({
        data: { reportAssetWorking: result({ outcome: "RECORDED_NOT_COUNTED" }) },
      });
      await answered([brokenLift()]);

      expect(textOf(inRow("a1", "unit-status-line"))).toBe(
        "Recorded. New accounts cannot clear another rider's report for their first day.",
      );
    });

    it("says a repeat was already sent, and how long ago", async () => {
      const earlier = brokenLift({
        myLastEntry: { id: "r:old", kind: "BROKEN", at: "2026-12-04T16:00:00.000000" },
      });
      await open([earlier]);
      await h.click(inRow("a1", "vote-broken"));
      h.expectOp("ReportAssetProblem").flush({
        data: { reportAssetProblem: result({ outcome: "ALREADY_SENT", entryId: null }) },
      });
      await answered([earlier]);

      expect(textOf(inRow("a1", "unit-status-line"))).toBe(
        "You already reported this 3 h ago. Nothing new was sent.",
      );
    });

    it("says how long ago on a repeat from a page older than the claim", async () => {
      // Claimed in another tab since this page read its board: only the re-read holds the claim.
      await open([brokenLift()]);
      await h.click(inRow("a1", "vote-broken"));
      h.expectOp("ReportAssetProblem").flush({
        data: { reportAssetProblem: result({ outcome: "ALREADY_SENT", entryId: null }) },
      });
      await answered([
        brokenLift({
          myLastEntry: { id: "r:old", kind: "BROKEN", at: "2026-12-04T16:00:00.000000" },
        }),
      ]);

      expect(textOf(inRow("a1", "unit-status-line"))).toBe(
        "You already reported this 3 h ago. Nothing new was sent.",
      );
    });

    it("says moderators were told when a rider says a team-marked lift works", async () => {
      const marked = unitStatus({
        code: "TEAM_MAINTENANCE",
        teamMarkedAt: "2026-12-01T09:00:00.000000",
        viewerCanSayWorks: true,
      });
      await open([marked]);
      await h.click(inRow("a1", "vote-works"));
      await h.click(inRow("a1", "works-yes"));
      const sent = h.expectOp("ReportAssetWorking");
      expect(sent.request.body.variables.input).toEqual({
        assetId: "a1",
        clientKey: expect.any(String),
      });
      sent.flush({ data: { reportAssetWorking: result({ outcome: "SENT_TO_MODERATORS" }) } });
      await answered([marked]);

      expect(textOf(inRow("a1", "unit-status-line"))).toBe(
        "Moderators have been told. Only the MLPTF team can remove the mark.",
      );
    });

    it.each([
      ["UNDO_EXPIRED", "Undo is only possible for 15 minutes."],
      ["UNDO_REFUSED", "This unit already has a newer report."],
    ] as const)("words an Undo the server refuses (%s)", async (error, text) => {
      const mine = brokenLift({
        openIssues: [faultIssue({ mySide: "BROKEN" })],
        myLastEntry: { id: "r:abc", kind: "BROKEN", at: "2026-12-04T18:55:00.000000" },
      });
      await open([mine]);
      await h.click(inRow("a1", "undo"));
      h.expectOp("RetractAssetEntry").flush({
        data: { retractAssetEntry: result({ outcome: null, error, entryId: null }) },
      });
      await answered([mine]);

      expect(textOf(inRow("a1", "unit-status-line"))).toBe(text);
    });

    it("asks 'It works now' again on Retry, then sends the same key", async () => {
      await open([brokenLift()]);
      await h.click(inRow("a1", "vote-works"));
      await h.click(inRow("a1", "works-yes"));
      const first = h.expectOp("ReportAssetWorking");
      const key = first.request.body.variables.input.clientKey;
      first.error(new ProgressEvent("error"));
      await h.settle();
      expect(textOf(inRow("a1", "unit-status-line"))).toBe(
        "Not sent: 'It works now' for lift KJ: Ticket level to platform 2.",
      );

      await h.click(inRow("a1", "retry"));
      expect(textOf(inRow("a1", "works-question"))).toBe(
        "Did you just use this lift, or see it working?",
      );
      h.http.expectNone(mutation);
      await h.click(inRow("a1", "works-yes"));
      const again = h.expectOp("ReportAssetWorking");
      expect(again.request.body.variables.input.clientKey).toBe(key);
      again.flush({ data: { reportAssetWorking: result() } });
      await answered([brokenLift()]);
      expect(textOf(inRow("a1", "unit-status-line"))).toBe("Sent. Thank you.");
    });
  });

  it("signs a signed-out rider in from the tap, then sends", async () => {
    const auth = fakeAuth(false);
    auth.login.mockImplementation(async () => {
      auth.isLoggedIn.set(true);
      auth.user.set({ uid: "u1" });
      return { uid: "u1" };
    });
    use(createEquipment({ auth }));
    await open([brokenLift()]);
    expect(textOf(inRow("a1", "signed-out-hint"))).toBe(
      "Sign in with Google to vote. Other riders never see your name.",
    );

    inRow("a1", "vote-broken")!.click();
    // The popup opens inside the tap, before anything is awaited.
    expect(auth.login).toHaveBeenCalledTimes(1);
    await h.settle();
    // Signing in reads the board again, for the viewer's own side.
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    const sent = h.expectOp("ReportAssetProblem");
    sent.flush({ data: { reportAssetProblem: result({ joinedExisting: true }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
  });

  it("reads the board again after a sign-in-then-send answered before the sign-in re-read", async () => {
    const auth = fakeAuth(false);
    auth.login.mockImplementation(async () => {
      auth.isLoggedIn.set(true);
      auth.user.set({ uid: "u1" });
      return { uid: "u1" };
    });
    use(createEquipment({ auth }));
    await open([brokenLift()]);

    await h.click(inRow("a1", "vote-broken"));
    // The re-read for the new viewer went out before the write, and is still out when it answers.
    const signInRead = h.expectOp("StationBoard");
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ joinedExisting: true }) },
    });
    await h.settle();
    signInRead.flush({ data: board([brokenLift()]) });
    await h.settle();

    const mine = brokenLift({
      openIssues: [faultIssue({ stillBrokenCount: 5, mySide: "BROKEN" })],
      myLastEntry: { id: "v:10", kind: "BROKEN", at: "2026-12-04T18:59:30.000000" },
    });
    h.expectOp("StationBoard").flush({ data: board([mine]) });
    await h.settle();
    expect(textOf(inRow("a1", "vote-broken"))).toBe("Still broken · 5");
    expect(inRow("a1", "vote-broken")?.getAttribute("aria-pressed")).toBe("true");
    expect(inRow("a1", "undo")).not.toBeNull();
  });

  it("says 'not signed in' with Try again and Copy link when sign-in ends without a user", async () => {
    const auth = fakeAuth(false);
    auth.login.mockResolvedValue(undefined);
    use(createEquipment({ auth }));
    await open([brokenLift()]);

    await h.click(inRow("a1", "vote-broken"));
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Not sent: you are not signed in.");
    expect(inRow("a1", "try-again")).not.toBeNull();
    expect(textOf(row("a1"))).toContain(
      "Inside Telegram or WhatsApp? Copy the link and open it in your browser.",
    );
    expect(inRow("a1", "copy-link")).not.toBeNull();
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));

    await h.click(inRow("a1", "try-again"));
    expect(auth.login).toHaveBeenCalledTimes(2);
  });

  it("offers Undo on the viewer's own entry inside the undo window", async () => {
    const mine = brokenLift({
      openIssues: [faultIssue({ mySide: "BROKEN" })],
      myLastEntry: { id: "r:abc", kind: "BROKEN", at: "2026-12-04T18:55:00.000000" },
    });
    await open([mine]);

    await h.click(inRow("a1", "undo"));
    const undo = h.expectOp("RetractAssetEntry");
    expect(undo.request.body.variables).toEqual({ entryId: "r:abc" });
    undo.flush({ data: { retractAssetEntry: result({ entryId: null }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Undone. Your report was removed.");
  });

  it("has no Undo once the window has passed", async () => {
    await open([
      brokenLift({
        myLastEntry: { id: "r:abc", kind: "BROKEN", at: "2026-12-04T18:00:00.000000" },
      }),
    ]);
    expect(inRow("a1", "undo")).toBeNull();
  });

  it("reads the board again when the tab becomes visible", async () => {
    await open([quietLift]);
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([quietLift]) });
    await h.settle();
  });
});

describe("StationEquipmentComponent: focus after a row's own button goes (spec 9.4)", () => {
  const mine = { id: "r:abc", kind: "BROKEN" as const, at: "2026-12-04T18:55:00.000000" };
  const quiet = brokenLift({ code: "NO_CURRENT_REPORTS", openIssues: [] });

  async function answered(
    op: string,
    field: string,
    units: UnitStatus[],
    assetId = "a1",
  ): Promise<void> {
    h.expectOp(op).flush({ data: { [field]: result({ entryId: null, assetId }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board(units) });
    await h.settle();
  }

  it("goes to Report broken after Undo takes the report back", async () => {
    await open([brokenLift({ myLastEntry: mine })]);
    await press(inRow("a1", "undo"));
    await answered("RetractAssetEntry", "retractAssetEntry", [quiet]);

    expect(inRow("a1", "undo")).toBeNull();
    expect(document.activeElement).toBe(inRow("a1", "report-broken"));
  });

  it("leaves focus where the rider moved it meanwhile", async () => {
    await open([brokenLift({ myLastEntry: mine })]);
    await press(inRow("a1", "undo"));
    inRow("a1", "unit-history")!.focus();
    await answered("RetractAssetEntry", "retractAssetEntry", [quiet]);

    expect(document.activeElement).toBe(inRow("a1", "unit-history"));
  });

  it("goes to Report broken after 'It works now' closes the issue", async () => {
    await open([brokenLift()]);
    await press(inRow("a1", "vote-works"));
    await press(inRow("a1", "works-yes"));
    await answered("ReportAssetWorking", "reportAssetWorking", [quiet]);

    expect(document.activeElement).toBe(inRow("a1", "report-broken"));
  });

  it("stays on the row's status line through Retry, whose button goes at once", async () => {
    keep({
      kind: "BROKEN",
      unitKey: "a1",
      unitText: "lift KJ: Ticket level to platform 2",
      assetType: "LIFT",
      input: { assetId: "a1", issueId: "i1", clientKey: "k-a1" },
    });
    await open([brokenLift()]);

    await press(inRow("a1", "retry"));
    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Sending");
    expect(document.activeElement).toBe(inRow("a1", "unit-status-line"));
    await answered("ReportAssetProblem", "reportAssetProblem", [brokenLift()]);
    expect(document.activeElement).toBe(inRow("a1", "unit-status-line"));
  });

  /** Opens the sheet; it is a @defer block, which can take more than one settle on a busy machine. */
  async function openSheetFrom(el: HTMLElement | null): Promise<void> {
    await press(el);
    for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
  }

  const reported = (asset: UnitStatus["asset"]): UnitStatus =>
    brokenLift({ asset, openIssues: [faultIssue({ id: "i9", mySide: "BROKEN" })] });

  it("goes to the unit's row after Done, when the Report broken that opened the sheet is gone", async () => {
    await open([quietLift]);
    await openSheetFrom(inRow("a2", "report-broken"));
    await press(h.byTestId("sheet-send"));
    await answered("ReportAssetProblem", "reportAssetProblem", [reported(quietLift.asset)], "a2");
    await press(h.byTestId("sheet-done"));

    expect(document.activeElement).toBe(inRow("a2", "vote-broken"));
  });

  it("goes to the unit's row when the answer comes after the sheet was closed", async () => {
    await open([quietLift]);
    await openSheetFrom(inRow("a2", "report-broken"));
    await press(h.byTestId("sheet-send"));
    await press(h.root().querySelector<HTMLElement>('[aria-label="Close"]'));
    expect(document.activeElement).toBe(inRow("a2", "report-broken"));
    await answered("ReportAssetProblem", "reportAssetProblem", [reported(quietLift.asset)], "a2");

    expect(document.activeElement).toBe(inRow("a2", "vote-broken"));
  });

  it("leaves focus in another dialog opened before the answer came", async () => {
    await open([quietLift]);
    await openSheetFrom(inRow("a2", "report-broken"));
    await press(h.byTestId("sheet-send"));
    await press(h.root().querySelector<HTMLElement>('[aria-label="Close"]'));
    // Some other sheet, such as the site menu's.
    const other = document.body.appendChild(document.createElement("hlm-sheet"));
    try {
      const elsewhere = other.appendChild(document.createElement("button"));
      elsewhere.focus();
      await answered("ReportAssetProblem", "reportAssetProblem", [reported(quietLift.asset)], "a2");

      expect(document.activeElement).toBe(elsewhere);
    } finally {
      other.remove();
    }
  });

  it("goes to the added unit's row after Done, once 'Report a broken one' is gone", async () => {
    await open([]);
    await openSheetFrom(h.byTestId("report-broken-one"));
    for (const [testId, label] of [
      ["add-kind", "Lift"],
      ["add-level", "Street"],
    ]) {
      await h.click(
        h.allByTestId(testId).find((input) => textOf(input.closest("label")) === label)!,
      );
    }
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    const added = reported(faultAsset({ id: "a9", shortDescription: "Street to ticket level" }));
    await answered("ReportAssetProblem", "reportAssetProblem", [added], "a9");
    await press(h.byTestId("sheet-done"));

    expect(document.activeElement).toBe(inRow("a9", "vote-broken"));
  });

  it("stays on the row's status line through Try again", async () => {
    const auth = fakeAuth(false);
    auth.login.mockResolvedValueOnce(undefined).mockReturnValueOnce(new Promise(() => {}));
    use(createEquipment({ auth }));
    await open([brokenLift()]);
    await press(inRow("a1", "vote-broken"));

    await press(inRow("a1", "try-again"));

    expect(inRow("a1", "try-again")).toBeNull();
    expect(document.activeElement).toBe(inRow("a1", "unit-status-line"));
  });
});

describe("StationEquipmentComponent: the answer is brought into view (spec 9.4)", () => {
  // jsdom has no scrollIntoView: record what it would be asked to show.
  let shown: Array<[Element, unknown]>;
  beforeEach(() => {
    shown = [];
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element, options: unknown) {
        shown.push([this, options]);
      },
    });
  });
  afterEach(() => Reflect.deleteProperty(Element.prototype, "scrollIntoView"));

  const mine = { id: "r:abc", kind: "BROKEN" as const, at: "2026-12-04T18:55:00.000000" };
  const nearest = { block: "nearest" };
  const statusOf = (id: string): [Element, unknown] => [inRow(id, "unit-status-line")!, nearest];

  async function answer(op: string, field: string, units: UnitStatus[]): Promise<void> {
    h.expectOp(op).flush({ data: { [field]: result({ entryId: null }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board(units) });
    await h.settle();
  }

  it("shows a vote's answer once it is in", async () => {
    await open([brokenLift()]);
    await press(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "BLOCKED", entryId: null }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();

    expect(textOf(inRow("a1", "unit-status-line"))).toContain("cannot report equipment");
    expect(shown.at(-1)).toEqual(statusOf("a1"));
  });

  it("shows an Undo's answer", async () => {
    await open([brokenLift({ myLastEntry: mine })]);
    await press(inRow("a1", "undo"));
    await answer("RetractAssetEntry", "retractAssetEntry", [brokenLift()]);

    expect(shown.at(-1)).toEqual(statusOf("a1"));
  });

  it("shows a Retry's answer, and Retry and Discard when it is not sent again", async () => {
    keep({
      kind: "BROKEN",
      unitKey: "a1",
      unitText: "lift KJ: Ticket level to platform 2",
      assetType: "LIFT",
      input: { assetId: "a1", issueId: "i1", clientKey: "k-a1" },
    });
    await open([brokenLift()]);
    // A kept send restored with the page scrolls nothing: the rider did not ask for it.
    expect(shown).toEqual([]);

    await press(inRow("a1", "retry"));
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();

    // The status line last, so it wins when both do not fit; the buttons first, so they show too.
    expect(shown).toEqual([[inRow("a1", "retry")!.parentElement!, nearest], statusOf("a1")]);
  });

  it("leaves the page where it is when the rider has moved elsewhere", async () => {
    await open([brokenLift(), quietLift]);
    await press(inRow("a1", "vote-broken"));
    inRow("a2", "unit-history")!.focus();
    await answer("ReportAssetProblem", "reportAssetProblem", [brokenLift(), quietLift]);

    expect(shown).toEqual([]);
  });
});

describe("StationEquipmentComponent: an answer that arrives after its row is gone", () => {
  // Angular warns (NG0953) when a destroyed component emits.
  let warnings: string[];
  beforeEach(() => {
    warnings = [];
    vi.spyOn(console, "warn").mockImplementation((...args) => void warnings.push(args.join(" ")));
  });
  afterEach(() => vi.restoreAllMocks());

  it("warns about nothing after a vote on a unit that is no longer listed", async () => {
    await open([brokenLift(), quietLift]);
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "UNIT_GONE", entryId: null }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([quietLift]) });
    await h.settle();

    expect(h.allByTestId("unit-row")).toHaveLength(1);
    expect(warnings.join()).not.toContain("NG0953");
  });

  it("warns about nothing after a Retry whose block the report sheet replaced", async () => {
    keep({
      kind: "BROKEN",
      unitKey: NEW_UNIT_KEY,
      unitText: "new lift",
      assetType: "LIFT",
      input: { newUnit: { stationId: "7", kind: "LIFT", levels: ["STREET"] }, clientKey: "k-new" },
    });
    await open([quietLift]);
    await h.click(h.byTestId("send-status-retry"));
    const sent = h.expectOp("ReportAssetProblem");
    await h.click(h.byTestId("report-problem"));
    sent.flush({ data: { reportAssetProblem: result({ assetId: "a9" }) } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([quietLift]) });
    await h.settle();

    expect(warnings.join()).not.toContain("NG0953");
  });
});

describe("StationEquipmentComponent: a unit found no longer listed (spec 9.4)", () => {
  const GONE = "That unit is no longer listed.";
  const mine = { id: "r:abc", kind: "BROKEN" as const, at: "2026-12-04T18:55:00.000000" };
  const otherLift = brokenLift({
    asset: faultAsset({ id: "a3", lineId: "4", shortDescription: "KJ: Street to ticket level" }),
  });
  const note = (): HTMLElement => h.byTestId("equipment-gone")!;
  const heading = (): Element => h.root().querySelector("#station-equipment-heading")!;

  /** Answers the tap with "gone", then the board that no longer lists lift `a1`. */
  async function answerGone(op: "ReportAssetProblem" | "RetractAssetEntry"): Promise<void> {
    const gone = result({ outcome: null, error: "UNIT_GONE", entryId: null });
    h.expectOp(op).flush({
      data: op === "RetractAssetEntry" ? { retractAssetEntry: gone } : { reportAssetProblem: gone },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([otherLift]) });
    await h.settle();
  }

  it("says so, and takes the focus the removed row had", async () => {
    await open([brokenLift(), otherLift]);
    const region = note();
    // A live region is announced only when it is there before its words.
    expect(region.getAttribute("role")).toBe("status");
    expect(textOf(region)).toBe("");
    await press(inRow("a1", "vote-broken"));

    await answerGone("ReportAssetProblem");

    expect(h.allByTestId("unit-row")).toHaveLength(1);
    expect(note()).toBe(region);
    expect(textOf(region)).toBe(GONE);
    expect(region.classList).not.toContain("sr-only");
    expect(document.activeElement).toBe(heading());
  });

  it("leaves focus where the rider has moved it meanwhile", async () => {
    await open([brokenLift(), otherLift]);
    await press(inRow("a1", "vote-broken"));
    const elsewhere = inRow("a3", "vote-works")!;
    elsewhere.focus();

    await answerGone("ReportAssetProblem");

    expect(textOf(note())).toBe(GONE);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("says the same when Undo finds the unit gone, until the next tap that sends", async () => {
    await open([brokenLift({ myLastEntry: mine }), otherLift]);
    await press(inRow("a1", "undo"));

    await answerGone("RetractAssetEntry");

    expect(textOf(note())).toBe(GONE);
    expect(document.activeElement).toBe(heading());

    await h.click(inRow("a3", "vote-broken"));
    expect(textOf(note())).toBe("");
    h.expectOp("ReportAssetProblem").flush({ data: { reportAssetProblem: result() } });
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([otherLift]) });
    await h.settle();
  });

  it("says nothing while the unit is still on screen after a failed re-read", async () => {
    await open([brokenLift(), otherLift]);
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "UNIT_GONE", entryId: null }) },
    });
    await h.settle();
    h.expectOp("StationBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    expect(textOf(inRow("a1", "unit-status-line"))).toBe(GONE);
    expect(textOf(note())).toBe("");
  });

  it("forgets it with the account that tapped", async () => {
    use(createEquipment());
    await open([brokenLift(), otherLift]);
    await h.click(inRow("a1", "vote-broken"));
    await answerGone("ReportAssetProblem");
    expect(textOf(note())).toBe(GONE);

    h.auth.isLoggedIn.set(false);
    h.auth.user.set(null);
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([otherLift]) });
    await h.settle();

    expect(textOf(note())).toBe("");
  });
});

// An expired token that cannot be refreshed (a dead link, or Google's token host blocked). The
// lift states are public.
describe("StationEquipmentComponent: a signed-in rider whose token cannot be got", () => {
  const noToken = Object.assign(new Error("refresh failed"), {
    code: "auth/network-request-failed",
  });
  let idToken: Mock<() => Promise<string | null>>;
  let reported: Mock<(error: unknown) => void>;

  beforeEach(() => {
    idToken = vi.fn(() => Promise.reject(noToken));
    reported = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useValue: { handleError: reported } }],
    });
    use(createEquipment());
    TestBed.inject(AUTH_SESSION).set({ isLoggedIn: h.auth.isLoggedIn, idToken });
  });

  it("reads the board unsigned and shows the lift states", async () => {
    await h.settle();
    const read = h.expectOp("StationBoard");
    expect(read.request.headers.has("firebase-auth-key")).toBe(false);
    read.flush({ data: board([brokenLift(), quietLift]) });
    await h.settle();

    expect(h.root().querySelector("app-retry-banner")).toBeNull();
    expect(textOf(row("a2"))).toContain("No current reports");
    expect(reported).toHaveBeenCalledWith(noToken);
  });

  it("reports the lost token once for the page view, not on every board read", async () => {
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();

    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("StationBoard").flush({ data: board([brokenLift()]) });
    await h.settle();

    expect(idToken).toHaveBeenCalledTimes(2);
    expect(reported).toHaveBeenCalledExactlyOnceWith(noToken);
  });

  it("still says a tap was not sent", async () => {
    await open([brokenLift()]);
    await h.click(inRow("a1", "vote-broken"));

    // The write never leaves without its token.
    h.http.expectNone(() => true);
    expect(textOf(inRow("a1", "unit-status-line"))).toBe(
      "Not sent: 'Broken' for lift KJ: Ticket level to platform 2.",
    );
    expect(inRow("a1", "retry")).not.toBeNull();
  });

  it("shows nothing of the previous account when the next one's token cannot be got", async () => {
    idToken.mockResolvedValueOnce("token-of-u1");
    const mineAt = "2026-12-04T18:55:00.000000";
    const mine = brokenLift({
      openIssues: [
        faultIssue({
          mySide: "BROKEN",
          myLastEntry: { id: "r:abc", kind: "BROKEN", at: mineAt },
        }),
      ],
      myLastEntry: { id: "r:abc", kind: "BROKEN", at: mineAt },
    });
    await h.settle();
    const signed = h.expectOp("StationBoard");
    expect(signed.request.headers.get("firebase-auth-key")).toBe("token-of-u1");
    signed.flush({
      data: board([mine], {
        canModerateAssets: true,
        assetRules: { ...board([]).assetRules, enabled: false },
      }),
    });
    await h.settle();
    expect(inRow("a1", "undo")).not.toBeNull();

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    const next = h.expectOp("StationBoard");
    expect(next.request.headers.has("firebase-auth-key")).toBe(false);
    next.flush({
      data: board([brokenLift()], { assetRules: { ...board([]).assetRules, enabled: false } }),
    });
    await h.settle();

    // Reporting is paused: with no moderator left, no button stays.
    expect(h.byTestId("vote-broken")).toBeNull();
    expect(h.byTestId("undo")).toBeNull();
    expect(h.byTestId("your-vote")).toBeNull();
    expect(h.root().querySelector("app-retry-banner")).toBeNull();
  });
});
