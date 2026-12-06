import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { Meta, Title } from "@angular/platform-browser";
import { Router, RouterLink } from "@angular/router";

import { AuthService } from "../../../core/auth/auth.service";
import { injectIsBrowser } from "../../../core/composables/is-browser";
import { graphqlResource } from "../../../core/graphql/graphql-client";
import { metricTooltip } from "../../../core/methodology/methodology-render.util";
import { readStorageItem, writeStorageItem } from "../../../core/util/web-storage.util";
import { OpenDataDownload } from "../../../domain-ui/open-data-download/open-data-download";
import { AppFooterComponent } from "../../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../../shell/app-nav/app-nav.component";
import { HlmButton } from "../../../ui/button/button";
import { HlmCombobox, type ComboboxItem } from "../../../ui/combobox/combobox";
import { InfoPopover } from "../../../ui/info-popover/info-popover";
import {
  RetryBannerComponent,
  type RetryableResource,
} from "../../../ui/retry-banner/retry-banner.component";
import { injectAssetFaultsFlag } from "../data/asset-flag";
import { FaultActionsService } from "../data/fault-actions.service";
import { STICKY_NAV_SCROLL_PADDING, focusIsLost } from "../data/fault-sheet.service";
import { EQUIPMENT_METHOD_LINK, FAULT_TEXT } from "../data/status-labels.util";
import { ToReviewComponent } from "../moderation/to-review.component";
import { FinderRowComponent } from "./finder-row.component";
import {
  FINDER_BOARD_QUERY,
  FINDER_STATIONS_QUERY,
  type FinderBoardQueryData,
  type FinderStationsQueryData,
} from "./station-finder.queries";
import {
  RECENT_STATIONS_KEY,
  finderLists,
  parseRecentStations,
  withRecentStation,
} from "./station-finder.util";

const TITLE = "Find a station | MLPTF";
/** The words of the page that its status line also says. */
const WORDS = {
  off: "This page is not available right now.",
  checking: "Checking rider reports…",
  loaded: "Rider reports loaded.",
  failed: "Couldn't load reports.",
} as const;
const DESCRIPTION =
  "Check a station before you travel: lifts and escalators that riders report broken. A lift with no reports may still be broken.";

/**
 * `/station`, the station finder (product spec 7.1, 9.2, 9.3): a station picker, the stations
 * looked up before on this device, the lifts and escalators with problems everywhere, and the ones
 * fixed lately. Rows link to the station page; there are no vote buttons here.
 *
 * While `ASSET_FAULTS` is off, by the flag or by the board, it says only that the page is not
 * available, and until the flag is known it renders nothing (spec 1.1a). The reports are read in
 * the browser only: the server HTML is cached, so it says "Checking rider reports…" and never what
 * any lift is doing.
 *
 * Moderators get **To review** first (spec 7.10): `ToReviewComponent`, loaded lazily and for a
 * signed-in account only, which asks the backend whether it is a moderator's.
 */
