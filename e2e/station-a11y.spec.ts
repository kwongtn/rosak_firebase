/**
 * Accessibility of the station page, its report sheet and a unit page (product spec 9.4,
 * acceptance 18): axe, the keyboard alone, the sticky report bar against the focused element,
 * target and input text sizes, reduced motion, and the contrast of the state colours in both
 * themes (axe runs without `color-contrast`, which cannot read the theme's oklch() colours, so it
 * is measured here from what the browser paints). VoiceOver, TalkBack and wheelchair users are for
 * the owner to test.
 */
import type { Locator, Page } from "@playwright/test";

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
  closedTimeline,
  ESCALATOR,
  faultAsset,
  faultIssue,
  KJ_LIFT,
  klAgo,
  openStation,
  openTimeline,
  quietLift,
  reportedLift,
  result,
  row,
  stationStubs,
  STREET_LIFT,
  unitPageStatus,
  unitStatus,
  unitStubs,
} from "./helpers/station";

const lift = (id: string, name: string) =>
  faultAsset({ id, lineId: "4", shortDescription: name, platforms: [] });

/** Every state a rider can meet, with enough rows to scroll. */
function busyStation() {
  const teamLift = unitStatus({
    asset: lift("44", "Ticket level to platform 1"),
    code: "TEAM_MAINTENANCE",
    teamMarkedAt: klAgo(3 * 24 * 60),
  });
  const maybeLift = unitStatus({
    asset: lift("45", "Link bridge to ticket level"),
    code: "MAYBE_BROKEN",
    openIssues: [faultIssue({ id: "i4", state: "FIX_REPORTED", worksCount: 1 })],
    viewerCanSayWorks: true,
  });
  const stopped = unitStatus({
    asset: ESCALATOR,
    code: "STOPPED_WALKABLE",
    openIssues: [faultIssue({ id: "i5", problem: "STOPPED", lastEntryAt: klAgo(60) })],
    viewerCanSayWorks: true,
  });
  const idle = ["52", "53"].map((id) =>
    unitStatus({
      asset: faultAsset({
        id,
        assetType: "ESCALATOR",
        lineId: "4",
        shortDescription: `Escalator ${id}`,
      }),
    }),
  );
  // Verified, and still credited: the credit is in these axe and target-size checks.
  const quietKj = unitStatus({
    asset: { ...lift("46", "Street to platform 3"), source: "OSM" },
  });
  return [brokenLift(), reportedLift(), teamLift, maybeLift, quietKj, stopped, ...idle];
}

const brokenUnit = () =>
  unitPageStatus({
    asset: { ...KJ_LIFT, source: "OSM" },
    code: "BROKEN_CONFIRMED",
    openIssues: [openTimeline()],
    viewerCanSayWorks: true,
  });

async function openUnitPage(page: Page): Promise<void> {
  await configureMock(unitStubs(brokenUnit(), [openTimeline(), closedTimeline("c1", 30)]));
  await page.goto("/station/7/unit/42");
  await expect(page.getByTestId("vote-buttons")).toBeVisible();
}

// Both in the shared app chrome: the nav's logo link sits outside the page's landmarks, and the
// signed-in account button shows the rider's name but is named "Account" (label-in-name), so the
// signed-in checks leave the nav's icon tray out.
const KNOWN_AXE = ["region"];
const ACCOUNT_TRAY = "div[app-nav-icon-tray]";

