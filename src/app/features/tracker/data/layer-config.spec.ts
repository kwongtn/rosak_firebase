import { LayerCheckbox, REALTIME_LAYER_CHECKBOXES, STOPS_LAYER_CHECKBOXES } from "./layer-config";

/** The endpoints whose path (the part before any `?category=`) does not end in a slash. */
function slashless(checkboxes: LayerCheckbox[]): string[] {
  return checkboxes
    .filter((checkbox) => !new URL(checkbox.endpoint).pathname.endsWith("/"))
    .map((checkbox) => checkbox.endpoint);
}

// api.data.gov.my answers the slashless form with a 301 (cache-control: private) to the slash form,
// which is one extra round trip on every poll of a realtime feed and on every static download.
describe("layer-config endpoints", () => {
  it("lists the realtime feeds and the stops layers", () => {
    expect(REALTIME_LAYER_CHECKBOXES.length).toBeGreaterThan(0);
    expect(STOPS_LAYER_CHECKBOXES.length).toBeGreaterThan(0);
  });

  it("ends every realtime feed's path with a slash, so a poll is not redirected", () => {
    expect(slashless(REALTIME_LAYER_CHECKBOXES)).toEqual([]);
  });

  it("ends every stops layer's path with a slash, so the proxy fetch is not redirected", () => {
    expect(slashless(STOPS_LAYER_CHECKBOXES)).toEqual([]);
  });

  it("keeps the category query after the slash", () => {
    const rapidBusKl = REALTIME_LAYER_CHECKBOXES.find(
      (checkbox) => checkbox.value === "prasarana-rapid-bus-kl",
    );

    expect(rapidBusKl?.endpoint).toBe(
      "https://api.data.gov.my/gtfs-realtime/vehicle-position/prasarana/?category=rapid-bus-kl",
    );
  });
});
