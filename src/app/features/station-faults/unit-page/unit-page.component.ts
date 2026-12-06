import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  RESPONSE_INIT,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from "@angular/core";
import { Meta, Title } from "@angular/platform-browser";
import { RouterLink } from "@angular/router";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronDown, lucideChevronLeft } from "@ng-icons/lucide";

import { injectIsBrowser } from "../../../core/composables/is-browser";
import { GraphQLClient, graphqlResource } from "../../../core/graphql/graphql-client";
import { metricTooltip } from "../../../core/methodology/methodology-render.util";
import { OsmCredit, fromOsm } from "../../../domain-ui/osm-credit/osm-credit";
import { AppFooterComponent } from "../../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../../shell/app-nav/app-nav.component";
import { HlmButton } from "../../../ui/button/button";
import { InfoPopover } from "../../../ui/info-popover/info-popover";
import { RetryBannerComponent } from "../../../ui/retry-banner/retry-banner.component";
import { HlmSkeleton } from "../../../ui/skeleton/skeleton";
import { NotFoundPage } from "../../not-found/not-found.page";
import { injectAssetFaultsFlag } from "../data/asset-flag";
import { FaultActionsService } from "../data/fault-actions.service";
import {
  FaultSheetService,
  STICKY_NAV_SCROLL_PADDING,
  focusIsLost,
} from "../data/fault-sheet.service";
import {
  UNIT_ISSUES_QUERY,
  UNIT_PAGE_QUERY,
  type IssuePage,
  type TimelineIssue,
  type UnitIssuesQueryData,
  type UnitIssuesQueryVars,
  type UnitPageQueryData,
  type UnitPageQueryVars,
  type UnitStatus,
} from "../data/fault.queries";
import { operatorsFor } from "../data/operator-contacts";
import type { PendingSend } from "../data/pending-send.util";
import {
  EQUIPMENT_METHOD_LINK,
  FAULT_TEXT,
  classWord,
  classedName,
  unitName,
} from "../data/status-labels.util";
import {
  beyondFirstPage,
  earlierIssueLine,
  earlierIssues,
  headline,
  reportCountLine,
  topIssue,
} from "../data/timeline.util";
import { GoneSendComponent } from "../gone-send/gone-send.component";
import { ModeratorToolsComponent } from "../moderation/moderator-tools.component";
import { OperatorContactComponent } from "../operator-contact/operator-contact.component";
import { ReportSheetComponent } from "../report-sheet/report-sheet.component";
import { TimelineComponent } from "../timeline/timeline.component";
import { TrappedInLiftComponent } from "../trapped/trapped-in-lift.component";
import { UnitRowComponent } from "../unit-row/unit-row.component";

/** What **Show older issues** is doing, and has read, for one unit. */
interface OlderRead {
  assetId: string;
  state: "loading" | "failed" | "loaded";
  /** Every issue listed when it was asked, plus the pages after them: one a re-read pushes off
   *  the board's first page stays listed. */
  issues: TimelineIssue[];
  /** The last page read; `null` until one is. */
  pageInfo: IssuePage["pageInfo"] | null;
}

/** The title of the wildcard route (app.routes.ts), which a unit that is not listed takes. */
const NOT_FOUND_TITLE = "MLPTF | Page not found";

/** A summary that reads as a disclosure: no browser marker, our chevron turned when open. */
const SUMMARY =
  "focus-visible:ring-ring flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg outline-none focus-visible:ring-3 [&::-webkit-details-marker]:hidden";

/**
 * `/station/:id/unit/:assetId`: one lift or escalator (product spec 7.6, 9.2), where a rider decides
 * whether to travel. The back link to the station and **Trapped in a lift?**; the unit's name,
 * inside or outside the gates and how to find it; its state with the headline and "Reported broken
 * N times by M riders"; the vote buttons or **Report broken**; for a lift, the operator to ask;
 * **What happened** as an ordered list; and the earlier issues, collapsed.
 *
 * It is a station page: while `ASSET_FAULTS` is off it reads nothing about the unit and says only
 * that it is not available, with the way back to the station.
 *
 * The server renders the identity only (`UNIT_PAGE_QUERY`), so its cached HTML says "Checking
 * rider reports…" and holds no state and nothing per viewer. The state, the timeline and the
 * history are one browser read (`FaultActionsService` bound to this unit), refreshed after the
 * rider's own action and when the tab comes back. A unit not listed at this station answers 404
 * with "That unit is no longer listed." and a link to the station.
 *
 * A moderator by that read also gets **More** (spec 7.10; `ModeratorToolsComponent`, loaded
 * lazily), which stays when the unit goes under it, for the dismissal's **Undo**.
 */
