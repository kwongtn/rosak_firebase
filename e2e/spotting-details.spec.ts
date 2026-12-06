import type { Page } from "@playwright/test";

import { loginAs } from "./helpers/auth";
import { splitWords } from "./helpers/layout";
import { configureMock, expect, routeGraphQLToMock, test } from "./helpers/mock-graphql";
import { dayKey, LINE, vehicleRange, vehicleType, yearKey } from "./helpers/spotting-fixtures";

/**
 * E2E coverage for the /spotting/:lineId/details "Spotting Activity" vehicle × date grid.
 *
 * The grid gained a mobile (<768px) stacked layout: each vehicle's full-width NAME row sits
 * directly above its own horizontally-scrolling date row, each vehicle type's full-width TYPE
 * LABEL row sits directly above its per-date totals row, names stay pinned left while the date
 * rows scroll, and the current type label + totals stay pinned under the month/day header while
 * the page scrolls. Desktop (>=768px) keeps the original two-table split — the fixed names table
 * beside the scrolling day body, with its mirrored sticky day header — and must render none of
 * the mobile rows.
 *
 * Responses come from the local mock GraphQL server (e2e/mock-graphql.server.mjs) via
 * `routeGraphQLToMock`; `loginAs` (helpers/auth.ts) seeds a persisted Firebase session. The grid's
 * visible window is the current Kuala Lumpur month plus the two before it, and the stubbed spotting
 * dates are computed from `new Date()` in the current UTC month, which is always inside it.
 */

const STUBS: Record<string, unknown> = {
  Lines: { lines: [LINE] },
  VehicleTypesByLine: {
    vehicleTypes: [
      vehicleType("t1", "T1", "Type One", vehicleRange(1, 8, 101, "v")),
      vehicleType("t2", "T2", "Type Two", vehicleRange(9, 8, 201, "v")),
    ],
  },
  LineSpottingBounds: {
    lines: [{ id: "1", vehicleSpottingTrends: [{ dateKey: yearKey }] }],
  },
  LineSpottingGrid: {
    lines: [
      {
        id: "1",
        vehicleSpottingTrends: [
          { dateKey: dayKey(10), count: 2, vehicle: { id: "v1" } },
          { dateKey: dayKey(15), count: 1, vehicle: { id: "v2" } },
        ],
      },
    ],
  },
};

const MOBILE_VIEWPORT = { width: 390, height: 844 };
const DESKTOP_VIEWPORT = { width: 1280, height: 900 };

/** Every testid the mobile stacked layout owns — none of them may render on desktop. */
const MOBILE_TEST_IDS = [
  "grid-mobile-type-row",
  "grid-mobile-type-label",
  "grid-mobile-vehicle-row",
  "grid-mobile-name-pin",
  "grid-mobile-pinned",
  "grid-mobile-pinned-label",
] as const;

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
  await loginAs(page);
  await configureMock(STUBS);
});

