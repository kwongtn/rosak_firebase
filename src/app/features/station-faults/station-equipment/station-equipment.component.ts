import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from "@angular/core";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideOctagonX, lucideTriangleAlert } from "@ng-icons/lucide";

import { injectIsBrowser } from "../../../core/composables/is-browser";
import { metricTooltip } from "../../../core/methodology/methodology-render.util";
import { OsmCredit, fromOsm } from "../../../domain-ui/osm-credit/osm-credit";
import { HlmButton } from "../../../ui/button/button";
import { InfoPopover } from "../../../ui/info-popover/info-popover";
import { RetryBannerComponent } from "../../../ui/retry-banner/retry-banner.component";
import { FaultActionsService, type FaultStation } from "../data/fault-actions.service";
import {
  FaultSheetService,
  STICKY_NAV_SCROLL_PADDING,
  focusIsLost,
} from "../data/fault-sheet.service";
import type { UnitStatus } from "../data/fault.queries";
import { liftBanner } from "../data/lift-banner.util";
import { operatorsFor } from "../data/operator-contacts";
import { NEW_UNIT_KEY } from "../data/pending-send.util";
import {
  EQUIPMENT_METHOD_LINK,
  FAULT_TEXT,
  classedName,
  hasProblem,
  isLift,
  twinIds,
} from "../data/status-labels.util";
import { GoneSendComponent } from "../gone-send/gone-send.component";
import { OperatorContactComponent } from "../operator-contact/operator-contact.component";
import { ReportSheetComponent } from "../report-sheet/report-sheet.component";
import { SendStatusComponent } from "../send-status/send-status.component";
import { TrappedInLiftComponent } from "../trapped/trapped-in-lift.component";
import { UnitRowComponent } from "../unit-row/unit-row.component";

/** The order rows keep for the whole page view, and the escalators that start collapsed. */
interface Layout {
  stationId: string;
  rank: ReadonlyMap<string, number>;
  quiet: ReadonlySet<string>;
}

/** Only escalators with no current reports collapse (spec 9.2): a recent close stays in view. */
const isQuiet = (unit: UnitStatus): boolean =>
  unit.asset.assetType === "ESCALATOR" && unit.code === "NO_CURRENT_REPORTS";

/** Problems first, then the rest, each in the backend's order (class, name, id). */
function layoutFor(stationId: string, units: readonly UnitStatus[], base: Layout | null): Layout {
  const rank = new Map(base?.rank ?? []);
  const quiet = new Set(base?.quiet ?? []);
  const fresh = units.filter((unit) => !rank.has(unit.asset.id));
  const ordered = [
    ...fresh.filter((unit) => hasProblem(unit.code)),
    ...fresh.filter((unit) => !hasProblem(unit.code)),
  ];
  for (const unit of ordered) {
    rank.set(unit.asset.id, rank.size);
    if (isQuiet(unit)) quiet.add(unit.asset.id);
  }
  return { stationId, rank, quiet };
}

/**
 * A station's lifts and escalators (product spec 9.1 to 9.3): the lift banner with the operator
 * block, one section per class (lifts first and always shown; escalators with no current reports
 * collapsed; units with problems first), **Trapped in a lift?**, the caveats, and **Report a
 * problem**, sticky on phones.
 *
 * The page renders this only while `ASSET_FAULTS` shows equipment (`injectAssetFaultsFlag`).
 * Nothing here is server-rendered beyond "Checking rider reports…": the station page's HTML is
 * cached for every visitor, so it must never say "No current reports" or hold a viewer's vote. The
 * board is read in the browser (`FaultActionsService`). Once shown, a row keeps its place: nothing
 * re-sorts or collapses until the page is reloaded.
 */
