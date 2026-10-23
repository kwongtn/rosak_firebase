import { Component, provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import {
  bootstrapApplication,
  provideClientHydration,
  type BootstrapContext,
} from "@angular/platform-browser";
import { renderApplication, ɵENABLE_DOM_EMULATION } from "@angular/platform-server";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  let viewportListeners: Array<(event: MediaQueryListEvent) => void> = [];

  /** `wide` answers Tailwind's `md` query, `(min-width: 48rem)`. */
  function stubViewport(wide: boolean): ReturnType<typeof vi.fn> {
    const matchMedia = vi.fn((query: string) => ({
      matches: wide,
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) =>
        viewportListeners.push(listener),
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    return matchMedia;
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
    viewportListeners = [];
    vi.unstubAllGlobals();
  });

  it("reads no viewport before its first render, so it hydrates the server's table", async () => {
    const matchMedia = stubViewport(false);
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

  it("swaps the layout when the viewport crosses md", async () => {
    stubViewport(true);
    const fixture = await render();
    const root = await settle(fixture);

    for (const listener of viewportListeners) {
      listener({ matches: false } as MediaQueryListEvent);
    }
    fixture.detectChanges();

    expect(cards(root).length).toBe(VEHICLE_TYPE.vehicles.length);
    expect(root.querySelector("table")).toBeNull();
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

@Component({
  selector: "app-server-vehicle-list-host",
  imports: [VehicleListComponent],
  template: `<app-vehicle-list [vehicleType]="vehicleType" />`,
})
class ServerVehicleListHost {
  readonly vehicleType = VEHICLE_TYPE;
}

/**
 * The real server render path (`renderApplication` + `provideClientHydration`, DOM emulation off so
 * it reuses the shared jsdom document, as the status-info-chip server spec does): the server cannot
 * know the viewport, so it must serialize the table alone, which the client's first render matches.
 */
describe("VehicleListComponent (server render)", () => {
  beforeEach(() => {
    document.body.innerHTML = "<app-server-vehicle-list-host></app-server-vehicle-list-host>";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("serializes the desktop table and none of the cards", async () => {
    const html = await renderApplication(
      (context: BootstrapContext) =>
        bootstrapApplication(
          ServerVehicleListHost,
          {
            providers: [
              provideZonelessChangeDetection(),
              provideRouter([]),
              provideClientHydration(),
            ],
          },
          context,
        ),
      {
        document: "<app-server-vehicle-list-host></app-server-vehicle-list-host>",
        platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
      },
    );

    expect(html.match(/<tr[\s>]/g)?.length).toBe(1 + VEHICLE_TYPE.vehicles.length);
    expect(html).not.toMatch(/<a[^>]*hlmcard/i);
  });
});
