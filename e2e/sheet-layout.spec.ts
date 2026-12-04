import type { Locator, Page } from "@playwright/test";

import { loginAs } from "./helpers/auth";
import { configureMock, expect, routeGraphQLToMock, test } from "./helpers/mock-graphql";

/**
 * Layout of the shared sheets where a unit spec cannot see it: sizes, positions and touch scrolling,
 * measured in a real browser. Each test pins its own viewport, so the phone project skips it.
 *
 * The line status sheet is checked with the longest names riders meet: a long line name wraps the
 * header to three lines on a phone, which leaves the form the least room.
 */

const LONG_LINE_NAME = "KTM Komuter Seremban – Pulau Sebang/Tampin Line";

const LONG_LINE = {
  id: "2",
  code: "KTMK-TBS",
  displayName: LONG_LINE_NAME,
  displayColor: "#e5001c",
  status: "ACTIVE",
  inServiceVehicleCount: 12,
  totalVehicleCount: 20,
  passengerStatus: "NORMAL",
  passengerStatusMessage: "Trains are running normally.",
  passengerStatusCount: 5,
  passengerStatusCounts: [{ status: "NORMAL", count: 5 }],
  statusWindowMinutes: 30,
  statusReportCount: 5,
  pulseLinks: [],
};

const STATIONS = [
  "Bandar Tasik Selatan (Terminal Bersepadu Selatan)",
  "Kuala Lumpur International Airport Terminal 2 (KLIA2)",
  "Tun Razak Exchange (TRX) – Samsung Galaxy",
  "Universiti Kebangsaan Malaysia – Bandar Baru Bangi",
  "Pusat Bandar Damansara",
  "KL Sentral",
  "Abdullah Hukum (Interchange to KTM Komuter)",
  "Pelabuhan Klang",
  "Putra Heights",
  "Batu Kawan",
].map((displayName, index) => ({ id: String(100 + index), displayName }));

const HOME_STUBS = {
  FrontPageLines: { lines: [LONG_LINE] },
  Feed: {
    publicSocialMediaLinks: {
      edges: [],
      pageInfo: { hasNextPage: false, endCursor: null },
      totalCount: 0,
    },
  },
  HomeRecentIncidents: { calendarIncidents: [] },
  NetworkStatusHistory: { networkStatusHistory: [] },
  LinesStatusHistory: { linesStatusHistory: [] },
  LineStatusStations: { stations: STATIONS },
};

interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const rectOf = (locator: Locator): Promise<Rect> =>
  locator.evaluate((el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    return { top, bottom, left, right };
  });

/** Where `target` sits against the part of `scroller` the reader can see, and the screen. */
async function placement(scroller: Locator, target: Locator): Promise<"above" | "below" | "in"> {
  const [outer, inner] = await Promise.all([rectOf(scroller), rectOf(target)]);
  const viewportHeight = await scroller.evaluate(() => window.innerHeight);
  const top = Math.max(outer.top, 0);
  const bottom = Math.min(outer.bottom, viewportHeight);
  if (inner.top < top - 1) return "above";
  if (inner.bottom > bottom + 1) return "below";
  return "in";
}

/**
 * Swipes `scroller` with a finger until `target` is wholly in view: raw touch events through the
 * DevTools protocol, which the browser turns into a scroll as it does a real finger's (not a script
 * setting `scrollTop`). Fails when it never gets there, as on a sheet whose body cannot scroll. The
 * finger lands in the scroller's left padding, so it moves the scroller rather than a list inside it,
 * and rests before lifting, so no fling carries the scroll on.
 */
async function swipeIntoView(page: Page, scroller: Locator, target: Locator): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  for (let swipes = 0; swipes < 15; swipes++) {
    const where = await placement(scroller, target);
    if (where === "in") {
      return;
    }
    const box = await rectOf(scroller);
    const viewportHeight = await page.evaluate(() => window.innerHeight);
    const visibleTop = Math.max(box.top, 0);
    const visibleBottom = Math.min(box.bottom, viewportHeight);
    const distance = Math.max(40, (visibleBottom - visibleTop) / 2);
    const x = box.left + 6;
    const from =
      (visibleTop + visibleBottom) / 2 + (where === "below" ? distance / 2 : -distance / 2);
    const by = where === "below" ? -distance : distance;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y: from }],
    });
    for (const step of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10]) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: from + (by * step) / 10 }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  expect(await placement(scroller, target), "never swiped into view").toBe("in");
}

