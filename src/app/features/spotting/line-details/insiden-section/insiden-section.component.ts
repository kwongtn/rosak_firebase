import { Component, computed, inject, input, linkedSignal } from "@angular/core";
import { Router } from "@angular/router";
import { graphqlResource } from "../../../../core/graphql/graphql-client";
import { PollingSource } from "../../../../core/polling/polling-source";
import { revalidateOnReturn, urlPath } from "../../../../core/routing/revalidate-on-return";
import { detailsRouteOf } from "../../data/spotting-route-patterns";
import { HlmButton } from "../../../../ui/button/button";
import { HlmSkeleton } from "../../../../ui/skeleton/skeleton";
import { RetryBannerComponent } from "../../../../ui/retry-banner/retry-banner.component";
import { IncidentCardComponent } from "../../../insiden/incident-card/incident-card.component";
import {
  CalendarIncident,
  INSIDEN_INCIDENTS_QUERY,
  InsidenIncidentsQueryData,
  LINE_INCIDENT_IDS_QUERY,
  LineIncidentIdsQueryData,
} from "../../../insiden/data/insiden.queries";
import { incidentIdsFilter, orderLineIncidents } from "./insiden-section.util";

/** How many cards the tab shows at first, and how many more each "Show more" adds. */
const CARD_PAGE_SIZE = 10;

/** The most cards the tab shows (a multiple of `CARD_PAGE_SIZE`). The cards read names every shown
 * id as one nested `OR` chain, which the API refuses from about 480 ids ("maximum recursion depth
 * exceeded"; 450 answer, local API). The busiest line has 104 incidents.
 * shortcut: the tab stops at this many cards, the older ones are on the /insiden calendar; read the
 * cards a page of ids at a time if a line ever needs more. */
const MAX_CARDS = 200;

/** The tab's default refresh. A line's incidents change slowly, and each beat reads two documents. */
const DEFAULT_REFRESH_MS = 120_000;

interface RefreshIntervalOption {
  label: string;
  value: string;
}

const REFRESH_INTERVAL_OPTIONS: RefreshIntervalOption[] = [
  { label: "10s", value: "10000" },
  { label: "30s", value: "30000" },
  { label: "1 min", value: "60000" },
  { label: "2 min", value: "120000" },
  { label: "5 min", value: "300000" },
  { label: "Never", value: "off" },
];

function refreshIntervalToOptionValue(ms: number | null): string {
  return ms == null ? "off" : String(ms);
}

function optionValueToRefreshInterval(value: string): number | null {
  return value === "off" ? null : Number(value);
}

/**
 * The "Insiden" tab of /spotting/:lineId/details — this line's calendar incidents. Two reads: the
 * line's incidents as ids and dates (`LINE_INCIDENT_IDS_QUERY`, narrowed to the line by the API),
 * ordered ongoing first (endDatetime === null) and then newest-first by startDatetime; and the full
 * incidents (`INSIDEN_INCIDENTS_QUERY`) for the first `CARD_PAGE_SIZE` of them only, with "Show more"
 * adding a page at a time. Refresh behavior mirrors SituasiSectionComponent: a PollingSource wired to
 * both reads with the layer-checklist interval select and countdown, every 2 minutes by default.
 * PollingSource pauses while the document is hidden, so a background tab costs no requests.
 */
@Component({
  selector: "app-insiden-section",
  imports: [HlmButton, HlmSkeleton, RetryBannerComponent, IncidentCardComponent],
  template: `
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-semibold">Insiden</h2>
        <div class="flex items-center gap-2">
          <select
            class="border-input bg-background rounded-md border px-1.5 py-1 text-xs font-normal"
            (click)="$event.stopPropagation()"
            (change)="onRefreshIntervalChange($event)"
          >
            @for (option of REFRESH_INTERVAL_OPTIONS; track option.value) {
              <option
                [value]="option.value"
                [selected]="option.value === refreshIntervalOptionValue()"
              >
                {{ option.label }}
              </option>
            }
          </select>
          @if (polling.intervalMs() !== null) {
            <svg
              class="text-muted-foreground size-3.5 [animation-direction:reverse]"
              style="animation: spin 1s linear infinite"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="9"
                stroke="currentColor"
                stroke-width="2"
                stroke-opacity="0.25"
              />
              <path
                d="M21 12a9 9 0 0 0-9-9"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            <span class="text-muted-foreground text-xs">
              Refreshing in {{ polling.secondsRemaining() }}s
            </span>
          }
          <button hlmBtn variant="ghost" size="sm" (click)="polling.refreshNow()">
            Refresh now
          </button>
        </div>
      </div>

      @if (refsResource.hasError()) {
        <app-retry-banner
          [resource]="refsResource"
          message="Couldn't load incidents for this line."
        />
      } @else if (ordered() === undefined) {
        <div class="flex flex-col gap-4">
          <div hlmSkeleton class="h-28 w-full"></div>
          <div hlmSkeleton class="h-28 w-full"></div>
        </div>
      } @else if (total() === 0) {
        <p class="text-muted-foreground text-sm">No incidents recorded for this line.</p>
      } @else {
        @if (cardsResource.hasError()) {
          <app-retry-banner [resource]="cardsResource" message="Couldn't load these incidents." />
        }
        <div class="flex flex-col gap-4">
          @for (ref of shownRefs(); track ref.id) {
            @if (cardsById().get(ref.id); as incident) {
              <app-incident-card [incident]="incident" />
            } @else {
              <div hlmSkeleton class="h-28 w-full" data-testid="incident-card-loading"></div>
            }
          }
        </div>
        @if (total() > shown()) {
          @if (shown() < MAX_CARDS) {
            <button
              hlmBtn
              variant="outline"
              size="sm"
              class="self-start"
              data-testid="show-more-incidents"
              (click)="showMore()"
            >
              Show more ({{ total() - shown() }} left)
            </button>
          } @else {
            <p class="text-muted-foreground text-sm" data-testid="incidents-capped">
              Showing the first {{ MAX_CARDS }} of {{ total() }} incidents. The older ones are on
              the Insiden calendar.
            </p>
          }
        }
      }
    </div>
  `,
})
export class InsidenSectionComponent {
  readonly lineId = input.required<string>();

