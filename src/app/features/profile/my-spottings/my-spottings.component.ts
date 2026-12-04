import {
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import { DatePipe, DecimalPipe } from "@angular/common";
import { RouterLink } from "@angular/router";
import { injectIsBrowser } from "../../../core/composables/is-browser";
import { downloadCsv, toCsv } from "../../../core/export/csv.util";
import { downloadJson } from "../../../core/export/json.util";
import { GraphQLClient } from "../../../core/graphql/graphql-client";
import { RecaptchaService } from "../../../core/recaptcha/recaptcha.service";
import { klInstant } from "../../../core/time/kl-date";
import { HlmButton } from "../../../ui/button/button";
import { HlmCardImports } from "../../../ui/card/card";
import { HlmSheet, HlmSheetBody, HlmSheetHeader, HlmSheetTitle } from "../../../ui/sheet/sheet";
import { ToastService } from "../../../ui/toast/toast.service";
import { VehicleStatusBadge } from "../../../domain-ui/vehicle-status-badge/vehicle-status-badge";
import { SpottingTypeBadge } from "../../../domain-ui/spotting-type-badge/spotting-type-badge";
import {
  DELETE_EVENT_MUTATION,
  DELETE_WINDOW_MS,
  DeleteEventData,
  DeleteEventVars,
  GET_MY_EVENTS_QUERY,
  GET_PUBLIC_SPOTTINGS_QUERY,
  GetMyEventsData,
  GetMyEventsVars,
  GetPublicSpottingsData,
  GetPublicSpottingsVars,
  MyEvent,
} from "../data/profile.queries";
import { vehicleLinesLabel } from "../../../core/util/lines-label.util";
import {
  MY_SPOTTINGS_EXPORT_BASENAME,
  MY_SPOTTINGS_EXPORT_COLUMNS,
  buildSpottingExportRows,
} from "../data/my-spottings-export.util";
import { firstLineVehiclePath } from "../data/vehicle-link.util";

const PAGE_SIZE = 30;

/**
 * The page size while an export pages through the whole history. The list's own page is 30 rows
 * because that is what fits a screen; an export reads thousands for the heaviest spotters, and each
 * request carries a fixed cost (about 12 ms a row at 30 against about 5 ms at 200 on the dev stack).
 * Not larger: the backend rejects a very large page (5000 rows failed with "target lists can have at
 * most 1664 entries").
 */
const EXPORT_PAGE_SIZE = 200;

interface EventDayGroup {
  date: string;
  events: MyEvent[];
}

/**
 * A user's spotting history ("Historical Spottings"), ported from spottings.component.ts. The owner
 * reads their own through `events(onlyMine)` and a visitor reads a shared one through
 * `publicUser.spottings`, both 30 rows at a time, so a long history costs one page and not every
 * row. The component fetches its own pages, so a host can mount it beside the profile read instead
 * of after it. Uses a "Load more" button rather than the old scroll-listener-on-internal-table-DOM
 * approach (same simplification as the vehicle-detail spotting history). The delete window is computed
 * as the real 3 days the backend enforces (spotting/schema/schema.py), not the old app's 10-day
 * (`864e6` ms) client-side constant that let a false "delete" affordance show for 3–10-day-old
 * entries and then fail — see Known Quirks in profile.md.
 *
 * Entries are grouped by `spottingDate` rather than shown as one flat list — but grouping can't
 * just merge consecutive same-date rows the way the vehicle-detail history does: this list is
 * ordered by `created DESC` (submission time), not `spottingDate DESC`, since it's meant to read
 * as "what did I log recently." A catch-up entry logged today for last week sorts by *today*, so
 * two entries that share a `spottingDate` aren't guaranteed to be adjacent — grouping has to key
 * off the full accumulated list rather than a single linear pass.
 */
@Component({
  selector: "app-my-spottings",
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    HlmButton,
    ...HlmCardImports,
    HlmSheet,
    HlmSheetHeader,
    HlmSheetTitle,
    HlmSheetBody,
    VehicleStatusBadge,
    SpottingTypeBadge,
  ],
  template: `
    <div hlmCard>
      <div hlmCardHeader>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 hlmCardTitle>Historical Spottings</h2>
          @if (isOwnProfile() && _events().length > 0) {
            <div
              class="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Export your spottings"
            >
              @if (_exportRows() !== null) {
                <span
                  class="text-muted-foreground text-xs tabular-nums"
                  role="status"
                  data-testid="export-progress"
                >
                  Preparing {{ _exportRows() | number }} rows…
                </span>
              }
              <button
                hlmBtn
                variant="outline"
                size="sm"
                data-testid="export-csv"
                [disabled]="_exportDisabled()"
                (click)="exportHistory('csv')"
              >
                Export CSV
              </button>
              <button
                hlmBtn
                variant="outline"
                size="sm"
                data-testid="export-json"
                [disabled]="_exportDisabled()"
                (click)="exportHistory('json')"
              >
                Export JSON
              </button>
            </div>
          }
        </div>
      </div>
      <div hlmCardContent>
        @if (showPrivacyMessage()) {
          <div
            class="flex flex-col items-center gap-2 rounded-lg border border-border bg-muted/30 p-8 text-center"
          >
            <svg
              class="size-12 text-muted-foreground"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
              />
            </svg>
            <h3 class="text-sm font-semibold">Private Spotting History</h3>
            <p class="max-w-sm text-xs text-muted-foreground">
              This user has opted to hide their historical spotting data.
            </p>
          </div>
        } @else {
          @if (_events().length === 0 && _isLoading()) {
            <p class="text-muted-foreground text-sm">
              Loading {{ isOwnProfile() ? "your" : "the" }} spottings…
            </p>
          } @else if (_events().length === 0 && _loadFailed()) {
            <div class="flex items-center gap-3">
              <p class="text-muted-foreground text-sm">
                Couldn't load {{ isOwnProfile() ? "your" : "these" }} spottings.
              </p>
              <button
                hlmBtn
                variant="outline"
                size="sm"
                data-testid="retry-spottings"
                (click)="loadMore()"
              >
                Retry
              </button>
            </div>
          } @else if (_events().length === 0) {
            <p class="text-muted-foreground text-sm">No spottings logged yet.</p>
          } @else {
            <div class="flex flex-col divide-y">
              @for (group of _groups(); track group.date) {
                <div class="flex flex-col gap-1.5 py-3">
                  <span class="text-sm font-medium">{{ group.date | date }}</span>
                  <ul class="flex flex-col gap-1.5">
                    @for (event of group.events; track event.id) {
                      <li class="flex items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                          <spotting-type-badge [type]="event.type" />
                          <span class="text-muted-foreground text-xs">
                            @if (vehiclePath(event.vehicle); as path) {
                              <a
                                [routerLink]="path"
                                class="hover:text-foreground focus-visible:ring-ring/50 rounded-sm underline underline-offset-2 outline-none focus-visible:ring-2"
                                data-testid="history-vehicle-link"
                                >{{ event.vehicle.identificationNo }}</a
                              >
                            } @else {
                              {{ event.vehicle.identificationNo }}
                            }
                            ({{ event.vehicle.vehicleType.internalName }}) —
                            {{ vehicleLinesLabel(event.vehicle) }}
                          </span>
                          @if (event.notes) {
                            <span
                              class="relative inline-flex"
                              (mouseenter)="_tooltipEventId.set(event.id)"
                              (mouseleave)="_tooltipEventId.set(null)"
                            >
                              <button
                                type="button"
                                class="text-muted-foreground hover:text-foreground inline-flex size-5 items-center justify-center rounded outline-none focus-visible:ring-2"
                                aria-label="View notes"
                                (focus)="_tooltipEventId.set(event.id)"
                                (blur)="_tooltipEventId.set(null)"
                                (click)="onNotesClick(event)"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  class="size-4"
                                  fill="none"
                                  stroke="currentColor"
                                  stroke-width="2"
                                  aria-hidden="true"
                                >
                                  <rect x="4.5" y="3.5" width="15" height="17" rx="1.5" />
                                  <path stroke-linecap="round" d="M8 8h8M8 12h8M8 16h5" />
                                </svg>
                              </button>
                              @if (_hoverCapable() && _tooltipEventId() === event.id) {
                                <div
                                  class="bg-popover text-popover-foreground border-border absolute top-full left-0 z-20 mt-1.5 w-64 rounded-lg border p-2 text-left text-xs font-normal whitespace-normal shadow-md"
                                >
                                  {{ event.notes }}
                                </div>
                              }
                            </span>
                          }
                        </div>
                        <div class="flex items-center gap-2">
                          <vehicle-status-badge [status]="event.status" />
                          @if (_canDelete(event)) {
                            <button
                              hlmBtn
                              size="icon-sm"
                              variant="ghost"
                              data-testid="delete-spotting"
                              [disabled]="_deletingId() === event.id || _exportRows() !== null"
                              [title]="
                                _exportRows() !== null ? 'Wait for the export to finish' : 'Delete'
                              "
                              (click)="deleteEvent(event.id)"
                            >
                              🗑
                            </button>
                          }
                        </div>
                      </li>
                    }
                  </ul>
                </div>
              }
            </div>

            @if (_hasMore()) {
              <button
                hlmBtn
                variant="outline"
                size="sm"
                class="mt-4"
                [disabled]="_isLoading()"
                (click)="loadMore()"
              >
                {{ _isLoading() ? "Loading…" : "Load more" }}
              </button>
            }
          }
        }
      </div>
    </div>

    <hlm-sheet
      [open]="_modalEvent() !== null"
      (openChange)="onModalOpenChange($event)"
      side="bottom"
    >
      @if (_modalEvent(); as event) {
        <div hlmSheetHeader>
          <h3 hlmSheetTitle class="text-base font-semibold">
            Notes — {{ event.spottingDate | date }}
          </h3>
        </div>
        <div hlmSheetBody>
          <p class="text-sm whitespace-pre-wrap">{{ event.notes }}</p>
        </div>
      }
    </hlm-sheet>
  `,
})
export class MySpottingsComponent {
  readonly isOwnProfile = input.required<boolean>();
  /**
   * The viewed profile's Firebase uid (the route's `:id`). A visitor's pages are read for it; the
   * owner's are read as the caller. The page creates this component again for every profile, so it
   * is read once per instance and never re-pointed.
   */
  readonly profileId = input.required<string>();
  /**
   * Whether the viewed profile shares its history (`spottingDataPublic`). Only a visitor's view
   * depends on it: the owner always has theirs. A visitor to a private history makes no request.
   */
  readonly historyPublic = input(false);
  protected readonly vehicleLinesLabel = vehicleLinesLabel;
  /** The vehicle page under the row's first line, `null` (plain text) for a vehicle on no line. */
  protected readonly vehiclePath = firstLineVehiclePath;

