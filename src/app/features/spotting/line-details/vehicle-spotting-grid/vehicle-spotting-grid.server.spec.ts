import { Component, provideZonelessChangeDetection } from "@angular/core";
import {
  HttpBackend,
  HttpResponse,
  provideHttpClient,
  type HttpEvent,
  type HttpRequest,
} from "@angular/common/http";
import {
  bootstrapApplication,
  provideClientHydration,
  withHttpTransferCacheOptions,
  type BootstrapContext,
} from "@angular/platform-browser";
import {
  provideServerRendering,
  renderApplication,
  ɵENABLE_DOM_EMULATION,
} from "@angular/platform-server";
import { provideRouter } from "@angular/router";
import { Observable, of } from "rxjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { VehicleRow, VehicleType } from "../../data/spotting.queries";
import { DAY_GRID_HEADER_H, ROW_H } from "./vehicle-spotting-grid.data.util";
import { VehicleSpottingGridComponent } from "./vehicle-spotting-grid.component";

/**
 * The grid body is about 10k cells for a big line and its layout depends on the viewport, which the
 * server cannot know. This runs the real server render path (`renderApplication` +
 * `provideClientHydration`, DOM emulation off so it reuses the shared jsdom document, as the
 * status-info-chip server spec does) to pin what a `TestBed` spec cannot: the server serializes only
 * the sized skeleton and no `ngSkipHydration`, while the grid query still runs there so
 * TransferState hands its answer to the client.
 */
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

function vehicleType(id: string, vehicles: VehicleRow[]): VehicleType {
  return {
    id,
    internalName: id,
    displayName: id,
    vehicleStatusInServiceCount: vehicles.length,
    vehicleStatusNotSpottedCount: 0,
    vehicleStatusOutOfServiceCount: 0,
    vehicleStatusDecommissionedCount: 0,
    vehicleStatusMarriedCount: 0,
    vehicleStatusTestingCount: 0,
    vehicleStatusUnknownCount: 0,
    vehicleTotalCount: vehicles.length,
    vehicles,
  };
}

@Component({
  selector: "app-server-grid-host",
  imports: [VehicleSpottingGridComponent],
  template: `<app-vehicle-spotting-grid
    lineId="1"
    [vehicleTypes]="vehicleTypes"
    [months]="months"
  />`,
})
class ServerGridHost {
  /** Two sections, three vehicles: 5 body rows. */
  readonly vehicleTypes = [
    vehicleType("type-a", [vehicle("v1", "101"), vehicle("v2", "102")]),
    vehicleType("type-b", [vehicle("v3", "201")]),
  ];
  readonly months = [new Date(Date.UTC(2026, 7, 1))];
}

function serverHtml(requests: string[]): Promise<string> {
  const backend = {
    handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
      requests.push(JSON.stringify(request.body));
      return of(
        new HttpResponse({
          status: 200,
          url: request.url,
          body: {
            data: {
              lines: [
                {
                  id: "1",
                  vehicleSpottingTrends: [
                    { dateKey: "2026-08-10", count: 2, vehicle: { id: "v1" } },
                  ],
                },
              ],
            },
          },
        }),
      );
    },
  };
  return renderApplication(
    (context: BootstrapContext) =>
      bootstrapApplication(
        ServerGridHost,
        {
          providers: [
            // Serializes TransferState into the `ng-state` script, as the app's server config does.
            provideServerRendering(),
            provideZonelessChangeDetection(),
            provideRouter([]),
            provideHttpClient(),
            { provide: HttpBackend, useValue: backend },
            provideClientHydration(withHttpTransferCacheOptions({ includePostRequests: true })),
          ],
        },
        context,
      ),
    {
      document: "<app-server-grid-host></app-server-grid-host>",
      platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
    },
  );
}

describe("VehicleSpottingGridComponent (server render)", () => {
  beforeEach(() => {
    document.body.innerHTML = "<app-server-grid-host></app-server-grid-host>";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("serializes only the sized skeleton, with no cells and no hydration skip", async () => {
    const requests: string[] = [];

    const html = await serverHtml(requests);

    expect(html).toContain('data-testid="spotting-grid-skeleton"');
    expect(html).toContain(`height: ${DAY_GRID_HEADER_H + 5 * ROW_H}px`);
    expect(html).not.toContain('data-testid="spotting-grid"');
    expect(html).not.toMatch(/<td[\s>]/);
    expect(html.toLowerCase()).not.toContain("ngskiphydration");
  });

  it("still answers the grid query on the server, so the client gets it from TransferState", async () => {
    const requests: string[] = [];

    const html = await serverHtml(requests);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain("LineSpottingGrid");
    expect(html).toContain('<script id="ng-state" type="application/json">');
    expect(html).toContain("vehicleSpottingTrends");
  });
});