  protected readonly REFRESH_INTERVAL_OPTIONS = REFRESH_INTERVAL_OPTIONS;
  protected readonly MAX_CARDS = MAX_CARDS;

  /** The line's incidents as ids and dates, narrowed to the line by the API. */
  protected readonly refsResource = graphqlResource<LineIncidentIdsQueryData>(() => ({
    query: LINE_INCIDENT_IDS_QUERY,
    variables: { lineId: this.lineId() },
  }));

  /** In display order; `undefined` until this line's answer is in hand. */
  protected readonly ordered = computed(() => {
    const refs = this.refsResource.data()?.calendarIncidents;
    return refs && orderLineIncidents(refs);
  });
  protected readonly total = computed(() => this.ordered()?.length ?? 0);

  /** How many cards are shown; back to one page for another line. */
  protected readonly shown = linkedSignal({
    source: this.lineId,
    computation: () => CARD_PAGE_SIZE,
  });
  protected readonly shownRefs = computed(() => this.ordered()?.slice(0, this.shown()) ?? []);
  /** Compared by value: a refresh reads the cards once (`reload()`), and when its ids answer leaves the
   * shown ids alone, that answer does not make a second cards read. */
  private readonly shownIds = computed(() => this.shownRefs().map((ref) => ref.id), {
    equal: (a, b) => a.join() === b.join(),
  });

  /** The full incidents behind the shown cards, and only those. */
  protected readonly cardsResource = graphqlResource<InsidenIncidentsQueryData>(() => {
    const filters = incidentIdsFilter(this.shownIds());
    return filters && { query: INSIDEN_INCIDENTS_QUERY, variables: { filters } };
  });

  /** The shown cards' incidents by id, KEPT while the next answer is on its way: "Show more" reads
   * every shown id again, and the cards already on screen must not blink out meanwhile. */
  protected readonly cardsById = linkedSignal<
    InsidenIncidentsQueryData | undefined,
    ReadonlyMap<string, CalendarIncident>
  >({
    source: () => this.cardsResource.data(),
    computation: (data, previous) =>
      data
        ? new Map(data.calendarIncidents.map((incident) => [incident.id, incident]))
        : (previous?.value ?? new Map()),
  });

  private readonly router = inject(Router);
  private readonly isMyRoute = detailsRouteOf(this.lineId);

  protected readonly polling = new PollingSource(() => {
    // Keep-alive detaches this page behind other routes; revalidateOnReturn already refreshes it on
    // return, so skip the beat while this line's details are not the active route instead of
    // polling invisibly (another line's details URL does not count).
    if (this.isMyRoute(urlPath(this.router.url))) {
      this.reload();
    }
  });

  protected readonly refreshIntervalOptionValue = computed(() =>
    refreshIntervalToOptionValue(this.polling.intervalMs()),
  );

  constructor() {
    this.polling.setIntervalMs(DEFAULT_REFRESH_MS);
    // Keep-alive retains stale data, so silently revalidate when the details route is re-entered.
    revalidateOnReturn(this.isMyRoute, () => {
      this.reload();
    });
  }

  protected showMore(): void {
    this.shown.update((count) => count + CARD_PAGE_SIZE);
  }

  private reload(): void {
    this.refsResource.reload();
    this.cardsResource.reload();
  }

  protected onRefreshIntervalChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.polling.setIntervalMs(optionValueToRefreshInterval(value));
  }
}
