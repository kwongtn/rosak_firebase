import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { DatePipe } from "@angular/common";
import { ActivatedRoute, Router } from "@angular/router";
import { AuthService } from "../../core/auth/auth.service";
import { injectIsBrowser } from "../../core/composables/is-browser";
import { downloadCsv, downloadIcs } from "../../core/export/csv.util";
import { graphqlResource } from "../../core/graphql/graphql-client";
import { PreferencesService } from "../../core/preferences/preferences.service";
import { klDateKey } from "../../core/time/kl-date";
import { writeQueryParams } from "../../core/url-state/query-param.util";
import { resolveAdSlot } from "../../core/ads/ads.config";
import { HlmButton } from "../../ui/button/button";
import { HlmBadge } from "../../ui/badge/badge";
import { HlmSkeleton } from "../../ui/skeleton/skeleton";
import {
  RetryBannerComponent,
  type RetryableResource,
} from "../../ui/retry-banner/retry-banner.component";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { IncidentCardComponent } from "./incident-card/incident-card.component";
import { IncidentCalendarComponent } from "./calendar/calendar.component";
import { IncidentFormComponent } from "./incident-form/incident-form.component";
import { IncidentHistoryComponent } from "./incident-history/incident-history.component";
import { LinkSheetComponent } from "./link-sheet/link-sheet.component";
import { IncidentSheetService } from "./data/incident-sheet.service";
import { LinkSheetService } from "./data/link-sheet.service";
import {
  CalendarIncident,
  CalendarIncidentSummary,
  INSIDEN_INCIDENTS_QUERY,
  INSIDEN_MONTH_QUERY,
  InsidenIncidentsQueryData,
  InsidenMonthQueryData,
} from "./data/insiden.queries";
import {
  CALENDAR_WINDOW_PAD_DAYS,
  calendarMonthRange,
  incidentCoversDate,
} from "./data/calendar-date.util";
import {
  emptyIncidentFilterUrlState,
  filterIncidents,
  incidentFilterQueryPatch,
  incidentLineOptions,
  isIncidentFilterActive,
  isMineActive,
  readIncidentFilterUrlState,
  resolveIncidentFilter,
  severityFromSelectValue,
  unlistedLineIds,
  withLineToggled,
  withMineToggled,
  type IncidentFilterUrlState,
  type IncidentLineOption,
} from "./data/incident-filter.util";
import {
  exportFilterTokens,
  incidentsForMonthExport,
  incidentsToCsv,
  incidentsToIcs,
  monthExportFilename,
} from "./data/incident-export.util";
import { isPendingIncidentStatus } from "./data/incident-status.util";
import { LinksSectionComponent } from "./links-section/links-section.component";

/**
 * /insiden — line/vehicle/station-level service disruptions (signal failures, breakdowns, train
 * crashes...). A month calendar (dots per severity present each day) drives a day-scoped incident
 * list, plus an always-visible "ongoing/long-running" section. Community members report new
 * incidents through the right-side sheet (same idiom as the spotting shell): the sheet is opened
 * by the header button and hosted here, with its footer driving the form like spotting does.
 */
@Component({
  selector: "app-insiden",
  imports: [
    DatePipe,
    HlmButton,
    HlmBadge,
    HlmSkeleton,
    RetryBannerComponent,
    AdSlotComponent,
    AppNavComponent,
    AppFooterComponent,
    IncidentCardComponent,
    IncidentCalendarComponent,
    IncidentFormComponent,
    IncidentHistoryComponent,
    LinkSheetComponent,
    LinksSectionComponent,
  ],
  templateUrl: "./insiden.page.html",
})
export class InsidenPage {
  /** Absent on the bare `/insiden` route (see app.routes.ts) — that one defaults to today
   * rather than redirecting into a dated URL, so the common case doesn't wear a date in its
   * address bar that's just restating "today". */
  readonly dateParam = input<string | undefined>(undefined, { alias: "date" });

  /** Client-side tab state only — no URL/query-param sync, no tab library. */
  protected readonly activeTab = signal<"incidents" | "links">("incidents");

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly preferences = inject(PreferencesService);
  private readonly isBrowser = injectIsBrowser();

