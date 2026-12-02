import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";

import { Router, RouterLink } from "@angular/router";
import { injectIsBrowser } from "../../../core/composables/is-browser";
import { klDateKey } from "../../../core/time/kl-date";
import { graphqlResource } from "../../../core/graphql/graphql-client";
import { revalidateOnReturn } from "../../../core/routing/revalidate-on-return";
import { detailsRouteOf } from "../data/spotting-route-patterns";
import { observeHeight } from "../../../core/dom/observe-height";
import { HlmBadge } from "../../../ui/badge/badge";
import { HlmButton } from "../../../ui/button/button";
import { HlmSkeleton } from "../../../ui/skeleton/skeleton";
import { RetryBannerComponent } from "../../../ui/retry-banner/retry-banner.component";
import { LineStatusBadge } from "../../../domain-ui/line-status-badge/line-status-badge";
import { VehicleStatus } from "../../../core/graphql/types";
import { SpottingFleetStore } from "../data/spotting-fleet.store";
import { SpottingLinesStore } from "../data/spotting-lines.store";
import {
  LINE_SPOTTING_BOUNDS_QUERY,
  LineSpottingBoundsQueryData,
  LineSpottingBoundsQueryVars,
} from "../data/spotting.queries";
import { FleetSummaryComponent } from "../line-overview/fleet-summary/fleet-summary.component";
import { VehicleSpottingGridComponent } from "./vehicle-spotting-grid/vehicle-spotting-grid.component";
import { StationAssetsSectionComponent } from "./station-assets-section/station-assets-section.component";
import { VehicleStatusTrendComponent } from "./vehicle-status-trend/vehicle-status-trend.component";
import { SituasiSectionComponent } from "./situasi-section/situasi-section.component";
import { InsidenSectionComponent } from "./insiden-section/insiden-section.component";
import { InfoPopover, type InfoPopoverLink } from "../../../ui/info-popover/info-popover";
import { fleetCountChips } from "../data/fleet-counts.util";
import {
  metricDoc,
  renderMethodologyCopy,
} from "../../../core/methodology/methodology-render.util";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronLeft } from "@ng-icons/lucide";

/** How far back to look for the earliest month with any real data — generous rather than exact;
 * a line whose actual history starts later than this just reports every earlier month as having
 * no data too, which still correctly greys out "back" once there's truly nothing further. */
const BOUNDS_FLOOR = "2015-01-01";

/** The four /details tabs, in display order. Ids mirror the optional `tab` URL segment
 * (e.g. /spotting/L1/details/situasi); the "spotting" tab is the canonical bare
 * /spotting/:lineId/details URL with NO segment — see `onTabSelected`. */
const LINE_DETAILS_TABS = [
  { id: "spotting", label: "Spotting" },
  { id: "assets", label: "Assets" },
  { id: "situasi", label: "Situasi" },
  { id: "insiden", label: "Insiden" },
] as const;

type LineDetailsTabId = (typeof LINE_DETAILS_TABS)[number]["id"];

function isLineDetailsTabId(value: string | undefined): value is LineDetailsTabId {
  return value != null && LINE_DETAILS_TABS.some((tab) => tab.id === value);
}

function firstOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function addMonths(date: Date, delta: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1));
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const MONTH_ONLY_LABEL = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

/** How many months the grid shows at once — see WINDOW_SIZE's own use below for why the window
 * (not a single month) is what "1mo"/"3mo" actually shift. */
const WINDOW_SIZE = 3;

/**
 * /spotting/:lineId/details — a line's own analytics page, as four URL-reflected tabs (the `tab`
 * route segment, optional: /details alone IS the Spotting tab). Spotting holds the key fleet
 * numbers and the vehicle × date spotting-intensity grid (a rolling WINDOW_SIZE-month window,
 * navigable by 1 or 3 months); Assets holds station-level assets (lifts/escalators — see
 * StationAssetsSectionComponent's own doc comment for exactly what that is and isn't yet);
 * Situasi holds line-tagged submitted links (with the submit-link sheet) and Insiden holds
 * line-tagged incidents — the latter two poll for fresh data on their own cadence.
 *
 * Tab switching is a real route navigation (default RouteReuseStrategy keeps THIS component
 * instance alive between /details and /details/:tab because the matcher in spotting.routes.ts
 * makes them one route — see optional-param-matcher.ts's doc comment), so no resource is
 * refetched or destroyed when a tab flips; the panes simply mount/unmount via @if.
 */
