import { Meta, Title } from "@angular/platform-browser";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import {
  faultAsset,
  phase,
  timelineIssue,
  unitPageStatus,
} from "../../../../testing/fault-fixtures";
import {
  createUnitPage,
  fakeAuth,
  issuePage,
  result,
  RULES,
  textOf,
  unitBoardData,
  unitPageData,
  type UnitPageHarness,
} from "../../../../testing/fault-harness";
import { mytInstant } from "../../../../testing/naive-myt";
import { ANONYMOUS, AUTH_SESSION } from "../../../core/http/auth.interceptor";
import type { TimelineIssue, UnitPageStatus } from "../data/fault.queries";
import { PENDING_SEND_KEY } from "../data/pending-send.util";

/** Fri 4 Dec 2026 12:10 in Kuala Lumpur: the moment of product spec 9.2's unit page mock-up. */
const NOW = mytInstant("2026-12-04", "12:10:00");

const LIFT = faultAsset({
  id: "42",
  lineId: "4",
  shortDescription: "KJ: Ticket level to platform 2",
  longDescription: "Left lift as you face the doors",
});

const brokenLift = (over: Partial<UnitPageStatus> = {}): UnitPageStatus =>
  unitPageStatus({
    asset: LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [timelineIssue()],
    viewerCanSayWorks: true,
    ...over,
  });

/** Closed by riders on Thu 3 Dec at 20:00. */
const closedIssue = (over: Partial<TimelineIssue> = {}) =>
  timelineIssue({
    id: "i9",
    state: "RESOLVED",
    resolution: "RIDERS",
    stillBrokenCount: 0,
    firstWorkingAt: "2026-12-03T10:10:00",
    closedAt: "2026-12-03T20:00:00",
    phases: [
      phase("REPORTED", "2026-12-02T08:10:00", "2026-12-02T08:50:00", 1, 0),
      phase("CONFIRMED", "2026-12-02T08:50:00", "2026-12-03T10:10:00", 4, 0),
      phase("FIX_REPORTED", "2026-12-03T10:10:00", "2026-12-03T20:00:00", 0, 2),
    ],
    ...over,
  });

const earlier = (id: string, openedAt: string, closedAt: string, reports: number) =>
  closedIssue({
    id,
    openedAt,
    firstWorkingAt: null,
    closedAt,
    brokenReportCount: reports,
    phases: [phase("REPORTED", openedAt, closedAt, reports, 0)],
    resolution: "REPORTER",
  });

/** What the page's read of `ASSET_FAULTS` answers. */
const flagAnswer = (enabled: boolean) => ({ data: { assetRules: { enabled } } });

let h: UnitPageHarness;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  document.title = "MLPTF | Station";
});

afterEach(() => {
  h?.http.verify();
  vi.useRealTimers();
});

/** The page in a browser: the identity answered, then the unit's board. */
async function open(
  units: UnitPageStatus[],
  history: TimelineIssue[] = [],
  over: Parameters<typeof unitBoardData>[2] = {},
  options: Parameters<typeof createUnitPage>[0] = {},
): Promise<void> {
  h = await createUnitPage(options);
  await h.settle();
  h.expectOp("UnitPage").flush({ data: unitPageData() });
  await h.settle();
  h.expectOp("UnitBoard").flush({ data: unitBoardData(units, history, over) });
  await h.settle();
}