  protected readonly auth = inject(AuthService);
  protected readonly incidentSheet = inject(IncidentSheetService);
  protected readonly linkSheet = inject(LinkSheetService);

  protected readonly footerEndSlotId = resolveAdSlot("footerEnd");
  protected readonly footerEndRightSlotId = resolveAdSlot("footerEndRight");

  /**
   * 2-ad-per-page cap coordination. Every incident card reports its details-toggle state through
   * the `detailsExpandedChange` output; while ANY card is expanded, `insidenFeedSlotId` resolves
   * to `undefined` so the feed slot renders nothing — footerEnd + (feed OR expanded-details)
   * never exceeds two visible units at once. The optional between-sections unit was skipped for
   * the same reason: together with footerEnd it would exceed the cap.
   */
  private readonly expandedDetailsCount = signal(0);

  /** `undefined` → AdSlotComponent renders zero DOM, so suppression costs no reserved space. */
  protected readonly insidenFeedSlotId = computed(() =>
    this.expandedDetailsCount() === 0 ? resolveAdSlot("insidenFeed") : undefined,
  );

  /** The bare route defaults to today on the Kuala Lumpur clock (not UTC), the frame the incident
   * filter's naive wall dates are in. */
  protected readonly selectedDate = computed(() => this.dateParam() ?? klDateKey());
  protected readonly selectedDateObj = computed(() => new Date(`${this.selectedDate()}T00:00:00Z`));

  protected readonly selectedMonth = computed(() => this.selectedDate().slice(0, 7));

  /** Month key -> that month's lean window, kept for the page's life, so Prev and Next back to a
   * month already seen make no request. Filled by the effect in the constructor (a `computed` cannot
   * hold it: the month read below consults it). `reloads` is the `monthReloads` count the answer was
   * read under: after a save an older entry is still SHOWN (the calendar never blanks) but no longer
   * stands in for the read.
   * shortcut: a cached month is never read again on Prev/Next, only after a save; add an expiry if
   * a tab left open for hours shows stale dots. */
  private readonly monthCache = signal<
    ReadonlyMap<string, { reloads: number; incidents: CalendarIncidentSummary[] }>
  >(new Map());
  /** Bumped by a save, so every cached month is read again when it is next shown. */
  private readonly monthReloads = signal(0);

  /** The month window, LEAN: the calendar's dots, the filter chips, the counts and "Export month".
   * The shown month ±`CALENDAR_WINDOW_PAD_DAYS` days, OR unresolved (so the chips and counts cover
   * the pinned section too). `undefined` (no request) for a month the cache holds since the last save. */
  private readonly monthRequest = computed(() => {
    const reloads = this.monthReloads();
    const month = this.selectedMonth();
    // Untracked: caching an answer must not switch off the request that brought it.
    if (untracked(this.monthCache).get(month)?.reloads === reloads) {
      return undefined;
    }
    return {
      query: INSIDEN_MONTH_QUERY,
      variables: { filters: { date: { range: calendarMonthRange(month) }, OR: { ongoing: true } } },
    };
  });
  protected readonly monthResource = graphqlResource<InsidenMonthQueryData>(() =>
    this.monthRequest(),
  );

  /** FULL, for the "Ongoing & Long-Running" cards: every unresolved incident. The same request for
   * every day and month, so picking a day never reloads (or blinks) that section. */
  protected readonly ongoingResource = graphqlResource<InsidenIncidentsQueryData>(() => ({
    query: INSIDEN_INCIDENTS_QUERY,
    variables: { filters: { ongoing: true } },
  }));

  /** FULL, for the day list's cards: the CLOSED incidents covering the selected day (`date.exact` is
   * the backend's own "covers this day", the rule `incidentCoversDate` mirrors). The open-ended ones
   * covering it are in the read above, so no incident is downloaded twice. */
  protected readonly dayResource = graphqlResource<InsidenIncidentsQueryData>(() => ({
    query: INSIDEN_INCIDENTS_QUERY,
    variables: { filters: { date: { exact: this.selectedDate() }, ongoing: false } },
  }));

  private readonly incidentResources = [this.monthResource, this.ongoingResource, this.dayResource];