@Component({
  selector: "app-station-index",
  imports: [
    RouterLink,
    AppNavComponent,
    AppFooterComponent,
    HlmButton,
    HlmCombobox,
    InfoPopover,
    RetryBannerComponent,
    FinderRowComponent,
    ToReviewComponent,
    OpenDataDownload,
  ],
  // `app-unit-state` reads its minute clock and class labels from this. Nothing is bound to it, so
  // it reads no board and sends nothing.
  providers: [FaultActionsService],
  template: `
    <app-nav />

    <div class="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 p-4 sm:p-6">
      <main
        class="flex flex-1 flex-col gap-6"
        data-testid="station-finder"
        (focusin)="riderWasHere = true"
      >
        @if (shown()) {
          <!-- Moderators' "To review" (spec 9.2), first on the page. Keyed by account, so nothing
               of one account is shown to the next. -->
          @for (viewer of signedInViewer(); track viewer) {
            @defer (on immediate) {
              <app-to-review />
            }
          }
          <div class="flex flex-col gap-3">
            <h1 class="text-2xl font-bold" data-testid="finder-title">Find a station</h1>
            <hlm-combobox
              #picker
              class="h-11"
              [aria-label]="'Find a station'"
              placeholder="Station…"
              [constrainWidth]="true"
              [items]="stationItems()"
              [emptyMessage]="noStation(picker.search())"
              (valueChange)="open($event)"
            />
            @if (stations.hasError()) {
              <app-retry-banner
                [resource]="stationsRetry"
                message="Couldn't load the station list."
                retries="station list"
                data-testid="finder-stations-failed"
                (focusin)="stationsRetry.hold()"
              />
            }
            @if (recent().length > 0) {
              <div class="flex flex-wrap items-center gap-2" data-testid="finder-recent">
                <span id="finder-recent-label" class="text-base">Recent:</span>
                <ul class="flex min-w-0 flex-wrap gap-2" aria-labelledby="finder-recent-label">
                  @for (station of recent(); track station.id) {
                    <li class="max-w-full">
                      <a
                        hlmBtn
                        variant="outline"
                        size="xl"
                        [routerLink]="['/station', station.id]"
                        (click)="remember(station.id)"
                      >
                        {{ station.displayName }}
                      </a>
                    </li>
                  }
                </ul>
              </div>
            }
          </div>
        }
        @if (shown() !== undefined) {
          <!-- One line that stays, so a screen reader hears how the read ended (WCAG 4.1.3). It
               is seen while the first answer is out: also in the server HTML, which is cached, so
               it never says "No current reports". -->
          <p
            class="text-base"
            [class.sr-only]="!shown() || board.data() !== undefined || board.hasError()"
            role="status"
            data-testid="finder-status"
          >
            {{ status() }}
          </p>
        }
        @switch (shown()) {
          @case (false) {
            <h1
              #offHeading
              tabindex="-1"
              class="text-xl font-semibold outline-none"
              data-testid="finder-off"
            >
              {{ words.off }}
            </h1>
            <a
              hlmBtn
              variant="outline"
              size="xl"
              class="self-start"
              routerLink="/"
              data-testid="finder-home"
            >
              Go to the home page
            </a>
          }
          @case (true) {
            @if (board.data(); as data) {
              <!-- A failed re-read keeps the lists: they must not pass for current ones. -->
              @if (board.hasError()) {
                <app-retry-banner
                  [resource]="boardRetry"
                  [message]="text.notRefreshed"
                  retries="reports"
                  (focusin)="boardRetry.hold()"
                />
              }
              <section
                class="flex flex-col gap-3"
                aria-labelledby="finder-lifts-heading"
                data-testid="finder-lifts"
              >
                <div class="flex items-center gap-2">
                  <h2
                    #liftsHeading
                    id="finder-lifts-heading"
                    tabindex="-1"
                    class="text-lg font-semibold outline-none"
                  >
                    Lifts with problems ({{ lists().lifts.length }})
                  </h2>
                  <app-info-popover
                    label="Lifts"
                    ariaLabel="About these states"
                    [content]="statesInfo"
                    [link]="methodologyLink"
                    testId="finder-states-popover"
                    data-testid="finder-states-info"
                  />
                </div>
                @if (lists().lifts.length > 0) {
                  <ul class="flex flex-col gap-3">
                    @for (unit of lists().lifts; track unit.asset.id) {
                      <li>
                        <app-finder-row
                          [unit]="unit"
                          [now]="actions.now()"
                          (opened)="remember($event)"
                        />
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="text-base">
                    No lift problems reported. This does not mean all lifts work.
                  </p>
                }
              </section>

              <section
                class="flex flex-col gap-3"
                aria-labelledby="finder-escalators-heading"
                data-testid="finder-escalators"
              >
                <h2 id="finder-escalators-heading" class="text-lg font-semibold">
                  Escalators with problems ({{ lists().escalators.length }})
                </h2>
                @if (lists().escalators.length > 0) {
                  <ul class="flex flex-col gap-3">
                    @for (unit of lists().escalators; track unit.asset.id) {
                      <li>
                        <app-finder-row
                          [unit]="unit"
                          [now]="actions.now()"
                          (opened)="remember($event)"
                        />
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="text-base">
                    No escalator problems reported. This does not mean all escalators work.
                  </p>
                }
              </section>

              @if (lists().fixed.length > 0) {
                <section
                  class="flex flex-col gap-3"
                  aria-labelledby="finder-fixed-heading"
                  data-testid="finder-fixed"
                >
                  <div class="flex items-center gap-2">
                    <h2 id="finder-fixed-heading" class="text-lg font-semibold">
                      Fixed in the last {{ data.assetRules.closedShownHours }} hours ({{
                        lists().fixed.length
                      }})
                    </h2>
                    <app-info-popover
                      label="Fixed"
                      ariaLabel="About what is listed as fixed"
                      [content]="fixedInfo"
                      [link]="methodologyLink"
                      testId="finder-fixed-popover"
                      data-testid="finder-fixed-info"
                    />
                  </div>
                  <ul class="flex flex-col gap-3">
                    @for (unit of lists().fixed; track unit.asset.id) {
                      <li>
                        <app-finder-row
                          [unit]="unit"
                          [now]="actions.now()"
                          [showClass]="true"
                          (opened)="remember($event)"
                        />
                      </li>
                    }
                  </ul>
                </section>
              }
            } @else if (board.hasError()) {
              <app-retry-banner
                [resource]="boardRetry"
                [message]="words.failed"
                retries="reports"
                (focusin)="boardRetry.hold()"
              />
            }

            <p class="text-muted-foreground text-base" data-testid="finder-disclaimer">
              Only what riders have reported. A lift with no reports may still be broken.
            </p>
            <!-- Only while a board has said reporting is on. Its OpenStreetMap credit is the one
                 for the lists above. -->
            @if (board.data()?.assetRules.enabled) {
              <open-data-download />
            }
          }
        }
      </main>
      <app-footer />
    </div>
  `,
})
export class StationIndexPage {
  private readonly isBrowser = injectIsBrowser();
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  protected readonly actions = inject(FaultActionsService);
  protected readonly equipment = injectAssetFaultsFlag();
  private readonly auth = inject(AuthService);
  /** The signed-in account, as a list of one for the template; none signed out. */
  protected readonly signedInViewer = computed(() => {
    const uid = this.auth.user()?.uid;
    return this.auth.isLoggedIn() && uid ? [uid] : [];
  });