@Component({
  selector: "app-station-equipment",
  imports: [
    NgIcon,
    HlmButton,
    InfoPopover,
    RetryBannerComponent,
    GoneSendComponent,
    OperatorContactComponent,
    ReportSheetComponent,
    SendStatusComponent,
    TrappedInLiftComponent,
    UnitRowComponent,
    OsmCredit,
  ],
  providers: [
    FaultActionsService,
    FaultSheetService,
    provideIcons({ lucideOctagonX, lucideTriangleAlert }),
  ],
  template: `
    <section
      class="flex flex-col gap-4"
      aria-labelledby="station-equipment-heading"
      data-testid="station-equipment"
    >
      <h2
        #heading
        id="station-equipment-heading"
        tabindex="-1"
        class="text-lg font-semibold outline-none"
      >
        Lifts and escalators
      </h2>

      <!-- Always here, so its words are announced: a row that goes takes its own live region with
           it (spec 9.4). -->
      <p
        role="status"
        class="text-base font-medium"
        [class.sr-only]="!goneNote()"
        data-testid="equipment-gone"
      >
        {{ goneNote() }}
      </p>

      @if (units(); as units) {
        <!-- A failed re-read keeps the last states: they must not pass for current ones. -->
        @if (actions.board.hasError()) {
          <app-retry-banner [resource]="actions.board" [message]="text.notRefreshed" />
        }

        @if (!actions.reportingOpen()) {
          <p class="text-base font-medium" data-testid="equipment-paused">
            {{ units.length ? text.paused : text.pausedNoneListed }}
          </p>
        }

        @if (banner(); as banner) {
          <div
            class="flex flex-col gap-3 rounded-lg border-2 p-3"
            [class.border-destructive]="banner.tone === 'out'"
            [class.border-warning]="banner.tone === 'maybe'"
            data-testid="lift-banner"
            [attr.data-tone]="banner.tone"
          >
            <div class="flex items-start gap-2">
              <ng-icon
                [name]="banner.tone === 'out' ? 'lucideOctagonX' : 'lucideTriangleAlert'"
                class="mt-1 size-5 shrink-0"
                [class.text-destructive]="banner.tone === 'out'"
                [class.text-warning]="banner.tone === 'maybe'"
                aria-hidden="true"
              />
              <!-- A lift's long name wraps, not spills, at 320px with 200% text (WCAG 1.4.10). -->
              <div class="flex min-w-0 flex-col gap-1 break-words">
                <p class="text-base font-semibold" data-testid="lift-banner-text">
                  {{ banner.text }}
                </p>
                @if (banner.evidence) {
                  <p class="text-muted-foreground text-sm" data-testid="lift-banner-evidence">
                    {{ banner.evidence }}
                  </p>
                }
              </div>
            </div>
            <app-operator-contact
              mode="ask"
              [operators]="bannerOperators()"
              [station]="station().displayName"
              [units]="bannerUnitNames()"
              [at]="actions.now()"
            />
          </div>
        }

        @if (newUnitShown()) {
          <div class="rounded-lg border p-3" data-testid="new-unit-pending">
            <app-send-status [unitKey]="newUnitKey" (discarded)="focusHeading()" />
          </div>
        }

        @for (pending of goneSends(); track pending.unitKey) {
          <app-gone-send [pending]="pending" (discarded)="focusHeading()" />
        }

        @if (units.length === 0) {
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="equipment-none">
            <p class="basis-full text-base">
              We have not listed this station's lifts and escalators yet, so we cannot tell you if
              they work.
            </p>
            <app-trapped-in-lift />
          </div>
          @if (actions.reportingOpen()) {
            <button
              hlmBtn
              size="xl"
              variant="outline"
              class="self-start"
              (click)="sheet.open({ step: 'add' })"
              data-testid="report-broken-one"
            >
              Report a broken one
            </button>
          }
        } @else {
          <section
            class="flex flex-col gap-2"
            aria-labelledby="station-lifts-heading"
            data-testid="lifts"
          >
            <div class="flex flex-wrap items-center justify-between gap-x-3">
              <div class="flex items-center gap-1.5">
                <h3 id="station-lifts-heading" class="text-base font-semibold">Lifts</h3>
                <app-info-popover
                  label="Lifts"
                  ariaLabel="About these lift states"
                  [content]="liftsInfo"
                  [link]="methodologyLink"
                  testId="lifts-popover"
                />
              </div>
              <app-trapped-in-lift />
            </div>
            <p class="text-muted-foreground text-sm">
              Reported by riders, not the operator. A lift with no reports may still be broken.
            </p>
            @if (lifts().length === 0) {
              <p class="text-base" data-testid="lifts-none">No lifts are listed here yet.</p>
            } @else {
              <ul class="flex flex-col gap-2">
                @for (unit of lifts(); track unit.asset.id) {
                  <li>
                    <app-unit-row
                      [unit]="unit"
                      [showHint]="sharesName(unit)"
                      (reportBroken)="openUnit(unit)"
                    />
                  </li>
                }
              </ul>
            }
          </section>

          @if (escalators().length > 0) {
            <section
              class="flex flex-col gap-2"
              aria-labelledby="station-escalators-heading"
              data-testid="escalators"
            >
              <h3 id="station-escalators-heading" class="text-base font-semibold">
                Escalators (not for wheelchairs or prams)
              </h3>
              @if (shownEscalators().length > 0) {
                <ul class="flex flex-col gap-2" id="station-escalator-list">
                  @for (unit of shownEscalators(); track unit.asset.id) {
                    <li>
                      <app-unit-row
                        [unit]="unit"
                        [showHint]="sharesName(unit)"
                        (reportBroken)="openUnit(unit)"
                      />
                    </li>
                  }
                </ul>
              }
              @if (collapsedCount() > 0) {
                <button
                  hlmBtn
                  variant="ghost"
                  size="xl"
                  class="self-start"
                  [attr.aria-expanded]="showAll()"
                  [attr.aria-controls]="
                    shownEscalators().length > 0 ? 'station-escalator-list' : null
                  "
                  (click)="showAll.set(!showAll())"
                  data-testid="escalators-toggle"
                >
                  {{
                    showAll()
                      ? "Hide the ones with no current reports"
                      : "Show " + collapsedCount() + " with no current reports"
                  }}
                </button>
              }
            </section>
          }
          <p class="text-muted-foreground text-sm" data-testid="equipment-incomplete">
            This list may be incomplete.
          </p>
          @if (credited()) {
            <osm-credit />
          }
        }

        @if (actions.reportingOpen()) {
          <!-- Sticky on phones only; html's scroll-padding keeps a focused control clear of it. -->
          <div
            class="bg-background border-border fixed inset-x-0 bottom-0 z-40 border-t p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:static sm:border-0 sm:bg-transparent sm:p-0"
            data-testid="report-bar"
          >
            <button
              hlmBtn
              size="xl"
              class="w-full sm:w-auto"
              (click)="openReport()"
              data-testid="report-problem"
            >
              Report a problem
            </button>
          </div>
        }
      } @else if (actions.board.hasError()) {
        <app-retry-banner [resource]="actions.board" message="Couldn't load reports." />
        <!-- Spec 7.13: also when nothing about the lifts could be read. -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <app-trapped-in-lift />
        </div>
      } @else {
        <!-- Also the server HTML: it is cached, so it never says "No current reports". -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p class="text-base" role="status" data-testid="equipment-checking">
            Checking rider reports…
          </p>
          <app-trapped-in-lift />
        </div>
      }
    </section>

    @defer (when sheet.isOpen(); prefetch on idle) {
      <app-fault-report-sheet />
    }
  `,
})
export class StationEquipmentComponent {
  readonly station = input.required<FaultStation>();
  /** The board says reporting is off: the page's read of `ASSET_FAULTS` may be older (cached HTML,
   *  a switch while the page is open), so it reads the flag again. */
  readonly reportingOff = output<void>();

