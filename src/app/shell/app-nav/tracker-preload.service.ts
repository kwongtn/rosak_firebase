import { Injectable, InjectionToken, inject } from "@angular/core";

import { OnlineService } from "../../core/network/online.service";

/** `navigator.connection` is Chromium-only and missing from lib.dom. */
type NavigatorWithConnection = Navigator & { connection?: { saveData?: boolean } };

/**
 * Fetches what `/tracker` loads: `tracker-shell.page` (the page, its layer UI and data services;
 * the module `tracker.routes.ts` imports) and `tracker-map.component` (L7 and Mapbox GL, about
 * 2.3 MB raw; the shell's `@defer (on immediate)` imports it once the shell has rendered). Each
 * specifier is the one the route or the defer block uses, so they share one chunk and the click
 * finds both already fetched. Injected (not imported) so specs never load the map code, as with
 * `LOAD_FEEDBACK`.
 */
export const LOAD_TRACKER = new InjectionToken<() => Promise<unknown>>("LoadTracker", {
  providedIn: "root",
  factory: () => () =>
    Promise.all([
      import("../../features/tracker/tracker-shell.page"),
      import("../../features/tracker/map/tracker-map.component"),
    ]),
});

/**
 * Starts the tracker download while a rider is still reaching for the nav's Tracker link (a pointer
 * entering it, which a finger landing also does, or keyboard focus), so the click waits for neither
 * chunk. Root-provided, so "already requested" lasts the page load although `<app-nav>` is
 * recreated on every module navigation. Browser-only by construction: only pointer and focus
 * handlers call it, so Mapbox GL and L7 never load on the server.
 */
@Injectable({ providedIn: "root" })
export class TrackerPreloadService {
  private readonly load = inject(LOAD_TRACKER);
  private readonly online = inject(OnlineService);
  private requested = false;

  preload(): void {
    // Data Saver asks for exactly this to be skipped: a speculative multi-megabyte download.
    // Offline (a tunnel) the import would fail, and the failure raises the "You're offline" toast
    // twice (NewVersionService and AppErrorHandler both handle it) for a page nobody has asked for
    // yet. Neither uses up the one shot.
    if (
      this.requested ||
      !this.online.isOnline() ||
      (navigator as NavigatorWithConnection).connection?.saveData
    ) {
      return;
    }
    this.requested = true;
    // Not awaited: a failure while online is an ordinary chunk error for the global handlers (a tab
    // left open across a deploy gets its reload prompt as soon as the rider reaches for Tracker).
    void this.load();
  }
}