describe("UnitPage: the server render", () => {
  it("renders the unit's identity, Trapped in a lift? and 'Checking', and no state", async () => {
    h = await createUnitPage({ platform: "server" });
    await h.settle();
    const request = h.expectOp("UnitPage");
    expect(request.request.body.variables).toEqual({ stationId: "7", assetId: "42" });
    request.flush({ data: unitPageData() });
    await h.settle();

    const back = h.byTestId("unit-back")!;
    expect(back.getAttribute("href")).toBe("/station/7");
    expect(textOf(back)).toBe("Back to Pasar Seni");
    expect(textOf(h.byTestId("unit-title"))).toBe("Lift · KJ: Ticket level to platform 2");
    expect(h.byTestId("unit-title")!.tagName).toBe("H1");
    expect(textOf(h.byTestId("unit-gates"))).toBe("Inside the ticket gates");
    expect(textOf(h.byTestId("unit-description"))).toBe("Left lift as you face the doors");
    expect(h.byTestId("trapped-toggle")).not.toBeNull();
    expect(textOf(h.byTestId("unit-checking"))).toBe("Checking rider reports…");
    const page = textOf(h.byTestId("unit-page"));
    expect(page).not.toContain("No current reports");
    expect(h.byTestId("unit-state")).toBeNull();
    expect(h.byTestId("vote-buttons")).toBeNull();
    h.http.expectNone(() => true);
  });

  it("names the unit and its station in the title and share tags, with no state", async () => {
    h = await createUnitPage({ platform: "server" });
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();

    const title = "Lift KJ: Ticket level to platform 2, Pasar Seni | MLPTF";
    expect(TestBed.inject(Title).getTitle()).toBe(title);
    const meta = TestBed.inject(Meta);
    expect(meta.getTag('property="og:title"')?.content).toBe(title);
    const description = meta.getTag('name="description"')?.content ?? "";
    expect(description).toBe(
      "Lift KJ: Ticket level to platform 2 at Pasar Seni station: what riders report about it, and its history.",
    );
    expect(meta.getTag('property="og:description"')?.content).toBe(description);
  });

  it("credits OpenStreetMap in the server's HTML for a unit from OpenStreetMap", async () => {
    h = await createUnitPage({ platform: "server" });
    await h.settle();
    h.expectOp("UnitPage").flush({
      data: unitPageData({ assets: [{ ...unitPageData().assets[0], source: "OSM" }] }),
    });
    await h.settle();

    expect(h.byTestId("osm-credit")?.getAttribute("href")).toBe(
      "https://www.openstreetmap.org/copyright",
    );
  });

  it("credits nobody for a unit that is not from OpenStreetMap", async () => {
    h = await createUnitPage({ platform: "server" });
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();

    expect(h.byTestId("osm-credit")).toBeNull();
  });

  it("does not say 'Lift' twice for a unit the backend named after its class", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({
      data: unitPageData({
        assets: [{ ...unitPageData().assets[0], shortDescription: "KJ: Lift, entrance D" }],
      }),
    });
    await h.settle();

    expect(textOf(h.byTestId("unit-title"))).toBe("KJ: Lift, entrance D");
    expect(TestBed.inject(Title).getTitle()).toBe("KJ: Lift, entrance D, Pasar Seni | MLPTF");
    const whatsapp = h
      .byTestId("operator-contact")!
      .querySelector('[data-testid="operator-whatsapp"]');
    expect(decodeURIComponent(whatsapp?.getAttribute("href") ?? "")).toContain(
      "is this working now: KJ: Lift, entrance D?",
    );
    h.expectOp("UnitBoard").flush({ data: unitBoardData([unitPageStatus({ asset: LIFT })]) });
    await h.settle();
  });

  it("answers 404 with 'That unit is no longer listed' and the station link when the unit is not there", async () => {
    const responseInit: ResponseInit = {};
    h = await createUnitPage({ platform: "server", responseInit });
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData({ assets: [] }) });
    await h.settle();

    expect(responseInit.status).toBe(404);
    expect(textOf(h.byTestId("unit-not-listed"))).toContain("That unit is no longer listed.");
    // With no unit to name, the message is the page's heading.
    expect(textOf(h.root().querySelector("h1"))).toBe("That unit is no longer listed.");
    const link = h.byTestId("unit-not-listed-link")!;
    expect(link.getAttribute("href")).toBe("/station/7");
    expect(textOf(link)).toBe("Go to Pasar Seni");
    expect(TestBed.inject(Title).getTitle()).toBe("MLPTF | Page not found");
    expect(h.byTestId("unit-checking")).toBeNull();
  });

  it("renders the app's 404 page for a station that does not exist", async () => {
    h = await createUnitPage({ platform: "server" });
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData({ stations: [], assets: [] }) });
    await h.settle();

    expect(h.byTestId("unit-not-found")).not.toBeNull();
    expect(h.byTestId("unit-page")).toBeNull();
  });

  it.each([
    ["station", { stationId: "pasar-seni" }],
    ["unit", { assetId: "lift-1" }],
  ])("asks nothing for an id that cannot be a %s, and says not found", async (_label, ids) => {
    h = await createUnitPage(ids);
    await h.settle();
    h.http.expectNone(() => true);
    expect(h.byTestId("unit-not-found")).not.toBeNull();
  });

  it("shows a placeholder while the unit loads, and a retry banner (not a 404) when it fails", async () => {
    h = await createUnitPage();
    await h.settle();
    expect(h.byTestId("unit-loading")).not.toBeNull();

    h.expectOp("UnitPage").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    expect(textOf(h.byTestId("unit-page"))).toContain("Couldn't load this unit.");
    expect(h.byTestId("unit-loading")).toBeNull();
    expect(h.byTestId("unit-not-found")).toBeNull();
  });

  // Spec 7.13: a shared or alert link opened while the backend is down.
  it("keeps the way back and Trapped in a lift? while the unit loads and when it cannot be read", async () => {
    h = await createUnitPage();
    await h.settle();
    expect(h.byTestId("unit-loading")).not.toBeNull();
    expect(h.byTestId("unit-back")?.getAttribute("href")).toBe("/station/7");
    expect(textOf(h.byTestId("unit-back"))).toBe("Back to the station");
    await h.click(h.byTestId("trapped-toggle"));

    h.expectOp("UnitPage").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    expect(textOf(h.byTestId("unit-page"))).toContain("Couldn't load this unit.");
    expect(h.byTestId("unit-back")?.getAttribute("href")).toBe("/station/7");
    // The same disclosure: what the rider opened while it loaded stays open.
    expect(h.byTestId("trapped-toggle")?.getAttribute("aria-expanded")).toBe("true");
    expect(h.byTestId("trapped-call")?.getAttribute("href")).toBe("tel:999");
  });
});

