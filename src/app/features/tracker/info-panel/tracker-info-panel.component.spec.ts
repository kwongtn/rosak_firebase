import { provideHttpClient } from "@angular/common/http";
import { PLATFORM_ID, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { ToastService } from "../../../ui/toast/toast.service";
import { GtfsRealtimeService } from "../data/gtfs-realtime.service";
import { GtfsStaticService, StaticSource } from "../data/gtfs-static.service";
import { LayerSelectionService } from "../data/layer-selection.service";
import type { IFeedEntity } from "../data/types";
import { InfoPanelKind, TrackerInfoPanelComponent } from "./tracker-info-panel.component";

type PanelInternals = {
  snapshotVehicles: { set(value: IFeedEntity): void };
  rows: () => Array<Record<string, string | number>>;
  highlightedJson: () => string | null;
  view: { set(value: "overview" | "table" | "json"): void };
  copied: () => boolean;
  onSortClick: (col: string) => void;
  onExportCsv: () => void;
  onDownloadJson: () => void;
  onCopyJson: () => Promise<void>;
};

describe("TrackerInfoPanelComponent rows() stable id", () => {
  let fixture: ComponentFixture<TrackerInfoPanelComponent>;
  let component: TrackerInfoPanelComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TrackerInfoPanelComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        GtfsRealtimeService,
        GtfsStaticService,
        LayerSelectionService,
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TrackerInfoPanelComponent);
    component = fixture.componentInstance;
  });

  it("adds a stable id matching vehicleId for realtime rows", () => {
    const panel = component as unknown as PanelInternals;
    fixture.componentRef.setInput("kind", "realtime");
    fixture.componentRef.setInput("sourceKey", "ktmb");
    panel.snapshotVehicles.set({
      v1: {
        vehicle: { id: "v1", label: "Train 1" },
        trip: { tripId: "t1" },
        position: { latitude: 1, longitude: 2, bearing: 0 },
        timestamp: 1000,
      },
    } as unknown as IFeedEntity);

    const rows = panel.rows();
    expect(rows.length).toBe(1);
    expect(rows[0]["id"]).toBe("v1");
    expect(rows[0]["id"]).toBe(rows[0]["vehicleId"]);
  });

  it("adds a stable id matching stopId for stops rows", () => {
    const panel = component as unknown as PanelInternals;
    fixture.componentRef.setInput("kind", "stops");
    fixture.componentRef.setInput("sourceKey", "mystop");

    const staticSvc = TestBed.inject(GtfsStaticService);
    const source = new StaticSource({ sourceUrl: "https://example.test/stops.zip" });
    source.stops.set({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "S1",
          properties: { stop_id: "S1", stop_name: "Central" },
          geometry: { type: "Point", coordinates: [100.1, 3.2] },
        },
      ],
    });
    staticSvc.sources.set({ mystop: source });

    const rows = panel.rows();
    expect(rows.length).toBe(1);
    expect(rows[0]["id"]).toBe("S1");
    expect(rows[0]["id"]).toBe(rows[0]["stopId"]);
  });
});

/** Every line break spelled out, so a CR inside a cell is visible in the assertion. */
function visible(csv: string): string {
  return csv.replace(/\r\n/g, "<CRLF>").replace(/\n/g, "<LF>").replace(/\r/g, "<CR>");
}

/** The text a Blob holds. jsdom's `Blob` has no `text()`, so read it through a `FileReader`. */
function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

const TWO_VEHICLES = {
  v1: {
    vehicle: { id: "v1", label: "Train 1" },
    trip: { tripId: "t1" },
    position: { latitude: 1, longitude: 2, bearing: 0 },
    timestamp: 1000,
  },
  v2: { vehicle: { id: "v2", label: 'Bus, "B"\r2' } },
} as unknown as IFeedEntity;

