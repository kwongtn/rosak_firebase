import * as Sentry from "@sentry/angular";
import { Injector, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { RtMarkerLayerController } from "./rt-marker-layer.controller";
import { RtSource } from "../data/gtfs-realtime.service";
import type { IFeedEntity } from "../data/types";

/** Stand-ins for L7's marker classes, reduced to the popup life cycle the controller relies on:
 * a popup opens through `addTo` (which emits "open"), `remove` closes it, and the close button
 * only hides it. */
const l7 = vi.hoisted(() => {
  class FakePopup {
    static instances: FakePopup[] = [];
    /** Every element passed to setHTML, in call order. */
    readonly html: HTMLElement[] = [];
    private readonly openListeners: Array<() => void> = [];
    private opened = false;
    private shown = true;

    constructor() {
      FakePopup.instances.push(this);
    }
    on(event: string, listener: () => void): this {
      if (event === "open") {
        this.openListeners.push(listener);
      }
      return this;
    }
    setHTML(element: HTMLElement): this {
      this.html.push(element);
      this.shown = true;
      return this;
    }
    addTo(): this {
      this.opened = true;
      this.openListeners.forEach((listener) => listener());
      return this;
    }
    remove(): void {
      this.opened = false;
    }
    hide(): void {
      this.shown = false;
    }
    isOpen(): boolean {
      return this.opened;
    }
    getIsShow(): boolean {
      return this.shown;
    }
  }
  class FakeMarker {
    popup: FakePopup | undefined;
    setLnglat(): this {
      return this;
    }
    setPopup(popup: FakePopup): void {
      this.popup = popup;
    }
    openPopup(): this {
      this.popup?.addTo();
      return this;
    }
    remove(): void {
      this.popup?.remove();
    }
  }
  class FakeMarkerLayer {
    private markers: FakeMarker[] = [];
    addMarker(marker: FakeMarker): void {
      this.markers.push(marker);
    }
    clear(): void {
      this.markers.forEach((marker) => marker.remove());
      this.markers = [];
    }
  }
  return { FakePopup, FakeMarker, FakeMarkerLayer };
});

// The unit-test builder shares one module cache across spec files (`isolate: false`), so reset it on
// both sides of this file; see "Unit-test isolation" in docs/COMPONENTS.md.
vi.hoisted(() => vi.resetModules());
vi.mock("@sentry/angular", () => ({
  captureException: vi.fn(),
}));
vi.mock("@antv/l7-component", () => ({
  Marker: l7.FakeMarker,
  MarkerLayer: l7.FakeMarkerLayer,
  Popup: l7.FakePopup,
}));

afterAll(() => vi.resetModules());

function vehicle(id: string, label: string) {
  return { vehicle: { id, label }, position: { latitude: 3, longitude: 101 } };
}

function feed(...vehicles: Array<ReturnType<typeof vehicle>>): IFeedEntity {
  return Object.fromEntries(vehicles.map((v) => [v.vehicle.id, v])) as unknown as IFeedEntity;
}

describe("RtMarkerLayerController", () => {
  beforeEach(() => {
    vi.mocked(Sentry.captureException).mockClear();
    l7.FakePopup.instances.length = 0;
  });

  /** A controller drawing a live feed signal; `TestBed.tick()` runs its redraw effect. */
  function drawFeed(initial: IFeedEntity) {
    const feedEntities = signal(initial);
    const scene = { addMarkerLayer: vi.fn(), removeMarkerLayer: vi.fn() };
    TestBed.runInInjectionContext(
      () =>
        new RtMarkerLayerController(
          scene as never,
          { feedEntities } as unknown as RtSource,
          inject(Injector),
          "bus",
        ),
    );
    TestBed.tick();
    return feedEntities;
  }

  it("builds no popup content when it draws a feed", () => {
    drawFeed(feed(vehicle("v1", "Bus 1"), vehicle("v2", "Bus 2"), vehicle("v3", "Bus 3")));

    expect(l7.FakePopup.instances).toHaveLength(3);
    expect(l7.FakePopup.instances.map((popup) => popup.html.length)).toEqual([0, 0, 0]);
  });

  it("builds a popup's content when it opens, and again with the next poll's data", () => {
    const feedEntities = drawFeed(feed(vehicle("v1", "Bus 1"), vehicle("v2", "Bus 2")));
    const [first, second] = l7.FakePopup.instances;

    first.addTo(); // a tap on the marker
    expect(first.html.map((el) => el.textContent)).toEqual([expect.stringContaining("Bus 1")]);

    feedEntities.set(feed(vehicle("v1", "Bus 1 renamed"), vehicle("v2", "Bus 2")));
    TestBed.tick();

    // The open popup stays open across the poll and shows the new data; the closed one is untouched.
    expect(first.isOpen()).toBe(true);
    expect(first.html.at(-1)?.textContent).toContain("Bus 1 renamed");
    expect(second.html).toEqual([]);
  });

  it("does not reopen a popup the reader hid with its close button", () => {
    const feedEntities = drawFeed(feed(vehicle("v1", "Bus 1")));
    const [popup] = l7.FakePopup.instances;
    popup.addTo();
    popup.hide();

    feedEntities.set(feed(vehicle("v1", "Bus 1 moved")));
    TestBed.tick();

    expect(popup.isOpen()).toBe(false);
    expect(popup.html).toHaveLength(1);
  });

  it("routes teardown failure to Sentry.captureException", () => {
    const scene = {
      addMarkerLayer: vi.fn(),
      removeMarkerLayer: vi.fn().mockImplementation(() => {
        // L7 throws when the layer was never attached (e.g. WebGL failed to init).
        throw new Error("mapsService missing");
      }),
    };
    const source = { feedEntities: () => ({}) } as unknown as RtSource;
    const controller = TestBed.runInInjectionContext(() => {
      const injector = inject(Injector);
      return new RtMarkerLayerController(scene as never, source, injector, "train");
    });
    controller.tearDown();
    expect(Sentry.captureException).toHaveBeenCalled();
  });
});
