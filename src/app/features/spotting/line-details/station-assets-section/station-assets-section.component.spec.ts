import { provideZonelessChangeDetection } from "@angular/core";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { selectedUnder } from "../../../../../testing/graphql-selection";
import { ToastService } from "../../../../ui/toast/toast.service";
import type { LineStationAssetsQueryData } from "../../data/spotting.queries";
import { StationAssetsSectionComponent } from "./station-assets-section.component";

type Station = LineStationAssetsQueryData["lines"][number]["stations"][number];

/** A line whose first station has a lift and an escalator, and whose second has no assets. */
const STATIONS: Station[] = [
  {
    id: "1",
    displayName: "KL Sentral",
    assets: [
      {
        id: "a1",
        assetType: "LIFT",
        officialid: "KJ15-L1",
        shortDescription: "Lift to Platform 1",
        source: "TEAM",
      },
      {
        id: "a2",
        assetType: "ESCALATOR",
        officialid: "KJ15-E4",
        shortDescription: null,
        source: "TEAM",
      },
    ],
  },
  { id: "2", displayName: "Pasar Seni", assets: [] },
];

/** The field names selected directly under `lines { stations { assets { … } } }`, parsed out of the
 *  document the component SENDS rather than imported from it, so a field dropped from (or a
 *  forbidden one added to) the query turns this red. */
function assetFieldsOf(doc: string): string[] {
  return selectedUnder(doc, "lines", "stations", "assets");
}

/** A node's text with runs of whitespace (template indentation, line breaks) folded to one space. */
function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

describe("StationAssetsSectionComponent", () => {
  let fixture: ComponentFixture<StationAssetsSectionComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StationAssetsSectionComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(StationAssetsSectionComponent);
    fixture.componentRef.setInput("lineId", "4");
    fixture.detectChanges();
    TestBed.tick();
  });

  afterEach(() => {
    httpMock.verify();
  });

  /** Answers the section's one assets request with `stations` and renders the result. */
  async function answerWith(stations: Station[]): Promise<void> {
    httpMock
      .expectOne((r) => r.method === "POST" && r.body.query.includes("LineStationAssets"))
      .flush({ data: { lines: [{ id: "4", stations }] } satisfies LineStationAssetsQueryData });
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function assetRows(): HTMLElement[] {
    return [...root().querySelectorAll<HTMLElement>('[data-testid="station-asset"]')];
  }

  it("never asks for a status or Asset.stations (it errors at runtime)", async () => {
    const req = httpMock.expectOne(
      (r) => r.method === "POST" && r.body.query.includes("LineStationAssets"),
    );
    expect(req.request.body.variables).toEqual({ lineId: "4" });

    const assetFields = assetFieldsOf(req.request.body.query);
    expect(assetFields).toEqual(
      expect.arrayContaining(["id", "assetType", "officialid", "shortDescription"]),
    );
    // The team-set status is gone from the web: what riders report lives on the station page.
    expect(assetFields).not.toContain("status");
    expect(assetFields).not.toContain("stations");
    req.flush({ data: { lines: [{ id: "4", stations: [] }] } });
    await fixture.whenStable();
  });

  it("asks where each asset's details came from", async () => {
    const req = httpMock.expectOne(
      (r) => r.method === "POST" && r.body.query.includes("LineStationAssets"),
    );
    expect(assetFieldsOf(req.request.body.query)).toContain("source");
    req.flush({ data: { lines: [{ id: "4", stations: [] }] } });
    await fixture.whenStable();
  });

  it("credits OpenStreetMap once under the stations when units from it are listed", async () => {
    const mapped = (id: string) => ({ ...STATIONS[0].assets[0], id, source: "OSM" as const });
    await answerWith([
      { ...STATIONS[0], assets: [mapped("o1")] },
      { ...STATIONS[1], assets: [mapped("o2")] },
    ]);

    const credits = root().querySelectorAll('[data-testid="osm-credit"]');
    expect(credits).toHaveLength(1);
    expect(credits[0].getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");
  });

  it("credits nobody where no listed unit is from OpenStreetMap", async () => {
    await answerWith(STATIONS);

    expect(root().querySelector('[data-testid="osm-credit"]')).toBeNull();
  });

  it("labels each asset by kind and name, with no state", async () => {
    await answerWith(STATIONS);

    const [lift, escalator] = assetRows();
    expect(assetRows()).toHaveLength(2);
    expect(textOf(lift)).toBe("Lift Lift to Platform 1");
    expect(textOf(escalator)).toBe("Escalator KJ15-E4");
    expect(textOf(root())).not.toMatch(/In service|Out of service|set by the MLPTF team/);
  });

  it("says nothing for a line with no assets but 'No assets recorded yet.' (the local database has none)", async () => {
    await answerWith([
      { id: "1", displayName: "KL Sentral", assets: [] },
      { id: "2", displayName: "Pasar Seni", assets: [] },
    ]);

    expect(assetRows()).toHaveLength(0);
    expect(textOf(root()).match(/No assets recorded yet\./g)).toHaveLength(2);
  });

  it("offers a retry when the request failed", async () => {
    httpMock
      .expectOne((r) => r.method === "POST" && r.body.query.includes("LineStationAssets"))
      .flush({ message: "boom" }, { status: 500, statusText: "Server Error" });
    await fixture.whenStable();
    TestBed.tick();
    fixture.detectChanges();

    expect(root().querySelector("app-retry-banner")).not.toBeNull();
  });

  it("keeps a station with no assets next to ones that have them", async () => {
    await answerWith(STATIONS);

    const stationNames = [...root().querySelectorAll("h3")].map(textOf);
    expect(stationNames).toEqual(["KL Sentral", "Pasar Seni"]);
    expect(textOf(root())).toContain("No assets recorded yet.");
  });

  it("links each station's name to its station page", async () => {
    await answerWith(STATIONS);

    const links = [
      ...root().querySelectorAll<HTMLAnchorElement>('h3 [data-testid="station-assets-station"]'),
    ];
    expect(links.map((link) => [textOf(link), link.getAttribute("href")])).toEqual([
      ["KL Sentral", "/station/1"],
      ["Pasar Seni", "/station/2"],
    ]);
  });
});
