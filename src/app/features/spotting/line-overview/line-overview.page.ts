import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from "@angular/core";

import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { injectIsBrowser } from "../../../core/composables/is-browser";
import { revalidateOnReturn } from "../../../core/routing/revalidate-on-return";
import { queryParamForWrite, writeQueryParams } from "../../../core/url-state/query-param.util";
import { resolveAdSlot } from "../../../core/ads/ads.config";
import { HlmBadge } from "../../../ui/badge/badge";
import { HlmButton } from "../../../ui/button/button";
import { HlmSkeleton } from "../../../ui/skeleton/skeleton";
import { RetryBannerComponent } from "../../../ui/retry-banner/retry-banner.component";
import { AdSlotComponent } from "../../../ui/ad-slot/ad-slot.component";
import { ToastService } from "../../../ui/toast/toast.service";
import { LineStatusBadge } from "../../../domain-ui/line-status-badge/line-status-badge";
import { VehicleStatus } from "../../../core/graphql/types";
import { SpottingFleetStore } from "../data/spotting-fleet.store";
import { SpottingLinesStore } from "../data/spotting-lines.store";
import { lineRouteOf } from "../data/spotting-route-patterns";
import { FleetSummaryComponent } from "./fleet-summary/fleet-summary.component";
import { LineStatusBoardComponent } from "./line-status-board/line-status-board.component";
import { LineSwitcherComponent } from "./line-switcher/line-switcher.component";
import {
  COLUMNS,
  DEFAULT_SORT_COLUMN,
  DEFAULT_SORT_DIRECTION,
  SortChange,
  SortColumn,
  SortDirection,
  VehicleListComponent,
} from "./vehicle-list/vehicle-list.component";
import { ReportSpottingButtonComponent } from "../report-spotting-button/report-spotting-button.component";

function isSortColumn(value: string | null): value is SortColumn {
  return COLUMNS.some((column) => column.key === value);
}

/**
 * /spotting/:lineId — a rail line's fleet, replacing the old app's in-component tab bar with a
 * real route per line (see the rewrite plan's routing rationale): the browser back button and
 * deep links now behave predictably, and an unrecognized line redirects with a toast instead of
 * silently showing nothing.
 */