@Component({
  selector: "app-line-details",
  imports: [
    RouterLink,
    HlmBadge,
    HlmButton,
    HlmSkeleton,
    RetryBannerComponent,
    LineStatusBadge,
    FleetSummaryComponent,
    VehicleSpottingGridComponent,
    StationAssetsSectionComponent,
    VehicleStatusTrendComponent,
    SituasiSectionComponent,
    InsidenSectionComponent,
    InfoPopover,
    NgIcon,
  ],
  providers: [provideIcons({ lucideChevronLeft })],
  template: `
    <div class="flex flex-col gap-6">
      <!-- top-[61px], matching line-overview's own sticky row: app-nav is 61px tall and
                 sticky too, so this stacks directly beneath it rather than fighting it for the
                 same slot. -mx-4/px-4 (sm:-mx-6/px-6): bleeds to the full page-content width so
                 the sticky background doesn't show the page's own side padding as gaps. Sticky on
                 md+ and the mobile Spotting tab; static (scrolls away) on the mobile other tabs;
                 slides up (-translate-y-full) once the Key Line Data chips hand off to the activity
                 bar. -->
      <div
        #titleBar
        data-testid="details-title-bar"
        class="bg-background z-40 -mx-4 flex flex-col gap-3 px-4 py-2 transition-transform duration-200 motion-reduce:transition-none sm:-mx-6 sm:px-6"
        [class]="titleBarStateClass()"
        [attr.inert]="titleBarHandedOff() ? '' : null"
        [attr.aria-hidden]="titleBarHandedOff() ? 'true' : null"
      >
        @if (_line(); as line) {
          <a
            data-testid="details-back-link"
            [routerLink]="['/spotting', lineId()]"
            class="text-muted-foreground hover:text-foreground w-fit text-sm hover:underline"
          >
            ← Back to {{ line.code }}
          </a>
          <div class="flex flex-wrap items-center gap-3">
            <h1 class="text-2xl font-bold">{{ line.displayName }} — Details</h1>
            <line-status-badge [status]="line.status" />
            <!-- Mirrors line-overview's own merge-on-scroll: once the full Key Line
                             Data chips (below) have scrolled up behind this bar on md+, a compact copy
                             joins the title instead of losing the summary entirely — on mobile this bar
                             slides away instead and the activity bar's chip carries the summary. -->
            @if (_scrolled() && !vehicleTypesResource().isLoading()) {
              <app-fleet-summary
                class="max-md:hidden"
                [vehicleTypes]="_vehicleTypes()"
                [compact]="true"
                [activeStatus]="statusFilter()"
                (statusSelected)="statusFilter.set($event)"
              />
            }
          </div>
        }
      </div>

      <!-- Tab bar — deliberately NOT sticky: only the title bar sticks, this row scrolls
                 away with the page content like any other adornment under it. -->
      <nav class="flex flex-wrap gap-2.5">
        @for (tab of tabs; track tab.id) {
          <button
            type="button"
            hlmBadge
            [variant]="activeTab() === tab.id ? 'default' : 'outline'"
            class="cursor-pointer px-4 py-2 text-sm"
            (click)="onTabSelected(tab.id)"
          >
            {{ tab.label }}
          </button>
        }
      </nav>

      @if (activeTab() === "spotting") {
        @if (vehicleTypesResource().isLoading()) {
          <div hlmSkeleton class="h-24 w-full"></div>
        } @else if (vehicleTypesResource().hasError()) {
          <app-retry-banner
            [resource]="vehicleTypesResource()"
            message="Couldn't load this line's fleet."
          />
        } @else {
          <section class="flex flex-col gap-3">
            <h2 class="text-lg font-semibold">Key Line Data</h2>
            <app-fleet-summary
              #fleetSummaryAnchor
              class="line-details-fleet-summary-anchor"
              [vehicleTypes]="_vehicleTypes()"
              [activeStatus]="statusFilter()"
              (statusSelected)="statusFilter.set($event)"
            />
            <app-vehicle-status-trend [lineId]="lineId()" />
          </section>

          <section class="flex flex-col gap-3">
            <div
              #activityControls
              data-testid="details-activity-bar"
              class="bg-background sticky z-30 -mx-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2 sm:-mx-6 sm:px-6"
              [style.top.px]="activityBarTop()"
            >
              <div class="flex flex-wrap items-center gap-2">
                @if (_line(); as line) {
                  <a
                    data-testid="details-back-chevron"
                    [routerLink]="['/spotting', lineId()]"
                    [attr.aria-label]="'Back to ' + line.code"
                    class="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-7 min-w-0 shrink-0 items-center justify-center overflow-hidden rounded-full transition-all duration-200 motion-reduce:transition-none md:hidden"
                    [class.w-0]="!titleBarHandedOff()"
                    [class.w-7]="titleBarHandedOff()"
                    [class.-mr-2]="!titleBarHandedOff()"
                    [class.opacity-0]="!titleBarHandedOff()"
                    [class.-translate-x-2]="!titleBarHandedOff()"
                    [attr.inert]="titleBarHandedOff() ? null : ''"
                    [attr.aria-hidden]="titleBarHandedOff() ? null : 'true'"
                  >
                    <ng-icon name="lucideChevronLeft" class="size-4" aria-hidden="true" />
                  </a>
                }
                <h2 class="text-lg font-semibold" data-testid="details-activity-title">
                  @if (_line(); as line) {
                    <span
                      data-testid="details-activity-line-code"
                      class="md:hidden"
                      [class.hidden]="!titleBarHandedOff()"
                    >
                      {{ line.code }} - Spotting Activity
                    </span>
                  }
                  <span
                    data-testid="details-activity-title-plain"
                    [class.hidden]="titleBarHandedOff()"
                  >
                    Spotting Activity
                  </span>
                </h2>
                @if (_line(); as line) {
                  <div
                    data-testid="details-activity-identity"
                    class="flex flex-wrap items-center gap-2 md:hidden"
                    [class.hidden]="!titleBarHandedOff()"
                  >
                    <line-status-badge [status]="line.status" />
                    @if (inServiceChip(); as chip) {
                      @if (chip.count > 0) {
                        <app-info-popover
                          [showIcon]="false"
                          align="start"
                          testId="details-in-service-tooltip"
                          label="In Service"
                          [content]="inServiceDoc()"
                          [link]="inServiceLink()"
                          [extraTpl]="inServiceBreakdown"
                          triggerClasses="rounded-full border px-2 py-0.5 text-xs bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900"
                        >
                          {{ chip.count }}/{{ _totalCount() }} In Service
                        </app-info-popover>
                        <ng-template #inServiceBreakdown>
                          <ul
                            class="border-border mt-2.5 flex flex-col gap-1 border-t pt-2.5"
                            data-testid="details-in-service-breakdown"
                          >
                            @for (bc of fleetChips(); track bc.key) {
                              <li class="flex items-center justify-between gap-3">
                                <span>{{ bc.label }}</span>
                                <span class="text-muted-foreground tabular-nums">{{
                                  bc.count
                                }}</span>
                              </li>
                            }
                          </ul>
                        </ng-template>
                      }
                    }
                  </div>
                }
              </div>
              <div
                class="ml-auto flex flex-wrap items-center justify-end gap-1.5"
                data-testid="details-month-nav"
              >
                <button
                  hlmBtn
                  variant="outline"
                  size="sm"
                  [disabled]="!canGoBack(3)"
                  (click)="shiftMonths(-3)"
                >
                  «« 3mo
                </button>
                <button
                  hlmBtn
                  variant="outline"
                  size="sm"
                  [disabled]="!canGoBack(1)"
                  (click)="shiftMonths(-1)"
                >
                  « 1mo
                </button>
                <span class="min-w-40 text-center text-sm font-medium">{{ windowLabel() }}</span>
                <button
                  hlmBtn
                  variant="outline"
                  size="sm"
                  [disabled]="!canGoForward(1)"
                  (click)="shiftMonths(1)"
                >
                  1mo »
                </button>
                <button
                  hlmBtn
                  variant="outline"
                  size="sm"
                  [disabled]="!canGoForward(3)"
                  (click)="shiftMonths(3)"
                >
                  3mo »»
                </button>
              </div>
            </div>
            <app-vehicle-spotting-grid
              [lineId]="lineId()"
              [vehicleTypes]="_vehicleTypes()"
              [months]="windowMonths()"
              [statusFilter]="statusFilter()"
              [stickyOffset]="gridStickyOffset()"
            />
          </section>
        }
      } @else if (activeTab() === "assets") {
        <app-station-assets-section [lineId]="lineId()" [stickyOffset]="assetsStickyOffset()" />
      } @else if (activeTab() === "situasi") {
        <app-situasi-section [lineId]="lineId()" />
      } @else if (activeTab() === "insiden") {
        <app-insiden-section [lineId]="lineId()" />
      }
    </div>
  `,
})
export class LineDetailsPage {
  readonly lineId = input.required<string>();

