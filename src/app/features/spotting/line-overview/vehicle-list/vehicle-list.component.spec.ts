import { provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VehicleRow, VehicleType } from "../../data/spotting.queries";
import { VehicleListComponent } from "./vehicle-list.component";

function vehicle(id: string, identificationNo: string): VehicleRow {
  return {
    id,
    identificationNo,
    status: "IN_SERVICE",
    nickname: null,
    lastSpottingDate: null,
    lastSpottedAt: null,
    inServiceSince: null,
    spottingCount: 0,
    notes: null,
    incidentCount: 0,
    wheelStatus: null,
  };
}

const VEHICLE_TYPE: VehicleType = {
  id: "t1",
  internalName: "T1",
  displayName: "Type One",
  vehicleStatusInServiceCount: 3,
  vehicleStatusNotSpottedCount: 0,
  vehicleStatusOutOfServiceCount: 0,
  vehicleStatusDecommissionedCount: 0,
  vehicleStatusMarriedCount: 0,
  vehicleStatusTestingCount: 0,
  vehicleStatusUnknownCount: 0,
  vehicleTotalCount: 3,
  vehicles: [vehicle("v1", "101"), vehicle("v2", "102"), vehicle("v3", "103")],
};

describe("VehicleListComponent (one roster layout at a time)", () => {
  type ViewportListener = (event: MediaQueryListEvent) => void;

  /** `wide` answers Tailwind's `md` query, `(min-width: 48rem)`. `added` and `removed` collect the
   * `change` listeners the roster puts on it and takes off it. They belong to the stub, not to the
   * file: TestBed destroys a test's fixture after its `afterEach`, and that late removal must land
   * in its own test's list. */
  function stubViewport(wide: boolean) {
    const added: ViewportListener[] = [];
    const removed: ViewportListener[] = [];
    const matchMedia = vi.fn((query: string) => ({
      matches: wide,
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: ViewportListener) => added.push(listener),
      removeEventListener: (_type: string, listener: ViewportListener) => removed.push(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    return { matchMedia, added, removed };
  }

  async function render(
    type: VehicleType = VEHICLE_TYPE,
  ): Promise<ComponentFixture<VehicleListComponent>> {
    await TestBed.configureTestingModule({
      imports: [VehicleListComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(VehicleListComponent);
    fixture.componentRef.setInput("vehicleType", type);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<VehicleListComponent>): Promise<HTMLElement> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const cards = (root: HTMLElement) => root.querySelectorAll("a[hlmCard]");
  const tableRows = (root: HTMLElement) => root.querySelectorAll("table tbody tr");

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads no viewport before its first render, so it hydrates the server's table", async () => {
    const { matchMedia } = stubViewport(false);
    const fixture = await render();

    expect(matchMedia).not.toHaveBeenCalled();
    await settle(fixture);
    expect(matchMedia).toHaveBeenCalledWith("(min-width: 48rem)");
  });

  it("renders only the cards below md", async () => {
    stubViewport(false);
    const root = await settle(await render());

    expect(cards(root).length).toBe(VEHICLE_TYPE.vehicles.length);
    expect(root.querySelector("table")).toBeNull();
  });

  it("renders only the table at md and up", async () => {
    stubViewport(true);
    const root = await settle(await render());

    expect(tableRows(root).length).toBe(VEHICLE_TYPE.vehicles.length);
    expect(cards(root).length).toBe(0);
  });

  it("swaps the layout when the viewport crosses md, in both directions", async () => {
    const viewport = stubViewport(true);
    const fixture = await render();
    const root = await settle(fixture);
    const crossTo = (matches: boolean) => {
      for (const listener of viewport.added) {
        listener({ matches } as MediaQueryListEvent);
      }
      fixture.detectChanges();
    };

    crossTo(false);
    expect(cards(root).length).toBe(VEHICLE_TYPE.vehicles.length);
    expect(root.querySelector("table")).toBeNull();

    crossTo(true);
    expect(tableRows(root).length).toBe(VEHICLE_TYPE.vehicles.length);
    expect(cards(root).length).toBe(0);
  });

  it("stops listening to the viewport once it is destroyed", async () => {
    const viewport = stubViewport(true);
    const fixture = await render();
    await settle(fixture);
    expect(viewport.added).toHaveLength(1);
    expect(viewport.removed).toEqual([]);

    fixture.destroy();

    expect(viewport.removed).toEqual(viewport.added);
  });

  it("still offers the full table below md", async () => {
    stubViewport(false);
    const fixture = await render();
    const root = await settle(fixture);

    const toggle = Array.from(root.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("View full table"),
    );
    expect(toggle).toBeDefined();
    toggle?.click();
    fixture.detectChanges();

    expect(tableRows(root).length).toBe(VEHICLE_TYPE.vehicles.length);
    expect(cards(root).length).toBe(0);
  });

  it("keeps only one layout per filtered roster", async () => {
    stubViewport(false);
    const outOfService: VehicleRow = {
      ...VEHICLE_TYPE.vehicles[0],
      id: "v9",
      status: "OUT_OF_SERVICE",
    };
    const fixture = await render({
      ...VEHICLE_TYPE,
      vehicles: [...VEHICLE_TYPE.vehicles, outOfService],
    });
    fixture.componentRef.setInput("statusFilter", "OUT_OF_SERVICE");
    const root = await settle(fixture);

    expect(cards(root).length).toBe(1);
    expect(root.querySelector("table")).toBeNull();
  });
});
