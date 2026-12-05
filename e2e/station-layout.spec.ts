/**
 * Product spec 9.4 in a real browser, on the station page, its report sheet and a unit page, and
 * the moderators' screens: at 200% text (the root font size doubled) and down to 320px nothing
 * leaves its button, its badge, its card or the screen (WCAG 1.4.4, 1.4.10). Also the lift
 * banner's spacing.
 */
import type { Locator, Page } from "@playwright/test";

import { noteEntry } from "../src/testing/fault-fixtures";
import { loginAs } from "./helpers/auth";
import { splitWords } from "./helpers/layout";
import { configureMock, expect, routeGraphQLToMock, test } from "./helpers/mock-graphql";
import {
  board as stationBoard,
  brokenLift,
  closedTimeline,
  ESCALATOR,
  faultAsset,
  faultIssue,
  FLAG_ON,
  klAgo,
  openStation,
  openTimeline,
  quietLift,
  reportedLift,
  row,
  RULES,
  STATION,
  stationStubs,
  unitPageStatus,
  unitStatus,
  unitStubs,
  KJ_LIFT,
} from "./helpers/station";

/** An escalator with a problem: its **Still broken** asks which one, with a long choice. */
const stoppedEscalator = () =>
  unitStatus({
    asset: ESCALATOR,
    code: "STOPPED_WALKABLE",
    openIssues: [
      faultIssue({
        id: "i5",
        problem: "STOPPED",
        openedAt: klAgo(300),
        confirmedAt: klAgo(240),
        lastBrokenAt: klAgo(60),
        lastEntryAt: klAgo(60),
      }),
    ],
    viewerCanSayWorks: true,
  });

/** The longest state a badge has: a team mark with its date. */
const teamLift = () =>
  unitStatus({
    asset: faultAsset({
      id: "44",
      lineId: "4",
      shortDescription: "KJ: Ticket level to platform 4",
      platforms: ["4"],
    }),
    code: "TEAM_MAINTENANCE",
    teamMarkedAt: klAgo(20 * 24 * 60),
  });

const units = () => [brokenLift(), reportedLift(), teamLift(), stoppedEscalator()];

/** Every rem size doubles, as with a rider's own 200% text setting. */
const setText = (page: Page, percent: number) =>
  page.addStyleTag({ content: `html { font-size: ${percent}% !important }` });

/**
 * What sticks out inside `root`: text outside its button or badge, and anything past its card or
 * the screen's width. Read from the rects of the text itself, because content centred in a box that
 * is too small spills both ways and never shows in `scrollWidth`.
 */
function spills(root: Locator): Promise<string[]> {
  return root.evaluate((element) => {
    const screen = document.documentElement.clientWidth;
    const BOX = "button, a, [data-testid='unit-state']";
    const CARD =
      "[data-testid='unit-row'], [data-testid='sheet-pick-unit'], [data-testid='sheet-similar-unit'], [data-testid='lift-banner'], [data-testid='review-item']";
    const found = new Set<string>();
    const name = (e: Element) =>
      `"${(e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40)}"`;
    const sideways = (r: DOMRect, left: number, right: number) =>
      r.left < left - 1 || r.right > right + 1;
    const skipped = (e: Element) => e.closest(".sr-only, [hidden]") !== null;

    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const parent = text.parentElement!;
      if (!text.textContent!.trim() || skipped(parent)) continue;
      range.selectNodeContents(text);
      const box = parent.closest(BOX);
      const boxRect = box?.getBoundingClientRect();
      const card = parent.closest(CARD)?.getBoundingClientRect();
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        if (sideways(r, 0, screen)) found.add(`text off screen: ${name(parent)}`);
        if (card && sideways(r, card.left, card.right)) {
          found.add(`text leaves its card: ${name(parent)}`);
        }
        if (
          boxRect &&
          (sideways(r, boxRect.left, boxRect.right) ||
            r.top < boxRect.top - 1 ||
            r.bottom > boxRect.bottom + 1)
        ) {
          found.add(`text spills out of ${name(box!)}`);
        }
      }
    }
    for (const box of element.querySelectorAll(BOX)) {
      const r = box.getBoundingClientRect();
      if (r.width === 0 || skipped(box)) continue;
      const card = box.parentElement?.closest(CARD)?.getBoundingClientRect();
      if (sideways(r, 0, screen)) found.add(`box off screen: ${name(box)}`);
      if (card && sideways(r, card.left, card.right))
        found.add(`box leaves its card: ${name(box)}`);
    }
    // A flex item shrinks before words wrap, so a crowded button loses its icon first.
    for (const icon of element.querySelectorAll("button ng-icon, a ng-icon")) {
      const r = icon.getBoundingClientRect();
      if (r.height === 0 || skipped(icon)) continue;
      if (r.width < r.height - 1) found.add(`icon squeezed in ${name(icon.closest("button, a")!)}`);
    }
    return [...found];
  });
}