test.describe("spotting details grid", () => {
  test("MOBILE: stacks each vehicle's name above its date row with sticky pins", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto("/spotting/1/details");

    await expect(page.getByTestId("spotting-grid")).toBeVisible();
    await expect(page.getByTestId("grid-body-scroll")).toBeVisible();

    // The desktop two-table split is gone; the stacked mobile rows take over.
    await expect(page.getByTestId("grid-names-table")).toHaveCount(0);
    await expect(page.getByTestId("grid-mobile-type-row").first()).toBeVisible();
    await expect(page.getByTestId("grid-mobile-vehicle-row").first()).toBeVisible();
    expect(await page.getByTestId("grid-mobile-type-row").count()).toBeGreaterThanOrEqual(1);
    expect(await page.getByTestId("grid-mobile-vehicle-row").count()).toBeGreaterThanOrEqual(1);

    // Every name pin lives in a vehicle row whose very next sibling is that vehicle's date
    // row; every type label row is likewise followed directly by its per-date totals row.
    const stacking = await page.evaluate(() => {
      const pins = Array.from(document.querySelectorAll('[data-testid="grid-mobile-name-pin"]'));
      const namesOk = pins.every((pin) => {
        const nameRow = pin.closest('[data-testid="grid-mobile-vehicle-row"]');
        if (!nameRow) {
          return false;
        }
        const dateRow = nameRow.nextElementSibling;
        return (
          dateRow !== null &&
          dateRow.tagName === "TR" &&
          dateRow.getAttribute("data-testid") === null &&
          dateRow.querySelectorAll("td").length > 1
        );
      });
      const typeRows = Array.from(
        document.querySelectorAll('[data-testid="grid-mobile-type-row"]'),
      );
      const typesOk = typeRows.every((typeRow) => {
        const totalsRow = typeRow.nextElementSibling;
        return (
          totalsRow !== null &&
          totalsRow.tagName === "TR" &&
          totalsRow.getAttribute("data-testid") === null &&
          totalsRow.querySelectorAll("td").length > 1
        );
      });
      return { namesOk, typesOk };
    });
    expect(stacking.namesOk).toBe(true);
    expect(stacking.typesOk).toBe(true);

    // Sticky-left: scrolling the date rows horizontally must not carry the name pin away — it
    // stays flush with the scroll container's own left edge.
    const bodyScroll = page.getByTestId("grid-body-scroll");
    await bodyScroll.evaluate((el) => {
      el.scrollLeft = 150;
      el.dispatchEvent(new Event("scroll"));
    });
    expect(await bodyScroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    const firstPin = page.getByTestId("grid-mobile-name-pin").first();
    await expect(firstPin).toBeVisible();
    const pinBox = await firstPin.boundingBox();
    const scrollBox = await bodyScroll.boundingBox();
    if (!pinBox || !scrollBox) {
      throw new Error("Expected the mobile name pin and the body scroll to have bounding boxes.");
    }
    expect(Math.abs(pinBox.x - scrollBox.x)).toBeLessThanOrEqual(3);

    // Vertical pin: park the first type row just above the sticky header stack so its label
    // engages the pinned overlay. The header stack is at least nav(61) + day header(64) = 125px,
    // so a row at 100px is always above the boundary; the grid is now ~1150px tall, so it is
    // nowhere near scrolled past at that point.
    await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>('[data-testid="grid-mobile-type-row"]');
      if (row) {
        window.scrollBy(0, row.getBoundingClientRect().top - 100);
      }
    });
    await expect(page.getByTestId("grid-mobile-pinned")).toBeVisible();
    await expect(page.getByTestId("grid-mobile-pinned-label")).toContainText("Type One");
    await page.screenshot({ path: ".omo/evidence/spotting-details-mobile-pinned.png" });

    // Collapse: clicking a type's label hides that type's vehicle rows but keeps its own label
    // row (and the other type's rows) in place.
    await page.evaluate(() => {
      document
        .querySelector('[data-testid="grid-mobile-type-row"]')
        ?.scrollIntoView({ block: "center" });
    });
    await page.getByTestId("grid-mobile-type-label").first().click();
    await expect(page.getByTestId("grid-mobile-vehicle-row")).toHaveCount(8);
    await expect(page.getByTestId("grid-mobile-type-row")).toHaveCount(2);
    expect(await firstSectionVehicleRowCount(page)).toBe(0);

    await page.screenshot({ path: ".omo/evidence/spotting-details-mobile.png", fullPage: true });
  });

  test("MOBILE: title anchors, then hands off to the merged bar when the chips scroll away", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.goto("/spotting/1/details");
    await expect(page.getByTestId("spotting-grid")).toBeVisible();

    await expect(page.getByTestId("details-back-link")).toBeVisible();
    await expect(page.getByTestId("details-activity-line-code")).toBeHidden();
    await expect(page.getByTestId("details-activity-identity")).toBeHidden();
    await expect(page.getByTestId("details-back-chevron")).toHaveCSS("opacity", "0");
    await expect(page.getByTestId("details-back-chevron")).toHaveCSS("width", "0px");
    await expect(page.getByTestId("details-back-chevron")).toHaveAttribute("inert", "");

    await page.screenshot({ path: ".omo/evidence/spotting-details-mobile-top.png" });

    await page.evaluate(() => window.scrollBy(0, 100));
    const anchoredTitleBox = await page.getByTestId("details-title-bar").boundingBox();
    expect(Math.abs((anchoredTitleBox?.y ?? -1) - 61)).toBeLessThanOrEqual(2);
    await expect(page.getByTestId("details-activity-line-code")).toBeHidden();
    await expect(page.getByTestId("details-activity-identity")).toBeHidden();
    await expect(page.getByTestId("details-back-chevron")).toHaveCSS("opacity", "0");
    await expect(page.getByTestId("details-back-chevron")).toHaveCSS("width", "0px");
    await expect(page.getByTestId("details-back-chevron")).toHaveAttribute("inert", "");
    // The heading must stay flush with the bar's content edge while the chevron slot is collapsed.
    const anchoredBarBox = await page.getByTestId("details-activity-bar").boundingBox();
    const plainTitleBox = await page.getByTestId("details-activity-title-plain").boundingBox();
    expect(
      Math.abs((plainTitleBox?.x ?? -1) - ((anchoredBarBox?.x ?? 0) + 16)),
    ).toBeLessThanOrEqual(2);

    await page.screenshot({ path: ".omo/evidence/spotting-details-mobile-anchored-title.png" });

    await page.evaluate(() => window.scrollBy(0, 320));
    await expect(page.getByTestId("details-title-bar")).toHaveClass(/-translate-y-full/);
    await expect(page.getByTestId("details-title-bar")).toHaveAttribute("inert", "");
    await expect
      .poll(async () => {
        const slidTitleBox = await page.getByTestId("details-title-bar").boundingBox();
        return slidTitleBox ? slidTitleBox.y + slidTitleBox.height : 999;
      })
      .toBeLessThanOrEqual(62);
    await expect(page.getByTestId("details-activity-line-code")).toBeVisible();
    await expect(page.getByTestId("details-activity-line-code")).toContainText(
      "L1 - Spotting Activity",
    );
    await expect(page.getByTestId("details-activity-identity")).toBeVisible();
    await expect(page.getByTestId("details-activity-identity")).toContainText("Active");
    const chip = page.getByText("16/16 In Service");
    await expect(chip).toBeVisible();
    const chevron = page.getByTestId("details-back-chevron");
    await expect(chevron).toBeVisible();
    await expect(chevron).toHaveCSS("opacity", "1");
    await expect(chevron).toHaveCSS("width", "28px");
    await expect(chevron).not.toHaveAttribute("inert", "");
    await expect(chevron).toHaveAttribute("href", "/spotting/1");

    await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="details-activity-bar"]');
      if (bar) {
        window.scrollBy(0, bar.getBoundingClientRect().top - 61);
      }
    });
    const barBox = await page.getByTestId("details-activity-bar").boundingBox();
    expect(Math.abs((barBox?.y ?? -1) - 61)).toBeLessThanOrEqual(2);
    const navBox = await page.getByTestId("details-month-nav").boundingBox();
    if (!barBox || !navBox) {
      throw new Error("Expected the activity bar and month nav to have bounding boxes.");
    }
    expect(Math.abs(navBox.x + navBox.width - (barBox.x + barBox.width - 16))).toBeLessThanOrEqual(
      3,
    );

    await chip.hover();
    const tooltip = page.getByTestId("details-in-service-tooltip");
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText("In Service");
    const breakdown = page.getByTestId("details-in-service-breakdown");
    await expect(breakdown).toBeVisible();
    await expect(breakdown).toContainText("Total");
    await expect(breakdown).toContainText("16");
    await page.screenshot({ path: ".omo/evidence/spotting-details-mobile-merged.png" });
  });

  test("DESKTOP: keeps the two-table grid and renders no mobile rows", async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await page.goto("/spotting/1/details");

    await expect(page.getByTestId("spotting-grid")).toBeVisible();
    await expect(page.getByTestId("grid-body-scroll")).toBeVisible();

    const namesTable = page.getByTestId("grid-names-table");
    await expect(namesTable).toBeVisible();
    await expect(namesTable.getByRole("columnheader", { name: "Vehicle" })).toBeVisible();
    await expect(namesTable).toContainText("Type One");
    await expect(namesTable).toContainText("101");
    await expect(namesTable).toContainText("201");
    await expect(page.getByTestId("grid-day-mirror")).toBeAttached();

    for (const testId of MOBILE_TEST_IDS) {
      await expect(page.getByTestId(testId)).toHaveCount(0);
    }

    await expect(page.getByTestId("details-activity-line-code")).toBeHidden();
    await expect(page.getByTestId("details-activity-identity")).toBeHidden();
    await expect(page.getByTestId("details-back-chevron")).toBeHidden();
    await page.evaluate(() => window.scrollBy(0, 400));
    const titleBox = await page.getByTestId("details-title-bar").boundingBox();
    expect(Math.abs((titleBox?.y ?? -1) - 61)).toBeLessThanOrEqual(2);
    await expect(page.getByTestId("details-back-link")).toBeInViewport();

    await page.screenshot({ path: ".omo/evidence/spotting-details-desktop.png", fullPage: true });
  });
});