/** Presses Tab until `target` has the focus. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

const writes = async () =>
  (await recordedCalls()).filter((call) => call.operationName.startsWith("Report"));

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test.describe("axe", () => {
  test("station page, signed out, every state shown", async ({ page }) => {
    await configureMock(stationStubs(busyStation()));
    await openStation(page);
    await page.getByTestId("escalators-toggle").click();

    await expectNoNewAxeViolations(page, "station page, signed out", KNOWN_AXE);
  });

  test("station page with a question open, and the report sheet's steps", async ({ page }) => {
    await loginAs(page);
    await configureMock(stationStubs(busyStation()));
    await openStation(page);
    await row(page, "42").getByTestId("vote-works").click();
    await expectNoNewAxeViolations(
      page,
      "station page, the works question",
      KNOWN_AXE,
      ACCOUNT_TRAY,
    );

    await page.getByTestId("report-problem").click();
    await expect(page.getByTestId("sheet-pick")).toBeVisible();
    await expectNoNewAxeViolations(page, "report sheet, which one", KNOWN_AXE, ACCOUNT_TRAY);

    await page.locator(`[data-testid="sheet-pick-unit"][data-unit="46"]`).click();
    await expect(page.getByTestId("sheet-send")).toBeVisible();
    await expectNoNewAxeViolations(page, "report sheet, one lift", KNOWN_AXE, ACCOUNT_TRAY);

    await page.getByTestId("sheet-back").click();
    await page.getByTestId("sheet-not-listed").click();
    await page.getByTestId("add-more-toggle").click();
    await page.getByTestId("add-send").click(); // the errors show
    await expectNoNewAxeViolations(page, "report sheet, not in this list", KNOWN_AXE, ACCOUNT_TRAY);
  });

  test("unit page with its timeline and an earlier issue open", async ({ page }) => {
    await openUnitPage(page);
    await page.getByTestId("earlier-issues-summary").click();
    await page.getByTestId("earlier-issue-line").click();

    await expectNoNewAxeViolations(page, "unit page", KNOWN_AXE);
  });
});

test.describe("the keyboard alone", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page);
  });

  test("reports a lift and an escalator, and gets the focus back", async ({ page }) => {
    const idle = unitStatus({ asset: ESCALATOR });
    await configureMock(
      stationStubs([quietLift(), idle], { ReportAssetProblem: { reportAssetProblem: result() } }),
    );
    await openStation(page);

    const report = row(page, STREET_LIFT.id).getByTestId("report-broken");
    await tabTo(page, report);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("fault-sheet-title")).toBeFocused();
    await tabTo(page, page.getByTestId("sheet-send"));
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-sent")).toBeVisible();
    await expect(page.getByTestId("fault-sheet-title")).toBeFocused();
    await tabTo(page, page.getByTestId("sheet-done"));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(report).toBeFocused();

    // An escalator hides behind its toggle, and asks what is wrong.
    await tabTo(page, page.getByTestId("escalators-toggle"));
    await page.keyboard.press("Enter");
    await tabTo(page, row(page, ESCALATOR.id).getByTestId("report-broken"));
    await page.keyboard.press("Space");
    await tabTo(page, page.getByRole("radio", { name: "Stopped, can be walked" }));
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Closed off" })).toBeChecked();
    await tabTo(page, page.getByTestId("sheet-send"));
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-sent")).toBeVisible();

    expect((await writes()).map((call) => call.variables["input"])).toMatchObject([
      { assetId: STREET_LIFT.id },
      { assetId: ESCALATOR.id, problem: "CLOSED_OFF" },
    ]);
  });

  test("votes either way and keeps its place", async ({ page }) => {
    await configureMock(
      stationStubs([brokenLift()], {
        ReportAssetProblem: { reportAssetProblem: result({ joinedExisting: true }) },
        ReportAssetWorking: { reportAssetWorking: result({ entryId: "v:2" }) },
      }),
    );
    await openStation(page);
    const lift42 = row(page, "42");

    await tabTo(page, lift42.getByTestId("vote-broken"));
    await page.keyboard.press("Space");
    await expect(lift42.getByTestId("unit-status-line")).toHaveText(
      "Sent. Your report is counted.",
    );
    await expect(lift42.getByTestId("vote-broken")).toBeFocused();

    await tabTo(page, lift42.getByTestId("vote-works"));
    await page.keyboard.press("Enter");
    await expect(lift42.getByTestId("works-question")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(lift42.getByTestId("works-yes")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(lift42.getByTestId("unit-status-line")).toHaveText("Sent. Thank you.");
    await expect(lift42.getByTestId("vote-works")).toBeFocused();

    expect((await writes()).map((call) => call.operationName)).toEqual([
      "ReportAssetProblem",
      "ReportAssetWorking",
    ]);
  });

  test("reads the unit page's timeline and an earlier issue", async ({ page }) => {
    await openUnitPage(page);

    await tabTo(page, page.getByTestId("earlier-issues-summary"));
    await page.keyboard.press("Enter");
    await tabTo(page, page.getByTestId("earlier-issue-line"));
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("earlier-issue").locator("ol")).toBeVisible();
  });
});

for (const percent of [100, 200]) {
  test.describe(`on a phone, with ${percent}% text`, () => {
    test.use({ viewport: { width: 390, height: 700 } });

    test("the sticky report bar never covers the focused element", async ({ page }) => {
      await loginAs(page);
      await configureMock(stationStubs(busyStation()));
      await openStation(page);
      await page.addStyleTag({ content: `html { font-size: ${percent}% !important }` });
      await page.getByTestId("escalators-toggle").click();

      const covered: string[] = [];
      let seen = 0;
      for (const key of ["Tab", "Shift+Tab"]) {
        for (let i = 0; i < 60; i++) {
          await page.keyboard.press(key);
          const found = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            const bar = document.querySelector('[data-testid="report-bar"]');
            if (!el || el === document.body || !bar || bar.contains(el)) return null;
            if (!el.closest('[data-testid="station-equipment"]')) return null;
            const r = el.getBoundingClientRect();
            const b = bar.getBoundingClientRect();
            const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
            return r.bottom > b.top + 1 && r.top < b.bottom - 1
              ? `${name.slice(0, 50)} (${Math.round(r.bottom - b.top)}px under the bar)`
              : "";
          });
          if (found !== null) seen += 1;
          if (found) covered.push(`${key}: ${found}`);
        }
      }
      // The walk went through the equipment list, both ways.
      expect(seen).toBeGreaterThan(20);
      expect(covered).toEqual([]);
    });
  });
}

/**
 * The size of what a finger can hit around the middle of each control: its box, or for the small ⓘ
 * the invisible square its `::before` adds.
 */