/** Lifts in the states with the longest words: "maintenance", "confirmed", "reported" and so on. */
const longStates = () =>
  (
    [
      ["TEAM_MAINTENANCE", { teamMarkedAt: klAgo(20 * 24 * 60), openIssues: [] }],
      ["REPORTED_BROKEN", {}],
      ["BROKEN_CONFIRMED", {}],
      ["STATUS_UNKNOWN", {}],
      ["MAYBE_BROKEN", {}],
      ["REPORTER_SAYS_WORKS", { openIssues: [] }],
      ["ONE_RIDER_SAYS_WORKS", { openIssues: [] }],
      ["CHECKED_WORKING", { openIssues: [], lastClosed: faultIssue({ closedAt: klAgo(30) }) }],
    ] as const
  ).map(([code, over], index) => {
    const id = `${60 + index}`;
    return unitStatus({
      asset: faultAsset({ id, lineId: "4", shortDescription: `Platform ${id}` }),
      code,
      openIssues: [faultIssue({ id: `i${id}` })],
      ...over,
    });
  });

for (const [width, percent] of [
  [320, 100],
  [390, 100],
  [320, 200],
  [390, 200],
  [1280, 200],
]) {
  test.describe(`at ${width}px with ${percent}% text`, () => {
    test.use({ viewport: { width, height: 800 } });

    test.beforeEach(async ({ page }) => {
      await loginAs(page);
      await routeGraphQLToMock(page);
    });

    test("the station page's rows, banner and questions stay inside their boxes", async ({
      page,
    }) => {
      await configureMock(
        stationStubs([...units(), quietLift({ asset: faultAsset({ id: "45" }) })]),
      );
      await openStation(page);
      await setText(page, percent);
      const content = page.getByTestId("station-equipment");

      expect.soft(await spills(content)).toEqual([]);

      await row(page, "42").getByTestId("vote-works").click();
      await expect(page.getByTestId("works-question")).toBeVisible();
      expect.soft(await spills(content), "the works question").toEqual([]);
      await row(page, "42").getByTestId("works-no").click();

      await row(page, ESCALATOR.id).getByTestId("vote-broken").click();
      await expect(page.getByTestId("problem-question")).toBeVisible();
      expect.soft(await spills(content), "the problem question").toEqual([]);
    });

    test("state badges wrap between words, never inside one", async ({ page }) => {
      const units = longStates();
      await configureMock({
        ...stationStubs(units, { SimilarUnits: { similarAssets: units.slice(0, 3) } }),
        ...unitStubs(
          unitPageStatus({
            asset: KJ_LIFT,
            code: "TEAM_MAINTENANCE",
            teamMarkedAt: klAgo(20 * 24 * 60),
          }),
        ),
      });
      await openStation(page);
      await setText(page, percent);
      const section = page.getByTestId("station-equipment");
      expect
        .soft(await splitWords(section.getByTestId("unit-state")), "the station page")
        .toEqual([]);
      expect.soft(await spills(section), "the station page").toEqual([]);

      await page.getByTestId("report-problem").click();
      const sheet = page.getByTestId("fault-sheet");
      await expect(sheet.getByTestId("sheet-pick")).toBeVisible();
      expect
        .soft(await splitWords(sheet.getByTestId("unit-state")), "the sheet's list")
        .toEqual([]);

      await sheet.getByTestId("sheet-not-listed").click();
      await sheet.getByRole("radio", { name: "Lift", exact: true }).check();
      await sheet.getByRole("checkbox", { name: "Street", exact: true }).check();
      await sheet.getByRole("checkbox", { name: "Platform", exact: true }).check();
      await sheet.getByTestId("add-send").click();
      await expect(sheet.getByTestId("sheet-similar-unit").first()).toBeVisible();
      expect.soft(await splitWords(sheet.getByTestId("unit-state")), "Is it this one?").toEqual([]);
      expect.soft(await spills(sheet), "Is it this one?").toEqual([]);

      await page.goto("/station/7/unit/42");
      await expect(page.getByTestId("unit-state")).toBeVisible();
      await setText(page, percent);
      const unitPage = page.getByTestId("unit-page");
      expect
        .soft(await splitWords(unitPage.getByTestId("unit-state")), "the unit page")
        .toEqual([]);
      expect.soft(await spills(unitPage), "the unit page").toEqual([]);
    });

    test("a long word in a lift's name stays inside the banner and its row", async ({ page }) => {
      const asset = faultAsset({
        id: "42",
        lineId: "4",
        shortDescription: "KJ: Street level at Bukit Bintang Central Interchange",
      });
      await configureMock(stationStubs([brokenLift({ asset })]));
      await openStation(page);
      await setText(page, percent);

      expect(await spills(page.getByTestId("station-equipment"))).toEqual([]);
    });

    test("the station and unit pages' loading skeletons stay on screen", async ({ page }) => {
      await configureMock({ ...stationStubs(units()), ...unitStubs(unitPageStatus()) });
      // Neither page's own query is answered, so each stays on its skeleton.
      await routeGraphQLToMock(page, (body) =>
        /query (StationPage|UnitPage)\b/.test(body) ? new Promise(() => {}) : Promise.resolve(),
      );
      for (const path of ["/station/7", "/station/7/unit/42"]) {
        await page.goto(path);
        const skeletons = page.locator("[hlmskeleton]");
        await expect(skeletons.first()).toBeVisible();
        await setText(page, percent);
        const past = await skeletons.evaluateAll((elements) =>
          elements
            .filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth)
            .map((e) => e.className),
        );
        expect.soft(past, path).toEqual([]);
      }
    });

    test("the report sheet's list stays inside the screen", async ({ page }) => {
      await configureMock(stationStubs(units()));
      await openStation(page);
      await setText(page, percent);

      await page.getByTestId("report-problem").click();
      await expect(page.getByTestId("sheet-pick")).toBeVisible();

      expect.soft(await spills(page.getByTestId("fault-sheet"))).toEqual([]);
    });

    test("an open ⓘ panel stays on screen", async ({ page }) => {
      const onScreen = async (testId: string) => {
        const panel = page.getByTestId(testId);
        await expect(panel).toBeVisible();
        // Polled: the panel is nudged back inside after its first paint.
        await expect
          .poll(() =>
            panel.evaluate((element) => {
              const { left, right } = element.getBoundingClientRect();
              return left >= 0 && right <= document.documentElement.clientWidth;
            }),
          )
          .toBe(true);
      };

      await configureMock(stationStubs(units()));
      await openStation(page);
      await setText(page, percent);
      await page.getByTestId("lifts").locator("app-info-popover button").click();
      await onScreen("lifts-popover");

      await configureMock(
        unitStubs(
          unitPageStatus({
            asset: KJ_LIFT,
            code: "BROKEN_CONFIRMED",
            openIssues: [openTimeline()],
          }),
        ),
      );
      await page.goto("/station/7/unit/42");
      await setText(page, percent);
      await page.getByTestId("unit-report-info").getByRole("button").click();
      await onScreen("tally-popover");
    });

    test("a unit page, its question and Show older issues stay on screen", async ({ page }) => {
      const unit = unitPageStatus({
        asset: KJ_LIFT,
        code: "BROKEN_CONFIRMED",
        openIssues: [openTimeline()],
        viewerCanSayWorks: true,
      });
      await configureMock(unitStubs(unit, [openTimeline(), closedTimeline("c1", 30)], true));
      await page.goto("/station/7/unit/42");
      await expect(page.getByTestId("vote-buttons")).toBeVisible();
      await setText(page, percent);
      const content = page.getByTestId("unit-page");

      await page.getByTestId("earlier-issues").locator("> summary").click();
      await expect(page.getByTestId("earlier-issues-more")).toBeVisible();
      expect.soft(await spills(content)).toEqual([]);

      await page.getByTestId("vote-works").click();
      await expect(page.getByTestId("works-question")).toBeVisible();
      expect.soft(await spills(content), "the works question").toEqual([]);
    });

    test("a moderator's To review, More and merge questions stay inside their boxes", async ({
      page,
    }) => {
      const station = { id: STATION.id, displayName: STATION.displayName };
      const asset = {
        id: "42",
        assetType: "LIFT",
        shortDescription: KJ_LIFT.shortDescription,
        officialid: null,
        station,
      };
      const flagged = noteEntry({
        id: "r:1",
        at: klAgo(90),
        noteState: "HIDDEN",
        flags: [{ reason: "PERSONAL_INFO", count: 1 }],
      });
      await configureMock({
        AssetFlag: FLAG_ON,
        FinderStations: { stations: [station] },
        FinderBoard: { assetRules: { enabled: true, closedShownHours: 24 }, unitBoard: [] },
        ModeratorGate: {
          canModerateAssets: true,
          assetRules: { enabled: true, notesEnabled: true, teamMarkReviewDays: 14 },
        },
        ToReview: {
          assetModerationQueue: [
            {
              reason: "FLAGGED_NOTE",
              since: klAgo(60),
              asset,
              issue: { id: "i1" },
              entry: flagged,
            },
            { reason: "OLD_TEAM_MARK", since: klAgo(30000), asset, issue: null, entry: null },
          ],
        },
      });
      await page.goto("/station");
      await expect(page.getByTestId("review-item")).toHaveCount(2);
      await setText(page, percent);
      expect.soft(await spills(page.getByTestId("to-review")), "To review").toEqual([]);

      const unit = unitPageStatus({
        asset: { ...KJ_LIFT, isVerified: false, source: "RIDER" },
        code: "BROKEN_CONFIRMED",
        openIssues: [openTimeline()],
        viewerCanSayWorks: true,
      });
      const stubs = unitStubs(unit, [openTimeline()]);
      await configureMock({
        ...stubs,
        UnitBoard: { ...(stubs["UnitBoard"] as object), canModerateAssets: true },
        MergeTargets: {
          unitBoard: [
            {
              asset: {
                id: "46",
                assetType: "LIFT",
                shortDescription: "Street to ticket level",
                longDescription: "Entrance A, next to the bus stop",
                officialid: null,
                isVerified: false,
                source: "OSM",
              },
            },
          ],
        },
      });
      await page.goto("/station/7/unit/42");
      await page.getByTestId("mod-more").click();
      await setText(page, percent);
      const content = page.getByTestId("unit-page");
      const check = async (where: string) => expect.soft(await spills(content), where).toEqual([]);
      await check("More");
      await page.getByTestId("mod-merge").click();
      await expect(page.getByTestId("mod-merge-target")).toBeVisible();
      await check("which unit");
      await page.getByTestId("mod-merge-target").click();
      await check("the first question");
      await page.getByTestId("mod-merge-continue").click();
      await check("the second question");
    });

    test("rider notes, their questions and the note boxes stay on screen", async ({ page }) => {
      const rules = { ...RULES, notesEnabled: true };
      const entries = [
        // A note with no space to break at, as long as the backend takes.
        noteEntry({ id: "r:1", at: klAgo(50 * 60), note: "x".repeat(280) }),
        noteEntry({
          id: "r:2",
          at: klAgo(48 * 60),
          isMine: true,
          note: "Staff say a part is due.",
        }),
      ];
      const issue = { ...openTimeline(), entries, oldest: [{ id: "r:1" }] };
      const unit = unitPageStatus({
        asset: KJ_LIFT,
        code: "BROKEN_CONFIRMED",
        openIssues: [issue],
      });
      const stubs = unitStubs(unit, [issue]);
      await configureMock({
        ...stubs,
        UnitBoard: { ...(stubs["UnitBoard"] as object), assetRules: rules },
      });
      await page.goto("/station/7/unit/42");
      await expect(page.getByTestId("notes-heading")).toBeVisible();
      await setText(page, percent);
      const content = page.getByTestId("unit-page");

      await page.getByRole("button", { name: "About rider notes" }).click();
      const disclaimer = page.getByTestId("notes-disclaimer");
      await expect(disclaimer).toBeVisible();
      // Polled: the panel is nudged back inside after its first paint.
      await expect
        .poll(() =>
          disclaimer.evaluate((element) => {
            const { left, right } = element.getBoundingClientRect();
            return left >= 0 && right <= document.documentElement.clientWidth;
          }),
        )
        .toBe(true);
      await page.keyboard.press("Escape");

      await page.getByTestId("flag-note").click();
      await page.getByTestId("send-flag").click();
      await expect(page.getByTestId("flag-error")).toBeVisible();
      expect.soft(await spills(content), "the flag question").toEqual([]);
      await page.getByTestId("remove-note").click();
      await expect(page.getByTestId("remove-question")).toBeVisible();
      expect.soft(await spills(content), "the remove question").toEqual([]);

      const mine = { id: "v:1", kind: "BROKEN" as const, at: klAgo(1), viewerCanAddNote: true };
      const [open] = brokenLift().openIssues;
      const voted = brokenLift({
        openIssues: [{ ...open, mySide: "BROKEN", myLastEntry: mine }],
        myLastEntry: mine,
        viewerCanSayBroken: false,
      });
      const board = [voted, quietLift()];
      await configureMock(
        stationStubs(board, { StationBoard: stationBoard(board, { assetRules: rules }) }),
      );
      await openStation(page);
      await setText(page, percent);
      await row(page, "42").getByTestId("add-note").click();
      expect.soft(await spills(page.getByTestId("station-equipment")), "add a note").toEqual([]);

      await row(page, "43").getByTestId("report-broken").click();
      const sheet = page.getByTestId("fault-sheet");
      await expect(sheet.getByTestId("note-input")).toBeVisible();
      expect.soft(await spills(sheet), "the report sheet").toEqual([]);
    });
  });
}