/** How many mobile vehicle rows sit between the first and second type-label rows — i.e. the
 * first type's own vehicles, whether the rows share one parent or each type owns its own. */
async function firstSectionVehicleRowCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const typeRows = Array.from(document.querySelectorAll('[data-testid="grid-mobile-type-row"]'));
    const first = typeRows[0];
    if (!first) {
      return -1;
    }
    let count = 0;
    let node = first.nextElementSibling;
    while (node && node !== typeRows[1]) {
      if (node.matches('[data-testid="grid-mobile-vehicle-row"]')) {
        count += 1;
      }
      node = node.nextElementSibling;
    }
    return count;
  });
}

// 320px with every rem size doubled: a rider's own 200% text setting.
for (const [width, percent] of [
  [390, 100],
  [320, 200],
]) {
  test.describe(`the Assets tab at ${width}px with ${percent}% text`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("wraps a long unit name between words and cuts none of it", async ({ page }) => {
      const name = "KJ: Street level at Bukit Bintang Central Interchange to platform 2";
      await configureMock({
        ...STUBS,
        LineStationAssets: {
          lines: [
            {
              id: "1",
              stations: [
                {
                  id: "7",
                  displayName: "Pasar Seni",
                  assets: [
                    {
                      id: "a1",
                      assetType: "ESCALATOR",
                      officialid: null,
                      shortDescription: name,
                      source: "OSM",
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
      await page.goto("/spotting/1/details/assets");
      const row = page.getByTestId("station-asset");
      const label = row.getByText(name);
      await expect(label).toBeVisible();
      await page.addStyleTag({ content: `html { font-size: ${percent}% !important }` });

      // No ellipsis, nothing past the row, and no word broken in two.
      expect(await label.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      const outer = (await row.boundingBox())!;
      const inner = (await label.boundingBox())!;
      expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
      expect(await splitWords(label)).toEqual([]);

      // The listed unit is OpenStreetMap's, so the list credits it, whole and on the screen.
      const credit = page.getByTestId("osm-credit");
      await expect(credit).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
      const box = (await credit.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      expect(box.height).toBeGreaterThanOrEqual(44);
    });
  });
}