  /** The optional `tab` route segment — absent on /spotting/:lineId/details (which is the
   * canonical Spotting URL), "assets" | "situasi" | "insiden" when one is chosen. Bound via
   * withComponentInputBinding; the matcher route keeps this instance alive across changes. */
  readonly tab = input<string | undefined>(undefined, { alias: "tab" });

  /** app-nav's own measured height — same constant line-overview.page.ts hardcodes as
   * `top-[61px]`. Every sticky layer on this page stacks below it. */
  protected readonly NAV_HEIGHT = 61;

  protected readonly tabs = LINE_DETAILS_TABS;

  /** Which tab's pane is visible. Unknown/absent values fall back to "spotting" (the canonical
   * bare URL) rather than redirecting — an unrecognized segment still shows the default pane. */
  protected readonly activeTab = computed<LineDetailsTabId>(() => {
    const tab = this.tab();
    return isLineDetailsTabId(tab) ? tab : "spotting";
  });

  protected readonly linesStore = inject(SpottingLinesStore);
  protected readonly _line = computed(() => this.linesStore.lineById(this.lineId()));
  protected readonly statusFilter = signal<VehicleStatus | null>(null);

  private readonly router = inject(Router);

  private readonly fleetStore = inject(SpottingFleetStore);

  /** This line's fleet read, shared with the overview and vehicle pages (see `SpottingFleetStore`). */
  protected readonly vehicleTypesResource = computed(() => this.fleetStore.forLine(this.lineId()));
  protected readonly _vehicleTypes = computed(
    () => this.vehicleTypesResource().data()?.vehicleTypes ?? [],
  );