  /** The server answered `null` for a visitor's page: the owner made the history private (or the
   * user is gone) after the profile that said "shared" was read. */
  private readonly _hiddenSince = signal(false);

  protected readonly showPrivacyMessage = computed(
    () => !this.isOwnProfile() && (!this.historyPublic() || this._hiddenSince()),
  );

  /** The history on screen, fetched here page by page: the owner's own, or a visitor's shared one. */
  protected readonly _events = signal<MyEvent[]>([]);
  protected readonly _isLoading = signal(false);
  protected readonly _hasMore = signal(false);
  /** The last page request failed. With rows on screen "Load more" is the retry; with none, the
   * empty message would be a lie, so the list shows a Retry instead. */
  protected readonly _loadFailed = signal(false);

  private readonly graphql = inject(GraphQLClient);
  private readonly recaptcha = inject(RecaptchaService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  /** Signed requests only exist in the browser; on the server there is no session, so an
   * unsigned `onlyMine` query would just fail. */
  private readonly isBrowser = injectIsBrowser();

  /** Rows gathered so far while an export pages through the history; `null` while none is running. */
  protected readonly _exportRows = signal<number | null>(null);
  /**
   * An export runs one at a time, not beside the list's own first page, and not while a delete is in
   * flight: the export pages by offset, so a row removed mid-way would shift every later page up and
   * the file would silently miss a spotting. The delete buttons are disabled for the same reason
   * while an export runs.
   */
  protected readonly _exportDisabled = computed(
    () => this._exportRows() !== null || this._isLoading() || this._deletingId() !== null,
  );

  protected readonly _deletingId = signal<string | null>(null);

  protected readonly _groups = computed<EventDayGroup[]>(() => {
    const groups = new Map<string, MyEvent[]>();
    for (const event of this._events() ?? []) {
      const existing = groups.get(event.spottingDate);
      if (existing) {
        existing.push(event);
      } else {
        groups.set(event.spottingDate, [event]);
      }
    }
    return [...groups].map(([date, events]) => ({ date, events }));
  });

  /** Which event's notes popup is showing, if any — shared between the desktop tooltip and the
   * mobile modal's trigger, though only one of the two ever actually renders per `_hoverCapable`. */
  protected readonly _tooltipEventId = signal<string | null>(null);
  protected readonly _modalEvent = signal<MyEvent | null>(null);
  /** Set on destroy so an in-flight loadMore() doesn't write into a dead component. */
  private isDestroyed = false;
  /** Real input capability, not a screen-size guess — a `(hover: hover)` device gets a hover
   * tooltip; anything else (touch, with no reliable hover) gets a tap-to-open modal instead.
   * Defaults to `false` (modal) until measured client-side: that's the safe default, since a
   * touch device stuck defaulting to "hover" would have no working affordance at all, whereas
   * a desktop briefly defaulting to "modal" before this resolves still works fine on click. */
  protected readonly _hoverCapable = signal(false);

  constructor() {
    afterNextRender(() => {
      this._hoverCapable.set(window.matchMedia("(hover: hover) and (pointer: fine)").matches);
    });
    this.destroyRef.onDestroy(() => (this.isDestroyed = true));

    // The owner, and a visitor to a shared history, self-fetch it here. The effect's only
    // dependencies are the two inputs, so loadMore() runs untracked — reading/writing _events
    // reactively would re-trigger this effect on every appended page (same trap as the
    // vehicle-detail spotting history).
    effect(() => {
      if (this.isOwnProfile() || this.historyPublic()) {
        untracked(() => void this.loadMore());
      }
    });
  }

  async loadMore(): Promise<void> {
    if (!this.isBrowser || this._isLoading()) {
      return;
    }
    this._isLoading.set(true);
    this._loadFailed.set(false);
    try {
      const events = await this.fetchEventsPage(
        untracked(() => this._events().length),
        PAGE_SIZE,
      );
      if (events === null) {
        return;
      }
      this._hasMore.set(events.length === PAGE_SIZE);
      this._events.update((list) => [...list, ...events]);
    } catch (err) {
      this._loadFailed.set(true);
      this.toast.error(
        "Couldn't load spottings",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      this._isLoading.set(false);
    }
  }

  /**
   * One page of the viewed history, newest first, from `offset`: the caller's own, or a visitor's
   * (see {@link fetchPublicPage}). `null` means the component was destroyed on the way, so the
   * caller must not write the page anywhere (and no request is made once it is).
   */
  private async fetchEventsPage(offset: number, limit: number): Promise<MyEvent[] | null> {
    if (this.isDestroyed) {
      return null;
    }
    if (!this.isOwnProfile()) {
      return this.fetchPublicPage(offset, limit);
    }
    const data = await this.graphql.request<GetMyEventsData, GetMyEventsVars>(GET_MY_EVENTS_QUERY, {
      limit,
      offset,
    });
    return this.isDestroyed ? null : data.events;
  }

  /**
   * One page of a visitor's view of the history. The server answers `null` when the history is
   * private to this viewer, so a page can be refused after the profile said it was shared. That is
   * shown as the privacy message and yields an empty page: reading it as an empty history would say
   * "No spottings logged yet." about a spotter who has them.
   */
  private async fetchPublicPage(offset: number, limit: number): Promise<MyEvent[] | null> {
    const data = await this.graphql.request<GetPublicSpottingsData, GetPublicSpottingsVars>(
      GET_PUBLIC_SPOTTINGS_QUERY,
      { id: this.profileId(), limit, offset },
    );
    if (this.isDestroyed) {
      return null;
    }
    const events = data.publicUser?.spottings ?? null;
    if (events === null) {
      this._hiddenSince.set(true);
      return [];
    }
    return events;
  }

  /**
   * Downloads the caller's whole history. `_events` is only the pages the list has loaded, so a
   * naive export would silently stop where "Load more" did: this continues from there, page after
   * page, until one comes back short.
   *
   * It gathers into its own array rather than `_events`: appending thousands of rows would make
   * the list render all of them, which is the cost the paging exists to avoid. A failure is shown in
   * a toast and nothing is downloaded, because a file holding only the first pages would look
   * complete and not be.
   */
  protected async exportHistory(format: "csv" | "json"): Promise<void> {
    if (!this.isBrowser || !this.isOwnProfile() || this._exportRows() !== null) {
      return;
    }
    this._exportRows.set(this._events().length);
    try {
      const events = await this.fetchWholeHistory();
      if (events === null) {
        return;
      }
      const rows = buildSpottingExportRows(events);
      if (format === "csv") {
        downloadCsv(
          `${MY_SPOTTINGS_EXPORT_BASENAME}.csv`,
          toCsv(MY_SPOTTINGS_EXPORT_COLUMNS, rows),
          this.isBrowser,
        );
      } else {
        downloadJson(`${MY_SPOTTINGS_EXPORT_BASENAME}.json`, rows, this.isBrowser);
      }
      this.toast.success(`Exported ${rows.length} spottings`);
    } catch (err) {
      this.toast.error(
        "Couldn't export spottings",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      this._exportRows.set(null);
    }
  }

  /**
   * The pages already loaded plus every page after them, ending at the first short one, or `null`
   * if the component is destroyed first.
   */
  private async fetchWholeHistory(): Promise<MyEvent[] | null> {
    const events = [...this._events()];
    let more = this._hasMore();
    while (more) {
      const page = await this.fetchEventsPage(events.length, EXPORT_PAGE_SIZE);
      if (page === null) {
        return null;
      }
      events.push(...page);
      this._exportRows.set(events.length);
      more = page.length === EXPORT_PAGE_SIZE;
    }
    return events;
  }

  protected _canDelete(event: MyEvent): boolean {
    // Only the owner's own entries: a visitor's request would be refused by the server anyway.
    return this.isOwnProfile() && Date.now() - klInstant(event.created) <= DELETE_WINDOW_MS;
  }

  protected onNotesClick(event: MyEvent): void {
    if (this._hoverCapable()) {
      this._tooltipEventId.set(event.id);
    } else {
      this._modalEvent.set(event);
    }
  }

  protected onModalOpenChange(isOpen: boolean): void {
    if (!isOpen) {
      this._modalEvent.set(null);
    }
  }

  async deleteEvent(eventId: string): Promise<void> {
    if (!confirm("Delete this spotting entry? This can't be undone.")) {
      return;
    }
    this._deletingId.set(eventId);
    try {
      const captchaToken = await this.recaptcha.execute("deleteSpottingEntry");
      const data = await this.graphql.request<DeleteEventData, DeleteEventVars>(
        DELETE_EVENT_MUTATION,
        { deleteEventInput: { id: eventId } },
        { "g-recaptcha-response": captchaToken },
      );
      if (data.deleteEvent.ok) {
        this._events.update((list) => list.filter((event) => event.id !== eventId));
        this.toast.success(`Deletion of spotting entry #${eventId} successful.`);
        // Deleting a whole page of a longer history must not read as "no spottings": fetch the older ones.
        if (this._events().length === 0 && this._hasMore()) {
          void this.loadMore();
        }
      } else {
        this.toast.error("Unknown error on deletion", "Please refresh the page and try again.");
      }
    } catch (err) {
      this.toast.error("Couldn't delete", err instanceof Error ? err.message : "Unknown error");
    } finally {
      this._deletingId.set(null);
    }
  }
}
