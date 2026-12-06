/**
 * Moderator screens in a real browser (product spec 7.10, 9.2 to 9.4; phase 1b): To review on the
 * finder, a unit's moderator buttons and **More**, and nothing of any of it for a rider. axe on
 * each, and 320px with 200% text.
 */
import type { Locator, Page } from "@playwright/test";

import { noteEntry } from "../src/testing/fault-fixtures";
import { loginAs } from "./helpers/auth";
import { expectNoNewAxeViolations } from "./helpers/axe";
import {
  configureMock,
  expect,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import {
  brokenLift,
  FLAG_ON,
  issuePage,
  KJ_LIFT,
  klAgo,
  openTimeline,
  result,
  RULES,
  STATION,
  unitPageStatus,
  unitStubs,
} from "./helpers/station";

// The app chrome's own two defects, as in e2e/station-a11y.spec.ts.
const KNOWN_AXE = ["region"];
const ACCOUNT_TRAY = "div[app-nav-icon-tray]";

const NOTES_ON = { ...RULES, notesEnabled: true };
const GATE = {
  canModerateAssets: true,
  assetRules: { enabled: true, notesEnabled: true, teamMarkReviewDays: 14 },
};
const asset = (id: string, shortDescription: string) => ({
  id,
  assetType: "LIFT",
  shortDescription,
  officialid: null,
  station: { id: STATION.id, displayName: STATION.displayName },
});

const queue = () => ({
  assetModerationQueue: [
    {
      reason: "FLAGGED_NOTE",
      since: klAgo(60),
      asset: asset("42", KJ_LIFT.shortDescription),
      issue: { id: "i1" },
      entry: noteEntry({
        id: "r:1",
        at: klAgo(90),
        noteState: "HIDDEN",
        note: "Ask for the man in the red shirt beside the ticket machines.",
        flags: [{ reason: "PERSONAL_INFO", count: 1 }],
      }),
    },
    {
      reason: "NEW_UNIT",
      since: klAgo(120),
      asset: asset("43", "Street to ticket level"),
      issue: null,
      entry: null,
    },
    {
      reason: "OLD_TEAM_MARK",
      since: klAgo(20 * 24 * 60),
      asset: asset("44", "KJ: Ticket level to platform 4"),
      issue: null,
      entry: null,
    },
  ],
});

const finderStubs = (over: Record<string, unknown> = {}) => ({
  AssetFlag: FLAG_ON,
  FinderStations: { stations: [{ id: STATION.id, displayName: STATION.displayName }] },
  FinderBoard: { assetRules: { enabled: true, closedShownHours: 24 }, unitBoard: [] },
  ...over,
});

/** Lift 42's page for a moderator, or for the `canModerateAssets` given. */
function liftStubs(
  over: Record<string, unknown> = {},
  { unit = lift(), canModerateAssets = true } = {},
) {
  const stubs = unitStubs(unit, unit.openIssues, false, over);
  return {
    ...stubs,
    UnitBoard: {
      ...(stubs["UnitBoard"] as object),
      assetRules: NOTES_ON,
      canModerateAssets,
    },
  };
}

function lift(over: Partial<ReturnType<typeof unitPageStatus>> = {}) {
  const entry = noteEntry({
    id: "r:1",
    at: klAgo(50 * 60),
    flags: [{ reason: "ABUSE", count: 1 }],
  });
  return unitPageStatus({
    asset: KJ_LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [{ ...openTimeline(), entries: [entry], oldest: [{ id: entry.id }] }],
    viewerCanSayWorks: true,
    ...over,
  });
}

/** The unit's board once the unit is gone from every list. */
const gone = () => {
  const stubs = liftStubs();
  return { ...stubs, UnitBoard: { ...stubs.UnitBoard, unitBoard: [], assetIssues: issuePage([]) } };
};

async function calls(name: string) {
  return (await recordedCalls()).filter((call) => call.operationName === name);
}

/** The buttons and links in `root` that are off the screen or under 44px tall. */
function badTargets(root: Locator): Promise<string[]> {
  return root.evaluate((element) => {
    const screen = document.documentElement.clientWidth;
    return [...element.querySelectorAll("button, a")]
      .filter((target) => !target.closest(".sr-only, [hidden], app-info-popover"))
      .flatMap((target) => {
        const { left, right, height } = target.getBoundingClientRect();
        const bad = height > 0 && (left < -1 || right > screen + 1 || height < 43.5);
        return bad ? [(target.textContent ?? "").replace(/\s+/g, " ").trim()] : [];
      });
  });
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test("a signed-in rider sees nothing of moderation", async ({ page }) => {
  const token = await loginAs(page);
  await configureMock(finderStubs({ ModeratorGate: { ...GATE, canModerateAssets: false } }));
  await page.goto("/station");

  await expect(page.getByTestId("finder-lifts")).toBeVisible();
  await expect
    .poll(async () => (await calls("ModeratorGate")).map((c) => c.authKey))
    .toEqual([token]);
  await expect(page.getByTestId("to-review")).toHaveCount(0);
  expect(await calls("ToReview")).toEqual([]);

  await configureMock(liftStubs({}, { canModerateAssets: false }));
  await page.goto("/station/7/unit/42");
  await expect(page.getByTestId("vote-broken")).toHaveText("Still broken · 4");
  await expect(page.getByTestId("timeline-note")).toBeVisible();
  await expect(page.getByTestId("moderator-tools")).toHaveCount(0);
  await expect(page.getByTestId("mod-note")).toHaveCount(0);
});

test.describe("a moderator", () => {
  let token: string;
  test.beforeEach(async ({ page }) => {
    token = await loginAs(page);
  });

  test("reads To review first on /station and settles a flagged note there", async ({ page }) => {
    await configureMock(
      finderStubs({
        ModeratorGate: GATE,
        ToReview: queue(),
        ModerateEntry: { moderateAssetEntry: result({ entryId: null }) },
      }),
    );
    await page.goto("/station");

    const review = page.getByTestId("to-review");
    await expect(review.getByRole("heading", { level: 2, name: "To review" })).toBeVisible();
    await expect(page.locator("main h1, main h2").first()).toHaveText("To review");
    await expect(review.getByRole("heading", { level: 3 })).toHaveText([
      "Flagged notes (1)",
      "Units added by riders (1)",
      "Old team marks (1)",
    ]);
    await expect(
      review.getByRole("link", { name: "Pasar Seni · Lift Street to ticket level" }),
    ).toHaveAttribute("href", "/station/7/unit/43");
    await expect(review.getByTestId("mod-flags")).toHaveText(
      "Flagged: names or describes a person (1).",
    );
    await expectNoNewAxeViolations(page, "the finder with To review", KNOWN_AXE, ACCOUNT_TRAY);

    await review.getByRole("button", { name: /^Keep note: A rider says it's broken/ }).click();
    await expect(page.getByTestId("to-review-status")).toHaveText("Note kept.");
    expect((await calls("ModerateEntry")).map((c) => [c.variables, c.authKey])).toEqual([
      [{ input: { entryId: "r:1", hideNote: false } }, token],
    ]);
  });

  test("dismisses a report with More and takes it back with Undo", async ({ page }) => {
    await configureMock(liftStubs());
    await page.goto("/station/7/unit/42");

    await expect(page.getByTestId("vote-broken")).toHaveText("Confirm broken");
    await expect(page.getByTestId("vote-works")).toHaveText("Fixed, checked");
    await expect(page.getByTestId("mod-note")).toContainText("Flagged: abusive (1).");
    await page.getByRole("button", { name: /^More moderator actions, lift / }).click();
    await expectNoNewAxeViolations(page, "More open", KNOWN_AXE, ACCOUNT_TRAY);
    await page.getByRole("button", { name: /^Dismiss, lift / }).click();
    await expect(page.getByTestId("mod-question")).toBeFocused();
    await expectNoNewAxeViolations(page, "the dismiss question", KNOWN_AXE, ACCOUNT_TRAY);

    await configureMock({
      ...gone(),
      ModerateIssue: { moderateAssetIssue: result({ entryId: "r:dis" }) },
    });
    await page.getByRole("button", { name: "Wrong report" }).click();
    await expect(page.getByTestId("mod-answer")).toHaveText(
      "Dismissed as a wrong report. No list shows it now.",
    );
    await expect(page.getByTestId("mod-answer")).toBeFocused();
    await expect(page.getByTestId("unit-not-listed")).toBeVisible();
    expect((await calls("ModerateIssue")).map((c) => c.authKey)).toEqual([token]);

    await configureMock({
      ...liftStubs(),
      RetractAssetEntry: { retractAssetEntry: result() },
    });
    await page.getByRole("button", { name: /^Undo the dismissal, lift / }).click();
    await expect(page.getByTestId("mod-answer")).toHaveText("Undone. The report is back.");
    await expect(page.getByTestId("unit-row")).toBeVisible();
    expect((await calls("RetractAssetEntry")).map((c) => c.variables)).toEqual([
      { entryId: "r:dis" },
    ]);
  });
});

test.describe("at 320px with 200% text", () => {
  test.use({ viewport: { width: 320, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await loginAs(page);
  });

  const setText = (page: Page) =>
    page.addStyleTag({ content: "html { font-size: 200% !important }" });

  test("To review stays on the screen", async ({ page }) => {
    await configureMock(finderStubs({ ModeratorGate: GATE, ToReview: queue() }));
    await page.goto("/station");
    await expect(page.getByTestId("review-item")).toHaveCount(3);
    await setText(page);

    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await badTargets(page.getByTestId("to-review"))).toEqual([]);
  });

  test("More and both merge questions stay on the screen", async ({ page }) => {
    const rider = { ...KJ_LIFT, isVerified: false, source: "RIDER" as const };
    await configureMock({
      ...liftStubs({}, { unit: lift({ asset: rider }) }),
      MergeTargets: {
        unitBoard: [
          {
            asset: {
              id: "43",
              assetType: "LIFT",
              shortDescription: "Concourse to platform 1",
              longDescription: "Beside the ticket machines near the Interchange",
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
    await setText(page);
    const tools = page.getByTestId("moderator-tools");
    const check = async (where: string) => {
      expect(await overflow(page), where).toBeLessThanOrEqual(0);
      expect(await badTargets(tools), where).toEqual([]);
    };
    await expect(tools.getByTestId("mod-merge")).toBeVisible();
    await check("More");

    await tools.getByTestId("mod-merge").click();
    await expect(tools.getByTestId("mod-merge-target")).toBeVisible();
    await check("which unit");
    await tools.getByTestId("mod-merge-target").click();
    await expect(tools.getByTestId("mod-question")).toBeFocused();
    await expect(tools.getByTestId("mod-question")).toContainText(
      "Beside the ticket machines near the Interchange",
    );
    await expect(tools.getByTestId("mod-question")).toContainText(
      "From OpenStreetMap, not checked yet",
    );
    await check("the first question");
    await tools.getByTestId("mod-merge-continue").click();
    await expect(tools.getByTestId("mod-question")).toHaveText(
      "Are you sure you want to merge into Lift Concourse to platform 1? Merging cannot be undone.",
    );
    await check("the second question");
    await expectNoNewAxeViolations(page, "the second merge question", KNOWN_AXE, ACCOUNT_TRAY);
  });
});