/** Opens the long line's status sheet and returns the dialog. */
async function openLineSheet(page: Page): Promise<Locator> {
  await page.goto("/");
  await page
    .getByRole("button", { name: `Report delay on ${LONG_LINE_NAME}`, exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: new RegExp(LONG_LINE_NAME) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("asset-option-list")).toContainText("KL Sentral");
  return dialog;
}

test.describe("line status sheet", () => {
  // A touch screen, as riders have: `tap()` below needs it.
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await routeGraphQLToMock(page);
    await configureMock(HOME_STUBS);
  });

  const viewports = [
    { width: 375, height: 667 },
    { width: 320, height: 568 },
    // A phone on its side: wide enough for the right-hand panel, short enough to squeeze it.
    { width: 844, height: 390 },
  ];

  for (const viewport of viewports) {
    for (const signedIn of [false, true]) {
      test(`every field is reachable by touch at ${viewport.width}x${viewport.height}, signed ${signedIn ? "in" : "out"}`, async ({
        page,
        isMobile,
      }) => {
        test.skip(isMobile, "pins its own viewport");
        // Before the first load: the sheet picks its edge from the width once, as it is built.
        await page.setViewportSize(viewport);
        if (signedIn) {
          await loginAs(page);
        }
        const dialog = await openLineSheet(page);
        await expect(dialog.getByTestId("login-button")).toHaveCount(signedIn ? 0 : 1);
        const body = dialog.locator("[hlmSheetBody]");
        const list = dialog.getByTestId("asset-option-list");

        const fields = [
          dialog.getByTestId("status-option-NORMAL"),
          dialog.getByTestId("status-option-DISRUPTED"),
          dialog.getByRole("spinbutton", { name: /Delay/ }),
          dialog.getByRole("textbox", { name: /Notes/ }),
          dialog.getByRole("textbox", { name: "Stations affected" }),
          list,
        ];
        for (const field of fields) {
          await swipeIntoView(page, body, field);
          await expect(field).toBeVisible();
        }

        // The station list, once in view, shows at least three whole stations.
        const listBox = await rectOf(list);
        const rows = await list.locator("label").evaluateAll(
          (labels, box) =>
            labels.filter((label) => {
              const r = label.getBoundingClientRect();
              return r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
            }).length,
          listBox,
        );
        expect(rows, "whole station rows in view").toBeGreaterThanOrEqual(3);

        // A station can be ticked with a tap once it is in view.
        // By name: a ticked station moves to the top of the list (`pinnedSelected`).
        const station = list.getByRole("checkbox", { name: STATIONS[2]!.displayName });
        await station.tap();
        await expect(station).toBeChecked();

        // The footer stays on the screen.
        const submit = dialog.getByTestId("submit-line-status-report");
        const submitBox = await rectOf(submit);
        expect(submitBox.bottom).toBeLessThanOrEqual(viewport.height);
        expect(submitBox.top).toBeGreaterThanOrEqual(0);
      });
    }
  }

  test("signed out, the log in box keeps a gap above the Line status label", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "pins its own viewport");
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = await openLineSheet(page);
    const loginBox = await rectOf(dialog.getByTestId("login-button").locator(".."));
    const label = await rectOf(dialog.getByText("Line status", { exact: true }));
    expect(label.top - loginBox.bottom).toBeGreaterThanOrEqual(12);
  });

  for (const signedIn of [true, false]) {
    test(`on a desktop the station list fills the panel's height, signed ${signedIn ? "in" : "out"}`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "pins its own viewport");
      await page.setViewportSize({ width: 1280, height: 900 });
      if (signedIn) {
        await loginAs(page);
      }
      const dialog = await openLineSheet(page);
      const body = dialog.locator("[hlmSheetBody]");
      // Everything fits, so the body does not scroll; the list takes the rest down to the body's
      // padding. Signed out, the log in box leaves the list least: it must still fit above its floor.
      expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      const [bodyBox, listBox] = await Promise.all([
        rectOf(body),
        rectOf(dialog.getByTestId("asset-option-list")),
      ]);
      expect(bodyBox.bottom - listBox.bottom).toBeLessThanOrEqual(21);
      expect(listBox.bottom - listBox.top).toBeGreaterThan(signedIn ? 200 : 120);
    });
  }
});

/** The incident forms' pickers read this; empty is enough for the layout. */
const REFERENCE_DATA = { lines: [], stations: [], calendarIncidentCategories: [] };

/**
 * Whether a date input is wide enough for `shown` (what it displays) in its own font, with room for
 * the picker icon. Side by side on a phone a `datetime-local` showed "12/04/2026, 0" and cut the time.
 */
