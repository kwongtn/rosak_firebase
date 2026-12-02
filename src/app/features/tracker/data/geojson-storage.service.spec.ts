import { HttpClient } from "@angular/common/http";
import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { GeojsonStorageService } from "./geojson-storage.service";

// Firebase is stubbed, so no app is initialised and no Storage request leaves the process. The unit
// builder shares one module cache across spec files (`isolate: false`), so reset it on both sides of
// this file; see "Unit-test isolation" in docs/COMPONENTS.md.
vi.hoisted(() => vi.resetModules());

const storage = vi.hoisted(() => ({ getDownloadURL: vi.fn(), ref: vi.fn() }));

vi.mock("firebase/app", () => ({
  getApps: () => [{}],
  initializeApp: vi.fn(),
}));

vi.mock("firebase/storage", () => ({
  getStorage: () => ({}),
  ref: storage.ref,
  getDownloadURL: storage.getDownloadURL,
}));

afterAll(() => vi.resetModules());

const RAILWAY = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { name: "KTM" },
      geometry: { type: "LineString", coordinates: [[101.6, 3.1]] },
    },
  ],
};

/** A real zip holding `files`, built with the same library the service loads. */
async function zipOf(files: Record<string, string>): Promise<ArrayBuffer> {
  const { default: JSZipLib } = await import("jszip");
  const zip = new JSZipLib();
  for (const [name, text] of Object.entries(files)) {
    zip.file(name, text);
  }
  return zip.generateAsync({ type: "arraybuffer" });
}

// jszip is loaded with `import()` (F574): this proves the lazy chunk resolves to the library and
// that the archive is still read the way it was.
describe("GeojsonStorageService", () => {
  let get: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storage.getDownloadURL.mockReset().mockResolvedValue("https://download.example/rail.zip");
    storage.ref.mockReset().mockReturnValue({ fullPath: "rail.geo.zip" });
    get = vi.fn();
    TestBed.configureTestingModule({
      providers: [GeojsonStorageService, { provide: HttpClient, useValue: { get } }],
    });
  });

  it("downloads the archive from Storage and returns the GeoJSON inside it", async () => {
    get.mockReturnValue(of(await zipOf({ "rail.geojson": JSON.stringify(RAILWAY) })));

    const data = await TestBed.inject(GeojsonStorageService).getData(
      "gs://bucket/rail.geo.zip",
      "rail.geojson",
    );

    expect(data).toEqual(RAILWAY);
    expect(storage.ref).toHaveBeenCalledWith({}, "gs://bucket/rail.geo.zip");
    expect(get).toHaveBeenCalledWith("https://download.example/rail.zip", {
      responseType: "arraybuffer",
    });
  });

  it("throws, naming the file and the archive, when the file is not in the archive", async () => {
    get.mockReturnValue(of(await zipOf({ "other.geojson": "{}" })));

    await expect(
      TestBed.inject(GeojsonStorageService).getData("gs://bucket/rail.geo.zip", "rail.geojson"),
    ).rejects.toThrow("rail.geojson not found in gs://bucket/rail.geo.zip");
  });

  it("lets a failed Storage lookup reach the caller", async () => {
    storage.getDownloadURL.mockRejectedValue(new Error("storage/object-not-found"));

    await expect(
      TestBed.inject(GeojsonStorageService).getData("gs://bucket/rail.geo.zip", "rail.geojson"),
    ).rejects.toThrow("storage/object-not-found");
    expect(get).not.toHaveBeenCalled();
  });
});
