/**
 * The station finder, `/station` (product spec 7.1, 9.2 to 9.4), and the front page's link to it,
 * in a real browser: the lists and their states, the picker, the recent stations, the flag
 * switched off, axe, target sizes and 320px with 200% text. Its server render is in
 * station-ssr.spec.ts.
 */
import type { Locator, Page } from "@playwright/test";

import { expectNoNewAxeViolations } from "./helpers/axe";
import {
  configureMock,
  expect,
  graphqlError,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import {
  brokenLift,
  ESCALATOR,
  faultAsset,
  faultIssue,
  FLAG_ON,
  klAgo,
  STATION,
  stationStubs,
  unitStatus,
  type Unit,
} from "./helpers/station";

const KL_SENTRAL = { id: "17", displayName: "KL Sentral" };
const AMPANG = { id: "3", displayName: "Ampang" };
const PASAR_SENI = { id: STATION.id, displayName: STATION.displayName };
const FINDER_STATIONS = { stations: [PASAR_SENI, KL_SENTRAL, AMPANG] };

const at = (station: typeof PASAR_SENI, unit: Unit) => ({
  ...unit,
  asset: { ...unit.asset, station },
});

/** A lift nobody has said anything about for weeks. */
const unknownLift = () =>
  at(
    KL_SENTRAL,
    unitStatus({
      asset: faultAsset({ id: "60", shortDescription: "Street to ticket level" }),
      code: "STATUS_UNKNOWN",
      openIssues: [
        faultIssue({
          id: "i6",
          stillBrokenCount: 1,
          lastBrokenAt: klAgo(30 * 24 * 60),
          lastEntryAt: klAgo(30 * 24 * 60),
        }),
      ],
    }),
  );

/** A team mark, the longest state a badge has, on a long name. */
const markedLift = () =>
  at(
    AMPANG,
    unitStatus({
      asset: faultAsset({
        id: "61",
        shortDescription: "Street level at Bukit Bintang Central Interchange",
        isVerified: false,
        source: "OSM",
      }),
      code: "TEAM_MAINTENANCE",
      teamMarkedAt: klAgo(20 * 24 * 60),
      expectedBackOn: klAgo(-10 * 24 * 60).slice(0, 10),
    }),
  );

const stoppedEscalator = () =>
  at(
    AMPANG,
    unitStatus({
      asset: ESCALATOR,
      code: "STOPPED_WALKABLE",
      openIssues: [faultIssue({ id: "i5", problem: "STOPPED", lastEntryAt: klAgo(60) })],
    }),
  );

const fixedLift = () =>
  at(
    PASAR_SENI,
    unitStatus({
      asset: faultAsset({ id: "62", shortDescription: "Entrance B" }),
      code: "RIDERS_SAY_WORKS",
      lastClosed: { id: "c1", resolution: "RIDERS", closedAt: klAgo(180) },
    }),
  );

const everyUnit = () => [
  at(PASAR_SENI, brokenLift()),
  unknownLift(),
  markedLift(),
  stoppedEscalator(),
  fixedLift(),
];

const board = (units: ReturnType<typeof everyUnit>) => ({
  assetRules: { enabled: true, closedShownHours: 24 },
  unitBoard: units,
});

/** The finder's reads, plus the station page's, which a row or a picked station opens. */
const finderStubs = (
  units: ReturnType<typeof everyUnit>,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  ...stationStubs([brokenLift()]),
  FinderStations: FINDER_STATIONS,
  FinderBoard: board(units),
  ...over,
});

/** Everything the front page asks for, with nothing on it. */
const HOME_STUBS = {
  FrontPageLines: { lines: [] },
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
};

const rows = (page: Page, section: string): Locator =>
  page.getByTestId(`finder-${section}`).getByTestId("finder-row");

async function openFinder(page: Page): Promise<void> {
  await page.goto("/station");
  await expect(page.getByTestId("finder-title")).toBeVisible();
  await expect(page.getByTestId("finder-status")).toHaveText("Rider reports loaded.");
}