function smallTargets(root: Locator, minimum: number, selector: string): Promise<string[]> {
  return root.evaluate(
    (element, [min, css]) =>
      [...element.querySelectorAll<HTMLElement>(css as string)].flatMap((target) => {
        const r = target.getBoundingClientRect();
        if (r.width === 0 || target.closest("[hidden], .sr-only, [inert]")) return [];
        target.scrollIntoView({ block: "center" });
        const box = target.getBoundingClientRect();
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        const hits = (dx: number, dy: number) => {
          const hit = document.elementFromPoint(x + dx, y + dy);
          return !!hit && target.contains(hit);
        };
        const half = (min as number) / 2 - 0.5;
        const big =
          (box.width >= (min as number) - 0.5 || (hits(-half, 0) && hits(half, 0))) &&
          (box.height >= (min as number) - 0.5 || (hits(0, -half) && hits(0, half)));
        const name = (target.getAttribute("aria-label") ?? target.textContent ?? "").trim();
        return big
          ? []
          : [`${name.slice(0, 50)}: ${Math.round(box.width)}x${Math.round(box.height)}`];
      }),
    [minimum, selector] as const,
  );
}

/** The controls that must be 44px: all but the ⓘ buttons and the sheet's corner Close (24px). */
const MAIN_TARGETS =
  'button:not(app-info-popover button):not([aria-label="Close"]), a[href], summary, ' +
  "label:has(input[type=radio]), label:has(input[type=checkbox])";
const SMALL_TARGETS = 'app-info-popover button, button[aria-label="Close"]';

test.describe("target and text sizes on a phone", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("44px main targets, 24px ⓘ and Close, 16px text boxes", async ({ page }) => {
    await loginAs(page);
    await configureMock(stationStubs(busyStation()));
    await openStation(page);
    const equipment = page.getByTestId("station-equipment");
    await page.getByTestId("escalators-toggle").click();
    await row(page, "42").getByTestId("vote-works").click();
    await page.getByTestId("trapped-toggle").first().click();
    await expect.soft(equipment.locator("app-info-popover button")).not.toHaveCount(0);

    expect.soft(await smallTargets(equipment, 44, MAIN_TARGETS), "station page").toEqual([]);
    expect.soft(await smallTargets(equipment, 24, SMALL_TARGETS), "station page ⓘ").toEqual([]);

    const sheet = page.getByTestId("fault-sheet");
    await page.getByTestId("report-problem").click();
    await expect(page.getByTestId("sheet-pick")).toBeVisible();
    expect.soft(await smallTargets(sheet, 44, MAIN_TARGETS), "which one").toEqual([]);
    expect.soft(await smallTargets(sheet, 24, SMALL_TARGETS), "which one, Close").toEqual([]);
    await page.getByTestId("sheet-not-listed").click();
    await page.getByTestId("add-more-toggle").click();
    expect.soft(await smallTargets(sheet, 44, MAIN_TARGETS), "not in this list").toEqual([]);
    const small = await sheet
      .locator("input:not([type=radio]):not([type=checkbox])")
      .evaluateAll((inputs) =>
        inputs
          .filter((input) => parseFloat(getComputedStyle(input).fontSize) < 16)
          .map((input) => input.id),
      );
    expect.soft(small, "text boxes under 16px").toEqual([]);

    await openUnitPage(page);
    const unit = page.getByTestId("unit-page");
    await page.getByTestId("earlier-issues-summary").click();
    expect.soft(await smallTargets(unit, 44, MAIN_TARGETS), "unit page").toEqual([]);
    expect.soft(await smallTargets(unit, 24, SMALL_TARGETS), "unit page ⓘ").toEqual([]);
  });
});