describe("TrackerInfoPanelComponent exports and renders feed text safely", () => {
  let component: TrackerInfoPanelComponent;
  let panel: PanelInternals;
  let createObjectURL: MockInstance<typeof URL.createObjectURL>;
  let revokeObjectURL: MockInstance<typeof URL.revokeObjectURL>;
  /** The `download` attribute of every anchor that was clicked, in click order. */
  const clicked: string[] = [];

  function setup(platformId: string) {
    TestBed.configureTestingModule({
      imports: [TrackerInfoPanelComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        { provide: PLATFORM_ID, useValue: platformId },
      ],
    });
    const fixture = TestBed.createComponent(TrackerInfoPanelComponent);
    component = fixture.componentInstance;
    panel = component as unknown as PanelInternals;
    fixture.componentRef.setInput("kind", "realtime");
    fixture.componentRef.setInput("sourceKey", "ktmb");
    fixture.componentRef.setInput("label", "KTMB");
    panel.snapshotVehicles.set(TWO_VEHICLES);
  }

  beforeEach(() => {
    clicked.length = 0;
    // Spies on the two statics, not `vi.stubGlobal("URL", ...)`: a plain object is not a
    // constructor, and Angular's HTTP/router code calls `new URL(...)`.
    createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake");
    revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: {
      getAttribute(name: string): string | null;
    }) {
      clicked.push(this.getAttribute("download") ?? "");
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports the table as an RFC 4180 CSV with every column and a quoted CR", async () => {
    setup("browser");

    panel.onExportCsv();

    expect(clicked).toEqual(["ktmb.csv"]);
    const [blob] = createObjectURL.mock.calls[0] as [Blob];
    expect(blob.type).toBe("text/csv;charset=utf-8;");
    expect(visible(await readBlobText(blob)).split("<CRLF>")).toEqual([
      "id,vehicleId,label,tripId,latitude,longitude,bearing,timestamp",
      "v1,v1,Train 1,t1,1,2,0,1000",
      'v2,v2,"Bus, ""B""<CR>2",,,,,',
      "",
    ]);
  });

  it("exports the rows in the order the table shows them", async () => {
    setup("browser");
    panel.onSortClick("id");
    panel.onSortClick("id");

    panel.onExportCsv();

    const [blob] = createObjectURL.mock.calls[0] as [Blob];
    const lines = visible(await readBlobText(blob)).split("<CRLF>");
    expect(lines[1]).toMatch(/^v2,/);
    expect(lines[2]).toMatch(/^v1,/);
  });

  it("revokes the blob URL on the next tick, not in the same turn as the click", async () => {
    setup("browser");

    panel.onExportCsv();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake");
  });

  it("does nothing during SSR", () => {
    setup("server");

    panel.onExportCsv();

    expect(createObjectURL).not.toHaveBeenCalled();
    expect(clicked).toEqual([]);
  });

  it("defuses spreadsheet formulas in feed text and leaves numbers alone", async () => {
    setup("browser");
    panel.snapshotVehicles.set({
      v1: {
        vehicle: { id: "@v1", label: "=HYPERLINK(1)" },
        trip: { tripId: "+t1" },
        position: { latitude: -3.5, longitude: 101, bearing: 0 },
        timestamp: 1000,
      },
    } as unknown as IFeedEntity);

    panel.onExportCsv();

    const [blob] = createObjectURL.mock.calls[0] as [Blob];
    expect(visible(await readBlobText(blob)).split("<CRLF>")[1]).toBe(
      "'@v1,'@v1,'=HYPERLINK(1),'+t1,-3.5,101,0,1000",
    );
  });

  it("highlights the raw JSON without letting a feed string become markup", () => {
    setup("browser");
    panel.snapshotVehicles.set({
      v1: { vehicle: { id: "v1", label: '<img src=x onerror="alert(1)">' }, timestamp: 5 },
    } as unknown as IFeedEntity);

    const host = document.createElement("pre");
    host.innerHTML = panel.highlightedJson() ?? "";

    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain('"label": "<img src=x onerror=\\"alert(1)\\">"');
    // Keys, strings and numbers still get their own colour spans.
    const spanTexts = Array.from(host.querySelectorAll("span")).map((span) => span.textContent);
    expect(spanTexts).toContain('"label":');
    expect(spanTexts).toContain('"<img src=x onerror=\\"alert(1)\\">"');
    expect(spanTexts).toContain("5");
  });
});

