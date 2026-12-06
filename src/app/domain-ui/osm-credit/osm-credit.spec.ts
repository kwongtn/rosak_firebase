import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, expect, it } from "vitest";

import { fromOsm, OsmCredit } from "./osm-credit";

describe("OsmCredit", () => {
  it("credits OpenStreetMap and links to its copyright page in a new tab", async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(OsmCredit);
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "© OpenStreetMap contributors (opens in new tab)",
    );
  });

  it("is due for units whose source is OpenStreetMap, and no others", () => {
    expect(fromOsm({ source: "OSM" })).toBe(true);
    expect(fromOsm({ source: "TEAM" })).toBe(false);
    expect(fromOsm({ source: "RIDER" })).toBe(false);
  });
});