describe("UnitPage: the state, read in the browser", () => {
  it("scrolls a focused control clear of the sticky nav, only while it is open", async () => {
    await open([brokenLift()]);
    expect(document.documentElement.style.scrollPaddingTop).toBe("4.5rem");

    h.fixture.destroy();
    expect(document.documentElement.style.scrollPaddingTop).toBe("");
  });

  it("reads this one unit, and shows its state, headline, counts, votes and operator", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    const request = h.expectOp("UnitBoard");
    expect(request.request.body.variables).toEqual({ assetId: "42" });
    request.flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();

    expect(h.byTestId("unit-checking")).toBeNull();
    expect(textOf(h.byTestId("unit-state"))).toBe("Broken, confirmed");
    expect(textOf(h.byTestId("unit-headline"))).toBe("Out of use for about 2 days 4 hours");
    expect(textOf(h.byTestId("unit-report-count"))).toBe("Reported broken 5 times by 4 riders");
    expect(textOf(h.byTestId("vote-broken"))).toBe("Still broken · 4");
    expect(textOf(h.byTestId("vote-works"))).toBe("It works now");
    // The page's heading names the unit; the row does not repeat it, nor link to itself.
    expect(h.byTestId("unit-name")).toBeNull();
    expect(h.byTestId("unit-history")).toBeNull();
    const operator = textOf(h.byTestId("operator-contact"));
    expect(operator).toContain(
      "Ask Rapid KL before you travel. At the station now? Ask staff for help.",
    );
  });

  it("explains the counts beside 'Reported broken N times', and links to the full method", async () => {
    await open([brokenLift()]);

    const info = h.byTestId("unit-report-info")!;
    expect(info.querySelector("button")?.getAttribute("aria-label")).toBe("About these numbers");
    await h.click(info.querySelector("button"));
    const popover = h.byTestId("tally-popover")!;
    expect(textOf(popover)).toContain("counts riders whose latest counted claim is “broken”");
    expect(popover.querySelector("a")?.getAttribute("href")).toBe("/methodology#equipment");
    // The line itself stays as it was.
    expect(textOf(h.byTestId("unit-report-count"))).toBe("Reported broken 5 times by 4 riders");
  });

  it("lists What happened as an ordered list, oldest first, the current phase 'so far'", async () => {
    await open([brokenLift()]);

    const list = h.byTestId("timeline")!;
    expect(list.tagName).toBe("OL");
    expect(textOf(h.byTestId("unit-what-happened-heading"))).toBe("What happened");
    const rows = h.allByTestId("timeline-row");
    expect(rows.map(textOf)).toEqual([
      "Reported · Wed 2 Dec 08:10 40 minutes · 1 said broken",
      "Confirmed · Wed 08:50 1 day 9 hours · 3 said broken",
      "May still be broken · Thu 17:50 20 minutes · 1 said it works",
      "Confirmed again · Thu 18:10 18 hours so far · 1 said broken",
    ]);
    expect(rows[3].getAttribute("data-current")).toBe("true");
    // The dots are decoration: each row hides its dot (and the line to the next), never its words.
    for (const row of rows) {
      const hidden = row.querySelectorAll('[aria-hidden="true"]');
      expect(hidden).toHaveLength(1);
      expect(hidden[0].querySelector(".rounded-full")).not.toBeNull();
      expect(textOf(hidden[0])).toBe("");
    }
  });

  it("moves 'so far' and the headline on with the minute tick", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(NOW);
    await open([brokenLift()]);

    vi.advanceTimersByTime(2 * 60 * 60_000);
    await h.settle();
    expect(textOf(h.allByTestId("timeline-detail").at(-1))).toBe("20 hours so far · 1 said broken");
    expect(textOf(h.byTestId("unit-headline"))).toBe("Out of use for about 2 days 6 hours");
  });

  it("ends a recent close with its Closed line, and offers Report broken", async () => {
    await open([
      unitPageStatus({ asset: LIFT, code: "RIDERS_SAY_WORKS", lastClosed: closedIssue() }),
    ]);

    expect(textOf(h.byTestId("unit-state"))).toBe("Riders say it works again");
    expect(textOf(h.byTestId("unit-headline"))).toBe("Was out of use for about 1 day 2 hours");
    const titles = h.allByTestId("timeline-title").map(textOf);
    expect(titles.at(-1)).toBe("Closed · Thu 20:00");
    expect(textOf(h.allByTestId("timeline-detail").at(-1))).toBe("Riders said it works");
    expect(h.allByTestId("timeline-row").at(-1)!.hasAttribute("data-checked")).toBe(false);
    expect(h.byTestId("report-broken")).not.toBeNull();
  });

  it("marks only a moderator's close as checked (green)", async () => {
    await open([
      unitPageStatus({
        asset: LIFT,
        code: "CHECKED_WORKING",
        lastClosed: closedIssue({ resolution: "STAFF" }),
      }),
    ]);

    const closed = h.allByTestId("timeline-row").at(-1)!;
    expect(textOf(closed)).toBe("Closed · Thu 20:00 A moderator checked it works");
    expect(closed.hasAttribute("data-checked")).toBe(true);
    expect(
      h.allByTestId("timeline-row").filter((row) => row.hasAttribute("data-checked")),
    ).toHaveLength(1);
  });

  it("says a lift with no reports may still be broken, with Report broken and no What happened", async () => {
    await open([unitPageStatus({ asset: LIFT })]);

    expect(`${textOf(h.byTestId("unit-state"))}. ${textOf(h.byTestId("unit-headline"))}`).toBe(
      "No current reports. A lift with no reports may still be broken.",
    );
    expect(textOf(h.byTestId("report-broken"))).toBe("Report broken");
    expect(h.byTestId("unit-what-happened")).toBeNull();
    expect(h.byTestId("unit-report-count")).toBeNull();
  });

  it("collapses earlier issues, one line each, each opening its own list", async () => {
    const open1 = timelineIssue();
    await open(
      [brokenLift({ openIssues: [open1] })],
      [
        open1,
        earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6),
        earlier("i0", "2026-10-01T07:00:00", "2026-10-01T09:30:00", 1),
      ],
    );

    const group = h.byTestId("earlier-issues") as HTMLDetailsElement;
    expect(group.tagName).toBe("DETAILS");
    expect(group.open).toBe(false);
    expect(textOf(h.byTestId("earlier-issues-summary"))).toBe("Earlier issues (2)");
    expect(h.allByTestId("earlier-issue-line").map(textOf)).toEqual([
      "12 Nov: out of use 3 days, 6 reports",
      "1 Oct: out of use 2 hours 30 minutes, 1 report",
    ]);
    const first = h.allByTestId("earlier-issue")[0] as HTMLDetailsElement;
    expect(first.open).toBe(false);
    const rows = first.querySelectorAll('[data-testid="timeline-row"]');
    expect([...rows].map(textOf)).toEqual([
      "Reported · Thu 12 Nov 09:00 3 days · 6 said broken",
      "Closed · Sun 09:00 The reporter said it works",
    ]);
    const second = h.allByTestId("earlier-issue")[1];
    expect([...second.querySelectorAll('[data-testid="timeline-row"]')].map(textOf)).toEqual([
      "Reported · Thu 1 Oct 07:00 2 hours 30 minutes · 1 said broken",
      "Closed · Thu 09:30 The reporter said it works",
    ]);
    expect(h.byTestId("earlier-issues-more")).toBeNull();
  });

  it("says '(N+)' while there are older issues, and loads them on request", async () => {
    const i2 = earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6);
    await open([unitPageStatus({ asset: LIFT })], [i2], { hasNextPage: true });
    expect(textOf(h.byTestId("earlier-issues-summary"))).toBe("Earlier issues (1+)");

    await h.click(h.byTestId("earlier-issues-more"));
    const more = h.expectOp("UnitIssues");
    expect(more.request.body.variables).toEqual({ assetId: "42", after: "after-i2" });
    more.flush({
      data: {
        assetIssues: issuePage(
          [
            earlier("i1", "2026-10-01T07:00:00", "2026-10-01T09:30:00", 1),
            earlier("i0", "2026-09-01T07:00:00", "2026-09-01T08:00:00", 2),
          ],
          true,
        ),
      },
    });
    await h.settle();
    expect(textOf(h.byTestId("earlier-issues-summary"))).toBe("Earlier issues (3+)");
    expect(h.allByTestId("earlier-issue-line").map(textOf)).toEqual([
      "12 Nov: out of use 3 days, 6 reports",
      "1 Oct: out of use 2 hours 30 minutes, 1 report",
      "1 Sep: out of use 1 hour, 2 reports",
    ]);

    await h.click(h.byTestId("earlier-issues-more"));
    const last = h.expectOp("UnitIssues");
    expect(last.request.body.variables.after).toBe("after-i0");
    last.flush({ data: { assetIssues: issuePage([], false) } });
    await h.settle();
    expect(textOf(h.byTestId("earlier-issues-summary"))).toBe("Earlier issues (3)");
    expect(h.byTestId("earlier-issues-more")).toBeNull();
  });

  it("keeps the loaded older issues when the unit is read again, each once", async () => {
    const i2 = earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6);
    const i1 = earlier("i1", "2026-10-01T07:00:00", "2026-10-01T09:30:00", 1);
    await open([unitPageStatus({ asset: LIFT })], [i2], { hasNextPage: true });
    await h.click(h.byTestId("earlier-issues-more"));
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage([i1], false) } });
    await h.settle();

    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("UnitBoard").flush({
      data: unitBoardData([unitPageStatus({ asset: LIFT })], [i2], { hasNextPage: true }),
    });
    await h.settle();
    expect(textOf(h.byTestId("earlier-issues-summary"))).toBe("Earlier issues (2)");
    expect(h.allByTestId("earlier-issue")).toHaveLength(2);
  });

  it.each([
    // Issues pushed down, with more pages after them.
    ["more pages remain", true, "(2+)"],
    ["the fresh first page is the whole list", false, "(1)"],
  ])("drops an older issue the next read shows is gone, when %s", async (_, more, count) => {
    const mine = timelineIssue({
      id: "i3",
      state: "REPORTED",
      openedAt: "2026-12-04T12:00:00",
      lastBrokenAt: "2026-12-04T12:00:00",
      phases: [phase("REPORTED", "2026-12-04T12:00:00", null, 1, 0)],
    });
    const i2 = earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6);
    const i1 = earlier("i1", "2026-10-01T07:00:00", "2026-10-01T09:30:00", 1);
    await open(
      [unitPageStatus({ asset: LIFT, code: "REPORTED_BROKEN", openIssues: [mine] })],
      [mine, i2],
      { hasNextPage: true },
    );
    await h.click(h.byTestId("earlier-issues-more"));
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage([i1], more) } });
    await h.settle();

    // The report is undone: the backend lists that issue nowhere any more.
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("UnitBoard").flush({
      data: unitBoardData([unitPageStatus({ asset: LIFT })], [i2], { hasNextPage: more }),
    });
    await h.settle();

    expect(h.allByTestId("earlier-issue-line").map(textOf)).toEqual(
      more
        ? ["12 Nov: out of use 3 days, 6 reports", "1 Oct: out of use 2 hours 30 minutes, 1 report"]
        : ["12 Nov: out of use 3 days, 6 reports"],
    );
    expect(textOf(h.byTestId("earlier-issues-summary"))).toBe(`Earlier issues ${count}`);
    expect(h.byTestId("earlier-issues-more") !== null).toBe(more);
  });

  it("throws nothing when the page is left before the last older page answers", async () => {
    const i2 = earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6);
    await open([unitPageStatus({ asset: LIFT })], [i2], { hasNextPage: true });
    await h.click(h.byTestId("earlier-issues-more"));
    const last = h.expectOp("UnitIssues");

    h.fixture.destroy();
    last.flush({ data: { assetIssues: issuePage([], false) } });
    // Not `h.settle()`: there is no fixture left to render.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it("says so when older issues fail to load, and tries again", async () => {
    await open(
      [unitPageStatus({ asset: LIFT })],
      [earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
      { hasNextPage: true },
    );
    await h.click(h.byTestId("earlier-issues-more"));
    h.expectOp("UnitIssues").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    expect(textOf(h.byTestId("earlier-issues-error"))).toBe("Couldn't load older issues.");
    expect(textOf(h.byTestId("earlier-issues-more"))).toBe("Try again");

    await h.click(h.byTestId("earlier-issues-more"));
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage([], false) } });
    await h.settle();
    expect(h.byTestId("earlier-issues-error")).toBeNull();
  });

  // The read has no viewer field: a rider whose token cannot be got (their lift states are read
  // unsigned) reads the older issues too.
  it("asks for older issues without a token, so a lost one does not fail them", async () => {
    await open(
      [unitPageStatus({ asset: LIFT })],
      [earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
      { hasNextPage: true },
    );
    TestBed.inject(AUTH_SESSION).set({
      isLoggedIn: h.auth.isLoggedIn,
      idToken: () => Promise.reject(new Error("refresh failed")),
    });

    await h.click(h.byTestId("earlier-issues-more"));
    const more = h.expectOp("UnitIssues");
    expect(more.request.headers.has("firebase-auth-key")).toBe(false);
    more.flush({ data: { assetIssues: issuePage([], false) } });
    await h.settle();
    expect(h.byTestId("earlier-issues-error")).toBeNull();
    expect(textOf(h.byTestId("earlier-issues-status"))).toBe("Older issues loaded.");
  });

  it.each([
    ["fails", { message: "boom" }, { status: 500, statusText: "Error" }],
    ["answers", { data: { assetIssues: issuePage([], false) } }, undefined],
  ])(
    "keeps the older issues of the next unit apart when the last one's read %s",
    async (_, body, opts) => {
      const lift43 = unitPageStatus({ asset: faultAsset({ id: "43" }) });
      const i7 = earlier("i7", "2026-11-01T09:00:00", "2026-11-02T09:00:00", 1);
      await open(
        [unitPageStatus({ asset: LIFT })],
        [earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
        { hasNextPage: true },
      );
      await h.click(h.byTestId("earlier-issues-more"));
      const for42 = h.expectOp("UnitIssues");

      // The route reuses the page for the next unit.
      h.fixture.componentRef.setInput("assetId", "43");
      await h.settle();
      h.expectOp("UnitPage").flush({
        data: unitPageData({ assets: [{ ...unitPageData().assets[0], id: "43" }] }),
      });
      await h.settle();
      h.expectOp("UnitBoard").flush({
        data: unitBoardData([lift43], [i7], { hasNextPage: true }),
      });
      await h.settle();
      const button = () => h.byTestId("earlier-issues-more")!;
      expect(textOf(button())).toBe("Show older issues");

      await h.click(button());
      const for43 = h.expectOp("UnitIssues");
      expect(for43.request.body.variables).toEqual({ assetId: "43", after: "after-i7" });
      for42.flush(body, opts);
      await h.settle();
      expect(textOf(button())).toBe("Loading…");
      expect(h.byTestId("earlier-issues-error")).toBeNull();

      for43.flush({ data: { assetIssues: issuePage([], false) } });
      await h.settle();
      expect(h.byTestId("earlier-issues-more")).toBeNull();
      expect(textOf(h.byTestId("earlier-issues-summary"))).toBe("Earlier issues (1)");
    },
  );

  // Spec 9.4: a live region that exists before its text changes. `empty:hidden` would be
  // `display: none`, which no screen reader watches.
  it("has the older-issues status on the page, hidden only visually, before a read fails", async () => {
    await open(
      [unitPageStatus({ asset: LIFT })],
      [earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
      { hasNextPage: true },
    );
    const region = h.byTestId("earlier-issues-status")!;
    expect(region.getAttribute("role")).toBe("status");
    expect(region.className).not.toContain("hidden");
    expect(region.classList).toContain("sr-only");

    await h.click(h.byTestId("earlier-issues-more"));
    h.expectOp("UnitIssues").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    expect(h.byTestId("earlier-issues-status")).toBe(region);
    expect(textOf(region)).toBe("Couldn't load older issues.");
    expect(region.classList).not.toContain("sr-only");
  });

  // Spec 9.4: the button goes with the last page; focus and a word must not go with it.
  it.each([
    [
      "the first issue it brought",
      [earlier("i1", "2026-10-01T07:00:00", "2026-10-01T09:30:00", 1)],
      "1 Oct: out of use 2 hours 30 minutes, 1 report",
    ],
    ["the 'Earlier issues' summary when it brought none", [], "Earlier issues (1)"],
  ])("moves focus to %s as the last page takes the button away", async (_, rows, focused) => {
    await open(
      [unitPageStatus({ asset: LIFT })],
      [earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
      { hasNextPage: true },
    );
    const button = h.byTestId("earlier-issues-more")!;
    button.focus();
    await h.click(button);
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage(rows, false) } });
    await h.settle();

    expect(button.isConnected).toBe(false);
    expect(document.activeElement?.tagName).toBe("SUMMARY");
    expect(textOf(document.activeElement)).toBe(focused);
    expect(textOf(h.byTestId("earlier-issues-status"))).toBe("Older issues loaded.");
  });

  it("leaves focus where the rider moved it while the last page loaded", async () => {
    await open(
      [unitPageStatus({ asset: LIFT })],
      [earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
      { hasNextPage: true },
    );
    await h.click(h.byTestId("earlier-issues-more"));
    h.byTestId("unit-back")!.focus();
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage([], false) } });
    await h.settle();

    expect(document.activeElement).toBe(h.byTestId("unit-back"));
  });

  it("has no earlier issues section when there are none", async () => {
    await open([brokenLift()], [timelineIssue()]);
    expect(h.byTestId("earlier-issues")).toBeNull();
  });

  it("leaves out the operator and Trapped in a lift? on an escalator, and says 'Stopped'", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({
      data: unitPageData({
        assets: [{ ...unitPageData().assets[0], assetType: "ESCALATOR", insideGates: false }],
      }),
    });
    await h.settle();
    expect(h.byTestId("trapped-toggle")).toBeNull();
    expect(textOf(h.byTestId("unit-gates"))).toBe("Outside the ticket gates");
    expect(textOf(h.byTestId("unit-title"))).toBe("Escalator · KJ: Ticket level to platform 2");
    h.expectOp("UnitBoard").flush({
      data: unitBoardData([
        brokenLift({
          asset: faultAsset({ ...LIFT, assetType: "ESCALATOR" }),
          code: "STOPPED_WALKABLE",
          openIssues: [timelineIssue({ problem: "STOPPED" })],
        }),
      ]),
    });
    await h.settle();

    expect(textOf(h.byTestId("unit-headline"))).toBe("Stopped for about 2 days 4 hours");
    expect(h.byTestId("operator-contact")).toBeNull();
    expect(h.byTestId("trapped-toggle")).toBeNull();
  });

  it("says the unit is no longer listed when the board no longer has it", async () => {
    await open([]);
    expect(textOf(h.byTestId("unit-not-listed"))).toContain("That unit is no longer listed.");
    expect(h.byTestId("unit-not-listed-link")!.getAttribute("href")).toBe("/station/7");
    expect(h.root().querySelectorAll("h1")).toHaveLength(1);
    expect(textOf(h.root().querySelector("h1"))).toBe("Lift · KJ: Ticket level to platform 2");
    expect(h.byTestId("unit-state")).toBeNull();
  });

  it("never falls back to 'No current reports' when the board fails", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    h.expectOp("UnitBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    expect(textOf(h.byTestId("unit-page"))).toContain("Couldn't load reports.");
    expect(textOf(h.byTestId("unit-page"))).not.toContain("No current reports");
  });

  it("says the reports may be out of date when a re-read fails, and keeps them", async () => {
    await open([brokenLift()]);
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("UnitBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    const banner = h.root().querySelector("app-retry-banner")!;
    expect(textOf(banner)).toContain("Couldn't refresh reports. These may be out of date.");
    const state = h.byTestId("unit-state")!;
    expect(banner.compareDocumentPosition(state) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(textOf(h.byTestId("unit-headline"))).toBe("Out of use for about 2 days 4 hours");

    await h.click(banner.querySelector("button"));
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
    expect(h.root().querySelector("app-retry-banner")).toBeNull();
  });

  // Spec 7.12: a rider asks before travelling, whether or not the reports can be read.
  it("offers the operator to ask while reports load and when they fail", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();

    expect(h.byTestId("unit-checking")).not.toBeNull();
    expect(textOf(h.byTestId("operator-contact"))).toContain("Ask Rapid KL before you travel.");

    h.expectOp("UnitBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    expect(textOf(h.byTestId("unit-page"))).toContain("Couldn't load reports.");
    expect(textOf(h.byTestId("operator-contact"))).toContain("Ask Rapid KL before you travel.");
  });

  it("shows no operator for a unit that is not listed here", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData({ assets: [] }) });
    await h.settle();
    expect(h.byTestId("operator-contact")).toBeNull();
  });

  // The board and the flag can disagree for a moment: here the flag, read again, still says on.
  it("shows the state readable but no buttons while reporting is paused", async () => {
    await open([brokenLift()], [], {
      assetRules: { ...RULES, enabled: false },
    });
    h.expectOp("AssetFlag").flush(flagAnswer(true));
    await h.settle();

    expect(textOf(h.byTestId("unit-paused"))).toBe(
      "Reporting is paused. These may be out of date.",
    );
    expect(h.byTestId("vote-buttons")).toBeNull();
    expect(textOf(h.byTestId("unit-headline"))).toBe("Out of use for about 2 days 4 hours");
    expect(h.byTestId("timeline")).not.toBeNull();
  });

  it("says reporting is paused once when it refuses a stale page's tap", async () => {
    await open([brokenLift()]);
    await h.click(h.byTestId("vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "DISABLED", entryId: null }) },
    });
    await h.settle();
    const paused = unitBoardData([brokenLift()], [], { assetRules: { ...RULES, enabled: false } });
    h.expectOp("UnitBoard").flush({ data: paused });
    await h.settle();
    h.expectOp("AssetFlag").flush(flagAnswer(true));
    await h.settle();

    expect(h.byTestId("vote-buttons")).toBeNull();
    expect(textOf(h.byTestId("unit-status-line"))).toBe(
      "Reporting is paused. These may be out of date.",
    );
    expect(textOf(h.root()).split("Reporting is paused.")).toHaveLength(2);
  });

  it("goes back to the row after Done, when the Report broken that opened the sheet is gone", async () => {
    await open([unitPageStatus({ asset: LIFT })]);
    h.byTestId("report-broken")!.focus();
    await h.click(h.byTestId("report-broken"));
    for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
    await h.click(h.byTestId("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "42" }) },
    });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
    h.byTestId("sheet-done")!.focus();
    await h.click(h.byTestId("sheet-done"));

    expect(document.activeElement).toBe(h.byTestId("vote-broken"));
  });

  async function voteFindsTheUnitGone(): Promise<void> {
    await open([brokenLift()]);
    h.byTestId("vote-broken")!.focus();
    await h.click(h.byTestId("vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "UNIT_GONE", entryId: null }) },
    });
    await h.settle();
  }

  it("moves to 'no longer listed' when a vote finds the unit gone", async () => {
    await voteFindsTheUnitGone();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([]) });
    await h.settle();

    expect(h.byTestId("unit-row")).toBeNull();
    expect(textOf(document.activeElement)).toBe("That unit is no longer listed.");
    // Read once, by the focus move: not announced as well.
    expect(textOf(h.byTestId("unit-gone-status"))).toBe("");
  });

  it("leaves a gone unit to the open sheet, then to the page's message once it closes", async () => {
    await open([unitPageStatus({ asset: LIFT })]);
    h.byTestId("report-broken")!.focus();
    await h.click(h.byTestId("report-broken"));
    for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
    h.byTestId("sheet-send")!.focus();
    await h.click(h.byTestId("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "UNIT_GONE", entryId: null }) },
    });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([]) });
    await h.settle();

    const inSheet = h.byTestId("sheet-unit-gone")!;
    expect(inSheet.contains(document.activeElement)).toBe(true);
    expect(textOf(h.byTestId("unit-gone-status"))).toBe("");

    const close = h.root().querySelector<HTMLElement>('[aria-label="Close"]')!;
    close.focus();
    await h.click(close);

    expect(textOf(document.activeElement)).toBe("That unit is no longer listed.");
    expect(h.byTestId("unit-not-listed")!.contains(document.activeElement)).toBe(true);
  });

  it("announces the gone unit without moving focus the rider took elsewhere", async () => {
    await voteFindsTheUnitGone();
    h.byTestId("unit-back")!.focus();
    const status = h.byTestId("unit-gone-status")!;
    expect(status.getAttribute("role")).toBe("status");
    h.expectOp("UnitBoard").flush({ data: unitBoardData([]) });
    await h.settle();

    expect(document.activeElement).toBe(h.byTestId("unit-back"));
    expect(h.byTestId("unit-gone-status")).toBe(status);
    expect(textOf(status)).toBe("That unit is no longer listed.");
  });

  it("opens the report sheet on this unit from Report broken, with no other unit to choose", async () => {
    await open([unitPageStatus({ asset: LIFT })]);

    await h.click(h.byTestId("report-broken"));
    // The sheet is a @defer block: its chunk can take more than one settle on a busy machine.
    for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
    expect(textOf(h.byTestId("fault-sheet-title"))).toBe("Report this lift as not working");
    expect(h.byTestId("sheet-send")).not.toBeNull();
    expect(h.byTestId("sheet-back")).toBeNull();
  });

  it("sends 'Still broken' with the open issue and reads the unit again", async () => {
    await open([brokenLift()]);

    await h.click(h.byTestId("vote-broken"));
    const send = h.expectOp("ReportAssetProblem");
    expect(send.request.body.variables.input).toMatchObject({ assetId: "42", issueId: "i1" });
    send.flush({
      data: {
        reportAssetProblem: {
          outcome: "RECORDED",
          error: null,
          joinedExisting: true,
          entryId: "v:1",
          assetId: "42",
          similarAssetIds: [],
        },
      },
    });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
    expect(textOf(h.byTestId("unit-status-line"))).toBe("Sent. Your report is counted.");
  });

  it("asks 'Still broken?' over the votes once the backend's quiet days have passed", async () => {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    const read = h.expectOp("UnitBoard");
    // Without these two the row never knows when to ask.
    expect(read.request.body.query).toMatch(/nudgeDaysReported\s+nudgeDaysConfirmed/);
    read.flush({
      data: unitBoardData([
        brokenLift({
          openIssues: [timelineIssue({ lastEntryAt: "2026-11-26T12:00:00" })],
        }),
      ]),
    });
    await h.settle();

    const prompt = h.byTestId("still-broken-nudge")!;
    expect(textOf(prompt)).toBe("Still broken?");
    expect(
      prompt.compareDocumentPosition(h.byTestId("vote-buttons")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("does not ask 'Still broken?' before the confirmed issue's days have passed", async () => {
    await open([brokenLift()]);
    expect(h.byTestId("still-broken-nudge")).toBeNull();
  });

  describe("a change of viewer", () => {
    const mineAt = "2026-12-04T12:05:00";
    const mine = () =>
      brokenLift({
        viewerCanSayBroken: false,
        openIssues: [
          timelineIssue({
            mySide: "BROKEN",
            myLastEntry: { id: "r:abc", kind: "BROKEN", at: mineAt },
          }),
        ],
        myLastEntry: { id: "r:abc", kind: "BROKEN", at: mineAt },
      });

    it("drops the previous viewer's side and Undo at sign-out, even if the re-read fails", async () => {
      await open([mine()], [timelineIssue()]);
      expect(h.byTestId("vote-broken")!.getAttribute("aria-pressed")).toBe("true");
      expect(h.byTestId("undo")).not.toBeNull();

      h.auth.isLoggedIn.set(false);
      h.auth.user.set(null);
      await h.settle();
      expect(h.byTestId("vote-broken")!.getAttribute("aria-pressed")).toBe("false");
      expect(h.byTestId("undo")).toBeNull();
      expect(h.byTestId("your-vote")).toBeNull();
      // The timeline is everyone's: it stays.
      expect(h.allByTestId("timeline-row")).toHaveLength(4);

      h.expectOp("UnitBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
      await h.settle();
      expect(h.byTestId("undo")).toBeNull();
      expect(h.byTestId("vote-broken")!.getAttribute("aria-pressed")).toBe("false");
    });

    it("drops the previous account's side and Undo at an account change, until the re-read lands", async () => {
      await open([mine()]);
      h.auth.user.set({ uid: "u2" });
      await h.settle();
      expect(h.byTestId("vote-broken")!.getAttribute("aria-pressed")).toBe("false");
      expect(h.byTestId("undo")).toBeNull();

      h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
      await h.settle();
      expect(h.byTestId("unit-state")).not.toBeNull();
      expect(h.byTestId("undo")).toBeNull();
    });
  });

  it("reads the unit unsigned when a signed-in rider's token cannot be got", async () => {
    h = await createUnitPage();
    TestBed.inject(AUTH_SESSION).set({
      isLoggedIn: h.auth.isLoggedIn,
      idToken: () => Promise.reject(new Error("refresh failed")),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    const read = h.expectOp("UnitBoard");
    expect(read.request.headers.has("firebase-auth-key")).toBe(false);
    read.flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();

    expect(h.byTestId("unit-state")).not.toBeNull();
    expect(textOf(h.byTestId("unit-page"))).not.toContain("Couldn't load reports.");
    vi.mocked(console.error).mockRestore();
  });

  it("reads the unit again when the tab becomes visible", async () => {
    await open([brokenLift()]);
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
    expect(h.byTestId("unit-state")).not.toBeNull();
  });

  it("reads the unit again on sign-in, for the viewer's own side", async () => {
    const auth = fakeAuth(false);
    await open([brokenLift()], [], {}, { auth });
    auth.isLoggedIn.set(true);
    auth.user.set({ uid: "u1" });
    await h.settle();
    const read = h.expectOp("UnitBoard");
    // With the viewer's token: an anonymous answer holds nothing of their side.
    expect(read.request.context.get(ANONYMOUS)).toBe(false);
    read.flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
  });

  it("brings back this unit's kept 'Not sent' after a reload, and Retry reuses its key", async () => {
    localStorage.setItem(
      PENDING_SEND_KEY,
      JSON.stringify({
        u1: {
          "7/42": {
            kind: "BROKEN",
            stationId: "7",
            unitKey: "42",
            unitText: "lift KJ: Ticket level to platform 2",
            assetType: "LIFT",
            input: { assetId: "42", issueId: "i1", clientKey: "k-kept" },
            tappedAt: NOW.getTime() - 5 * 60_000,
          },
        },
      }),
    );
    await open([brokenLift()]);

    expect(textOf(h.byTestId("unit-status-line"))).toBe(
      "Not sent: 'Broken' for lift KJ: Ticket level to platform 2.",
    );
    await h.click(h.byTestId("retry"));
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toMatchObject({ assetId: "42", clientKey: "k-kept" });
    sent.flush({
      data: {
        reportAssetProblem: {
          outcome: "RECORDED",
          error: null,
          joinedExisting: true,
          entryId: "v:1",
          assetId: "42",
          similarAssetIds: [],
        },
      },
    });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
    expect(localStorage.getItem(PENDING_SEND_KEY) ?? "").not.toContain("k-kept");
  });

  // Spec 9.3: a kept "Not sent" stays until sent or discarded, as on the station page.
  it.each([
    ["not listed when the page was rendered", { assets: [] }],
    ["gone since the page was rendered", {}],
  ])("offers Discard for a kept send on a unit %s", async (_, identity) => {
    localStorage.setItem(
      PENDING_SEND_KEY,
      JSON.stringify({
        u1: {
          "7/42": {
            kind: "BROKEN",
            stationId: "7",
            unitKey: "42",
            unitText: "lift KJ: Ticket level to platform 2",
            assetType: "LIFT",
            input: { assetId: "42", clientKey: "k-gone" },
            tappedAt: NOW.getTime() - 5 * 60_000,
          },
        },
      }),
    );
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData(identity) });
    await h.settle();
    // Nothing is read for a unit not listed here.
    if (!("assets" in identity)) {
      h.expectOp("UnitBoard").flush({ data: unitBoardData([]) });
      await h.settle();
    }

    expect(textOf(h.byTestId("gone-send"))).toContain(
      "Not sent: 'Broken' for lift KJ: Ticket level to platform 2. That unit is no longer listed.",
    );
    const discard = h.byTestId("gone-send-discard")!;
    expect(discard.getAttribute("aria-label")).toBe(
      "Discard: 'Broken' for lift KJ: Ticket level to platform 2",
    );
    await h.click(discard);

    expect(h.byTestId("gone-send")).toBeNull();
    expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
    expect(document.activeElement).toBe(h.byTestId("unit-not-listed-link"));
  });

  it("keeps History off this page's row, and the operator block while reporting is paused", async () => {
    await open([brokenLift()], [], {
      assetRules: { ...RULES, enabled: false },
    });
    h.expectOp("AssetFlag").flush(flagAnswer(true));
    await h.settle();
    expect(h.byTestId("unit-history")).toBeNull();
    expect(h.byTestId("operator-contact")).not.toBeNull();
  });

  it("has no structural accessibility violation", async () => {
    const open1 = timelineIssue();
    await open(
      [brokenLift({ openIssues: [open1] })],
      [open1, earlier("i2", "2026-11-12T09:00:00", "2026-11-15T09:00:00", 6)],
      {},
      { auth: fakeAuth(false) },
    );
    await expectNoAxeViolations(h.fixture);
  });
});

const NOT_AVAILABLE = "Back to the station This page is not available right now.";

// Owner decision: while ASSET_FAULTS is off, station pages show nothing about equipment, to anyone.
describe("UnitPage: while ASSET_FAULTS is off, or not known", () => {
  /** Nothing that names or describes a unit, nor the equipment help. */
  function expectNoUnit(): void {
    for (const testId of [
      "unit-title",
      "unit-gates",
      "unit-description",
      "unit-state",
      "unit-checking",
      "unit-not-listed",
      "operator-contact",
      "trapped-toggle",
    ]) {
      expect(h.byTestId(testId), testId).toBeNull();
    }
  }

  it("says only that the page is not available, with the way back, and reads no unit", async () => {
    h = await createUnitPage({ flag: false });
    await h.settle();

    h.http.expectNone(() => true);
    expectNoUnit();
    expect(textOf(h.byTestId("unit-page"))).toBe(NOT_AVAILABLE);
    expect(textOf(h.root().querySelector("h1"))).toBe("This page is not available right now.");
    expect(h.byTestId("unit-back")?.getAttribute("href")).toBe("/station/7");
    expect(h.byTestId("unit-loading")).toBeNull();
    expect(TestBed.inject(Title).getTitle()).toBe("MLPTF | Station");
    expect(TestBed.inject(Meta).getTag('property="og:title"')).toBeNull();
  });

  it("shows only the way back until the flag is known, then reads the unit", async () => {
    h = await createUnitPage({ flag: "unanswered" });
    await h.settle();
    const flag = h.expectOp("AssetFlag");
    expect(flag.request.context.get(ANONYMOUS)).toBe(true);
    h.http.expectNone(() => true);
    expectNoUnit();
    expect(h.byTestId("unit-loading")).not.toBeNull();
    expect(textOf(h.byTestId("unit-back"))).toBe("Back to the station");

    flag.flush(flagAnswer(true));
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();

    expect(textOf(h.byTestId("unit-title"))).toBe("Lift · KJ: Ticket level to platform 2");
    expect(h.byTestId("trapped-toggle")).not.toBeNull();
  });

  it("renders no unit on the server when the flag read fails, and reads none", async () => {
    h = await createUnitPage({ platform: "server", flag: "unanswered" });
    await h.settle();
    h.expectOp("AssetFlag").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();

    h.http.expectNone(() => true);
    expectNoUnit();
  });

  it("works as before when the flag cannot be read, until a retry says off", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(NOW);
    h = await createUnitPage({ flag: "unanswered" });
    await h.settle();
    h.expectOp("AssetFlag").flush({ message: "boom" }, { status: 500, statusText: "Error" });
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: unitBoardData([brokenLift()]) });
    await h.settle();
    expect(h.byTestId("unit-title")).not.toBeNull();
    expect(h.byTestId("trapped-toggle")).not.toBeNull();

    vi.advanceTimersByTime(5_000);
    await h.settle();
    h.expectOp("AssetFlag").flush(flagAnswer(false));
    await h.settle();

    expectNoUnit();
    expect(textOf(h.byTestId("unit-page"))).toBe(NOT_AVAILABLE);
    expect(TestBed.inject(Title).getTitle()).toBe("MLPTF | Station");
  });

  // The server wrote the unit's description, so there is nothing of the site's to put back.
  it("leaves no unit in the description when switched off after a server render", async () => {
    const written =
      "Lift KJ: Ticket level to platform 2 at Pasar Seni station: what riders report about it, and its history.";
    document.head.querySelectorAll('meta[name="description"]').forEach((tag) => tag.remove());
    document.head.insertAdjacentHTML("beforeend", `<meta name="description" content="${written}">`);

    await open([brokenLift()], [], { assetRules: { ...RULES, enabled: false } });
    h.expectOp("AssetFlag").flush(flagAnswer(false));
    await h.settle();

    const left = TestBed.inject(Meta).getTag('name="description"')?.content ?? "";
    expect(left).not.toContain("Lift");
  });

  // Cached HTML, or a flag switched off while the page is open: the board knows first.
  it("reads the flag again when the board says reporting is off", async () => {
    await open([brokenLift()], [], { assetRules: { ...RULES, enabled: false } });
    h.expectOp("AssetFlag").flush(flagAnswer(false));
    await h.settle();

    expectNoUnit();
    expect(h.byTestId("unit-paused")).toBeNull();
    expect(textOf(h.byTestId("unit-page"))).toBe(NOT_AVAILABLE);
  });
});