  /** The title bar's own real height (not including NAV_HEIGHT) — the activity controls bar
   * stacked below it offsets by NAV_HEIGHT + this, measured rather than guessed for the same
   * reason as line-overview's own sticky bar (see its own doc comment): this row grows once
   * the compact fleet-summary chips join it on scroll. */
  private readonly titleBar = viewChild("titleBar", { read: ElementRef });
  protected readonly titleBarHeight = signal(0);

  /** The "Spotting Activity" heading + month-nav controls bar's own height — the grid's own
   * sticky header stacks directly beneath this one, at NAV_HEIGHT + titleBarHeight + this.
   * Only mounted while the Spotting pane is active (observeHeight handles the absent case:
   * it disconnects and re-observes when the element returns on tab switch back). */
  private readonly activityControls = viewChild("activityControls", { read: ElementRef });
  protected readonly activityControlsHeight = signal(0);

  private readonly isBrowser = injectIsBrowser();

  /** True below 768px. Initialised synchronously from the real viewport so the very first render
   * already picks the right branch — browser-guarded and SSR-safe with default false. */
  protected readonly isNarrow = signal(
    this.isBrowser && typeof window.matchMedia === "function"
      ? !window.matchMedia("(min-width: 768px)").matches
      : false,
  );

  /** True while the mobile title bar should be the pinned header on the Spotting tab — until the
   * Key Line Data chips scroll away and the activity bar takes over (the "handoff"). */
  protected readonly titleBarHandedOff = computed(
    () => this.isNarrow() && this.activeTab() === "spotting" && this._scrolled(),
  );

