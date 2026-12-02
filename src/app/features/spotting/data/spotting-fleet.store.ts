import { Injectable, Injector, inject, runInInjectionContext, untracked } from "@angular/core";
import { graphqlResource } from "../../../core/graphql/graphql-client";
import {
  VEHICLE_TYPES_QUERY,
  VehicleTypesQueryData,
  VehicleTypesQueryVars,
} from "./spotting.queries";

/** How long a line's fleet read counts as current: a page that starts showing it sooner reuses it. */
export const FLEET_MAX_AGE_MS = 60_000;

export type LineFleetResource = ReturnType<
  typeof graphqlResource<VehicleTypesQueryData, VehicleTypesQueryVars>
>;

interface LineFleet {
  resource: LineFleetResource;
  /** When the read was started or last asked again; the data is at most this old. */
  askedAt: number;
}

/**
 * App-lifetime cache of each line's fleet table (`VEHICLE_TYPES_QUERY`): one `graphqlResource` per
 * line id, created on first use. The overview, details and vehicle pages all show it, and it is
 * the slowest read of the feature (about 37 KB and a few seconds for a big line), so they share
 * one read instead of each asking: a page opened after another shows the data at once, with no
 * skeleton and no second request. Root-provided like `SpottingLinesStore`: the kept-alive pages
 * that read it come and go with the router, the data should not.
 *
 * The request is the one each page used to send (same document, same variables), so the first
 * page to read a line on the server still sends it and its answer still rides TransferState. A
 * resource keeps its last good data while it is asked again or fails, and retries a failure with
 * backoff until it succeeds, however many pages are showing it. Entries are never dropped: there
 * is one per line anyone opened.
 *
 * A page that starts showing a line calls {@link refreshIfStale}, and again when it returns to a
 * kept-alive page, so a read old enough to have changed is asked again in the background while its
 * data stays on screen.
 */
@Injectable({ providedIn: "root" })
export class SpottingFleetStore {
  private readonly injector = inject(Injector);
  private readonly lines = new Map<string, LineFleet>();

  /** The shared fleet read of `lineId`, started on first use. Safe to call from a `computed()`. */
  forLine(lineId: string): LineFleetResource {
    return this.fleet(lineId).resource;
  }

  /** Asks again for `lineId` unless it was started or asked for within {@link FLEET_MAX_AGE_MS}. */
  refreshIfStale(lineId: string): void {
    const fleet = this.fleet(lineId);
    if (Date.now() - fleet.askedAt > FLEET_MAX_AGE_MS) {
      fleet.askedAt = Date.now();
      fleet.resource.reload();
    }
  }

  private fleet(lineId: string): LineFleet {
    let fleet = this.lines.get(lineId);
    if (!fleet) {
      // A resource owns an effect, which Angular refuses to create inside a computed or another
      // effect: the pages read this from both. It also belongs to the app, not to the caller.
      const resource = untracked(() =>
        runInInjectionContext(this.injector, () =>
          graphqlResource<VehicleTypesQueryData, VehicleTypesQueryVars>(() =>
            // The API answers a non-numeric id with an error, and an entry that is never dropped
            // would retry it for as long as the app is open: such a line is not asked for.
            /^\d+$/.test(lineId)
              ? { query: VEHICLE_TYPES_QUERY, variables: { lineId } }
              : undefined,
          ),
        ),
      );
      fleet = { resource, askedAt: Date.now() };
      this.lines.set(lineId, fleet);
    }
    return fleet;
  }
}
