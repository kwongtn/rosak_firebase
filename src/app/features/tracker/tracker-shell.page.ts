import { NgTemplateOutlet } from "@angular/common";
import {
  Component,
  ElementRef,
  ErrorHandler,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { NewVersionService } from "../../core/version/new-version.service";
import { OsmCredit } from "../../domain-ui/osm-credit/osm-credit";
import { ErrorBoxComponent } from "../../ui/error-box/error-box";
import { DataGovCreditComponent } from "./data-gov-credit/data-gov-credit.component";
import { GtfsRealtimeService } from "./data/gtfs-realtime.service";
import { GtfsStaticService } from "./data/gtfs-static.service";
import { TrackerMapComponent } from "./map/tracker-map.component";
import { TrackerMapSkeletonComponent } from "./map/tracker-map-skeleton.component";
import { StatusCardComponent } from "./status-card/status-card.component";
import { MobileLayerSheetComponent } from "./status-card/mobile-layer-sheet.component";
import { CompactNavComponent } from "../../shell/compact-nav/compact-nav.component";

/**
 * /tracker — full-bleed live vehicle map. Ported from tracker.component.ts, but with a real
 * `ngOnDestroy` that actually stops realtime polling (the old app's `ngOnInit`/`ngOnDestroy`
 * bodies were both fully commented out — see Known Quirks in tracker.md — so navigating away
 * left every active feed's `setInterval` running in the background indefinitely).
 *
 * Keeps a compact floating nav (the shared <app-compact-nav>) rather than the full-width
 * <app-nav> used by /spotting, /profile and /about — a full-width bar would eat into the
 * full-bleed map for no benefit here. The nav is told this *is* the Tracker module, so it never
 * lists "Tracker" as a selectable option (the current module is already shown in the pill's
 * brand/logo trigger).
 */
@Component({
  selector: "app-tracker-shell",
  imports: [
    TrackerMapComponent,
    TrackerMapSkeletonComponent,
    StatusCardComponent,
    MobileLayerSheetComponent,
    CompactNavComponent,
    ErrorBoxComponent,
    NgTemplateOutlet,
    OsmCredit,
    DataGovCreditComponent,
  ],
  template: `
    <div class="relative h-screen w-screen overflow-hidden">
      <app-compact-nav currentModulePath="/tracker" currentModuleLabel="Tracker" />

      <!-- The map is the one part of this page the server cannot render (WebGL), so it is
           deferred: the server sends the nav, the layer card and the skeleton below, and the
           L7/Mapbox code arrives in its own chunk once the page is running in the browser. A
           defer block never renders its content on the server, so nothing else is needed to
           keep L7 off it.
           Once created, the map component is ALWAYS rendered at full size. L7/Mapbox measures its
           container at init time, so hiding it (display:none / @if) during init leaves the
           scene sized 0x0 — it then renders as a small box in the corner and the path
           projection is offset. Instead we keep the map visible underneath and overlay the
           skeleton *on top* (higher z-index, non-interactive) until the map emits ready. -->
      @defer (on immediate) {
        <app-tracker-map class="absolute inset-0" (mapReady)="mapReady.set(true)" />
      } @error {
        <!-- A defer block whose chunk cannot load (a dropped connection, or a tab left open across a
             deploy) shows nothing by itself, so without this the skeleton would say "Loading map…"
             for ever. With an @error block Angular reports nothing to the ErrorHandler either, so
             the page does (see loadError below). It sits at the bottom: clear of the layer card
             (top-right, 60vh tall) and, below sm:, above the layer sheet's bar. -->
        <div #loadError class="absolute inset-x-3 bottom-16 mx-auto max-w-sm">
          <app-error-box
            class="block"
            title="The map didn't load"
            message="Check your connection, then try again."
            [showRetry]="true"
            (retry)="reload()"
          />
        </div>
      }
      @if (!mapReady() && !loadError()) {
        <div class="absolute inset-0 z-20 pointer-events-none">
          <app-tracker-map-skeleton class="absolute inset-0" />
        </div>
      }
      <!-- Licence duties, shown on the map itself because the map library draws no attribution:
           the base map and the railway line are OpenStreetMap data, and the stops and the vehicles
           are data.gov.my's (while any stops or realtime layer is on). From sm: up the box sits
           above the map library's logo; below sm: the layer sheet holds it above its bar, whose
           height varies. -->
      <ng-template #mapCredits>
        <div
          class="bg-background/90 pointer-events-auto inline-flex max-w-full flex-col items-start rounded-md px-2 py-1"
          data-testid="map-credits"
        >
          <osm-credit />
          @if (dataGovShown()) {
            <app-data-gov-credit />
          }
        </div>
      </ng-template>
      @if (!loadError()) {
        <div class="pointer-events-none absolute right-2 bottom-10 left-2 z-10 hidden sm:block">
          <ng-container [ngTemplateOutlet]="mapCredits" />
        </div>
      }
      <div class="absolute top-3 right-3 z-10">
        <app-status-card />
      </div>
      <app-mobile-layer-sheet>
        @if (!loadError()) {
          <ng-container [ngTemplateOutlet]="mapCredits" />
        }
      </app-mobile-layer-sheet>
    </div>
  `,
})
export class TrackerShellPage implements OnDestroy {
  private readonly gtfsRealtime = inject(GtfsRealtimeService);
  private readonly gtfsStatic = inject(GtfsStaticService);
  private readonly newVersion = inject(NewVersionService);
  private readonly errorHandler = inject(ErrorHandler);

  /** Tracks whether the map has finished initializing (L7 scene + Mapbox + first data fetch).
   * Used to show a skeleton placeholder during initial load for better perceived performance. */
  protected readonly mapReady = signal(false);

  /** The error block's element: it exists only once the deferred map chunk failed to load, which
   * is the one signal a template has for that (a defer block has no error output). */
  protected readonly loadError = viewChild<ElementRef<HTMLElement>>("loadError");

  /** Whether any data.gov.my layer is on: a stops layer or a realtime vehicle feed. */
  protected readonly dataGovShown = computed(
    () =>
      Object.keys(this.gtfsStatic.sources()).length > 0 ||
      Object.keys(this.gtfsRealtime.sources()).length > 0,
  );

  /** GtfsRealtimeService is root-provided — it (and its RtSources) outlive this component
   * across navigations. Resuming here (a no-op the very first time, since nothing's applied
   * yet) is what makes returning to /tracker fetch immediately rather than silently sitting on
   * whatever stale data/countdown was showing when `ngOnDestroy` paused everything below. */
  constructor() {
    this.gtfsRealtime.resumeAll();
    // A defer block does not expose why its chunk failed, and with an `@error` block Angular
    // reports nothing, so this is the one signal the team gets. The app's handler files it with
    // Sentry; a template cannot do that itself.
    effect(() => {
      if (this.loadError()) {
        this.errorHandler.handleError(new Error("The tracker map chunk failed to load"));
      }
    });
  }

  ngOnDestroy(): void {
    this.gtfsRealtime.pauseAll();
  }

  /** Clears the service worker's caches and reloads, as the "update available" button does: the
   * usual cause is a chunk a deploy has replaced. Offline it only says so. */
  protected reload(): void {
    void this.newVersion.reloadForNewVersion();
  }
}
