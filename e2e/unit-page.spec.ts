/**
 * `/station/:id/unit/:assetId`, one lift's page (product spec 7.6, 9.2; acceptance 15 and 19): the
 * current issue phase by phase with its time and counts, earlier issues, voting both ways, and the
 * tally explained with the backend's own numbers.
 */
import { SAMPLE_THRESHOLDS } from "../src/testing/asset-thresholds";
import { loginAs } from "./helpers/auth";
import {
  configureMock,
  expect,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import {
  closedTimeline,
  issuePage,
  KJ_LIFT,
  openTimeline,
  result,
  STATION,
  stationStubs,
  unitPageStatus,
  unitStubs,
} from "./helpers/station";

/** A confirmed broken lift whose open issue has been disputed once (product spec 9.2's example). */
const brokenUnit = () =>
  unitPageStatus({
    asset: KJ_LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [openTimeline()],
    viewerCanSayWorks: true,
  });

const history = () => [openTimeline(), closedTimeline("c1", 30)];

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test("tells what happened phase by phase, and lists the earlier issues", async ({ page }) => {
  await configureMock({
    // The station page the back link returns to.
    ...stationStubs([]),
    ...unitStubs(brokenUnit(), history(), true, {
      UnitIssues: { assetIssues: issuePage([closedTimeline("c2", 60)]) },
    }),
  });

  await page.goto("/station/7/unit/42");

  await expect(page.getByTestId("unit-title")).toHaveText(`Lift · ${KJ_LIFT.shortDescription}`);
  await expect(page.getByTestId("unit-headline")).toHaveText("Out of use for about 2 days 2 hours");
  await expect(page.getByTestId("unit-report-count")).toHaveText(
    "Reported broken 5 times by 4 riders",
  );
  await expect(page.getByTestId("operator-contact")).toContainText(
    "Ask Rapid KL before you travel.",
  );

  // An ordered list, each phase named with when it began, how long it lasted and what was said.
  const happened = page.getByTestId("unit-what-happened");
  await expect(happened.getByRole("heading", { name: "What happened" })).toBeVisible();
  await expect(happened.locator("ol > li")).toHaveCount(4);
  await expect(happened.getByTestId("timeline-title")).toHaveText([
    /^\s*Reported · /,
    /^\s*Confirmed · /,
    /^\s*May still be broken · /,
    /^\s*Confirmed again · /,
  ]);
  await expect(happened.getByTestId("timeline-detail")).toHaveText([
    "1 hour · 1 said broken",
    /^\s*1 day 8 hours · 3 said broken\s*$/,
    "1 hour · 1 said it works",
    /^\s*16 hours so far · 1 said broken\s*$/,
  ]);

  const earlier = page.getByTestId("earlier-issues");
  await expect(earlier).not.toHaveAttribute("open");
  await expect(page.getByTestId("earlier-issues-summary")).toHaveText("Earlier issues (1+)");
  await page.getByTestId("earlier-issues-summary").click();
  const first = page.getByTestId("earlier-issue").first();
  await expect(first.getByTestId("earlier-issue-line")).toHaveText(
    /: out of use 5 hours, 5 reports\s*$/,
  );
  await expect(first.getByTestId("timeline")).not.toBeVisible();
  await first.getByTestId("earlier-issue-line").click();
  await expect(first.locator("ol > li")).toHaveCount(4);

  await page.getByTestId("earlier-issues-more").click();
  await expect(page.getByTestId("earlier-issue")).toHaveCount(2);
  await expect(page.getByTestId("earlier-issues-more")).toHaveCount(0);
  await expect(page.getByTestId("earlier-issues-summary")).toHaveText("Earlier issues (2)");
  const older = (await recordedCalls()).find((call) => call.operationName === "UnitIssues");
  expect(older?.variables).toEqual({ assetId: "42", after: "after-c1" });

  await page.getByTestId("unit-back").click();
  await expect(page).toHaveURL(new RegExp(`/station/${STATION.id}$`));
});

test("takes a vote either way", async ({ page }) => {
  const token = await loginAs(page);
  await configureMock(
    unitStubs(brokenUnit(), history(), false, {
      ReportAssetProblem: { reportAssetProblem: result({ joinedExisting: true }) },
      ReportAssetWorking: { reportAssetWorking: result({ entryId: "v:2" }) },
    }),
  );
  await page.goto("/station/7/unit/42");

  await page.getByTestId("vote-broken").click();
  await expect(page.getByTestId("unit-status-line")).toHaveText("Sent. Your report is counted.");

  await page.getByTestId("vote-works").click();
  await expect(page.getByTestId("works-question")).toBeFocused();
  await page.getByTestId("works-yes").click();
  await expect(page.getByTestId("unit-status-line")).toHaveText("Sent. Thank you.");

  const writes = (await recordedCalls()).filter((call) => call.operationName.startsWith("Report"));
  expect(writes.map((call) => [call.operationName, call.authKey])).toEqual([
    ["ReportAssetProblem", token],
    ["ReportAssetWorking", token],
  ]);
});

test("explains the tally beside the count, with the backend's own numbers", async ({ page }) => {
  await configureMock(
    unitStubs(brokenUnit(), history(), false, {
      AssetRules: { assetRules: { ...SAMPLE_THRESHOLDS, enabled: true } },
    }),
  );
  await page.goto("/station/7/unit/42");

  await page.getByTestId("unit-report-info").getByRole("button").click();
  const popover = page.getByTestId("tally-popover");
  await expect(popover).toBeVisible();
  await popover.getByRole("link", { name: "How this is counted" }).click();

  await expect(page).toHaveURL(/\/methodology#equipment$/);
  const section = page.locator("#equipment");
  await expect(section.getByRole("heading", { name: "Lifts and escalators" })).toBeInViewport();
  // The sample numbers differ from the real ones on purpose: they can only come from the backend.
  await expect(section).toContainText("after reports from 3 riders");
  await expect(section).toContainText("17 days");
  await expect(section).not.toContainText("{{");
});

test("a unit that is no longer listed says so, with the way to the station", async ({ page }) => {
  const stubs = unitStubs(brokenUnit());
  await configureMock({
    ...stubs,
    UnitPage: { ...(stubs["UnitPage"] as object), assets: [] },
  });

  await page.goto("/station/7/unit/42");

  await expect(page.getByTestId("unit-not-listed")).toContainText("That unit is no longer listed.");
  await expect(page.getByTestId("unit-not-listed-link")).toHaveText(`Go to ${STATION.displayName}`);
  await expect(page.getByTestId("vote-broken")).toHaveCount(0);
});
