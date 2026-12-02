import * as Sentry from "@sentry/angular";
import { TestBed } from "@angular/core/testing";
import { HttpClient } from "@angular/common/http";
import { of, throwError } from "rxjs";
import type JSZip from "jszip";
import { GtfsStaticService, StaticSource } from "./gtfs-static.service";

// The unit-test builder shares one module cache across spec files (`isolate: false`), so reset it on
// both sides of this file; see "Unit-test isolation" in docs/COMPONENTS.md.
vi.hoisted(() => vi.resetModules());
vi.mock("@sentry/angular", () => ({
  captureException: vi.fn(),
}));

afterAll(() => vi.resetModules());

const STOPS_CSV = [
  "stop_id,stop_name,stop_lat,stop_lon",
  "S1,Alpha,3.1,101.6",
  "S2,Beta,3.2,101.7",
  "S3,No coordinates,,",
].join("\n");

/** A real zip holding `files`, built with the same library the service loads. */
async function zipOf(files: Record<string, string>): Promise<ArrayBuffer> {
  const { default: JSZipLib } = await import("jszip");
  const zip = new JSZipLib();
  for (const [name, text] of Object.entries(files)) {
    zip.file(name, text);
  }
  return zip.generateAsync({ type: "arraybuffer" });
}

describe("gtfs-static.service", () => {
  beforeEach(() => {
    vi.mocked(Sentry.captureException).mockClear();
  });

  // jszip and papaparse are loaded with `import()` on first use (F574): this is the path that
  // proves the lazy chunks resolve to the libraries and work, not only that the failures are routed.
  describe("GtfsStaticService.fetchAndLoad (success)", () => {
    it("downloads through the proxy, unzips stops.txt and publishes the stops as points", async () => {
      const get = vi.fn().mockReturnValue(of(await zipOf({ "stops.txt": STOPS_CSV })));
      TestBed.configureTestingModule({
        providers: [GtfsStaticService, { provide: HttpClient, useValue: { get } }],
      });
      const service = TestBed.inject(GtfsStaticService);

      service.upsertSources({ rail: { sourceUrl: "https://api.data.gov.my/gtfs-static/rail/" } });
      const source = service.sources()["rail"];
      expect(source.isLoading()).toBe(true);
      await vi.waitFor(() => expect(source.isLoading()).toBe(false), { timeout: 10_000 });

      expect(get).toHaveBeenCalledWith(
        "/api/gtfs-proxy?url=https%3A%2F%2Fapi.data.gov.my%2Fgtfs-static%2Frail%2F",
        { responseType: "arraybuffer" },
      );
      // A stop without coordinates is dropped, and a point is [longitude, latitude].
      expect(source.stops().features.map((f) => [f.id, f.geometry.coordinates])).toEqual([
        ["S1", [101.6, 3.1]],
        ["S2", [101.7, 3.2]],
      ]);
      expect(source.stops().features[0].properties).toEqual({ stop_id: "S1", stop_name: "Alpha" });
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("reports an archive without stops.txt and stops loading", async () => {
      const get = vi.fn().mockReturnValue(of(await zipOf({ "routes.txt": "route_id\nR1" })));
      TestBed.configureTestingModule({
        providers: [GtfsStaticService, { provide: HttpClient, useValue: { get } }],
      });
      const service = TestBed.inject(GtfsStaticService);

      service.upsertSources({ rail: { sourceUrl: "https://api.data.gov.my/gtfs-static/rail/" } });
      const source = service.sources()["rail"];
      await vi.waitFor(() => expect(source.isLoading()).toBe(false), { timeout: 10_000 });

      expect(source.stops().features).toEqual([]);
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    });
  });

  describe("StaticSource.load (parse failure)", () => {
    it("routes parse errors to Sentry.captureException", async () => {
      const source = new StaticSource({ sourceUrl: "https://example.com/static.zip" });
      // A zip with no stops.txt throws inside the try, exercising the catch.
      const badZip = { file: () => null } as unknown as JSZip;
      await source.load(badZip);
      expect(Sentry.captureException).toHaveBeenCalled();
      const err = vi.mocked(Sentry.captureException).mock.calls[0][0];
      expect(err).toBeInstanceOf(Error);
    });
  });

  describe("GtfsStaticService.fetchAndLoad (fetch failure)", () => {
    it("routes fetch errors to Sentry.captureException", async () => {
      TestBed.configureTestingModule({
        providers: [
          GtfsStaticService,
          {
            provide: HttpClient,
            useValue: {
              get: () => throwError(() => new Error("network down")),
            },
          },
        ],
      });
      const service = TestBed.inject(GtfsStaticService);
      service.upsertSources({ rail: { sourceUrl: "https://example.com/static.zip" } });
      // fetchAndLoad is fire-and-forget; let its rejection reach the catch.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(Sentry.captureException).toHaveBeenCalled();
    });
  });
});