@Component({
  selector: "app-line-overview",
  imports: [
    RouterLink,
    HlmBadge,
    HlmButton,
    HlmSkeleton,
    LineStatusBadge,
    FleetSummaryComponent,
    LineStatusBoardComponent,
    LineSwitcherComponent,
    VehicleListComponent,
    ReportSpottingButtonComponent,
    RetryBannerComponent,
    AdSlotComponent,
  ],
  template: `
    <div class="flex flex-col gap-6">
      <div class="flex items-center justify-between gap-2 sm:hidden">
        <app-report-spotting-button />
        <a [routerLink]="['/spotting', lineId(), 'details']" hlmBtn variant="outline" size="sm"
          >Details</a
        >
      </div>

      <nav class="hidden flex-wrap gap-2.5 sm:flex">
        @for (line of linesStore.lines(); track line.id) {
          <a
            [routerLink]="['/spotting', line.id]"
            [queryParamsHandling]="line.id === lineId() ? null : 'preserve'"
            hlmBadge
            [variant]="line.id === lineId() ? 'default' : 'outline'"
            [title]="line.displayName"
            class="px-4 py-2 text-sm"
          >
            {{ line.code }}
          </a>
        }
      </nav>

      <!-- top-[61px], not top-0: app-nav is sticky too now, and 61px is its own measured
                 height — sticking at top-0 here would fight it for the same top-of-viewport slot
                 instead of stacking directly beneath it. min-h-14 (not h-14): once scrolled, the
                 compact fleet summary below joins this row on desktop, and letting the row grow
                 (rather than clipping) if that ever needs to wrap is simpler than fighting for
                 horizontal space at every width. -->
      <div
        #stickyBar
        class="bg-background sticky top-[61px] z-20 -mx-4 flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2 sm:-mx-6 sm:px-6"
      >
        <app-line-switcher
          class="w-full sm:hidden"
          [lines]="linesStore.lines()"
          [currentLine]="_line()"
          (lineSelected)="onSwitchLine($event)"
        />

        @if (_line(); as line) {
          <!-- Desktop only (mobile keeps the fleet summary as its own row below the line
                         name, per the layout above) — the compact chips only join this line once
                         scrolled, replacing the full row that's scrolled out of view by then. -->
          <div class="hidden min-w-0 flex-1 flex-wrap items-center gap-3 sm:flex">
            <div class="flex shrink-0 items-center gap-3">
              <h1 class="text-xl font-semibold">{{ line.displayName }}</h1>
              <line-status-badge [status]="line.status" />
            </div>
            @if (_scrolled() && !_isAwaitingCurrentView()) {
              <app-fleet-summary
                [vehicleTypes]="_vehicleTypes()"
                [compact]="true"
                [activeStatus]="statusFilter()"
                (statusSelected)="statusFilter.set($event)"
              />
            }
          </div>
        }

        <div class="hidden shrink-0 items-center gap-2 sm:flex">
          <a [routerLink]="['/spotting', lineId(), 'details']" hlmBtn variant="outline" size="sm"
            >Details</a
          >
          <app-report-spotting-button />
        </div>
      </div>

      @if (vehicleTypesResource().hasError()) {
        <app-retry-banner
          [resource]="vehicleTypesResource()"
          message="Couldn't load this line's fleet."
        />
      } @else {
        <app-line-status-board
          [vehicleTypes]="_vehicleTypes()"
          [isLoading]="_isAwaitingCurrentView()"
        />

        @if (_isAwaitingCurrentView()) {
          <div hlmSkeleton class="h-24 w-full"></div>
        } @else {
          <app-fleet-summary
            #fleetSummaryAnchor
            class="fleet-summary-merge-anchor"
            [vehicleTypes]="_vehicleTypes()"
            [activeStatus]="statusFilter()"
            (statusSelected)="statusFilter.set($event)"
          />

          <div class="flex flex-col gap-6">
            @for (vehicleType of _vehicleTypes(); track vehicleType.id) {
              @if ($first) {
                <app-vehicle-list
                  [vehicleType]="vehicleType"
                  [statusFilter]="statusFilter()"
                  [sortColumn]="sortColumn()"
                  [sortDirection]="sortDirection()"
                  [stickyOffset]="vehicleListStickyTop()"
                  (statusSelected)="statusFilter.set($event)"
                  (sortChanged)="onSortChanged($event)"
                />
                <app-ad-slot
                  [slotId]="lineOverviewBetweenTypesSlotId"
                  [minHeightPx]="250"
                  [label]="'Advertisement'"
                />
              } @else {
                <!-- Every type below the first renders at the first idle moment after
                                 hydration, so the server HTML and the hydration pass carry the
                                 first roster only (a long fleet is 100+ vehicles) while in-page
                                 find still reaches every vehicle soon after load. Not "on
                                 viewport": its trigger adds 1.6 kB to the initial bundle for a
                                 list that idle renders a moment later anyway. -->
                @defer (on idle) {
                  <app-vehicle-list
                    [vehicleType]="vehicleType"
                    [statusFilter]="statusFilter()"
                    [sortColumn]="sortColumn()"
                    [sortDirection]="sortDirection()"
                    [stickyOffset]="vehicleListStickyTop()"
                    (statusSelected)="statusFilter.set($event)"
                    (sortChanged)="onSortChanged($event)"
                  />
                } @placeholder {
                  <div hlmSkeleton class="h-40 w-full rounded-xl"></div>
                }
              }
            }
          </div>
        }
      }
    </div>
  `,
})
export class LineOverviewPage {
  readonly lineId = input.required<string>();

  /** Ad unit between the first and second vehicle-type cards — a section break, never a row.
   * `undefined` (ads disabled / unconfigured) → `AdSlotComponent` renders zero DOM. */
  protected readonly lineOverviewBetweenTypesSlotId = resolveAdSlot("lineOverviewBetweenTypes");

