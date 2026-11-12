import { Injectable, InjectionToken, inject } from "@angular/core";

/** `navigator.connection` is Chromium-only and missing from lib.dom. */
type NavigatorWithConnection = Navigator & { connection?: { saveData?: boolean } };

/** Fetches the tracker route's chunk: `tracker-shell.page`, the map page (3.7 MB raw). It is the
 * module `tracker.routes.ts` imports, so the router finds it already fetched. Injected (not
 * imported) so specs never load the map code, as with `LOAD_FEEDBACK`. */
export const LOAD_TRACKER_SHELL = new InjectionToken<() => Promise<unknown>>("LoadTrackerShell", {
  providedIn: "root",
  factory: () => () => import("../../features/tracker/tracker-shell.page"),
});

/**
 * Starts the tracker download while a rider is still reaching for the nav's Tracker link (hover,
 * touch start or keyboard focus), so the click only waits for the small route file. Root-provided,
 * so "already requested" lasts the page load although `<app-nav>` is recreated on every module
 * navigation. Browser-only by construction: only pointer and focus handlers call it.
 */
@Injectable({ providedIn: "root" })
export class TrackerPreloadService {
  private readonly load = inject(LOAD_TRACKER_SHELL);
  private requested = false;

  preload(): void {
    // Data Saver asks for exactly this to be skipped: a speculative multi-megabyte download.
    if (this.requested || (navigator as NavigatorWithConnection).connection?.saveData) {
      return;
    }
    this.requested = true;
    // Not awaited: a failed fetch is an ordinary chunk error and reaches the global handlers.
    void this.load();
  }
}