  protected readonly actions = inject(FaultActionsService);
  protected readonly sheet = inject(FaultSheetService);
  protected readonly text = FAULT_TEXT;
  /** The ⓘ beside "Lifts" (spec 9.2). */
  protected readonly liftsInfo = metricTooltip("equipment.states");
  protected readonly methodologyLink = EQUIPMENT_METHOD_LINK;
  protected readonly showAll = signal(false);

  protected readonly units = this.actions.units;
  /** OpenStreetMap is credited under a list that holds its units, folded away or not. */
  protected readonly credited = computed(() =>
    (this.units() ?? []).some((unit) => fromOsm(unit.asset)),
  );
  /** "That unit is no longer listed.", once the board no longer has the unit a vote or Undo found
   *  gone. */
  protected readonly goneNote = computed(() => {
    const gone = this.actions.gone();
    const units = this.units();
    if (!gone || !units || gone.stationId !== this.station().id) return "";
    return units.some((unit) => unit.asset.id === gone.unitKey) ? "" : FAULT_TEXT.unitGone;
  });

  private readonly layout = linkedSignal<
    { stationId: string; units: UnitStatus[] | null },
    Layout | null
  >({
    source: () => ({ stationId: this.station().id, units: this.units() }),
    computation: ({ stationId, units }, previous) => {
      const base = previous?.value?.stationId === stationId ? previous.value : null;
      return units ? layoutFor(stationId, units, base) : base;
    },
  });

  private readonly ordered = computed(() => {
    const rank = this.layout()?.rank;
    const units = this.units() ?? [];
    return rank ? [...units].sort((a, b) => rankOf(rank, a) - rankOf(rank, b)) : units;
  });