@Component({
  selector: "app-unit-page",
  imports: [
    RouterLink,
    NgIcon,
    HlmButton,
    HlmSkeleton,
    RetryBannerComponent,
    GoneSendComponent,
    AppNavComponent,
    AppFooterComponent,
    NotFoundPage,
    OperatorContactComponent,
    ReportSheetComponent,
    TimelineComponent,
    TrappedInLiftComponent,
    UnitRowComponent,
    InfoPopover,
    ModeratorToolsComponent,
    OsmCredit,
  ],
  providers: [
    FaultActionsService,
    FaultSheetService,
    provideIcons({ lucideChevronDown, lucideChevronLeft }),
  ],
  template: `
    @if (stationNotFound()) {
      <!-- The app's 404 page, with its own nav and footer; on the server it sets the 404 status. -->
      <app-not-found data-testid="unit-not-found" />
    } @else {
      <app-nav />
      <div class="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 p-4 sm:p-6">
        <main class="flex flex-1 flex-col gap-5" data-testid="unit-page">
          <!-- Outside the branches, and from the route: the way back and Trapped in a lift? (spec
               7.13) stand while the unit loads (also the cached server HTML when its read failed)
               and when it cannot be read. Trapped in a lift? not while ASSET_FAULTS is off or
               unknown. -->
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <a
              [routerLink]="['/station', id()]"
              class="focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 rounded-md text-base font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3"
              data-testid="unit-back"
            >
              <ng-icon name="lucideChevronLeft" class="size-4 shrink-0" aria-hidden="true" />
              @if (station(); as station) {
                <span class="sr-only">Back to</span>
                {{ station.displayName }}
              } @else {
                Back to the station
              }
            </a>
            <!-- Left out only once the unit is known not to be a lift. -->
            @if (equipment.shown() && (!asset() || isLift())) {
              <app-trapped-in-lift />
            }
          </div>

          @if (equipment.shown() === false) {
            <!-- Nothing about the unit: only this, and the way back above. -->
            <h1 class="text-xl font-semibold" data-testid="unit-off">
              This page is not available right now.
            </h1>
          } @else if (identity.hasError()) {
            <app-retry-banner [resource]="identity" message="Couldn't load this unit." />
          } @else if (station(); as station) {
            @if (asset(); as asset) {
              <header class="flex flex-col gap-1">
                <h1 class="text-2xl font-bold" data-testid="unit-title">
                  @if (kindWord(); as word) {
                    <span class="text-muted-foreground font-normal">{{ word }} ·</span>
                  }
                  {{ name() }}
                </h1>
                @if (gatesLine(); as gates) {
                  <p class="text-base" data-testid="unit-gates">{{ gates }}</p>
                }
                @if (asset.longDescription) {
                  <p class="text-muted-foreground text-base" data-testid="unit-description">
                    {{ asset.longDescription }}
                  </p>
                }
              </header>
            }

            <!-- Exists before the unit can go, so a gone unit is announced (spec 9.4). -->
            <p role="status" class="sr-only" data-testid="unit-gone-status">
              {{ goneAnnouncement() }}
            </p>

            @if (notListed()) {
              <div class="flex flex-col gap-3" data-testid="unit-not-listed">
                <!-- With no unit to name (removed, merged or hidden), the message is the heading. -->
                @if (asset()) {
                  <p #goneMessage tabindex="-1" class="text-base font-medium outline-none">
                    That unit is no longer listed.
                  </p>
                } @else {
                  <h1 #goneMessage tabindex="-1" class="text-xl font-semibold outline-none">
                    That unit is no longer listed.
                  </h1>
                }
                @if (goneSend(); as pending) {
                  <app-gone-send [pending]="pending" (discarded)="focusStationLink()" />
                }
                <a
                  #stationLink
                  hlmBtn
                  variant="outline"
                  size="xl"
                  class="self-start"
                  [routerLink]="['/station', station.id]"
                  data-testid="unit-not-listed-link"
                >
                  Go to {{ station.displayName }}
                </a>
              </div>
            } @else if (unit(); as unit) {
              <!-- A failed re-read keeps the last state: it must not pass for the current one. -->
              @if (actions.board.hasError()) {
                <app-retry-banner [resource]="actions.board" [message]="text.notRefreshed" />
              }
              @if (!actions.reportingOpen() && !pausedSaidByRow()) {
                <p class="text-base font-medium" data-testid="unit-paused">{{ text.paused }}</p>
              }
              <app-unit-row
                [unit]="rowUnit() ?? unit"
                [onPage]="true"
                (reportBroken)="openSheet(unit)"
              >
                @if (headline(); as line) {
                  <p class="text-base font-medium" data-testid="unit-headline">{{ line }}</p>
                }
                @if (reportCount(); as line) {
                  <div class="flex flex-wrap items-center gap-x-2">
                    <p class="text-base" data-testid="unit-report-count">{{ line }}</p>
                    <app-info-popover
                      label="These numbers"
                      ariaLabel="About these numbers"
                      [content]="tallyInfo"
                      [link]="methodologyLink"
                      testId="tally-popover"
                      data-testid="unit-report-info"
                    />
                  </div>
                }
              </app-unit-row>
            } @else if (actions.board.hasError()) {
              <app-retry-banner [resource]="actions.board" message="Couldn't load reports." />
            } @else if (asset()) {
              <!-- Also the server HTML: it is cached, so it never says "No current reports". -->
              <p class="text-base" role="status" data-testid="unit-checking">
                Checking rider reports…
              </p>
            }

            <!-- Why the moderator's controls went; exists before it is said (spec 9.4). -->
            <p
              #refusalLine
              role="status"
              tabindex="-1"
              class="text-base font-medium outline-none"
              [class.sr-only]="!actions.moderationRefusal()"
              data-testid="mod-refusal"
            >
              {{ actions.moderationRefusal() }}
            </p>
            @if (actions.isModerator()) {
              @for (key of moderatedUnit(); track key) {
                @defer (on immediate) {
                  <app-moderator-tools [assetId]="key" [issues]="moderatedIssues()" />
                }
              }
            }

            @if (!notListed()) {
              <!-- Spec 7.12, from the identity read: also while reports load or fail. -->
              @if (contactsShown() && operators().length > 0) {
                <app-operator-contact
                  mode="ask"
                  [operators]="operators()"
                  [station]="station.displayName"
                  [units]="[fullName()]"
                  [at]="actions.now()"
                />
              }

              @if (top(); as issue) {
                <section
                  class="flex flex-col gap-3 pt-2"
                  aria-labelledby="unit-what-happened-heading"
                  data-testid="unit-what-happened"
                >
                  <h2
                    id="unit-what-happened-heading"
                    class="text-lg font-semibold"
                    data-testid="unit-what-happened-heading"
                  >
                    What happened
                  </h2>
                  <app-fault-timeline
                    [issue]="issue"
                    [now]="actions.now()"
                    [rules]="actions.rules()"
                    [showNotes]="actions.notesShown()"
                  />
                </section>
              }

              @if (earlier().length > 0) {
                <details class="group/earlier flex flex-col" data-testid="earlier-issues">
                  <summary
                    #earlierSummary
                    [class]="summary + ' text-lg font-semibold'"
                    data-testid="earlier-issues-summary"
                  >
                    Earlier issues ({{ earlier().length }}{{ olderHidden() ? "+" : "" }})
                    <ng-icon
                      name="lucideChevronDown"
                      class="size-5 shrink-0 transition-transform group-open/earlier:rotate-180 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </summary>
                  <ul class="flex flex-col gap-2 pt-1">
                    @for (issue of earlier(); track issue.id) {
                      <li>
                        <details
                          class="group/issue border-border rounded-lg border"
                          data-testid="earlier-issue"
                        >
                          <summary
                            #issueSummary
                            [class]="summary + ' px-3 text-base'"
                            data-testid="earlier-issue-line"
                          >
                            {{ earlierLine(issue) }}
                            <ng-icon
                              name="lucideChevronDown"
                              class="size-4 shrink-0 transition-transform group-open/issue:rotate-180 motion-reduce:transition-none"
                              aria-hidden="true"
                            />
                          </summary>
                          <div class="px-3 pt-1 pb-3">
                            <app-fault-timeline
                              [issue]="issue"
                              [now]="actions.now()"
                              [rules]="actions.rules()"
                              [showNotes]="actions.notesShown()"
                            />
                          </div>
                        </details>
                      </li>
                    }
                  </ul>
                  <div class="flex flex-col items-start gap-2 pt-3">
                    <!-- Exists before its text changes, like the rows' status lines, and outlives
                         the button. -->
                    <p
                      role="status"
                      class="text-base"
                      [class.sr-only]="olderState() !== 'failed'"
                      data-testid="earlier-issues-status"
                    >
                      @if (olderState() === "failed") {
                        <span data-testid="earlier-issues-error">Couldn't load older issues.</span>
                      } @else if (olderState() === "loaded") {
                        Older issues loaded.
                      }
                    </p>
                    @if (olderHidden()) {
                      <button
                        hlmBtn
                        variant="outline"
                        size="xl"
                        [attr.aria-disabled]="olderState() === 'loading' || null"
                        (click)="showOlder()"
                        data-testid="earlier-issues-more"
                      >
                        @switch (olderState()) {
                          @case ("loading") {
                            Loading…
                          }
                          @case ("failed") {
                            Try again
                          }
                          @default {
                            Show older issues
                          }
                        }
                      </button>
                    }
                  </div>
                </details>
              }
            }
            @if (fromMap()) {
              <osm-credit />
            }
          } @else {
            <div class="flex flex-col gap-4" data-testid="unit-loading">
              <div hlmSkeleton class="h-8 w-full max-w-md"></div>
              <div hlmSkeleton class="h-32 w-full"></div>
            </div>
          }
        </main>

        <app-footer />
      </div>

      @if (equipment.shown()) {
        @defer (when sheet.isOpen(); prefetch on idle) {
          <app-fault-report-sheet />
        }
      }
    }
  `,
})
export class UnitPage {
  /** The station id, from the route. */
  readonly id = input.required<string>();
  readonly assetId = input.required<string>();

