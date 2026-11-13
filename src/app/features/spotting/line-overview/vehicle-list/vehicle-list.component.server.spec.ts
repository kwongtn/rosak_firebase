import { Component, provideZonelessChangeDetection } from "@angular/core";
import {
  bootstrapApplication,
  provideClientHydration,
  type BootstrapContext,
} from "@angular/platform-browser";
import { renderApplication, ɵENABLE_DOM_EMULATION } from "@angular/platform-server";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
