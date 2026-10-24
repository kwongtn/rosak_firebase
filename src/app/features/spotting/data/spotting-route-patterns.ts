/**
 * URL predicates for the three page routes declared in `spotting.routes.ts`.
 *
 * The details matcher represents both `/details` and `/details/:tab` as one page route, so its
 * predicate accepts either shape. Keep these patterns path-only; callers that receive a complete
 * router URL should strip query parameters and fragments first.
 */

export function isSpottingLineRoute(path: string): boolean {
  return /^\/spotting\/[^/]+$/.test(path);
}

export function isSpottingDetailsRoute(path: string): boolean {
  return /^\/spotting\/[^/]+\/details(?:\/[^/]+)?$/.test(path);
}

export function isSpottingVehicleRoute(path: string): boolean {
  return /^\/spotting\/[^/]+\/vehicle\/[^/]+$/.test(path);
}

/**
 * The shape predicates above accept any line (or vehicle), but a page that `ReusableRouteStrategy`
 * keeps after navigation keeps its router subscription too: with a shape-only predicate every
 * retained page of a kind reacts to its siblings' URLs. The factories below also compare the URL
 * with the instance's own ids. The ids are getters (a signal `input()` fits), read on every call,
 * so a page whose inputs change in place follows them. Ids are numeric keys, compared as they are
 * written in the URL.
 */
const segmentOf = (path: string, index: number): string | undefined => path.split("/")[index];

/** `/spotting/:lineId` of this line only. */
export function lineRouteOf(lineId: () => string): (path: string) => boolean {
  return (path) => isSpottingLineRoute(path) && segmentOf(path, 2) === lineId();
}

/** `/spotting/:lineId/details` of this line only, with or without a tab. */
export function detailsRouteOf(lineId: () => string): (path: string) => boolean {
  return (path) => isSpottingDetailsRoute(path) && segmentOf(path, 2) === lineId();
}

/** `/spotting/:lineId/vehicle/:vehicleId` of this vehicle. A component that knows only its vehicle
 * (the incident timeline) leaves `lineId` out and so also answers to the same vehicle under another
 * line. */
export function vehicleRouteOf(ids: {
  lineId?: () => string;
  vehicleId?: () => string;
}): (path: string) => boolean {
  return (path) =>
    isSpottingVehicleRoute(path) &&
    (ids.lineId === undefined || segmentOf(path, 2) === ids.lineId()) &&
    (ids.vehicleId === undefined || segmentOf(path, 4) === ids.vehicleId());
}