/** A GTFS-static stop as GtfsStaticService parses it. */
function stopFeature(i: number, name = `Stop ${i}`) {
  return {
    type: "Feature" as const,
    id: `S${i}`,
    properties: { stop_id: `S${i}`, stop_name: name },
    geometry: { type: "Point" as const, coordinates: [101 + i / 1000, 3] },
  };
}

describe("TrackerInfoPanelComponent with a large layer", () => {
  let fixture: ComponentFixture<TrackerInfoPanelComponent>;
  let panel: PanelInternals;
  let createObjectURL: MockInstance<typeof URL.createObjectURL>;
  const toastError = vi.fn();

  /** Opens the panel on a stops layer holding `features`. */
  async function openStops(features: Array<ReturnType<typeof stopFeature>>): Promise<void> {
    TestBed.configureTestingModule({
      imports: [TrackerInfoPanelComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        { provide: ToastService, useValue: { error: toastError } },
      ],
    });
    const source = new StaticSource({ sourceUrl: "https://example.test/stops.zip" });
    source.stops.set({ type: "FeatureCollection", features });
    TestBed.inject(GtfsStaticService).sources.set({ big: source });
    fixture = TestBed.createComponent(TrackerInfoPanelComponent);
    panel = fixture.componentInstance as unknown as PanelInternals;
    fixture.componentRef.setInput("kind", "stops");
    fixture.componentRef.setInput("sourceKey", "big");
    fixture.componentRef.setInput("label", "Big stops");
    fixture.componentRef.setInput("open", true);
    await fixture.whenStable();
  }

  async function show(view: "table" | "json"): Promise<void> {
    panel.view.set(view);
    await fixture.whenStable();
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function bodyRowCount(): number {
    return element().querySelectorAll("tbody tr").length;
  }

  function button(text: string): HTMLButtonElement | undefined {
    return Array.from(element().querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === text,
    );
  }

  async function filter(text: string): Promise<void> {
    const input = element().querySelector<HTMLInputElement>('input[aria-label="Filter rows"]')!;
    input.value = text;
    input.dispatchEvent(new Event("input"));
    await fixture.whenStable();
  }

  const range = (n: number) => Array.from({ length: n }, (_, i) => stopFeature(i));

  beforeEach(() => {
    toastError.mockClear();
    createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const dataGovCredit = () => element().querySelector('[data-testid="data-gov-credit"]');

  it("credits data.gov.my for the stop positions in each view of a stops layer", async () => {
    await openStops(range(3));
    expect(dataGovCredit()?.textContent?.replace(/\s+/g, " ")).toContain("CC BY 4.0");

    await show("table");
    expect(dataGovCredit()).not.toBeNull();
    await show("json");
    expect(dataGovCredit()).not.toBeNull();
  });

  it("credits data.gov.my for the vehicle positions in each view of a realtime layer", async () => {
    await openStops(range(3));
    fixture.componentRef.setInput("kind", "realtime");
    fixture.componentRef.setInput("sourceKey", "ktmb");
    await fixture.whenStable();
    expect(dataGovCredit()?.textContent?.replace(/\s+/g, " ")).toContain("CC BY 4.0");

    await show("table");
    expect(dataGovCredit()).not.toBeNull();
    await show("json");
    expect(dataGovCredit()).not.toBeNull();
  });

  it("does not credit data.gov.my for the railway overlay, which is OpenStreetMap's", async () => {
    await openStops(range(3));
    expect(dataGovCredit()).not.toBeNull();

    fixture.componentRef.setInput("kind", "railway");
    await fixture.whenStable();
    expect(dataGovCredit()).toBeNull();
  });

  it("renders the table a page of 100 rows at a time", async () => {
    await openStops(range(250));
    await show("table");

    expect(bodyRowCount()).toBe(100);
    expect(element().textContent).toContain("100 of 250 rows shown");

    button("Show more")!.click();
    await fixture.whenStable();
    expect(bodyRowCount()).toBe(200);

    button("Show more")!.click();
    await fixture.whenStable();
    expect(bodyRowCount()).toBe(250);
    expect(button("Show more")).toBeUndefined();
  });

  it("filters the rows on their shown text and starts again from one page", async () => {
    const features = range(250);
    features[7] = stopFeature(7, "Central Market");
    await openStops(features);
    await show("table");
    button("Show more")!.click();
    await fixture.whenStable();

    await filter("central");
    expect(bodyRowCount()).toBe(1);
    expect(element().querySelector("tbody")!.textContent).toContain("Central Market");

    await filter("");
    expect(bodyRowCount()).toBe(100);
  });

  it("starts from an empty filter and one page when it opens on another layer", async () => {
    await openStops(range(250));
    await show("table");
    await filter("stop");
    button("Show more")!.click();
    await fixture.whenStable();
    expect(bodyRowCount()).toBe(200);

    const other = new StaticSource({ sourceUrl: "https://example.test/other.zip" });
    other.stops.set({ type: "FeatureCollection", features: range(250) });
    TestBed.inject(GtfsStaticService).sources.update((sources) => ({ ...sources, other }));
    fixture.componentRef.setInput("sourceKey", "other");
    await fixture.whenStable();

    expect(
      element().querySelector<HTMLInputElement>('input[aria-label="Filter rows"]')!.value,
    ).toBe("");
    expect(bodyRowCount()).toBe(100);
  });

  it("exports every filtered row, not only the rendered page", async () => {
    await openStops(range(150));
    await show("table");
    await filter("stop 1");

    panel.onExportCsv();

    const [blob] = createObjectURL.mock.calls[0] as [Blob];
    const lines = visible(await readBlobText(blob)).split("<CRLF>");
    // Header, "Stop 1", "Stop 10".."Stop 19" and "Stop 100".."Stop 149", then the final CRLF.
    expect(lines).toHaveLength(1 + 1 + 10 + 50 + 1);
  });

  it("previews the first 200 JSON entries and downloads all of them", async () => {
    await openStops(range(250));
    await show("json");

    const preview = JSON.parse(element().querySelector("pre")!.textContent!) as unknown[];
    expect(preview).toHaveLength(200);
    expect(element().textContent).toContain("Showing the first 200 of 250 entries");

    panel.onDownloadJson();

    const [blob] = createObjectURL.mock.calls[0] as [Blob];
    expect(JSON.parse(await readBlobText(blob))).toHaveLength(250);
  });

  it("shows a preview too large to highlight as plain text", async () => {
    await openStops([0, 1, 2].map((i) => stopFeature(i, "x".repeat(40_000))));
    await show("json");

    expect(panel.highlightedJson()).toBeNull();
    const pre = element().querySelector("pre")!;
    expect(pre.querySelector("span")).toBeNull();
    expect(JSON.parse(pre.textContent!)).toHaveLength(3);
  });

  it("copies the full JSON", async () => {
    await openStops(range(250));
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await panel.onCopyJson();

    expect(JSON.parse(writeText.mock.calls[0][0] as string)).toHaveLength(250);
    expect(panel.copied()).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("says so with a toast when the browser refuses the clipboard", async () => {
    await openStops(range(3));
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("NotAllowedError")) },
    });

    await panel.onCopyJson();

    expect(toastError).toHaveBeenCalledWith(
      "Couldn't copy the JSON",
      "Use Download full JSON instead.",
    );
    expect(panel.copied()).toBe(false);
  });

  it("lets a JSON that cannot be built reach the error handler instead of blaming the clipboard", async () => {
    await openStops(range(3));
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.spyOn(JSON, "stringify").mockImplementationOnce(() => {
      throw new RangeError("Invalid string length");
    });

    await expect(panel.onCopyJson()).rejects.toThrow("Invalid string length");

    expect(writeText).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });
});
