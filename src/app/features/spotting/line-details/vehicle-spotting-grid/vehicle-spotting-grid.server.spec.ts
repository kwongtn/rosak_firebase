import { Component } from "@angular/core";
import { HttpResponse, type HttpEvent, type HttpRequest } from "@angular/common/http";
import { provideRouter } from "@angular/router";
import { Observable, of } from "rxjs";
import { describe, expect, it } from "vitest";

import { renderOnServer, reparsedBody, sentBody } from "../../../../../testing/server-render";
import { VehicleRow, VehicleType } from "../../data/spotting.queries";
import { DAY_GRID_HEADER_H, ROW_H } from "./vehicle-spotting-grid.data.util";
import { VehicleSpottingGridComponent } from "./vehicle-spotting-grid.component";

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

function answer(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
  return of(
    new HttpResponse({
      status: 200,
      url: request.url,
      body: {
        data: {
          lines: [
            {
              id: "1",
              vehicleSpottingTrends: [{ dateKey: "2026-08-10", count: 2, vehicle: { id: "v1" } }],
            },
          ],
        },
      },
    }),
  );
}

const render = () => renderOnServer(ServerGridHost, answer, { providers: [provideRouter([])] });

/**
 * The grid body is about 10k cells for a big line and its layout depends on the viewport, which the
 * server cannot know. This runs the real server render path (`renderOnServer`) to pin what a
 * `TestBed` spec cannot: the server serializes only the sized skeleton and no `ngSkipHydration`,
 * while the grid query still runs there so TransferState hands its answer to the client.
 */
describe("VehicleSpottingGridComponent (server render)", () => {
  it("serializes only the sized skeleton, with no cells and no hydration skip", async () => {
    const { html } = await render();

    expect(html).toContain('data-testid="spotting-grid-skeleton"');
    expect(html).toContain(`height: ${DAY_GRID_HEADER_H + 5 * ROW_H}px`);
    expect(html).not.toContain('data-testid="spotting-grid"');
    expect(html).not.toMatch(/<td[\s>]/);
    expect(html.toLowerCase()).not.toContain("ngskiphydration");
    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  it("still answers the grid query on the server, so the client gets it from TransferState", async () => {
    const { html, requests, transferred } = await render();

    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests[0].body)).toContain("LineSpottingGrid");
    expect(transferred).toEqual([requests[0].url]);
    expect(html).toContain("vehicleSpottingTrends");
  });
});