test.describe("at 320px with 200% text, a focused question is clear of the sticky nav", () => {
  test.use({ viewport: { width: 320, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await loginAs(page);
    await routeGraphQLToMock(page);
  });

  /** Taps It works now while Still broken is under the nav: the question that replaces both
   *  buttons starts where Still broken was, and must be scrolled into view (WCAG 2.4.11). */
  async function askUnderNav(page: Page, scope: Locator) {
    // No transitions: the buttons would still be growing when measured, and the tap could miss.
    // (Waiting for them hangs on the ones inside a closed <details>, which never finish.)
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important }" });
    await setText(page, 200);
    const nav = (await page.locator("app-nav").boundingBox())!;
    const navBottom = nav.y + nav.height;
    const broken = scope.getByTestId("vote-broken");
    await broken.evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 40));
    expect((await broken.boundingBox())!.y, "the set-up").toBeLessThan(navBottom);

    // A bare tap: `click()` may first scroll the page itself, which a rider's thumb does not.
    const works = (await scope.getByTestId("vote-works").boundingBox())!;
    await page.mouse.click(works.x + works.width / 2, works.y + works.height / 2);

    const question = scope.getByTestId("works-question");
    await expect(question).toBeFocused();
    await expect
      .poll(async () => (await question.boundingBox())!.y)
      .toBeGreaterThanOrEqual(navBottom);
  }

  test("on the station page", async ({ page }) => {
    await configureMock(stationStubs([...units(), quietLift({ asset: faultAsset({ id: "45" }) })]));
    await openStation(page);
    await askUnderNav(page, row(page, "42"));
  });

  test("on a unit page", async ({ page }) => {
    const unit = unitPageStatus({
      asset: KJ_LIFT,
      code: "BROKEN_CONFIRMED",
      openIssues: [openTimeline()],
      viewerCanSayWorks: true,
    });
    await configureMock(unitStubs(unit, [openTimeline(), closedTimeline("c1", 30)], true));
    await page.goto("/station/7/unit/42");
    await expect(page.getByTestId("vote-buttons")).toBeVisible();
    await askUnderNav(page, page.getByTestId("unit-page"));
  });
});