const picker = (page: Page): Locator => page.getByRole("combobox", { name: "Find a station" });

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test("lists every problem and fix, with rider numbers as text and no vote buttons", async ({
  page,
}) => {
  await configureMock(finderStubs(everyUnit()));
  await openFinder(page);

  await expect(page).toHaveTitle("Find a station | MLPTF");
  await expect(page.getByTestId("finder-lifts").getByRole("heading")).toHaveText(
    "Lifts with problems (3)",
  );
  await expect(page.getByTestId("finder-escalators").getByRole("heading")).toHaveText(
    "Escalators with problems (1)",
  );
  await expect(page.getByTestId("finder-fixed").getByRole("heading")).toHaveText(
    "Fixed in the last 24 hours (1)",
  );
  // Fresh problems by station name, then "Status unknown".
  await expect(rows(page, "lifts")).toHaveText([
    /Ampang.*Under maintenance, marked by the MLPTF team.*Expected back/,
    /Pasar Seni.*Broken, confirmed.*4 riders · updated 18 h ago/,
    /KL Sentral.*Status unknown, last reported broken/,
  ]);
  await expect(rows(page, "fixed")).toHaveText(
    /Pasar Seni.*Lift ·\s+Entrance B.*Riders say it works again.*Updated 3 h ago/,
  );
  await expect(page.getByRole("button", { name: /Still broken|It works now/ })).toHaveCount(0);
  await expect(page.getByTestId("finder-disclaimer")).toHaveText(
    "Only what riders have reported. A lift with no reports may still be broken.",
  );
  // The licence duties: the download, its licence, and one credit for the unit from OpenStreetMap.
  await expect(page.getByTestId("open-data-link")).toHaveText("Download the equipment list (CSV)");
  await expect(page.getByTestId("open-data-link")).toHaveAttribute(
    "href",
    "http://localhost:8000/operation/equipment.csv",
  );
  await expect(page.getByTestId("odbl-link")).toHaveAttribute(
    "href",
    "https://opendatacommons.org/licenses/odbl/1-0/",
  );
  await expect(page.getByTestId("osm-credit")).toHaveCount(1);
  const reads = (await recordedCalls()).filter((call) => call.operationName === "FinderBoard");
  expect(reads.map((call) => call.authKey)).toEqual([null]);

  await expectNoNewAxeViolations(page, "station finder", ["region"]);
});

test("a row opens its station, which is then offered as recent", async ({ page }) => {
  await configureMock(finderStubs(everyUnit()));
  await openFinder(page);
  await expect(page.getByTestId("finder-recent")).toHaveCount(0);

  await rows(page, "lifts").filter({ hasText: "Pasar Seni" }).click();
  await expect(page).toHaveURL("/station/7");
  await expect(page.getByTestId("station-equipment")).toBeVisible();

  await page.goto("/station");
  const recent = page.getByTestId("finder-recent").getByRole("link");
  await expect(recent).toHaveText(["Pasar Seni"]);
  await expect(recent).toHaveAttribute("href", "/station/7");
  await expectNoNewAxeViolations(page, "station finder with recents", ["region"]);
});

test("the picker opens a station by name, and says when none matches", async ({ page }) => {
  await configureMock(finderStubs([]));
  await openFinder(page);

  await picker(page).click();
  await expect(page.getByRole("option")).toHaveText(["Ampang", "KL Sentral", "Pasar Seni"]);
  await picker(page).fill("zzz");
  await expect(page.getByText("No station matches 'zzz'.")).toBeVisible();

  await picker(page).fill("pasar");
  await picker(page).press("Enter");
  await expect(page).toHaveURL("/station/7");
  await page.goBack();
  await expect(page.getByTestId("finder-recent").getByRole("link")).toHaveText(["Pasar Seni"]);
});

test("nothing reported does not mean everything works", async ({ page }) => {
  await configureMock(finderStubs([]));
  await openFinder(page);

  await expect(page.getByTestId("finder-lifts")).toContainText(
    "No lift problems reported. This does not mean all lifts work.",
  );
  await expect(page.getByTestId("finder-escalators")).toContainText(
    "No escalator problems reported. This does not mean all escalators work.",
  );
  await expect(page.getByTestId("finder-fixed")).toHaveCount(0);
});