  /** The skeleton: the very first answer of any of the three reads is still on its way. */
  protected readonly isLoading = computed(() =>
    this.incidentResources.some((resource) => resource.isLoading()),
  );
  /** A month the cache answers made no request, so an earlier month's failure must not cover it. */
  private readonly monthHasError = computed(
    () => this.monthResource.hasError() && this.monthRequest() !== undefined,
  );
  protected readonly hasError = computed(
    () => this.monthHasError() || this.ongoingResource.hasError() || this.dayResource.hasError(),
  );
  /** The three reads as one for the retry banner: the soonest automatic retry, and "Try Now"
   * retries every read that failed. */
  protected readonly incidentReads: RetryableResource = {
    retryCountdownSec: () => {
      const countdowns = this.incidentResources
        .map((resource) => resource.retryCountdownSec())
        .filter((seconds) => seconds !== null);
      return countdowns.length > 0 ? Math.min(...countdowns) : null;
    },
    retryNow: () => {
      for (const resource of this.incidentResources) {
        if (resource.hasError()) {
          resource.retryNow();
        }
      }
    },
  };

  /** The query params as a signal, SEEDED FROM THE SNAPSHOT so the server render and the first
   * client render read the same filters (an empty seed would paint the unfiltered list over a
   * `?lines=` deep link on hydration). */
  private readonly queryParamMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** What the URL says (`?lines=` / `?severity=` / `?mine=`) — the single source of filter state.
   * There is no second copy to drift: every control writes the URL and reads it back through here. */
  private readonly filterUrlState = computed(() =>
    readIncidentFilterUrlState(this.queryParamMap()),
  );

  /** The filter in force: the URL's, with "My lines" resolved against the reader's live pins. The
   * pins are read from `PreferencesService`, which hydrates from localStorage after first render, so
   * a `?mine=1` deep link shows the unfiltered month on the server and narrows once the browser has
   * them — never a hydration mismatch, because server and first client render both read no pins. */
  protected readonly filterCriteria = computed(() =>
    resolveIncidentFilter(this.filterUrlState(), this.preferences.pinnedLineIds()),
  );
  protected readonly filterActive = computed(() => isIncidentFilterActive(this.filterCriteria()));
  /** "My lines" reads as pressed only while it is what drives the line axis. */
  protected readonly mineActive = computed(() => isMineActive(this.filterUrlState()));
  protected readonly pinnedCount = computed(() => this.preferences.pinnedLineIds().length);
  /** False on the server and on the first client render, true once the pins have been read back from
   * localStorage. "You have not pinned any lines" must wait for it, or a rider WITH pins sees it
   * flash on a `?mine=1` link before their pins arrive. */
  protected readonly pinsHydrated = this.preferences.hydrated;
  /** The width of the loaded window either side of the month, for the scope note's copy. */
  protected readonly windowPadDays = CALENDAR_WINDOW_PAD_DAYS;
  protected readonly selectedLineIds = computed(() => new Set(this.filterCriteria().lineIds));
  protected readonly severityValue = computed(
    () => this.filterCriteria().severity?.toLowerCase() ?? "all",
  );
  /** The severity chips, in order. Chips rather than a `<select>`: they match the line chips beside
   * them, and a page-level `<select>` would be the first one in the DOM, ahead of the report
   * form's (`page.locator("select").first()` in the e2e suite targets the form's). */
  protected readonly severityOptions = [
    { value: "all", label: "All" },
    { value: "major", label: "Major" },
    { value: "minor", label: "Minor" },
  ] as const;

  /** The shown month's window, from the cache or the read; `undefined` until it is in hand. */
  private readonly loadedMonth = computed(
    () =>
      this.monthCache().get(this.selectedMonth())?.incidents ??
      this.monthResource.data()?.calendarIncidents,
  );
  /** Everything the month's read returned, before any filter. The line chips come from THIS, so
   * narrowing to one line never removes the other lines' chips. */
  private readonly loadedIncidents = computed(() => this.loadedMonth() ?? []);
  protected readonly loadedCount = computed(() => this.loadedIncidents().length);
  /** Whether an answer for the CURRENT month is in hand. `data()` is dropped the moment the month
   * changes, so every note that counts the loaded incidents ("Showing 2 of 5", "no incident in this
   * window") waits for it instead of announcing "0 of 0" for the length of the request. */
  protected readonly hasLoaded = computed(() => this.loadedMonth() !== undefined);

