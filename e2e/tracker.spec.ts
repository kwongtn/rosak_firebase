import { transit_realtime } from "gtfs-realtime-bindings";

import { expect, test } from "./helpers/mock-graphql";

/**
 * The tracker's data path end to end: pick the KTMB realtime layer, Apply, and the feed's vehicle
 * appears on the map as a marker. The GTFS-realtime feed is a protobuf this spec encodes itself
 * and serves from a route; the map runs for real (headless Chromium's software WebGL) on a blank
 * Mapbox style, so no external map service is reached. The first two tests use a desktop viewport,
 * where the layer card is the layer UI. Below `sm` the card builds nothing and a bottom sheet with
 * its own controls takes over, which the last test drives on a phone-sized viewport.
 */

const KTMB_FEED = "https://api.data.gov.my/gtfs-realtime/vehicle-position/ktmb/";
const CORS = { "access-control-allow-origin": "*" };

/** `first` overrides the first vehicle, so a test can rename or move it between refreshes. */
function vehicleFeed(first: { label?: string; longitude?: number } = {}): Buffer {
  const message = transit_realtime.FeedMessage.create({
    header: { gtfsRealtimeVersion: "2.0" },
    entity: [
      {
        id: "1",
        label: first.label ?? "ETS 9001",
        latitude: 3.139,
        longitude: first.longitude ?? 101.687,
      },
      // Far enough from the first (at the map's opening zoom a pixel is about 1.7 km) that the two
      // 22 px markers never overlap, so a click on one cannot land on the other.
      { id: "2", label: "ETS 9002", latitude: 5.4, longitude: 100.3 },
    ].map(({ id, label, latitude, longitude }) => ({
      id,
      vehicle: {
        vehicle: { id: `ktmb-ets-900${id}`, label },
        position: { latitude, longitude },
        timestamp: Math.floor(Date.now() / 1000),
      },
    })),
  });
  return Buffer.from(transit_realtime.FeedMessage.encode(message).finish());
}