  /** Nothing of the finder is read on the server, or unless the flag is known and not off. */
  private readonly reading = computed(() => this.isBrowser && this.equipment.shown() === true);

  protected readonly stations = graphqlResource<FinderStationsQueryData>(() =>
    this.reading() ? { query: FINDER_STATIONS_QUERY } : undefined,
  );
  protected readonly board = graphqlResource<FinderBoardQueryData>(() =>
    this.reading() ? { query: FINDER_BOARD_QUERY } : undefined,
  );

  /** The board knows first when the flag was switched off since it was read (cached HTML, an open
   *  page), also while the flag cannot be read again. */
  private readonly boardSaysOff = computed(() => this.board.data()?.assetRules.enabled === false);
  /** What the page shows: the flag, overruled by the board. The reads stay tied to the flag: tied
   *  to this, dropping the board would start reading it again. */
  protected readonly shown = computed(() => (this.boardSaysOff() ? false : this.equipment.shown()));
  /** The board has turned the page off under the rider at least once. */
  private readonly switchedOff = signal(false);
  /** The focus has been somewhere in the page. */
  protected riderWasHere = false;

  private readonly pickerHost = viewChild("picker", { read: ElementRef<HTMLElement> });
  private readonly liftsHeading = viewChild<ElementRef<HTMLElement>>("liftsHeading");
  private readonly offHeading = viewChild<ElementRef<HTMLElement>>("offHeading");
  protected readonly stationsRetry = this.retryable(this.stations, () =>
    this.pickerHost()?.nativeElement.querySelector("input"),
  );
  protected readonly boardRetry = this.retryable(
    this.board,
    () => (this.liftsHeading() ?? this.offHeading())?.nativeElement,
  );
  /** What the status line says: how the reports read stands. */
  protected readonly status = computed(() => {
    // Off from the start needs no words of its own: the heading says it.
    if (this.shown() === false) return this.switchedOff() ? WORDS.off : "";
    if (!this.boardRetry.asked()) {
      if (this.board.hasError()) return this.board.data() ? FAULT_TEXT.notRefreshed : WORDS.failed;
      if (this.board.data()) return WORDS.loaded;
    }
    return WORDS.checking;
  });