  /** Position/state classes for the title bar: sticky on md+ and the mobile Spotting tab; static
   * (scrolls away with the page) on the mobile other tabs; slides up behind the nav once the
   * chips hand off to the activity bar. */
  protected readonly titleBarStateClass = computed(() => {
    const sticky =
      this.isNarrow() && this.activeTab() !== "spotting" ? "static" : "sticky top-[61px]";
    return this.titleBarHandedOff() ? `${sticky} -translate-y-full` : sticky;
  });

  protected readonly activityBarTop = computed(
    () => this.NAV_HEIGHT + (this.isNarrow() && this._scrolled() ? 0 : this.titleBarHeight()),
  );

  protected readonly gridStickyOffset = computed(
    () => this.activityBarTop() + this.activityControlsHeight(),
  );

  protected readonly assetsStickyOffset = computed(
    () => this.NAV_HEIGHT + (this.isNarrow() ? 0 : this.titleBarHeight()),
  );

  protected readonly fleetChips = computed(() => fleetCountChips(this._vehicleTypes()));
  protected readonly inServiceChip = computed(() =>
    this.fleetChips().find((c) => c.key === "IN_SERVICE"),
  );
  protected readonly _totalCount = computed(() => this.fleetChips()[0]?.count ?? 0);
  protected readonly inServiceDoc = computed(() =>
    renderMethodologyCopy(metricDoc("fleet.in-service-share").definition),
  );
  protected readonly inServiceLink = computed<InfoPopoverLink>(() => ({
    text: "How this is counted",
    routerLink: "/methodology",
    fragment: "line-status",
  }));
  /** True once the full Key Line Data chips (below the title bar) have scrolled up behind it —
   * same IntersectionObserver-against-a-measured-rootMargin approach as line-overview.page.ts's
   * own `_scrolled`, see its doc comment for the full reasoning. */
  private readonly fleetSummaryAnchor = viewChild("fleetSummaryAnchor", { read: ElementRef });
  protected readonly _scrolled = signal(false);
  private summaryObserver: IntersectionObserver | undefined;

  // UTC midnight of the Kuala Lumpur day, which is what firstOfMonth's UTC getters read.
  private readonly _today = firstOfMonth(new Date(klDateKey()));
  /** The most recent month in the visible window — the other WINDOW_SIZE-1 months are derived
   * from this one, so shifting the window is just moving this single value. Defaults to the
   * current month, giving a 3-month window ending "now" (the requested default) rather than
   * one bare month. */
  protected readonly windowEndMonth = signal(this._today);
  protected readonly windowMonths = computed(() =>
    Array.from({ length: WINDOW_SIZE }, (_, i) =>
      addMonths(this.windowEndMonth(), i - (WINDOW_SIZE - 1)),
    ),
  );

  private readonly boundsResource = graphqlResource<
    LineSpottingBoundsQueryData,
    LineSpottingBoundsQueryVars
  >(() => ({
    query: LINE_SPOTTING_BOUNDS_QUERY,
    variables: { lineId: this.lineId(), start: BOUNDS_FLOOR, end: dateOf(this._today) },
  }));