test("the retry banner's button is a 44px target", async ({ page }) => {
  await routeGraphQLToMock(page);
  await configureMock(stationStubs([], { StationBoard: { __error: "boom" } }));
  await page.goto("/station/7");

  const retry = page.getByTestId("station-equipment").getByRole("button", { name: "Try Now" });
  await expect(retry).toBeVisible();

  expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

/** Taps It works now as a thumb does, and checks that **Yes** is then not at the same spot, nor
 *  within a second tap's wander of it (spec 7.4 step 2: a wrong "fixed" can strand someone). */
async function expectYesClearOfThumb(page: Page, scope: Locator) {
  const works = scope.getByTestId("vote-works");
  await works.click({ trial: true }); // scrolls to it, and waits out the sheet's slide
  const before = (await works.boundingBox())!;
  const tap = { x: before.x + before.width / 2, y: before.y + before.height / 2 };

  await page.mouse.click(tap.x, tap.y);

  const yes = scope.getByTestId("works-yes");
  await expect(yes).toBeVisible();
  await page.waitForTimeout(300); // the question takes focus and may scroll
  const box = (await yes.boundingBox())!;
  const away = Math.hypot(
    Math.max(box.x - tap.x, 0, tap.x - box.x - box.width),
    Math.max(box.y - tap.y, 0, tap.y - box.y - box.height),
  );
  expect(away, "px from the tap to Yes").toBeGreaterThanOrEqual(12);
}

// 280 at 130% and 320 at 150%: the vote buttons stack, and the shorter answers might not.
for (const [width, percent] of [
  [390, 100],
  [320, 150],
  [280, 130],
  [320, 200],
]) {
  test.describe(`at ${width}px with ${percent}% text, Yes is not where the thumb just tapped`, () => {
    test.use({ viewport: { width, height: 844 } });

    test.beforeEach(async ({ page }) => {
      await loginAs(page);
      await routeGraphQLToMock(page);
    });

    async function station(page: Page) {
      await configureMock(stationStubs([brokenLift(), { ...teamLift(), viewerCanSayWorks: true }]));
      await openStation(page);
      await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important }" });
      await setText(page, percent);
    }

    async function sheetOn(page: Page, unit: string) {
      await page.getByTestId("report-problem").click();
      await page.getByTestId("sheet-pick-unit").filter({ hasText: unit }).click();
      return page.getByTestId("sheet-unit");
    }

    test("in the sheet, a unit under the team's mark", async ({ page }) => {
      await station(page);
      await expectYesClearOfThumb(page, await sheetOn(page, "platform 4"));
    });

    test("in the sheet, a unit with an open issue", async ({ page }) => {
      await station(page);
      await expectYesClearOfThumb(page, await sheetOn(page, "platform 2"));
    });

    test("on the station page's row", async ({ page }) => {
      await station(page);
      await expectYesClearOfThumb(page, row(page, "42"));
    });

    test("on the unit page", async ({ page }) => {
      const unit = unitPageStatus({
        asset: KJ_LIFT,
        code: "BROKEN_CONFIRMED",
        openIssues: [openTimeline()],
        viewerCanSayWorks: true,
      });
      await configureMock(unitStubs(unit, [openTimeline()], true));
      await page.goto("/station/7/unit/42");
      await expect(page.getByTestId("vote-buttons")).toBeVisible();
      await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important }" });
      await setText(page, percent);
      await expectYesClearOfThumb(page, page.getByTestId("unit-page"));
    });
  });
}

test("the lift banner leaves no empty gap when no operator is known", async ({ page }) => {
  await routeGraphQLToMock(page);
  await configureMock(
    stationStubs([brokenLift({ asset: faultAsset({ id: "46", lineId: "99" }) })]),
  );
  await openStation(page);

  const banner = page.getByTestId("lift-banner");
  const spare = await banner.evaluate((element) => {
    const style = getComputedStyle(element);
    const text = element.firstElementChild!.getBoundingClientRect();
    return (
      element.getBoundingClientRect().bottom -
      text.bottom -
      parseFloat(style.paddingBottom) -
      parseFloat(style.borderBottomWidth)
    );
  });
  expect(spare).toBeLessThan(1);
});
