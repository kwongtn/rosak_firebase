import * as Sentry from "@sentry/angular";
import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { TrackerMapComponent } from "./tracker-map.component";
import { GeojsonStorageService } from "../data/geojson-storage.service";
import { ThemeService } from "../../../core/theme/theme.service";
import { GtfsRealtimeService } from "../data/gtfs-realtime.service";
import { GtfsStaticService } from "../data/gtfs-static.service";
import { LayerSelectionService } from "../data/layer-selection.service";
import { ScrollLock } from "../../../ui/sheet/scroll-lock";

const l7 = vi.hoisted(() => {
  const loseContext = vi.fn();
  // Stands in for L7's renderer canvas: getContext hands back the one gl whose
  // WEBGL_lose_context extension the component must trigger.
  const canvas = {
    getContext: (type: string) =>
      type === "webgl2" ? { getExtension: () => ({ loseContext }) } : null,
  };
  return {
    sceneDestroy: vi.fn(),
    sceneStopAnimate: vi.fn(),
    addImage: vi.fn(),
    lineAnimate: vi.fn(),
    loseContext,
    canvas,
  };
});

// The unit-test builder shares one module cache across spec files (`isolate: false`), so reset it on
// both sides of this file; see "Unit-test isolation" in docs/COMPONENTS.md.
vi.hoisted(() => vi.resetModules());
vi.mock("@sentry/angular", () => ({
  captureException: vi.fn(),
}));

// L7 needs WebGL, which jsdom lacks: the scene only has to accept the calls init() makes and
// record destroy().
vi.mock("@antv/l7-maps/mapbox", () => ({ Mapbox: class {} }));
// RtMarkerLayerController is imported for real; the real package injects a <style> into <head> as it
// loads, which would outlive this file in the shared jsdom worker.
vi.mock("@antv/l7-component", () => ({ Marker: class {}, MarkerLayer: class {}, Popup: class {} }));
vi.mock("@antv/l7-layers", () => ({
  // The rail line's builder chain; animate() is the call the reduced-motion rule decides on.
  LineLayer: class {
    source() {
      return this;
    }
    size() {
      return this;
    }
    shape() {
      return this;
    }
    texture() {
      return this;
    }
    color() {
      return this;
    }
    style() {
      return this;
    }
    animate(options: unknown) {
      l7.lineAnimate(options);
      return this;
    }
  },
  PointLayer: class {},
}));
vi.mock("@antv/l7-scene", () => ({
  Scene: class {
    destroy = l7.sceneDestroy;
    stopAnimate = l7.sceneStopAnimate;
    getServiceContainer() {
      return { rendererService: { getCanvas: () => l7.canvas } };
    }
    addImage = l7.addImage;
    setMapStyle() {}
    addLayer() {}
    removeLayer() {}
  },
}));

afterAll(() => vi.resetModules());

describe("TrackerMapComponent", () => {
  beforeEach(() => {
    vi.mocked(Sentry.captureException).mockClear();
    l7.sceneDestroy.mockClear();
    l7.sceneStopAnimate.mockClear();
    l7.loseContext.mockClear();
    l7.addImage.mockClear();
    l7.lineAnimate.mockClear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: GeojsonStorageService,
          useValue: { getData: vi.fn().mockRejectedValue(new Error("overlay boom")) },
        },
        { provide: ThemeService, useValue: { resolvedTheme: signal("light") } },
        { provide: GtfsRealtimeService, useValue: { sources: signal({}) } },
        { provide: GtfsStaticService, useValue: { sources: signal({}) } },
        { provide: LayerSelectionService, useValue: { appliedRailway: signal(false) } },
      ],
    });
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    vi.unstubAllGlobals();
  });

  /** Renders the map with a resolved overlay and `prefers-reduced-motion` set as given, and waits
   * for the rail layer to be built. */
  async function renderWithRailLayer(reducedMotion: boolean): Promise<void> {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reducedMotion && query === "(prefers-reduced-motion: reduce)",
    }));
    TestBed.overrideProvider(GeojsonStorageService, {
      useValue: { getData: vi.fn().mockResolvedValue({ type: "FeatureCollection", features: [] }) },
    });
    const fixture = TestBed.createComponent(TrackerMapComponent);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.destroy();
  }

  it("loads only the rail arrow texture, from this site", () => {
    const fixture = TestBed.createComponent(TrackerMapComponent);
    fixture.detectChanges();

    expect(l7.addImage.mock.calls).toEqual([["arrow", "/rail-arrow.svg"]]);
    fixture.destroy();
  });

  it("animates the rail arrows", async () => {
    await renderWithRailLayer(false);

    expect(l7.lineAnimate).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("keeps the rail arrows still when the reader asks for reduced motion", async () => {
    await renderWithRailLayer(true);

    expect(l7.lineAnimate).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("routes rail line overlay load failure to Sentry.captureException", async () => {
    const component = TestBed.runInInjectionContext(() => new TrackerMapComponent());
    (component as unknown as { initRailLineLayer: () => void }).initRailLineLayer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it("destroys the L7 scene, loses its renderer's WebGL context and unlocks the page it locked", () => {
    const fixture = TestBed.createComponent(TrackerMapComponent);
    fixture.detectChanges();
    expect(document.documentElement.style.overflow).toBe("hidden");

    fixture.destroy();

    expect(l7.sceneDestroy).toHaveBeenCalledTimes(1);
    // L7's own renderer teardown never releases the context; the component must.
    expect(l7.loseContext).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
  });

  it("does not strand the lock when a sheet was open as the map came up and closed after", () => {
    // The map chunk loads after the page is usable, so the layer sheet can already hold the lock.
    const lock = TestBed.inject(ScrollLock);
    lock.acquire();
    const fixture = TestBed.createComponent(TrackerMapComponent);
    fixture.detectChanges();

    lock.release();
    expect(document.documentElement.style.overflow).toBe("hidden");
    fixture.destroy();

    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
  });

  it("stops the L7 animation loop once, before destroying the scene", () => {
    const fixture = TestBed.createComponent(TrackerMapComponent);
    fixture.detectChanges();

    fixture.destroy();

    expect(l7.sceneStopAnimate).toHaveBeenCalledTimes(1);
    expect(l7.sceneStopAnimate.mock.invocationCallOrder[0]).toBeLessThan(
      l7.sceneDestroy.mock.invocationCallOrder[0],
    );
  });
});