  /** The loaded window narrowed by the filter: the calendar's dots, the count and the export. The
   * cards (`dayIncidents`, `pinned`) come from the full reads, narrowed by the same filter, so a
   * filter applies to all of them uniformly. */
  protected readonly allIncidents = computed(() =>
    filterIncidents(this.loadedIncidents(), this.filterCriteria()),
  );

  /** What "Export month" writes: the filtered, APPROVED incidents that STARTED in the month shown,
   * oldest first (see `incidentsForMonthExport` for why approved-only and why start-based). Unapproved
   * reports stay on the page behind "Pending Approval" and never reach a file, so the button's count
   * is the same number as the "Last 12 months" bar for the month (when no filter is on). */
  protected readonly exportIncidents = computed(() =>
    incidentsForMonthExport(this.allIncidents(), this.selectedMonth()),
  );

  /** The line chips: rebuilt from every month's read, but HELD while the next month is on its way.
   * `data()` is dropped when the month changes, so a plain `computed` would empty the strip for the
   * length of the request and remount every chip (a chip that had keyboard focus would lose it). */
  protected readonly lineOptions = linkedSignal<
    { options: IncidentLineOption[]; fetching: boolean },
    IncidentLineOption[]
  >({
    source: () => ({
      options: incidentLineOptions(this.loadedIncidents(), this.preferences.pinnedLineIds()),
      fetching: this.monthResource.isFetching(),
    }),
    computation: ({ options, fetching }, previous) =>
      fetching && previous !== undefined ? previous.value : options,
  });
  /** Selected lines that have no chip (a shared link naming a line with no incident this month, or a
   * pinned line with none), counted so an active filter is never invisible. */
  protected readonly unlistedLineCount = computed(
    () => unlistedLineIds(this.filterCriteria().lineIds, this.lineOptions()).length,
  );

  /** Whether the selected day's cards are in hand: a picked day reads its closed incidents, and the
   * list shows a skeleton meanwhile instead of claiming "No incidents on this day". The unresolved
   * read never changes its request, so only its first answer can be missing (`isLoading` covers it). */
  protected readonly dayLoaded = computed(() => this.dayResource.data() !== undefined);

  /** Everything covering the selected day (see calendar-date.util's coverage semantics —
   * multi-day incidents show here on every day they span, not just their start day): the closed ones
   * the day read returned plus the unresolved ones that had started by the day. By id, because the two
   * reads are not simultaneous: an incident closed between them would be in both. */
  protected readonly dayIncidents = computed(() => {
    const date = this.selectedDate();
    const byId = new Map<string, CalendarIncident>();
    for (const incident of [
      ...(this.ongoingResource.data()?.calendarIncidents ?? []),
      ...(this.dayResource.data()?.calendarIncidents ?? []),
    ]) {
      byId.set(incident.id, incident);
    }
    return this.narrowed([...byId.values()]).filter((incident) =>
      incidentCoversDate(incident, date),
    );
  });

  /** Still-unresolved incidents NOT already covering the selected day — kept out of this list
   * once they show up in `dayIncidents()` instead, so nothing appears twice on screen. Gated on
   * `endDatetime === null` alone: `longTerm` is a separate, independent classification (an admin
   * judgment call shown as its own badge on the card, see IncidentCardComponent) rather than a
   * synonym for "unresolved" — a long-term incident that has since been given an end date is
   * resolved and must drop out of this section like any other, not stay pinned forever. */
  protected readonly pinned = computed(() => {
    const date = this.selectedDate();
    return this.narrowed(this.ongoingResource.data()?.calendarIncidents).filter(
      (incident) => incident.endDatetime === null && !incidentCoversDate(incident, date),
    );
  });

  /** A full read's incidents, narrowed by the filter, newest first. */
  private narrowed(incidents: CalendarIncident[] = []): CalendarIncident[] {
    return [...filterIncidents(incidents, this.filterCriteria())].sort((a, b) =>
      b.startDatetime.localeCompare(a.startDatetime),
    );
  }

  private readonly _isPending = (incident: CalendarIncident): boolean =>
    isPendingIncidentStatus(incident.status);