  protected readonly lifts = computed(() => this.ordered().filter((unit) => isLift(unit.asset)));
  private readonly allEscalators = computed(() =>
    this.ordered().filter((unit) => unit.asset.assetType === "ESCALATOR"),
  );
  private readonly collapsed = computed(() => {
    const quiet = this.layout()?.quiet;
    const acted = this.actions.acted();
    return this.allEscalators().filter(
      (unit) => quiet?.has(unit.asset.id) && isQuiet(unit) && !acted.has(unit.asset.id),
    );
  });
  protected readonly collapsedCount = computed(() => this.collapsed().length);
  protected readonly escalators = this.allEscalators;
  protected readonly shownEscalators = computed(() => {
    if (this.showAll()) return this.allEscalators();
    const hidden = new Set(this.collapsed());
    return this.allEscalators().filter((unit) => !hidden.has(unit));
  });

  /** Units another unit of their class shares a name with: those rows also show "how to find it". */
  private readonly twins = computed(() => twinIds(this.units() ?? []));

  protected readonly banner = computed(() => liftBanner(this.ordered(), this.actions.now()));
  protected readonly bannerOperators = computed(() =>
    operatorsFor(
      (this.banner()?.lifts ?? []).map((unit) => unit.asset.lineId),
      this.station().lines,
    ),
  );
  protected readonly bannerUnitNames = computed(() =>
    (this.banner()?.lifts ?? []).map((unit) => classedName(unit.asset)),
  );

  protected readonly newUnitKey = NEW_UNIT_KEY;
  /** A report of an unlisted unit that is not sent, or its answer, once the sheet is closed. */
  protected readonly newUnitShown = computed(
    () => !this.sheet.isOpen() && this.actions.rowState(NEW_UNIT_KEY) !== null,
  );
  /** Kept sends for units the board no longer lists (merged or hidden): no row would show them. */
  protected readonly goneSends = computed(() => {
    const listed = new Set((this.units() ?? []).map((unit) => unit.asset.id));
    return this.actions
      .notSent()
      .filter((pending) => pending.unitKey !== NEW_UNIT_KEY && !listed.has(pending.unitKey));
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>("heading");
  private readonly rows = viewChildren(UnitRowComponent);
  private readonly injector = inject(Injector);

  constructor() {
    this.actions.bind(this.station);
    const boardSaysOff = computed(() => this.actions.rules()?.enabled === false);
    effect(() => {
      if (boardSaysOff()) untracked(() => this.reportingOff.emit());
    });
    effect(() => {
      if (this.sheet.returns() > 0) untracked(() => this.returnFocus());
    });
    // The gone unit's row took the focus with it: to the heading, unless the rider has moved it.
    effect(() => {
      if (!this.goneNote()) return;
      afterNextRender(
        () => {
          if (!this.sheet.isOpen() && focusIsLost()) this.heading().nativeElement.focus();
        },
        { injector: this.injector },
      );
    });
    // The nav sits over the top of the page, and the sticky bar over its last 5rem on phones: a
    // control that takes focus there is scrolled clear of them (WCAG 2.4.11). Removed with the page.
    if (injectIsBrowser()) {
      const root = document.documentElement;
      root.style.scrollPaddingTop = STICKY_NAV_SCROLL_PADDING;
      root.style.scrollPaddingBottom = "calc(5.5rem + env(safe-area-inset-bottom))";
      inject(DestroyRef).onDestroy(() => {
        root.style.removeProperty("scroll-padding-top");
        root.style.removeProperty("scroll-padding-bottom");
      });
    }
  }

  protected sharesName(unit: UnitStatus): boolean {
    return this.twins().has(unit.asset.id);
  }

  protected openUnit(unit: UnitStatus): void {
    this.sheet.open({ step: "unit", assetId: unit.asset.id });
  }

  /** Where focus goes when the block or control that held it goes. */
  protected focusHeading(): void {
    afterNextRender(() => this.heading().nativeElement.focus(), { injector: this.injector });
  }

  /**
   * The sheet's opener can be gone ("Report broken" once the report is in): focus goes to the
   * unit's row, else the section's heading (spec 9.4). Focus moved elsewhere stays there.
   */
  private returnFocus(): void {
    afterNextRender(
      () => {
        if (this.sheet.isOpen() || !focusIsLost()) return;
        const row = this.rows().find((row) => row.unit().asset.id === this.sheet.unitKey);
        if (!row?.focus()) this.heading().nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected openReport(): void {
    this.sheet.open((this.units() ?? []).length > 0 ? { step: "pick" } : { step: "add" });
  }
}

function rankOf(rank: ReadonlyMap<string, number>, unit: UnitStatus): number {
  return rank.get(unit.asset.id) ?? Number.MAX_SAFE_INTEGER;
}