test("a failed read says so and retries, never 'nothing reported'", async ({ page }) => {
  await configureMock(finderStubs([], { FinderBoard: graphqlError("boom") }));
  await page.goto("/station");

  // On the status line for a screen reader, and in the banner for the eye.
  await expect(page.getByTestId("finder-status")).toHaveText("Couldn't load reports.");
  await expect(page.locator("app-retry-banner")).toContainText("Couldn't load reports.");
  await expect(page.getByTestId("finder-lifts")).toHaveCount(0);
  await expect(page.getByTestId("station-finder")).not.toContainText("No lift problems");

  await configureMock(finderStubs(everyUnit()));
  await page.getByRole("button", { name: "Try Now" }).click();
  await expect(rows(page, "lifts")).toHaveCount(3);
});

test("while ASSET_FAULTS is off: a short note and the way home, and no link anywhere", async ({
  page,
}) => {
  await configureMock({ ...HOME_STUBS, AssetFlag: { assetRules: { enabled: false } } });
  await page.goto("/station");

  await expect(page.getByTestId("finder-off")).toHaveText("This page is not available right now.");
  await expect(page.locator("main")).not.toContainText(/lift|escalator/i);
  await expect(page.getByTestId("open-data-download")).toHaveCount(0);
  await expect(page).toHaveTitle("MLPTF | Station");
  expect((await recordedCalls()).map((call) => call.operationName)).not.toContain("FinderBoard");
  await expectNoNewAxeViolations(page, "station finder, off", ["region"]);

  await page.getByTestId("finder-home").click();
  await expect(page).toHaveURL("/");
  await expect(page.getByTestId("home-hero")).toBeVisible();
  await expect(page.getByTestId("home-station-finder")).toHaveCount(0);
  await expect(page.locator('a[href="/station"]')).toHaveCount(0);
});

test("the front page links to the finder while it is on", async ({ page }) => {
  await configureMock({ ...HOME_STUBS, ...finderStubs(everyUnit()), AssetFlag: FLAG_ON });
  await page.goto("/");

  const card = page.getByTestId("home-station-finder");
  await expect(card).toContainText("Lifts and escalators");
  expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await card.click();
  await expect(page).toHaveURL("/station");
  await expect(rows(page, "lifts")).toHaveCount(3);
});

/** Text past the screen's edge, or past its row, link or button. */
const spills = (root: Locator): Promise<string[]> =>
  root.evaluate((element) => {
    const screen = document.documentElement.clientWidth;
    const found = new Set<string>();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const parent = text.parentElement!;
      if (!text.textContent!.trim() || parent.closest(".sr-only, [hidden]")) continue;
      range.selectNodeContents(text);
      const box = parent.closest("a, button")?.getBoundingClientRect();
      for (const rect of range.getClientRects()) {
        if (rect.width === 0) continue;
        const past = (left: number, right: number) =>
          rect.left < left - 1 || rect.right > right + 1;
        if (past(0, screen) || (box && past(box.left, box.right))) {
          found.add(text.textContent!.trim());
        }
      }
    }
    return [...found];
  });

for (const [width, percent] of [
  [320, 100],
  [320, 200],
  [1280, 200],
]) {
  test(`at ${width}px with ${percent}% text nothing leaves its box, and targets are 44px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await configureMock(finderStubs(everyUnit()));
    await page.addInitScript(() =>
      localStorage.setItem("rosak:asset-finder-recent:v1", '["7","17","3"]'),
    );
    await openFinder(page);
    await page.addStyleTag({ content: `html { font-size: ${percent}% !important }` });
    const finder = page.getByTestId("station-finder");

    expect(await spills(finder)).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    // The field does not cut the picker's placeholder off.
    expect(
      await picker(page).evaluate(async (input: HTMLInputElement) => {
        await document.fonts.ready;
        const style = getComputedStyle(input);
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const sides = [
          style.borderLeftWidth,
          style.paddingLeft,
          style.paddingRight,
          style.borderRightWidth,
        ];
        const room = sides.reduce((left, side) => left - parseFloat(side), input.offsetWidth);
        return room - pen.measureText(input.placeholder).width;
      }),
      "px of the field left over after its placeholder",
    ).toBeGreaterThanOrEqual(0);
    const targets = [
      picker(page),
      ...(await page.getByTestId("finder-recent").getByRole("link").all()),
      ...(await finder.getByTestId("finder-row").all()),
      ...(await finder.getByTestId("open-data-download").getByRole("link").all()),
    ];
    for (const target of targets) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
}