  /** Approve-then-pending splitting for both incident lists (pinned + day): approved render
   * first, pending collapse behind a "Pending Approval (N)" toggle. "Approved" = not pending
   * (status may be LIVE or missing entirely — see incident-status.util's graceful fallback). */
  protected readonly pinnedApproved = computed(() =>
    this.pinned().filter((incident) => !this._isPending(incident)),
  );
  protected readonly pinnedPending = computed(() =>
    this.pinned().filter((incident) => this._isPending(incident)),
  );
  protected readonly dayApproved = computed(() =>
    this.dayIncidents().filter((incident) => !this._isPending(incident)),
  );
  protected readonly dayPending = computed(() =>
    this.dayIncidents().filter((incident) => this._isPending(incident)),
  );

  /** Collapsed-by-default toggle state, one per list so expanding the pinned pending approvals
   * doesn't also expand the (date-scoped) day list's. */
  protected readonly pinnedPendingExpanded = signal(false);
  protected readonly dayPendingExpanded = signal(false);

  constructor() {
    // Caches each month's answer. `data()` only ever answers the CURRENT request, which is for
    // `selectedMonth()`, so an answer is never filed under another month. The write is untracked:
    // this effect must not re-run (and re-file a stale answer) when a save bumps `monthReloads`.
    effect(() => {
      const incidents = this.monthResource.data()?.calendarIncidents;
      const month = this.selectedMonth();
      if (incidents) {
        untracked(() =>
          this.monthCache.update((cache) =>
            new Map(cache).set(month, { reloads: this.monthReloads(), incidents }),
          ),
        );
      }
    });
  }

  /** After a save: every read again. The month read runs even when the cache had answered it, and
   * the other cached months are read when next shown (the saved incident may belong to any of them). */
  protected reloadIncidents(): void {
    this.monthReloads.update((count) => count + 1);
    this.ongoingResource.reload();
    this.dayResource.reload();
  }

  /** Routes the selection rather than just writing to a local signal, so the viewed day is a
   * real, shareable/bookmarkable URL (and Back/Forward walks through previously viewed days). */
  protected onDaySelected(dateKey: string): void {
    // `preserve` keeps `?lines=` / `?severity=` / `?mine=`: picking a day must not silently drop them.
    this.router.navigate(["/insiden", dateKey], { queryParamsHandling: "preserve" });
  }

  /** The calendar header's "Export month": builds the file from the filtered month and downloads it
   * (a no-op on the server, and when there is nothing to write — the buttons are disabled then). */
  protected onExportMonth(format: "csv" | "ics"): void {
    const incidents = this.exportIncidents();
    if (incidents.length === 0) {
      return;
    }
    // A filtered file says so in its name: a CSV has nowhere else to.
    const filename = monthExportFilename(
      this.selectedMonth(),
      format,
      exportFilterTokens(this.filterCriteria(), this.lineOptions()),
    );
    if (format === "csv") {
      downloadCsv(filename, incidentsToCsv(incidents), this.isBrowser);
    } else {
      downloadIcs(filename, incidentsToIcs(incidents), this.isBrowser);
    }
  }

  protected toggleMine(): void {
    this.writeFilter(withMineToggled(this.filterUrlState()));
  }

  protected toggleLine(lineId: string): void {
    this.writeFilter(withLineToggled(this.filterUrlState(), this.filterCriteria().lineIds, lineId));
  }

  protected setSeverity(value: string): void {
    this.writeFilter({ ...this.filterUrlState(), severity: severityFromSelectValue(value) });
  }

  protected clearFilters(): void {
    this.writeFilter(emptyIncidentFilterUrlState());
  }

  /** Browser-gated merge-and-replace write (a reactive `router.navigate()` during SSR hangs the
   * render, and a filter toggle is not a step the reader wants to walk back through). */
  private writeFilter(next: IncidentFilterUrlState): void {
    writeQueryParams(this.router, this.route, incidentFilterQueryPatch(next), this.isBrowser);
  }

  /** Clamped at 0 so an unbalanced collapse can never drive the count negative. */
  protected onDetailsExpandedChange(expanded: boolean): void {
    this.expandedDetailsCount.update((count) => Math.max(0, count + (expanded ? 1 : -1)));
  }

  protected openReportSheet(): void {
    this.incidentSheet.open();
  }

  protected openLinkSheet(): void {
    this.linkSheet.open();
  }
}
