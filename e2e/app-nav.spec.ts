import type { Page } from "@playwright/test";

import { expect, test } from "./helpers/mock-graphql";

/**
 * The shell nav in a real browser, for what jsdom cannot evaluate: which of the bar's two link
 * variants CSS shows at which width (the container-query breakpoints), where the touch sheet lands,
 * and which files a hover over the Tracker link really fetches (the unit specs replace the loader).
 * The catch-all 404 is the page: it renders `<app-nav>` and calls no GraphQL.
 */

const PAGE = "/no-such-page";
const WORDMARK = "Malaysia Land Public Transport Fans";

/** The bar is a size container: `@5xl` and `@7xl` count its own width, which is the viewport's. */
test.describe("breakpoints", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "pins its own viewport");
  });

  test("the inline links show from 64rem of bar width and the collapsed trigger below it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PAGE);
    const nav = page.locator("app-nav");
    const trackerLink = nav.getByRole("link", { name: "Tracker", exact: true });
    const trigger = nav.locator("button[aria-expanded]");

    for (const [width, inline] of [
      [1280, true],
      [1024, true],
      [1023, false],
      [390, false],
      [1024, true],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect(trackerLink, `inline Tracker link at ${width}`).toBeVisible({ visible: inline });
      await expect(trigger, `collapsed trigger at ${width}`).toBeVisible({ visible: !inline });
    }
  });

  test("the long wordmark shows from 80rem, and the logo link has a name at every width", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PAGE);
    const nav = page.locator("app-nav");
    const wordmark = nav.getByText(WORDMARK, { exact: true });
    const logoLink = nav.getByRole("link", { name: WORDMARK, exact: true });

    for (const [width, shown] of [
      [1280, true],
      [1279, false],
      [390, false],
      [1280, true],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect(wordmark, `wordmark at ${width}`).toBeVisible({ visible: shown });
      await expect(logoLink, `logo link at ${width}`).toBeVisible();
    }
  });
});

test("the touch sheet opens against the bottom of the viewport on a scrolled page", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "needs the touch profile, where the menu is a sheet");
  await page.goto(PAGE);
  await expect(page.locator("app-nav")).toBeVisible();
  // The 404 fits one screen while its pet photo (an external request, blocked here) is missing.
  await page.evaluate(() => {
    document.body.style.minHeight = "3000px";
  });
  // The router scrolls to the top when the first navigation ends, so scroll until that is over.
  await expect
    .poll(async () => {
      await page.evaluate(() => window.scrollTo(0, 300));
      return page.evaluate(() => window.scrollY);
    })
    .toBe(300);

  await page.locator("app-nav button[aria-expanded]").tap();

  const panel = page
    .locator("div.fixed.z-50")
    .filter({ has: page.getByRole("heading", { name: "Go to" }) });
  await expect(panel).toBeVisible();
  const viewportHeight = page.viewportSize()?.height ?? 0;
  // The panel slides in, so poll until it has stopped.
  await expect
    .poll(async () => {
      const box = await panel.boundingBox();
      return box ? Math.round(box.y + box.height) : -1;
    })
    .toBe(viewportHeight);
  expect(await page.evaluate(() => window.scrollY), "still scrolled").toBe(300);
});

/**
 * Counts the JavaScript files the page has fetched that hold the tracker's shell page and its map
 * component. A development build has one file per lazy chunk, and esbuild writes the path of every
 * module on a line of its own above it, so the path says which chunk a response is.
 */
function trackerChunkFetches(page: Page): () => Promise<{ shell: number; map: number }> {
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.endsWith(".js")) {
      // A body that cannot be read (the page moved on) counts as one that holds nothing.
      bodies.push(response.text().catch(() => ""));
    }
  });
  return async () => {
    const texts = await Promise.all(bodies);
    const holding = (path: string) =>
      texts.filter((text) => text.includes(`\n// src/app/features/tracker/${path}\n`)).length;
    return {
      shell: holding("tracker-shell.page.ts"),
      map: holding("map/tracker-map.component.ts"),
    };
  };
}

test("a finger landing on the sheet's Tracker entry fetches the shell and the map", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "needs the touch profile");
  const fetched = trackerChunkFetches(page);
  await page.goto(PAGE);
  await page.locator("app-nav button[aria-expanded]").tap();
  const entry = page.getByRole("link", { name: "Tracker", exact: true });
  await expect(entry).toBeVisible();
  expect(await fetched(), "opening the sheet fetches nothing").toEqual({ shell: 0, map: 0 });

  // Touch start only: pointerenter fires as the finger lands, before any click.
  const box = await entry.boundingBox();
  if (!box) {
    throw new Error("The sheet's Tracker entry has no box");
  }
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  await expect.poll(fetched).toEqual({ shell: 1, map: 1 });
  await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
});

test.describe("starting the tracker download", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "needs hover");
  });

  test("hovering the Tracker link fetches the shell and the map once, and the click reuses them", async ({
    page,
  }) => {
    const fetched = trackerChunkFetches(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PAGE);
    const link = page.locator("app-nav").getByRole("link", { name: "Tracker", exact: true });
    await expect(link).toBeVisible();
    expect(await fetched()).toEqual({ shell: 0, map: 0 });

    await link.hover();
    await expect.poll(fetched).toEqual({ shell: 1, map: 1 });

    await page.mouse.move(0, 400);
    await link.hover();
    await link.click();
    await expect(page.locator("app-tracker-map")).toBeVisible();
    expect(await fetched()).toEqual({ shell: 1, map: 1 });
  });

  test("Data Saver keeps a hover from fetching anything, and the click still loads the tracker", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "connection", {
        value: { saveData: true },
        configurable: true,
      });
    });
    const fetched = trackerChunkFetches(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PAGE);
    const link = page.locator("app-nav").getByRole("link", { name: "Tracker", exact: true });
    await expect(link).toBeVisible();

    await link.hover();
    await page.waitForLoadState("networkidle");
    expect(await fetched()).toEqual({ shell: 0, map: 0 });

    // The click is what loads them, so a zero above is the preload staying away, not a blind probe.
    await link.click();
    await expect(page.locator("app-tracker-map")).toBeVisible();
    expect(await fetched()).toEqual({ shell: 1, map: 1 });
  });
});