  /** January of the earliest year with any real data (the bounds query is yearly) — `null` while
   * that's still loading/unknown, in which case the "back" buttons stay enabled rather than
   * guessing wrong in either direction. */
  private readonly _earliestMonthKey = computed<string | null>(() => {
    const rows = this.boundsResource.data()?.lines[0]?.vehicleSpottingTrends ?? [];
    if (rows.length === 0) {
      return null;
    }
    const earliest = rows.reduce((min, r) => (r.dateKey < min ? r.dateKey : min), rows[0].dateKey);
    return `${earliest.slice(0, 4)}-01`;
  });

  /** e.g. "Jun – Aug 2026" when the window sits in one year, "Nov 2025 – Jan 2026" when it
   * spans two — only naming the year once when it'd otherwise just repeat itself. */
  protected readonly windowLabel = computed(() => {
    const months = this.windowMonths();
    const start = months[0];
    const end = months[months.length - 1];
    const startLabel =
      start.getUTCFullYear() === end.getUTCFullYear()
        ? MONTH_ONLY_LABEL.format(start)
        : MONTH_LABEL.format(start);
    return `${startLabel} – ${MONTH_LABEL.format(end)}`;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    // Keep-alive retains stale data, so silently revalidate when the details route is re-entered.
    revalidateOnReturn(detailsRouteOf(this.lineId), () => {
      this.fleetStore.refreshIfStale(this.lineId());
      this.boundsResource.reload();
    });
    // The fleet read of a line this page starts to show (its first, or another one) may already be
    // in the store and old: show it at once and ask again behind it.
    effect(() => this.fleetStore.refreshIfStale(this.lineId()));

    observeHeight(this.titleBar, (h) => this.titleBarHeight.set(h));
    observeHeight(this.activityControls, (h) => this.activityControlsHeight.set(h));

    // Keep isNarrow live across viewport resizes/rotations
    if (this.isBrowser && typeof window.matchMedia === "function") {
      const mediaQuery = window.matchMedia("(min-width: 768px)");
      const onChange = (event: MediaQueryListEvent) => this.isNarrow.set(!event.matches);
      mediaQuery.addEventListener("change", onChange);
      destroyRef.onDestroy(() => mediaQuery.removeEventListener("change", onChange));
    }

    effect(() => {
      const anchorRef = this.fleetSummaryAnchor();
      const stickyTop = this.NAV_HEIGHT + this.titleBarHeight();
      this.summaryObserver?.disconnect();
      this.summaryObserver = undefined;
      if (!anchorRef || typeof IntersectionObserver === "undefined") {
        return;
      }
      // Same hydration-staleness fallback as line-overview.page.ts's own version of this
      // effect — see its doc comment for why a disconnected ElementRef needs this.
      const anchor = anchorRef.nativeElement.isConnected
        ? anchorRef.nativeElement
        : document.querySelector<HTMLElement>(".line-details-fleet-summary-anchor");
      if (!anchor) {
        return;
      }
      const observer = new IntersectionObserver(
        ([entry]) => {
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
    destroyRef.onDestroy(() => this.summaryObserver?.disconnect());
  }

  /** Routes the tab selection rather than writing a local signal, so the active tab is a real,
   * shareable/bookmarkable URL — and the canonical Spotting URL deliberately wears NO segment
   * (no redirect, no trailing /spotting). */
  protected onTabSelected(tab: LineDetailsTabId): void {
    const target =
      tab === "spotting"
        ? ["/spotting", this.lineId(), "details"]
        : ["/spotting", this.lineId(), "details", tab];
    this.router.navigate(target, { queryParamsHandling: "preserve" });
  }

  protected canGoBack(steps: number): boolean {
    const earliest = this._earliestMonthKey();
    if (!earliest) {
      return true;
    }
    const newStart = addMonths(this.windowEndMonth(), -steps - (WINDOW_SIZE - 1));
    return monthKey(newStart) >= earliest;
  }

  protected canGoForward(steps: number): boolean {
    return monthKey(addMonths(this.windowEndMonth(), steps)) <= monthKey(this._today);
  }

  protected shiftMonths(delta: number): void {
    this.windowEndMonth.update((m) => addMonths(m, delta));
  }
}

function dateOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}