  protected readonly stationItems = computed<ComboboxItem<string>[]>(() =>
    (this.stations.data()?.stations ?? [])
      .map((station) => ({ label: station.displayName, value: station.id }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  private readonly recentIds = signal<string[]>([]);
  /** The recent stations by name; one the list no longer has is left out. */
  protected readonly recent = computed(() => {
    const byId = new Map(this.stations.data()?.stations.map((station) => [station.id, station]));
    return this.recentIds().flatMap((id) => byId.get(id) ?? []);
  });

  protected readonly lists = computed(() => finderLists(this.board.data()?.unitBoard ?? []));

  protected readonly text = FAULT_TEXT;
  protected readonly words = WORDS;
  protected readonly methodologyLink = EQUIPMENT_METHOD_LINK;
  protected readonly statesInfo = metricTooltip("equipment.states");
  protected readonly fixedInfo = metricTooltip("equipment.closed-shown");

  constructor() {
    const title = inject(Title);
    const meta = inject(Meta);
    // Only while the flag lets the finder show, so an "off" page says nothing about equipment.
    effect((onCleanup) => {
      if (this.shown() !== true) return;
      const routeTitle = title.getTitle();
      const siteDescription = meta.getTag('name="description"')?.content;
      title.setTitle(TITLE);
      meta.updateTag({ name: "description", content: DESCRIPTION });
      meta.updateTag({ property: "og:title", content: TITLE });
      meta.updateTag({ property: "og:description", content: DESCRIPTION });
      onCleanup(() => {
        title.setTitle(routeTitle);
        // After a server render the tag already held ours: there is nothing to put back.
        if (siteDescription === undefined || siteDescription === DESCRIPTION) {
          meta.removeTag('name="description"');
        } else {
          meta.updateTag({ name: "description", content: siteDescription });
        }
        meta.removeTag('property="og:title"');
        meta.removeTag('property="og:description"');
      });
    });

    if (!this.isBrowser) return;
    // After the first render, so the server's HTML and the browser's first render agree.
    afterNextRender(() =>
      this.recentIds.set(parseRecentStations(readStorageItem("local", RECENT_STATIONS_KEY))),
    );
    effect(() => {
      if (!this.boardSaysOff()) return;
      this.switchedOff.set(true);
      // The picker and the lists go, with whatever had the focus.
      if (this.riderWasHere) this.focusIfLost(() => this.offHeading()?.nativeElement);
      untracked(() => this.equipment.reload());
    });
    const onVisible = (): void => {
      if (document.visibilityState === "visible") this.board.reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    // A control that takes focus under the sticky nav is scrolled clear of it (WCAG 2.4.11).
    const root = document.documentElement;
    root.style.scrollPaddingTop = STICKY_NAV_SCROLL_PADDING;
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener("visibilitychange", onVisible);
      root.style.removeProperty("scroll-padding-top");
    });
  }

  /**
   * A read as its retry banner sees it. Try Now is remembered until that read answers. And when the
   * banner goes with the rider on it (they pressed Try Now, or the answer came by itself while its
   * button had focus), the focus goes to `home`, never left on <body> (spec 9.4).
   */
  private retryable(
    read: RetryableResource & { hasError: () => boolean },
    home: () => HTMLElement | null | undefined,
  ) {
    const asked = signal(false);
    let held = false;
    effect(() => {
      const failed = read.hasError();
      // Answered: it worked, or the countdown to the next retry has started.
      if (!failed || read.retryCountdownSec() !== null) asked.set(false);
      if (failed || !held) return;
      held = false;
      this.focusIfLost(home);
    });
    return {
      asked: asked.asReadonly(),
      retryCountdownSec: read.retryCountdownSec,
      retryNow: () => {
        held = true;
        asked.set(true);
        read.retryNow();
      },
      hold: () => void (held = true),
    };
  }

  /** After the next render, `home` takes the focus if nothing has it: never left on <body> (spec
   *  9.4), and never taken from where the rider has put it. */
  private focusIfLost(home: () => HTMLElement | null | undefined): void {
    afterNextRender(
      () => {
        if (focusIsLost()) home()?.focus();
      },
      { injector: this.injector },
    );
  }

  /** A station picked in the box; `undefined` is the box being emptied. */
  protected open(id: string | undefined): void {
    if (!id) return;
    this.remember(id);
    void this.router.navigate(["/station", id]);
  }

  protected remember(id: string): void {
    const ids = withRecentStation(this.recentIds(), id);
    this.recentIds.set(ids);
    writeStorageItem("local", RECENT_STATIONS_KEY, JSON.stringify(ids));
  }

  protected noStation(typed: string): string {
    if (this.stations.data()) return `No station matches '${typed.trim()}'.`;
    return this.stations.hasError() ? "Couldn't load the station list." : "Loading stations…";
  }
}
