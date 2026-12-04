import type { Page } from "@playwright/test";

import { expectNoNewAxeViolations } from "./helpers/axe";
import { configureMock, expect, routeGraphQLToMock, test } from "./helpers/mock-graphql";

/**
 * The shared sheet as a modal dialog, keyboard only (audit F029): it is named by its heading, focus
 * moves in when it opens, Tab stays inside, Escape and its Close button close it, and focus goes back
 * to the control that opened it, past the report chooser when the chooser hands over to a line sheet.
 */

const KJL_LINE = {
  id: "1",
  code: "KJL",
  displayName: "Kelana Jaya Line",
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

const HOME_STUBS = {
  FrontPageLines: { lines: [KJL_LINE] },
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
  StationLinesByLine: { stationLines: [] },
};

/** Whether keyboard focus is inside the open dialog. */
const focusInDialog = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null);

/** Presses Tab until the focused element matches `selector`; fails after `limit` presses. */
async function tabTo(page: Page, selector: string, limit = 20): Promise<void> {
  for (let presses = 0; presses < limit; presses++) {
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) {
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${selector}`);
}

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
  await configureMock(HOME_STUBS);
  await page.goto("/");
  await expect(page.locator("app-line-pulse-row").first()).toBeVisible();
});

test("a line sheet is a named modal dialog that keeps and returns keyboard focus", async ({
  page,
}) => {
  const opener = page
    .locator("app-line-pulse-row")
    .filter({ hasText: "Kelana Jaya Line" })
    .getByTestId("line-row-report");
  await opener.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: /KJL · Kelana Jaya Line/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => focusInDialog(page)).toBe(true);
  // Every closed sheet on the page stays mounted but is no dialog at all.
  await expect(page.getByRole("dialog")).toHaveCount(1);

  for (let presses = 0; presses < 12; presses++) {
    await page.keyboard.press("Tab");
    expect(await focusInDialog(page), `focus after Tab ${presses + 1}`).toBe(true);
  }

  await expectNoNewAxeViolations(page, "/ with the line sheet open", [
    "label-content-name-mismatch",
    "region",
    // The sheet's station list is squeezed to 12px and scrolls with nothing focusable in it.
    "scrollable-region-focusable",
  ]);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("the report chooser hands over to a line sheet, whose Close returns focus to the opener", async ({
  page,
}) => {
  const opener = page.getByTestId("hero-report-delay");
  await opener.focus();
  await page.keyboard.press("Enter");

  const chooser = page.getByRole("dialog", { name: "Report something" });
  await expect(chooser).toBeVisible();
  await tabTo(page, '[data-testid="chooser-tile-delay"]');
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Which line?" })).toBeVisible();

  await tabTo(page, '[data-testid="chooser-line-1"]');
  await page.keyboard.press("Enter");

  const lineSheet = page.getByRole("dialog", { name: /KJL · Kelana Jaya Line/ });
  await expect(lineSheet).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect.poll(() => focusInDialog(page)).toBe(true);

  // Opening focuses the sheet's first control; Close is last, one Shift+Tab back round the trap.
  const close = lineSheet.getByRole("button", { name: "Close" });
  await expect(close).not.toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(lineSheet).toBeHidden();
  await expect(opener).toBeFocused();
});