test.describe("reduced motion", () => {
  /** What the sheet's panel and scrim animate when they open or close. */
  const sheetTransitions = (page: Page) =>
    page
      .getByTestId("fault-sheet")
      .locator(":scope > .fixed")
      .evaluateAll((layers) => layers.map((layer) => getComputedStyle(layer).transitionProperty));

  test("nothing slides or spins when the rider asked for less motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await configureMock(stationStubs(busyStation()));
    await openStation(page);

    await page.getByTestId("report-problem").click();
    await expect(page.getByTestId("sheet-pick")).toBeVisible();

    expect(await sheetTransitions(page)).toEqual(["none", "none"]);
    // Nothing visibly moving: colour fades are not motion. (The app's navigation progress bar keeps
    // sweeping while invisible; it is shared chrome and shows only on a slow navigation.)
    const moving = await page.evaluate(() =>
      document.getAnimations().flatMap((animation) => {
        const target = (animation.effect as KeyframeEffect).target!;
        const property = (animation as CSSTransition).transitionProperty;
        const shown = target.checkVisibility({ checkOpacity: true, opacityProperty: true });
        if (animation.playState !== "running" || !shown) return [];
        if (property && !/transform|translate|rotate|scale/.test(property)) return [];
        return [property ?? (animation as CSSAnimation).animationName];
      }),
    );
    expect(moving).toEqual([]);
  });

  test("the sheet does move otherwise", async ({ page }) => {
    await configureMock(stationStubs(busyStation()));
    await openStation(page);

    await page.getByTestId("report-problem").click();
    await expect(page.getByTestId("sheet-pick")).toBeVisible();

    const [scrim, panel] = await sheetTransitions(page);
    expect(scrim).toContain("opacity");
    expect(panel).toContain("translate");
  });
});

/**
 * The WCAG contrast of an element's text against what is painted behind it: every background from
 * the page down, composited by the browser itself, so oklch and tints come out as on screen.
 */
function contrast(target: Locator): Promise<number> {
  return target.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const paint = (colour: string) => {
      ctx.fillStyle = "#010203";
      ctx.fillStyle = colour;
      if (ctx.fillStyle === "#010203") throw new Error(`canvas cannot read ${colour}`);
      ctx.fillRect(0, 0, 1, 1);
    };
    const luminance = () => {
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data]
        .slice(0, 3)
        .map((channel) => channel / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const chain: Element[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node);
    paint("#ffffff");
    for (const node of chain) paint(getComputedStyle(node).backgroundColor);
    const behind = luminance();
    paint(getComputedStyle(element).color);
    const text = luminance();
    const [hi, lo] = [behind, text].sort((x, y) => y - x);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`state colours and small print are at least 4.5:1 in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await loginAs(page);
    await configureMock(stationStubs(busyStation()));
    await openStation(page);
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const measured: Record<string, number> = {};
    const measure = async (name: string, target: Locator) => {
      await expect(target, name).toBeVisible();
      measured[name] = await contrast(target);
    };
    const state = (id: string) => row(page, id).getByTestId("unit-state").locator("span").last();

    await measure("red badge, confirmed", state("42"));
    await measure("red badge, team mark", state("44"));
    await measure("amber badge, reported", state(STREET_LIFT.id));
    await measure("amber badge, may still be broken", state("45"));
    await measure("amber badge, escalator stopped", state(ESCALATOR.id));
    await measure("grey badge, no reports", state("46"));
    await measure("age line", row(page, "42").getByTestId("unit-info").first());
    await measure("banner text", page.getByTestId("lift-banner-text"));
    await measure("operator number", page.getByTestId("operator-hours").first());
    await measure("report bar button", page.getByTestId("report-problem"));

    // The red error under the sheet's problem choices.
    await page.getByTestId("report-problem").click();
    await page.getByTestId("sheet-not-listed").click();
    await page.getByTestId("add-send").click();
    await measure("form error", page.locator("[id$='-kind-error']"));

    test.info().annotations.push({ type: "contrast", description: JSON.stringify(measured) });
    console.log(`contrast ${scheme} (page ${background}): ${JSON.stringify(measured)}`);
    for (const [name, ratio] of Object.entries(measured)) {
      expect.soft(ratio, name).toBeGreaterThanOrEqual(4.5);
    }
  });
}