const showsWholeValue = (input: Locator, shown = "12/04/2026, 07:45 PM"): Promise<boolean> =>
  input.evaluate((el, text) => {
    const style = getComputedStyle(el);
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("no 2d canvas");
    context.font = style.font;
    const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return room >= context.measureText(text).width + 20;
  }, shown);

async function expectStartAndEnd(dialog: Locator, layout: "stacked" | "side by side") {
  const start = dialog.locator('input[type="datetime-local"]').nth(0);
  const end = dialog.locator('input[type="datetime-local"]').nth(1);
  await start.fill("2026-12-04T07:45");
  await end.fill("2026-12-04T19:15");
  const [startBox, endBox] = await Promise.all([rectOf(start), rectOf(end)]);
  if (layout === "stacked") {
    expect(endBox.top, "End sits below Start").toBeGreaterThanOrEqual(startBox.bottom);
  } else {
    expect(endBox.top, "End sits beside Start").toBe(startBox.top);
  }
  expect(await showsWholeValue(start), "Start shows its whole value").toBe(true);
  expect(await showsWholeValue(end), "End shows its whole value").toBe(true);
}

test.describe("incident Start and End", () => {
  const INCIDENT = {
    id: "101",
    startDatetime: "2026-12-01T07:45:00",
    endDatetime: "2026-12-01T09:15:00",
    severity: "MAJOR",
    status: "PENDING_APPROVAL",
    title: "Signal failure at Masjid Jamek",
    brief: "Trains held at platforms.",
    details: "",
    hasDetails: false,
    impactFactor: 0,
    longTerm: false,
    inaccurate: false,
    created: "2026-12-01T09:30:00",
    lines: [],
    vehicles: [],
    stations: [],
    categories: [],
    chronologies: [],
    voteScore: 0,
    voteBreakdown: { upvotes: 0, downvotes: 0 },
    userVote: 0,
    medias: [],
  };

  test.beforeEach(async ({ page }) => {
    await routeGraphQLToMock(page);
  });

  const layouts = [
    { viewport: { width: 390, height: 844 }, layout: "stacked" },
    { viewport: { width: 320, height: 568 }, layout: "stacked" },
    { viewport: { width: 1280, height: 900 }, layout: "side by side" },
  ] as const;

  for (const { viewport, layout } of layouts) {
    test(`are ${layout} in the incident form at ${viewport.width}px`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "pins its own viewport");
      await configureMock({
        InsidenMonthIncidents: { calendarIncidents: [] },
        CalendarIncidents: { calendarIncidents: [] },
        InsidenReferenceData: REFERENCE_DATA,
      });
      await page.setViewportSize(viewport);
      await loginAs(page);
      await page.goto("/insiden");
      await page.getByTestId("new-incident").click();
      const dialog = page.getByRole("dialog", { name: "Report an Incident" });
      await expect(dialog).toBeVisible();
      await expectStartAndEnd(dialog, layout);
    });

    test(`are ${layout} in the console's incident review at ${viewport.width}px`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "pins its own viewport");
      await configureMock({
        PendingIncidents: { pendingCalendarIncidents: [INCIDENT] },
        InsidenReferenceData: REFERENCE_DATA,
      });
      await page.setViewportSize(viewport);
      await loginAs(page, { admin: true });
      await page.goto("/console/insiden/pending");
      await page.locator("tr").filter({ hasText: INCIDENT.title }).locator("td").first().click();
      const dialog = page.getByRole("dialog", { name: "Incident detail" });
      await expect(dialog).toBeVisible();
      await expectStartAndEnd(dialog, layout);
    });
  }
});

test.describe("spotting console date filters", () => {
  test.beforeEach(async ({ page }) => {
    await routeGraphQLToMock(page);
    await configureMock({ ConsoleEvents: { eventsCount: 0, events: [] } });
  });

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 1280, height: 900 },
  ]) {
    test(`show whole dates at ${viewport.width}px`, async ({ page, isMobile }) => {
      test.skip(isMobile, "pins its own viewport");
      await page.setViewportSize(viewport);
      await loginAs(page, { admin: true });
      await page.goto("/console/spotting");
      const dates = page.locator('input[type="date"]');
      await expect(dates).toHaveCount(4);
      for (const input of await dates.all()) {
        await input.fill("2026-12-04");
        expect(await showsWholeValue(input, "12/04/2026"), "the date fits its box").toBe(true);
      }
    });
  }
});
