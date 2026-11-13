import * as Sentry from "@sentry/angular";
import { Injector, inject, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { RtMarkerLayerController } from "./rt-marker-layer.controller";
import { RtSource } from "../data/gtfs-realtime.service";
import type { IFeedEntity } from "../data/types";

/** Stand-ins for L7's marker classes, reduced to the popup life cycle the controller relies on, as
 * L7 2.29.1 has it (`popup.js`, `marker.js`): `addTo` opens a popup and emits "open", `remove`
 * closes it and emits "close", and the close button only hides it, so a hidden popup stays open.
 * Whatever sets a popup's content or position (`setHTML`, `setOptions`, `setLnglat`) shows it
 * again, which is how a hidden popup used to come back with the next poll. */
const l7 = vi.hoisted(() => {
  class FakePopup {
    static instances: FakePopup[] = [];
    /** What the popup shows: the last element given to `setHTML`. */
    content: HTMLElement | undefined;
    private readonly listeners = new Map<string, Array<() => void>>();
    private opened = false;
    private shown = true;

    constructor() {
      FakePopup.instances.push(this);
    }
    on(event: string, listener: () => void): this {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
      return this;
    }
    private emit(event: string): void {
      this.listeners.get(event)?.forEach((listener) => listener());
    }
    setHTML(element: HTMLElement): this {
      this.content = element;
      return this.show();
    }
    setOptions(options: { html?: HTMLElement }): this {
      this.show();
      return options.html ? this.setHTML(options.html) : this;
    }
    setLnglat(): this {
      return this.show();
    }
    show(): this {
      if (!this.shown) {
        this.shown = true;
        this.emit("show");
      }
      return this;
    }
    hide(): this {
      if (this.shown) {
        this.shown = false;
        this.emit("hide");
      }
      return this;
    }
    addTo(): this {
      this.opened = true;
      this.emit("open");
      return this;
    }
    open(): this {
      return this.addTo();
    }
    remove(): void {
      if (this.opened) {
        this.opened = false;
        this.emit("close");
      }
    }
    close(): this {
      this.remove();
      return this;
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
    private placed = false;
    setLnglat(): this {
      this.placed = true;
      this.popup?.setLnglat();
      return this;
    }
    setPopup(popup: FakePopup): this {
      this.popup = popup;
      if (this.placed) {
        popup.setLnglat();
      }
      return this;
    }
    openPopup(): this {
      if (!this.popup?.isOpen()) {
        this.popup?.addTo();
      }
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
    expect(l7.FakePopup.instances.map((popup) => popup.content)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("builds a popup's content when it opens, and again with the next poll's data", () => {
    const feedEntities = drawFeed(feed(vehicle("v1", "Bus 1"), vehicle("v2", "Bus 2")));
    const [first, second] = l7.FakePopup.instances;

    first.addTo(); // a tap on the marker
    expect(first.content?.textContent).toContain("Bus 1");

    feedEntities.set(feed(vehicle("v1", "Bus 1 renamed"), vehicle("v2", "Bus 2")));
    TestBed.tick();

    // The open popup stays open across the poll and shows the new data; the closed one is untouched.
    expect(first.isOpen()).toBe(true);
    expect(first.getIsShow()).toBe(true);
    expect(first.content?.textContent).toContain("Bus 1 renamed");
    expect(second.content).toBeUndefined();
  });

  it("does not reopen a popup the reader hid with its close button, at this poll or the next", () => {
    const feedEntities = drawFeed(feed(vehicle("v1", "Bus 1")));
    const [popup] = l7.FakePopup.instances;
    popup.addTo();
    popup.hide();

    // The redraw moves the marker, which shows the closed popup again (`getIsShow()` is true by
    // the next poll), so it is `isOpen()` that keeps it closed then.
    for (const label of ["Bus 1 moved", "Bus 1 moved again"]) {
      feedEntities.set(feed(vehicle("v1", label)));
      TestBed.tick();

      expect(popup.isOpen()).toBe(false);
      expect(popup.content?.textContent).toContain("Bus 1");
      expect(popup.content?.textContent).not.toContain(label);
    }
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