  protected readonly actions = inject(FaultActionsService);
  protected readonly sheet = inject(FaultSheetService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly responseInit = inject(RESPONSE_INIT);
  private readonly client = inject(GraphQLClient);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly text = FAULT_TEXT;
  protected readonly summary = SUMMARY;
  /** The ⓘ beside "Reported broken N times": what that line and the buttons each count. */
  protected readonly tallyInfo = metricTooltip("equipment.tally");
  protected readonly methodologyLink = EQUIPMENT_METHOD_LINK;

  /** The backend rejects a non-numeric id with a GraphQL error (a retry banner and a Sentry event),
   *  so such an id is not found without asking, as on the station page. */
  private readonly hasNumericIds = computed(
    () => /^\d+$/.test(this.id()) && /^\d+$/.test(this.assetId()),
  );

  /** Nothing about the unit is read until station pages may show equipment. */
  protected readonly equipment = injectAssetFaultsFlag();

  protected readonly identity = graphqlResource<UnitPageQueryData, UnitPageQueryVars>(() =>
    this.equipment.shown() && this.hasNumericIds()
      ? { query: UNIT_PAGE_QUERY, variables: { stationId: this.id(), assetId: this.assetId() } }
      : undefined,
  );
  protected readonly station = computed(() => this.identity.data()?.stations[0]);
  protected readonly asset = computed(() => this.identity.data()?.assets[0]);
  /** OpenStreetMap is credited where its units show, from the server's HTML on. */
  protected readonly fromMap = computed(() => {
    const asset = this.asset();
    return !!asset && fromOsm(asset);
  });
  protected readonly stationNotFound = computed(
    () => !this.hasNumericIds() || this.identity.data()?.stations.length === 0,
  );
  /** The station exists, but the unit is not listed at it: gone, hidden, or at another station. */
  private readonly notListedHere = computed(
    () => !!this.station() && this.identity.data()?.assets.length === 0,
  );

  /** The board as this page reads it: one unit, its timeline and its listed issues. */
  private readonly board = computed(() => {
    const data = this.actions.board.data();
    return data && "assetIssues" in data ? data : null;
  });
  protected readonly unit = computed(() => this.board()?.unitBoard[0] ?? null);
  /** The row's copy: the service drops a previous viewer's side and Undo until the re-read lands. */
  protected readonly rowUnit = computed(() => this.actions.units()?.[0] ?? null);
  /** Not listed when the page was rendered, or gone (merged or hidden) since. */
  protected readonly notListed = computed(
    () => this.notListedHere() || this.board()?.unitBoard.length === 0,
  );
  /** The row's answer to a tap refused for the pause already says it: once on this screen. */
  protected readonly pausedSaidByRow = computed(() => {
    const state = this.actions.rowState(this.assetId());
    return state?.kind === "message" && state.text === FAULT_TEXT.paused;
  });
  /** The unit that went while it was on screen, with focus elsewhere: say so once. */
  private readonly goneSaidFor = signal<string | null>(null);
  protected readonly goneAnnouncement = computed(() =>
    this.notListed() && this.goneSaidFor() === this.assetId() ? FAULT_TEXT.unitGone : "",
  );
  /** A kept tap on this unit that never reached the server, once no row can show it. */
  protected readonly goneSend = computed<PendingSend | undefined>(() =>
    this.actions.notSent().find((pending) => pending.unitKey === this.assetId()),
  );
  private readonly row = viewChild(UnitRowComponent);
  private readonly goneMessage = viewChild<ElementRef<HTMLElement>>("goneMessage");
  private readonly stationLink = viewChild<ElementRef<HTMLElement>>("stationLink");
  private readonly refusalLine = viewChild<ElementRef<HTMLElement>>("refusalLine");
  private readonly earlierSummary = viewChild<ElementRef<HTMLElement>>("earlierSummary");
  private readonly issueSummaries = viewChildren<ElementRef<HTMLElement>>("issueSummary");

  protected readonly kindWord = computed(() => {
    const asset = this.asset();
    return asset ? classWord(asset) : "";
  });
  protected readonly name = computed(() => {
    const asset = this.asset();
    return asset ? unitName(asset) : "";
  });
  /** "Lift KJ: …", for the tab title, the share tags and the message to the operator. */
  protected readonly fullName = computed(() => {
    const asset = this.asset();
    return asset ? classedName(asset) : "";
  });
  protected readonly isLift = computed(() => this.asset()?.assetType === "LIFT");
  protected readonly gatesLine = computed(() => {
    const inside = this.asset()?.insideGates;
    if (inside === true) return "Inside the ticket gates";
    return inside === false ? "Outside the ticket gates" : null;
  });

  protected readonly top = computed(() => {
    const unit = this.unit();
    return unit ? topIssue(unit) : null;
  });
  protected readonly headline = computed(() => {
    const unit = this.unit();
    return unit ? headline(unit, this.actions.now()) : null;
  });
  protected readonly reportCount = computed(() => {
    const top = this.top();
    return top ? reportCountLine(top) : null;
  });

  /** Keyed by unit: the page is reused from unit to unit, and each unit reads its own. Dropped
   *  when the viewer changes: its notes say what that viewer wrote and flagged. */
  private readonly older = linkedSignal({
    source: () => this.actions.viewerKey(),
    computation: (): OlderRead | null => null,
  });
  private readonly olderHere = computed(() => {
    const older = this.older();
    return older?.assetId === this.assetId() ? older : null;
  });
  protected readonly olderState = computed(() => this.olderHere()?.state ?? "idle");
  /** Every listed issue, newest first and each once; the board's fresh copy wins. */
  private readonly listed = computed(() => {
    const connection = this.board()?.assetIssues;
    const page = connection?.edges.map((edge) => edge.node) ?? [];
    const older = this.olderHere()?.issues ?? [];
    return [...page, ...beyondFirstPage(older, page, connection?.pageInfo.hasNextPage === true)];
  });
  private readonly pageInfo = computed(() => {
    const first = this.board()?.assetIssues.pageInfo ?? null;
    // A first page that is the whole list overrules what was read before it.
    return first && !first.hasNextPage ? first : (this.olderHere()?.pageInfo ?? first);
  });
  protected readonly earlier = computed(() => earlierIssues(this.listed(), this.top()));
  /** The moderator's part is this unit's own: another unit gets another. */
  protected readonly moderatedUnit = computed(() => [this.assetId()]);
  /** Every issue a moderator may have to mark reviewed. */
  protected readonly moderatedIssues = computed<TimelineIssue[]>(() => {
    const unit = this.unit();
    const own = unit ? [...unit.openIssues, ...(unit.lastClosed ? [unit.lastClosed] : [])] : [];
    return [...own, ...this.listed()];
  });
  /** The connection has no total, so with more to read the count says "N+". */
  protected readonly olderHidden = computed(() => this.pageInfo()?.hasNextPage === true);

  /** Browser only: the cached server HTML would carry a WhatsApp message with the time it was
   *  made. */
  protected readonly contactsShown = signal(false);
  /** For a lift: the operator of its line, or every operator at the station when it has none. */
  protected readonly operators = computed(() => {
    const station = this.station();
    const asset = this.asset();
    return station && asset && this.isLift() ? operatorsFor([asset.lineId], station.lines) : [];
  });

  constructor() {
    if (injectIsBrowser()) {
      afterNextRender(() => this.contactsShown.set(true));
      // A control that takes focus under the sticky nav is scrolled clear of it (WCAG 2.4.11).
      const root = document.documentElement;
      root.style.scrollPaddingTop = STICKY_NAV_SCROLL_PADDING;
      this.destroyRef.onDestroy(() => root.style.removeProperty("scroll-padding-top"));
    }

    effect(() => {
      if (this.sheet.returns() > 0) untracked(() => this.returnFocus());
    });
    // A refused moderator's controls go with whatever had the focus: it goes to why.
    effect(() => {
      if (!this.actions.moderationRefusal()) return;
      untracked(() =>
        afterNextRender(
          () => {
            if (focusIsLost()) this.refusalLine()?.nativeElement.focus();
          },
          { injector: this.injector },
        ),
      );
    });
    // The board knows first when the flag was switched off since it was read (cached HTML, an open
    // page): read it again.
    const boardSaysOff = computed(() => this.actions.rules()?.enabled === false);
    effect(() => {
      if (boardSaysOff()) untracked(() => this.equipment.reload());
    });
    // The unit can be merged or hidden while it is on screen: its row goes, and with it whatever
    // had focus or was about to be read out.
    let shownFor: string | null = null;
    effect(() => {
      if (this.unit()) shownFor = this.assetId();
      else if (this.notListed() && shownFor === this.assetId()) untracked(() => this.sayGone());
    });

    // Nothing is read until the identity says the unit is listed at this station. The station is
    // bound either way: a kept tap on a unit that is gone still shows, to be discarded.
    this.actions.bind(
      this.station,
      computed(() => (this.asset() ? this.assetId() : undefined)),
    );

    // The unit's title and share tags, identity only (the server HTML is cached for everyone). Read
    // before setting, so the cleanup puts back what the router and index.html left.
    effect((onCleanup) => {
      const station = this.station()?.displayName;
      const unit = this.fullName();
      if (!station || !unit) return;
      const title = `${unit}, ${station} | MLPTF`;
      const description = `${unit} at ${station} station: what riders report about it, and its history.`;
      const routeTitle = this.title.getTitle();
      const siteDescription = this.meta.getTag('name="description"')?.content;
      this.title.setTitle(title);
      this.meta.updateTag({ name: "description", content: description });
      this.meta.updateTag({ property: "og:title", content: title });
      this.meta.updateTag({ property: "og:description", content: description });
      onCleanup(() => {
        this.title.setTitle(routeTitle);
        // After a server render the tag already named this unit: there is nothing to put back.
        if (siteDescription === description) {
          this.meta.removeTag('name="description"');
        } else if (siteDescription !== undefined) {
          this.meta.updateTag({ name: "description", content: siteDescription });
        }
        this.meta.removeTag('property="og:title"');
        this.meta.removeTag('property="og:description"');
      });
    });

    effect((onCleanup) => {
      if (!this.stationNotFound() && !this.notListedHere()) return;
      // On the server: a unit that is not listed here is a real 404 (NotFoundPage sets its own).
      if (this.notListedHere() && this.responseInit) this.responseInit.status = 404;
      const routeTitle = this.title.getTitle();
      this.title.setTitle(NOT_FOUND_TITLE);
      onCleanup(() => this.title.setTitle(routeTitle));
    });
  }

  /** The sheet's opener can be gone: focus goes to the row, else the "no longer listed" message
   *  (spec 9.4). Focus the rider has moved elsewhere stays there. */
  private returnFocus(): void {
    afterNextRender(
      () => {
        if (this.sheet.isOpen() || !focusIsLost()) return;
        if (!this.row()?.focus()) this.goneMessage()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  /** Focus lost with the row goes to the message, which reads it out; else it is announced. */
  private sayGone(): void {
    afterNextRender(
      () => {
        // The open sheet says it itself.
        if (this.sheet.isOpen()) return;
        if (focusIsLost()) this.goneMessage()?.nativeElement.focus();
        else this.goneSaidFor.set(this.assetId());
      },
      { injector: this.injector },
    );
  }

  /** The gone-send block goes with its Discard. */
  protected focusStationLink(): void {
    afterNextRender(() => this.stationLink()?.nativeElement.focus(), { injector: this.injector });
  }

  protected openSheet(unit: UnitStatus): void {
    this.sheet.open({ step: "unit", assetId: unit.asset.id });
  }

  /** **Show older issues**: the next page after the last one read. */
  protected async showOlder(): Promise<void> {
    const after = this.pageInfo()?.endCursor;
    if (!after || this.olderState() === "loading") return;
    const asked: OlderRead = {
      assetId: this.assetId(),
      state: "loading",
      issues: this.listed(),
      pageInfo: this.olderHere()?.pageInfo ?? null,
    };
    this.older.set(asked);
    let read: OlderRead;
    try {
      // The viewer's own notes and flags need their token; without one the rest is public.
      // Quiet: the button says it failed. A GraphQL error still reaches Sentry.
      const { assetIssues } = await this.client.request<UnitIssuesQueryData, UnitIssuesQueryVars>(
        UNIT_ISSUES_QUERY,
        { assetId: asked.assetId, after },
        undefined,
        { quiet: true, anonymousIfNoToken: true },
      );
      read = {
        ...asked,
        state: "loaded",
        issues: [...asked.issues, ...assetIssues.edges.map((edge) => edge.node)],
        pageInfo: assetIssues.pageInfo,
      };
    } catch {
      read = { ...asked, state: "failed" };
    }
    // Asked again for another unit meanwhile: that read is the one to keep.
    if (this.older() !== asked) return;
    this.older.set(read);
    if (read.state === "loaded" && !read.pageInfo?.hasNextPage) {
      this.focusAfterLastPage(new Set(read.issues.slice(asked.issues.length).map((i) => i.id)));
    }
  }

  /**
   * The last page takes **Show older issues** away: focus, if it was left on <body>, goes to the
   * first issue that page brought, else to the list's own summary (spec 9.4).
   */
  private focusAfterLastPage(brought: ReadonlySet<string>): void {
    // The rider may have left while the page was read.
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        if (document.activeElement !== document.body) return;
        const at = this.earlier().findIndex((issue) => brought.has(issue.id));
        (this.issueSummaries()[at] ?? this.earlierSummary())?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected earlierLine(issue: TimelineIssue): string {
    return earlierIssueLine(issue, this.actions.now());
  }
}