  protected readonly linesStore = inject(SpottingLinesStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = injectIsBrowser();

  protected readonly _line = computed(() => this.linesStore.lineById(this.lineId()));
  /** Resets to "no filter" on every line change: a filter must not silently carry over and hide
   * vehicles on a line the user hasn't looked at yet. */
  protected readonly statusFilter = linkedSignal<string, VehicleStatus | null>({
    source: this.lineId,
    computation: () => null,
  });

  private readonly queryParamMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  /** Sort state for every vehicle-type table on this line, all kept in lockstep — see
   * VehicleListComponent's own doc comment on `sortColumn`/`sortDirection`. Derived from the
   * `sort`/`dir` query params (the URL is the only source of truth), so a sorted view is
   * deep-linkable, survives a reload and follows back/forward and the nav chips' `preserve`/reset
   * handling. A missing or unrecognized value reads as the default, which is what makes "no query
   * params" and "the default sort" the same state. SSR-safe: pure param parsing. `onSortChanged`
   * is the write half. */
  protected readonly sortColumn = computed<SortColumn>(() => {
    const sort = this.queryParamMap().get("sort");
    return isSortColumn(sort) ? sort : DEFAULT_SORT_COLUMN;
  });
  protected readonly sortDirection = computed<SortDirection>(() =>
    this.queryParamMap().get("dir") === "desc" ? "desc" : DEFAULT_SORT_DIRECTION,
  );

  private readonly fleetStore = inject(SpottingFleetStore);

  /** This line's fleet read, shared with the details and vehicle pages (see `SpottingFleetStore`). */
  protected readonly vehicleTypesResource = computed(() => this.fleetStore.forLine(this.lineId()));

  protected readonly _vehicleTypes = computed(
    () => this.vehicleTypesResource().data()?.vehicleTypes ?? [],
  );

  /** Whether the stat cards / Total chip row should show skeletons instead of real (or
   * zeroed-out) values — deliberately *not* `vehicleTypesResource().isLoading()`: that only
   * ever reports `true` for a resource's very first fetch (see `graphqlResource`'s own
   * doc comment), so it stays `false` on every later fetch too, e.g. a reload or a retry after
   * a failure. Gating on that left the stat cards briefly rendering `0`/`—`
   * (computed from an empty `_vehicleTypes()`) rather than skeletons whenever the resource
   * hadn't ever-loaded-before but also wasn't in its very first fetch. `resource.data()`
   * is `undefined` until the shown line's fleet has loaded (another line is another resource
   * in `SpottingFleetStore`), so checking for its absence — same pattern as the
   * vehicle-spotting grid's `isAwaitingCurrentView` — is what actually tracks "no data for
   * what's currently asked for yet", not just "has this resource ever loaded before". */
  protected readonly _isAwaitingCurrentView = computed(
    () => !this.vehicleTypesResource().data() && !this.vehicleTypesResource().hasError(),
  );

  /** Drives the desktop fleet-summary merge into the sticky line-name row (see the template) —
   * true once the *original*, full fleet-summary row (below) has scrolled up behind the sticky
   * bars above it, not just "the page has scrolled at all". Measured via IntersectionObserver
   * against `fleetSummaryAnchor` rather than a scrollY threshold, so it stays correct regardless
   * of how tall the page above that row happens to be for a given line. */
  private readonly fleetSummaryAnchor = viewChild("fleetSummaryAnchor", { read: ElementRef });
  protected readonly _scrolled = signal(false);
  private summaryObserver: IntersectionObserver | undefined;

  /** This sticky bar's own real rendered height — it's `min-h-14`, not a fixed `h-14`, so it
   * grows (e.g. once the compact fleet summary joins it, or the Details/Add-a-Spotting-Entry
   * buttons wrap on a narrower desktop width) beyond the 56px a fixed height would guarantee.
   * Every *other* sticky bar stacked below this one needs to offset by however tall this one
   * actually is right now, not a guessed constant — a stale guess is exactly what silently
   * clipped vehicle-list's own sticky header behind this bar whenever it grew past 56px. */
  private readonly stickyBar = viewChild("stickyBar", { read: ElementRef });
  protected readonly stickyBarHeight = signal(56);
  protected readonly vehicleListStickyTop = computed(() => 61 + this.stickyBarHeight());
  private stickyBarObserver: ResizeObserver | undefined;

  constructor() {
    // Revalidate silently on return; the keep-alive page retains its existing data.
    revalidateOnReturn(lineRouteOf(this.lineId), () =>
      this.fleetStore.refreshIfStale(this.lineId()),
    );
    // The fleet read of a line this page starts to show (its first, or another one) may already be
    // in the store and old: show it at once and ask again behind it.
    effect(() => this.fleetStore.refreshIfStale(this.lineId()));

    // Top rootMargin = vehicle-list's own sticky offset (nav + this page's sticky row,
    // *measured*, not guessed — see stickyBarHeight above). That shifts the observer's
    // effective viewport up by exactly the sticky bars' real height, so "not intersecting"
    // fires precisely when the anchor scrolls up behind them, not merely off the top of the
    // *visual* viewport. Re-creates the observer whenever that offset itself changes (e.g.
    // the sticky row wraps to a second line), since rootMargin can't be updated in place.
    effect(() => {
      const anchorRef = this.fleetSummaryAnchor();
      const stickyTop = this.vehicleListStickyTop();
      this.summaryObserver?.disconnect();
      this.summaryObserver = undefined;
      if (!anchorRef || typeof IntersectionObserver === "undefined") {
        return;
      }
      // Hydration can occasionally leave this query pointing at a since-replaced node — a
      // disconnected element always measures as an empty rect, which reads as "scrolled
      // past" even at the very top of the page. By the time this effect runs, the real
      // element already exists in the document, so fall back to a plain lookup by the same
      // marker class rather than trusting a stale ElementRef.
      const anchor = anchorRef.nativeElement.isConnected
        ? anchorRef.nativeElement
        : document.querySelector<HTMLElement>(".fleet-summary-merge-anchor");
      if (!anchor) {
        return;
      }
      const observer = new IntersectionObserver(
        ([entry]) => {
          // Guard against IntersectionObserver's own first callback, which fires the
          // instant `.observe()` is called and can catch the anchor before it has real
          // layout yet (a 0×0 boundingClientRect) — that reports as "not intersecting"
          // regardless of where the element actually ends up, which permanently flipped
          // `_scrolled` to true on page load, before any real scrolling, every time.
          // Only a genuinely measured (non-zero) rect is trustworthy.
          const rect = entry.boundingClientRect;
          if (rect.width === 0 && rect.height === 0) {
            return;
          }
          this._scrolled.set(!entry.isIntersecting);
        },
        { rootMargin: `-${stickyTop}px 0px 0px 0px` },
      );
      observer.observe(anchor);
      this.summaryObserver = observer;
    });
    this.destroyRef.onDestroy(() => this.summaryObserver?.disconnect());

    effect(() => {
      const barRef = this.stickyBar();
      this.stickyBarObserver?.disconnect();
      this.stickyBarObserver = undefined;
      if (!barRef || typeof ResizeObserver === "undefined") {
        return;
      }
      const observer = new ResizeObserver(([entry]) => {
        const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        if (height > 0) {
          this.stickyBarHeight.set(height);
        }
      });
      observer.observe(barRef.nativeElement);
      this.stickyBarObserver = observer;
    });
    this.destroyRef.onDestroy(() => this.stickyBarObserver?.disconnect());

    effect(() => {
      if (this.linesStore.isLoading() || this.linesStore.lines().length === 0) {
        return;
      }
      if (!this._line() && this.isBrowser) {
        // Browser-only: triggering this navigate() during SSR (a stale/bad direct link)
        // hangs the whole SSR render entirely rather than producing the redirect — a real
        // bug in how a *reactive*, post-initial-render navigation interacts with
        // Angular's SSR redirect handling (unlike the router's own bare `/spotting` →
        // first-line redirect, which fires before any content renders and works fine).
        // Deferring to the client means a direct hit on a stale link renders blank during
        // SSR and redirects immediately on hydration instead of hanging indefinitely.
        // untracked: toast.error() reads, then rewrites, the toast list. Tracked, that write
        // re-runs this effect, which raises another toast, forever — the tab freezes solid.
        untracked(() => {
          const fallback = this.linesStore.firstLineId();
          this.toast.error("Line not found", "Showing the first available line instead.");
          if (fallback) {
            this.router.navigate(["/spotting", fallback], { replaceUrl: true });
          }
        });
      }
    });
  }

  /** Signal → URL: writes a user-driven sort change into `sort`/`dir`, omitting whichever half
   * matches the default so a default sort never shows in the URL, and replacing the history entry
   * so column clicks don't pile up back-button stops. `sortColumn`/`sortDirection` follow once the
   * navigation lands. Browser-only (`writeQueryParams`' guard), like the not-found redirect above. */
  protected onSortChanged(change: SortChange): void {
    writeQueryParams(
      this.router,
      this.route,
      {
        sort: queryParamForWrite(change.column, DEFAULT_SORT_COLUMN),
        dir: queryParamForWrite(change.direction, DEFAULT_SORT_DIRECTION),
      },
      this.isBrowser,
    );
  }

  protected onSwitchLine(lineId: string): void {
    // Re-selecting the line already showing resets the sort back to default (see the desktop
    // nav chips' own `queryParamsHandling` for the same rule) — dropping the query params here
    // is what makes that happen, same as the mobile switcher's own not-preserving-by-default
    // navigate. Switching to a genuinely different line preserves them instead, so the sort
    // carries over rather than silently reverting.
    this.router.navigate(
      ["/spotting", lineId],
      lineId === this.lineId() ? {} : { queryParamsHandling: "preserve" },
    );
  }
}