test("a selected realtime feed draws its vehicles on the map", async ({ page }) => {
  let feedRequests = 0;
  await page.route(KTMB_FEED, (route) => {
    feedRequests += 1;
    return route.fulfill({
      contentType: "application/x-protobuf",
      headers: CORS,
      body: vehicleFeed(),
    });
  });
  await page.route("https://api.mapbox.com/**", (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: CORS }),
  );

  await page.goto("/tracker");

  // The vehicle marker is a plain DOM element L7 places over the map; none before Apply. It has no
  // testid, so the selector is its inline blue (#2563eb in vehicle-marker-icon.ts): restyle it and
  // this fails loudly. A data-testid on that wrapper would replace the colour.
  const markers = page.locator('#map div[style*="rgb(37, 99, 235)"]');
  await expect(markers).toHaveCount(0);
  await page
    .locator("app-status-card label")
    .filter({ hasText: /^KTMB$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Apply" }).click();

  await expect.poll(() => feedRequests).toBeGreaterThan(0);
  await expect(markers).toHaveCount(2);
  await expect(markers.first()).toBeVisible();

  // The popup is built from the feed entity, so it proves the feed's data reached the marker.
  // force: the click lands on the marker's SVG glyph, which Playwright's hit-target check rejects
  // as "intercepting" although it is the marker's own child and the click bubbles to its handler.
  await markers.first().click({ force: true });
  await expect(page.locator(".l7-popup")).toContainText(/ETS 900[12]/);
});

test("an open vehicle popup survives a refresh with its new data, and a closed one stays closed", async ({
  page,
}) => {
  let first: Parameters<typeof vehicleFeed>[0] = {};
  let feedRequests = 0;
  // The feed refreshes every 30 s: a fake clock lets the test jump to the next refresh. It runs at
  // the real rate in between, so the map's own timers and frames are unaffected.
  await page.clock.install();
  await page.route(KTMB_FEED, (route) => {
    feedRequests += 1;
    return route.fulfill({
      contentType: "application/x-protobuf",
      headers: CORS,
      body: vehicleFeed(first),
    });
  });
  await page.route("https://api.mapbox.com/**", (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: CORS }),
  );
  await page.goto("/tracker");
  await page
    .locator("app-status-card label")
    .filter({ hasText: /^KTMB$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Apply" }).click();

  const markers = page.locator('#map div[style*="rgb(37, 99, 235)"]');
  await expect(markers).toHaveCount(2);
  await markers.first().click({ force: true });
  const popup = page.locator(".l7-popup");
  await expect(popup).toContainText("ETS 9001");

  /** Jumps to the next refresh and waits until the redraw it causes has moved the first vehicle:
   * the markers are redrawn in the same step as the new data, so it is the evidence that the
   * popup state below is the state after the redraw. */
  async function refreshMovingTheFirstVehicle(longitude: number): Promise<void> {
    const before = (await markers.first().boundingBox())!.x;
    const requests = feedRequests;
    first = { ...first, longitude };
    await page.clock.fastForward(30_000);
    await expect.poll(() => feedRequests).toBeGreaterThan(requests);
    await expect.poll(async () => (await markers.first().boundingBox())!.x).not.toBe(before);
  }

  // A redraw closes every popup, and the one the reader had open comes back with the new data.
  first = { label: "ETS 9001 (renamed)" };
  await refreshMovingTheFirstVehicle(101.8);
  await expect(popup).toContainText("ETS 9001 (renamed)");

  // Hidden with its close button, it is not opened again by the next refresh.
  await popup.locator(".l7-popup-close-button").click();
  await expect(popup).toBeHidden();
  await refreshMovingTheFirstVehicle(101.9);
  await expect(popup).toBeHidden();
});

test("the feed info panel's Full screen button sits on the line of the sheet's Close", async ({
  page,
}) => {
  await page.route(KTMB_FEED, (route) =>
    route.fulfill({ contentType: "application/x-protobuf", headers: CORS, body: vehicleFeed() }),
  );
  await page.route("https://api.mapbox.com/**", (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: CORS }),
  );
  await page.goto("/tracker");
  const card = page.locator("app-status-card");
  await card
    .locator("label")
    .filter({ hasText: /^KTMB$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Apply" }).click();
  await card.getByRole("button", { name: "KTMB — feed info" }).click();

  const dialog = page.getByRole("dialog", { name: "KTMB" });
  await expect(dialog).toBeVisible();
  const middle = (button: string): Promise<number> =>
    dialog.getByRole("button", { name: button, exact: true }).evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2;
    });
  // Both as a bottom sheet and full screen (where the button turns into Exit full screen).
  expect(await middle("Full screen")).toBeCloseTo(await middle("Close"), 0);
  await dialog.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Exit full screen" })).toBeVisible();
  await expect
    .poll(async () => Math.abs((await middle("Exit full screen")) - (await middle("Close"))))
    .toBeLessThan(0.5);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 839 } });

  test("the layer sheet selects and applies a realtime feed while the desktop card builds nothing", async ({
    page,
  }) => {
    let feedRequests = 0;
    await page.route(KTMB_FEED, (route) => {
      feedRequests += 1;
      return route.fulfill({
        contentType: "application/x-protobuf",
        headers: CORS,
        body: vehicleFeed(),
      });
    });
    await page.route("https://api.mapbox.com/**", (route) =>
      route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: CORS }),
    );

    await page.goto("/tracker");

    // Both layer hosts build until the viewport is measured; on a phone the desktop card then drops
    // its checklist, so the sheet's is the only one.
    await expect(page.locator("app-status-card app-layer-checklist")).toHaveCount(0);
    await page.getByRole("button", { name: /^Layers/ }).click();
    await expect(page.locator("app-mobile-layer-sheet app-layer-checklist")).toHaveCount(1);
    await page
      .locator("app-mobile-layer-sheet label")
      .filter({ hasText: /^KTMB$/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Apply" }).click();

    await expect.poll(() => feedRequests).toBeGreaterThan(0);
    // The same marker selector as the first test.
    await expect(page.locator('#map div[style*="rgb(37, 99, 235)"]')).toHaveCount(2);
  });
});
