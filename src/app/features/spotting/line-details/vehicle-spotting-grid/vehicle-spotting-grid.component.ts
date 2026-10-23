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
  signal,
  viewChild,
  viewChildren,
} from "@angular/core";
import { injectIsBrowser } from "../../../../core/composables/is-browser";
import { graphqlResource } from "../../../../core/graphql/graphql-client";
import { VehicleStatus } from "../../../../core/graphql/types";
import { revalidateOnReturn } from "../../../../core/routing/revalidate-on-return";
import { isSpottingDetailsRoute } from "../../data/spotting-route-patterns";
import { SpottingCountTooltipComponent } from "../../../../domain-ui/spotting-activity-heatmap/spotting-count-tooltip.component";
import { RetryBannerComponent } from "../../../../ui/retry-banner/retry-banner.component";
import { HlmSkeleton } from "../../../../ui/skeleton/skeleton";
import {
  LINE_SPOTTING_GRID_QUERY,
  LineSpottingGridQueryData,
  LineSpottingGridQueryVars,
  VehicleType,
} from "../../data/spotting.queries";
import {
  aggregateSpottingsFor,
  buildCountsByKey,
  buildGridSections,
  buildMonthGroups,
  COL_W,
  DAY_GRID_HEADER_H,
  GridColumn,
  GridSection,
  MonthGroup,
  ROW_H,
  spottingCountFor,
} from "./vehicle-spotting-grid.data.util";
import {
  dayHeaderClass as buildDayHeaderClass,
  monthLabelShift as computeMonthLabelShift,
  MOBILE_TYPE_LABEL_CLASS,
} from "./vehicle-spotting-grid.layout.util";
import { VehicleSpottingGridDateRowComponent } from "./vehicle-spotting-grid-date-row.component";
import { VehicleSpottingGridDayMirrorComponent } from "./vehicle-spotting-grid-day-mirror.component";
import { VehicleSpottingGridMobileNameRowComponent } from "./vehicle-spotting-grid-mobile-name-row.component";
import { VehicleSpottingGridMobilePinnedComponent } from "./vehicle-spotting-grid-mobile-pinned.component";
import { VehicleSpottingGridNameRowComponent } from "./vehicle-spotting-grid-name-row.component";

/**
 * The vehicle × date spotting-intensity grid for /spotting/:lineId/details — one row per vehicle
 * (grouped by vehicle type, then sorted by identification number within each type, matching
 * VehicleListComponent's own default sort), one column per day across the currently-viewed
 * months, cell shade from `spottingIntensityClass` (the same banding the profile/vehicle-detail
 * activity heatmaps use, so "busy" reads consistently everywhere in the app).
 *
 * Three independent pieces, not one table: the vehicle-name column (plus the type-group labels)
 * never scrolls; the day-cell grid's *header* (month + day-number rows) is sticky against the
 * *page* and mirrors the body's horizontal scroll via a synced CSS transform rather than actually
 * scrolling itself; the day-cell *body* is the only piece that owns real `overflow-x-auto` scroll.
 * This three-way split is forced by a real CSS constraint, not a stylistic choice: any `overflow`
 * other than `visible` on an ancestor (even one that never actually overflows) becomes the
 * containing block for `position: sticky` descendants, on *both* axes — the "coerce visible to
 * auto when the other axis isn't visible" rule in the CSS Overflow spec means `overflow-x: auto`
 * alone silently promotes `overflow-y` to `auto` too. A single element that's both "the thing that
 * scrolls horizontally" and "the thing that's sticky vertically against the page" is therefore a
 * dead end in pure CSS — its own horizontal-scroll ancestor *is* its sticky containing block, and
 * that ancestor's own box never scrolls vertically (it just flows with the page, unbounded height),
 * so nothing ever triggers the sticky offset. Splitting the header out into its own non-scrolling,
 * ordinarily-sticky element and mirroring the body's `scrollLeft` onto it via `transform` is the
 * standard way around that (same trick most virtualized-table libraries use).
 *
 * Neither side scrolls or sticks *vertically* within itself — this section flows in the normal
 * page, not a nested scroll region — so the names table, the header, and the body only ever need
 * to agree on one thing each: every row is exactly `ROW_H` tall, and every day column exactly
 * `COL_W` wide, on every side that renders it.
 *
 * The vehicle-type label (`#sectionAnchor` below) is `position: sticky` on the names-table side —
 * confirmed this can't be symmetric-by-omission: without something covering the *same* row on the
 * day-grid side, that row's real scrolling content (whichever vehicle's cells happen to occupy
 * that pixel band at the moment) painted straight through behind the "stuck" label, a visibly
 * broken half-pinned/half-scrolling row. `dayGridMirror` covers exactly that gap — but it can't
 * live *inside* `#bodyScroll`: per this same doc comment's own note above, that div is a scroll
 * container (the overflow-x/y promotion quirk), and `position: sticky` inside a scroll container
 * sticks against *that container*, not the page — since `#bodyScroll` never actually scrolls
 * vertically, a sticky element inside it would just sit inert at its natural position, never
 * engaging at all. `dayGridMirror` is instead a sibling of `#bodyScroll` (a real page-sticky
 * context, like the header above it) with `height: 0` — contributing nothing to either side's
 * flow height regardless of scroll state — whose actual visible content overflows downward only
 * while `_currentSection()` is non-null, mirroring the label's own pinned/not-pinned state.
 */
@Component({
  selector: "app-vehicle-spotting-grid",
  /**
   * No `ngSkipHydration`: the layout is viewport-conditional (`isNarrow()`), which the server
   * cannot know, so the grid body is browser-only (`_rendered`). The server and the client's first
   * (hydration) render both produce just the sized skeleton, and they agree on every viewport. The
   * server still runs the grid query, so TransferState hands the client its data and the body
   * renders straight after hydration without a request of its own.
   */
  imports: [
    HlmSkeleton,
    RetryBannerComponent,
    SpottingCountTooltipComponent,
    VehicleSpottingGridDateRowComponent,
    VehicleSpottingGridDayMirrorComponent,
    VehicleSpottingGridMobileNameRowComponent,
    VehicleSpottingGridMobilePinnedComponent,
    VehicleSpottingGridNameRowComponent,
  ],
  template: `
    <div class="flex flex-col gap-3">
      @if (!_rendered() || isAwaitingCurrentView()) {
        <div
          hlmSkeleton
          data-testid="spotting-grid-skeleton"
          class="w-full"
          [style.height.px]="skeletonHeight()"
        ></div>
      } @else if (resource.hasError()) {
        <app-retry-banner
          [resource]="resource"
          message="Couldn't load this period's spotting data."
        />
      } @else {
        <!-- #gridContainer: read back in the scroll handler so every sticky piece below
                     can tell once this whole grid's own last row has scrolled above the sticky
                     boundary — see pastGrid's own doc comment for why nothing here would
                     otherwise ever stop sticking on its own. -->
        <div
          #gridContainer
          data-testid="spotting-grid"
          class="flex rounded-lg border"
          [class.items-start]="!isNarrow()"
          [class.flex-col]="isNarrow()"
        >
          <!-- Names + type labels — fixed, never scrolls, plain page-sticky header.
                         items-start (not the flex default of stretch): the sibling on the right
                         is taller by its own horizontal scrollbar's thickness (an auto-overflow
                         box with unconstrained height renders as content height plus the
                         scrollbar strip) — stretch would then force this table to match that
                         inflated height, and a table given more height than the sum of its own
                         rows doesn't evenly leave that slack at the bottom, it visibly throws off
                         row-to-row alignment against the other side. Neither side needs to match
                         the other's height at the container level; they only need every row to
                         agree on ROW_H, which holds regardless of how tall either container ends
                         up being overall. -->
          @if (!isNarrow()) {
            <table class="border-collapse text-xs" data-testid="grid-names-table">
              <thead>
                <!-- DAY_GRID_HEADER_H, not a plain single-row height — see that
                                 constant's own doc comment for why this header must always
                                 reserve the same total height as the day-grid's header on the
                                 other side. -->
                <tr
                  [style.height.px]="DAY_GRID_HEADER_H"
                  class="bg-card z-10"
                  [class.sticky]="!pastGrid()"
                  [style.top.px]="stickyOffset()"
                >
                  <th class="border-b-2 p-2 text-left font-medium whitespace-nowrap">Vehicle</th>
                </tr>
              </thead>
              <!-- #namesTbody + .vehicle-spotting-grid-names-tbody: read back in the
                             scroll handler purely for its own bottom edge (see
                             mirrorPushProgress's doc comment) — a plain DOM measurement, not
                             gated behind any class/style binding that depends on signals this
                             same scroll tick is about to update, so it can never be read one
                             render behind like #sectionAnchor's own sticky class can. The class
                             name backs a live-DOM fallback for the same hydration-staleness
                             reason as line-details.page.ts's own fleetSummaryAnchor — see the
                             constructor for why the ElementRef alone isn't enough here either. -->
              <tbody #namesTbody class="vehicle-spotting-grid-names-tbody">
                @for (section of sections(); track section.typeId) {
                  <tr [style.height.px]="ROW_H">
                    <!-- #sectionAnchor + data-type-id: read back in the scroll
                                         handler (see constructor) to know which section's label is
                                         *currently* the one pinned at this sticky boundary, so the
                                         day-grid's own mirrored aggregation row (dayGridMirror,
                                         below) can show the matching section instead of a stale/
                                         wrong one — see the class doc comment for why that mirror
                                         has to exist at all. Clicking still collapses/expands this
                                         type's own vehicle rows (on both sides — see isCollapsed
                                         below); this row itself (and its day-grid counterpart,
                                         which carries the actual per-date totals — see the
                                         #bodyScroll tbody below) stays visible either way, since a
                                         per-type total is exactly what you want once the individual
                                         vehicles are hidden. This is deliberately the *same* row as
                                         the per-date totals on the day-grid side, not a separate
                                         "Total" row beneath the vehicles — the totals belong right
                                         beside the vehicle type name, not called out as their own
                                         row. -->
                    <td
                      #sectionAnchor
                      [attr.data-type-id]="section.typeId"
                      [class]="sectionLabelClass(section.typeId)"
                      [style.top.px]="stickyOffset() + DAY_GRID_HEADER_H"
                      [style.transform]="'translateY(-' + sectionPushShift(section.typeId) + 'px)'"
                      (click)="toggleCollapsed(section.typeId)"
                    >
                      <span class="flex items-center gap-1.5">
                        <svg
                          viewBox="0 0 24 24"
                          class="size-3 shrink-0 transition-transform duration-150"
                          [class.-rotate-90]="isCollapsed(section.typeId)"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                        {{ section.typeName }}
                      </span>
                    </td>
                  </tr>
                  @if (!isCollapsed(section.typeId)) {
                    @for (row of section.rows; track row.vehicleId) {
                      <tr
                        app-vsg-name-row
                        [style.height.px]="ROW_H"
                        [row]="row"
                        [lineId]="lineId()"
                      ></tr>
                    }
                  }
                }
              </tbody>
            </table>
          }

          <!-- Day cells: header mirrors the body's scrollLeft via transform and sticks
                         against the page on its own; the body is the only element that actually
                         scrolls horizontally. See the class doc comment for why this can't be one
                         table both sticky and scrollable at once. -->
          <div class="min-w-0" [class.flex-1]="!isNarrow()" [class.border-l]="!isNarrow()">
            <div
              class="z-20 overflow-hidden bg-card"
              [class.sticky]="!pastGrid()"
              [style.top.px]="stickyOffset()"
            >
              <table
                class="border-collapse text-xs"
                style="table-layout: fixed"
                [style.width.px]="gridWidth()"
                [style.transform]="'translateX(-' + headerScrollLeft() + 'px)'"
              >
                <colgroup>
                  @for (col of columns(); track col.dateKey) {
                    <col [style.width.px]="COL_W" />
                  }
                </colgroup>
                <thead>
                  <tr [style.height.px]="ROW_H">
                    @for (group of monthGroups(); track group.key) {
                      <th
                        class="overflow-hidden border-b border-l p-1 text-left text-xs font-medium whitespace-nowrap"
                        [attr.colspan]="group.columns.length"
                      >
                        <!-- The <th> itself keeps its full colspan-wide box exactly where the
                                                     day columns beneath it lay out — only this inner span slides, so
                                                     the label can visually track the viewport while scrolling through
                                                     its own month without the <th>'s background/border overrunning
                                                     into the next month's cell. text-left (not the usual text-center
                                                     every other header cell uses): monthLabelShift computes this
                                                     span's translateX as an absolute offset from the <th>'s own left
                                                     edge — text-center would add its own (width-dependent, and this
                                                     late in layout, hard to predict) offset on top of that, double-
                                                     counting the centering monthLabelShift already does by hand via
                                                     centerPx. #monthLabel is measured (see monthLabelWidths, keyed by
                                                     group.key rather than array index) so the clamps in
                                                     monthLabelShift are based on this label's *actual* rendered width,
                                                     not a guessed constant. The <th>'s own overflow-hidden clips the
                                                     label at month boundaries. -->
                        <span
                          #monthLabel
                          [attr.data-month-key]="group.key"
                          class="inline-block px-1"
                          [style.transform]="'translateX(' + monthLabelShift(group) + 'px)'"
                        >
                          {{ group.label }}
                        </span>
                      </th>
                    }
                  </tr>
                  <tr [style.height.px]="ROW_H">
                    @for (col of columns(); track col.dateKey) {
                      <th [class]="dayHeaderClass(col)">{{ col.dayOfMonth }}</th>
                    }
                  </tr>
                </thead>
              </table>
            </div>
            <!-- Zero-height sticky wrapper — see the class doc comment for why this
                             has to be a sibling of #bodyScroll rather than living inside it, and
                             why "height: 0" rather than a real reserved row. The wrapper itself
                             always renders (so it's always eligible to stick at the right offset);
                             the visible cover band inside it always renders too now — collapsed to
                             0 height, rather than removed via @if, whenever there's no current
                             section — so switching from "nothing pinned yet" to "first section
                             pinned" never has to create this table's DOM from scratch. That
                             create-on-first-use was a real, confirmed source of a one-frame flash
                             right as the very first vehicle type reached the sticky boundary —
                             every *later* handoff between two already-pinned sections only ever
                             changed this same table's cell text, never its structure, so only the
                             first one ever paid that cost. translateY(-mirrorPushProgress()): kept
                             in lockstep with the names-table label's own real rendered position
                             (see that signal's own doc comment) — not just its section-handoff
                             push (pushProgress) — so the two sides slide away together during a
                             handoff *and* stay aligned through the last section's own native-sticky
                             clamp, which pushProgress alone never captures. -->
            @if (!isNarrow()) {
              <div
                app-vsg-day-mirror
                data-testid="grid-day-mirror"
                class="sticky z-10"
                [style.top.px]="stickyOffset() + DAY_GRID_HEADER_H"
                [section]="_currentSection()"
                [columns]="columns()"
                [countsByKey]="_countsByKey()"
                [headerScrollLeft]="headerScrollLeft()"
                [pushProgress]="mirrorPushProgress()"
                [pastGrid]="pastGrid()"
                style="height: 0px"
              ></div>
            }

            @if (isNarrow()) {
              <div
                app-vsg-mobile-pinned
                class="sticky z-10"
                [style.top.px]="stickyOffset() + DAY_GRID_HEADER_H"
                [section]="_currentSection()"
                [columns]="columns()"
                [countsByKey]="_countsByKey()"
                [headerScrollLeft]="headerScrollLeft()"
                [pushProgress]="mobilePinnedPush()"
                [pastGrid]="pastGrid()"
                [collapsed]="isCollapsed(_currentSection()?.typeId ?? '')"
                (toggled)="toggleCurrentSection()"
                style="height: 0px"
              ></div>
            }
            <!-- relative z-[5]: gives this whole scrolling body one real stacking
                             context (an *explicit* z-index, not just isolation — see
                             dayCellClass's own note on why isolating each <td> individually was
                             the wrong level for this). z-[5] sits below the sticky header's z-20
                             (so an open tooltip loses to the header once they visually overlap)
                             but, being a genuine explicit z-index rather than plain auto-stacking
                             content, unambiguously outranks the *names table* next to it — a
                             tooltip overflowing left into that column no longer gets painted over
                             by its plain, non-stacking-context <td>s regardless of DOM order. -->
            <div
              #bodyScroll
              data-testid="grid-body-scroll"
              class="relative z-[5] overflow-x-auto"
              (scroll)="onBodyScroll($event)"
            >
              <table
                class="border-collapse text-xs"
                style="table-layout: fixed"
                [style.width.px]="gridWidth()"
              >
                <colgroup>
                  @for (col of columns(); track col.dateKey) {
                    <col [style.width.px]="COL_W" />
                  }
                </colgroup>
                <!-- One delegated hover listener for every date cell; see onBodyMouseOver. -->
                <tbody (mouseover)="onBodyMouseOver($event)" (mouseleave)="hoveredCell.set(null)">
                  @for (section of sections(); track section.typeId) {
                    <!-- Per-date totals, not a blank spacer — this is the exact row that lines up
                                             with the names-table's own section-label row (#sectionAnchor above), which
                                             has no day-cell counterpart of its own otherwise. Carrying the totals *here*
                                             (rather than as a trailing row after the individual vehicles, the previous
                                             design) is what puts them beside the vehicle type name rather than below
                                             it — the two are the same row, just the label half and the totals half of
                                             it. relative z-[5]: on its own this row is a plain sibling of the vehicle-
                                             data rows below it in the same stacking context (#bodyScroll's own z-[5])
                                             — an explicit match rather than "whatever painting happens to fall out of
                                             DOM order" so this row's own bg-muted background can never end up
                                             compositing above a later-painted date cell (e.g. the today wash) during a
                                             scroll-driven repaint; it still loses to the sticky mirror copy above
                                             (dayGridMirror, z-10) once a section is actually pinned, exactly as
                                             intended — the live version takes over, this one just continues normal
                                             flow underneath it. -->
                    @if (isNarrow()) {
                      <tr data-testid="grid-mobile-type-row" [style.height.px]="ROW_H">
                        <td [attr.colspan]="columns().length" class="bg-muted">
                          <div
                            #sectionAnchor
                            [attr.data-type-id]="section.typeId"
                            data-testid="grid-mobile-type-label"
                            [class]="mobileTypeLabelClass() + ' sticky left-0 w-fit'"
                            (click)="toggleCollapsed(section.typeId)"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              class="size-3 shrink-0 transition-transform duration-150"
                              [class.-rotate-90]="isCollapsed(section.typeId)"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                            {{ section.typeName }}
                          </div>
                        </td>
                      </tr>
                    }
                    <tr
                      [style.height.px]="ROW_H"
                      class="bg-muted text-muted-foreground relative z-[5]"
                    >
                      @for (col of columns(); track col.dateKey) {
                        <td
                          class="border-b p-0 text-center text-[10px] tabular-nums"
                          [class.border-l]="col.isMonthStart"
                        >
                          {{ aggregateFor(section, col.dateKey) || "—" }}
                        </td>
                      }
                    </tr>
                    @if (!isCollapsed(section.typeId)) {
                      @for (row of section.rows; track row.vehicleId) {
                        @if (isNarrow()) {
                          <tr
                            app-vsg-mobile-name-row
                            data-testid="grid-mobile-vehicle-row"
                            [style.height.px]="ROW_H"
                            [row]="row"
                            [lineId]="lineId()"
                            [colspan]="columns().length"
                          ></tr>
                        }
                        <tr
                          app-vsg-date-row
                          [style.height.px]="ROW_H"
                          [columns]="columns()"
                          [vehicleId]="row.vehicleId"
                          [label]="row.identificationNo"
                          [countsByKey]="_countsByKey()"
                          [maxCount]="_maxCount()"
                        ></tr>
                      }
                    }
                  }
                </tbody>
              </table>
              <!-- Rendered once, as a plain sibling of the <table> — not nested
                                 inside whichever <td> is currently hovered, the way it used to be.
                                 Table cells turn out not to reliably honor normal z-index/paint-
                                 order rules for absolutely-positioned descendants in every
                                 browser (confirmed directly: even a very high explicit z-index on
                                 this whole scrolling container didn't stop a *plain, unstyled*
                                 sibling cell from painting over an open tooltip once hovering far
                                 enough down the grid) — a table-external element sidesteps that
                                 quirk entirely by never being a table-cell's descendant in the
                                 first place. Positioned via hoveredCellPos (measured at hover
                                 time in onBodyMouseOver) rather than living inside the real cell,
                                 sized to match one cell (COL_W × ROW_H) so the tooltip's own
                                 internal centering renders identically either way. -->
              @if (hoveredCell(); as cell) {
                @if (hoveredCellPos(); as pos) {
                  <div
                    class="pointer-events-none absolute"
                    [style.top.px]="pos.top"
                    [style.left.px]="pos.left"
                    [style.width.px]="COL_W"
                    [style.height.px]="ROW_H"
                  >
                    <app-spotting-count-tooltip
                      [label]="cell.label"
                      [dateKey]="cell.dateKey"
                      [count]="countFor(cell.vehicleId, cell.dateKey)"
                      [above]="tooltipAbove()"
                    />
                  </div>
                }
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class VehicleSpottingGridComponent {
  readonly lineId = input.required<string>();
  readonly vehicleTypes = input.required<VehicleType[]>();
  /** First day of each month to display, oldest first — any other day of a given month works
   * too, only the year/month of each entry is read. */
  readonly months = input.required<Date[]>();
  readonly statusFilter = input<VehicleStatus | null>(null);
  /** Where this grid's own sticky header should stick — the parent (line-details.page.ts)
   * measures its own stacked sticky bars' real height and passes the total down, same pattern
   * as VehicleListComponent's `stickyOffset`. */
  readonly stickyOffset = input(0);

  protected readonly ROW_H = ROW_H;
  protected readonly COL_W = COL_W;
  protected readonly DAY_GRID_HEADER_H = DAY_GRID_HEADER_H;
  /** The mobile pinned band's height — two `ROW_H` rows: the full-width vehicle-name/type-label
   * row stacked directly above its own date/totals row (see the template's `grid-mobile-pinned`).
   * Mirrors the exposed `ROW_H`/`COL_W`/`DAY_GRID_HEADER_H` constants for the same reason. */
  protected readonly MOBILE_PINNED_H = ROW_H * 2;

  /** True below 768px. Initialised *synchronously* from the real viewport (not a `matchMedia`
   * listener's first async callback) so the body's first render already picks the right branch,
   * with no one-frame desktop flash on a phone. The server and the hydration render show only the
   * skeleton, whose height is a style binding, so a different value there is no hydration
   * mismatch. The listener created in the constructor keeps it live. */
  protected readonly isNarrow = signal(
    injectIsBrowser() && typeof window.matchMedia === "function"
      ? !window.matchMedia("(min-width: 768px)").matches
      : false,
  );

  /** Which cell's popup is showing, if any. Gated on a signal rather than pure CSS hover for
   * the same reason as spotting-activity-heatmap's own `hoveredDate`: at most one tooltip
   * element exists at a time, not one per cell sitting invisible in the DOM — and, since this
   * one is rendered once outside the table entirely (see `hoveredCellPos` and the template's
   * own comment on why), it needs the hovered vehicle/date carried alongside it rather than
   * recovered from whichever `<td>` it happened to be nested in. */
  protected readonly hoveredCell = signal<{
    vehicleId: string;
    label: string;
    dateKey: string;
  } | null>(null);
  /** The hovered cell's position, in `#bodyScroll`-relative pixels — measured once at hover
   * time (see `onBodyMouseOver`), not tracked reactively against scroll: the cell the tooltip
   * is anchored to is dismissed on scroll anyway (see the constructor's scroll listener), so
   * there's never a frame where this position needs to be live-updated while visible. */
  protected readonly hoveredCellPos = signal<{ top: number; left: number } | null>(null);
  protected readonly tooltipAbove = signal(true);

  /** Vehicle types collapsed by clicking their own label — hides their individual vehicle rows
   * on both sides of the split (see `isCollapsed` usages in the template) while leaving their
   * aggregation row visible, since that's exactly the summary you want once the detail is
   * hidden. Not persisted across navigation — a fresh grid always starts fully expanded. */
  protected readonly collapsedTypes = signal<ReadonlySet<string>>(new Set());

  /** The body's own `scrollLeft`, mirrored onto the header via `transform: translateX(-n)` — see
   * the class doc comment for why the header can't just scroll along with the body itself. */
  protected readonly headerScrollLeft = signal(0);

  private readonly bodyScroll = viewChild<ElementRef<HTMLElement>>("bodyScroll");
  /** One per rendered month group, in document order — measured (see the constructor) so
   * `monthLabelShift` can clamp against each label's *real* rendered width instead of a guess. */
  private readonly monthLabelEls = viewChildren("monthLabel", { read: ElementRef });
  /** Keyed by `MonthGroup.key`, not array position — measured from the rendered `#monthLabel`
   * elements. */
  protected readonly monthLabelWidths = signal<Record<string, number>>({});
  /** `#bodyScroll`'s own visible width — see `monthLabelShift`'s doc comment for why the
   * visibility gate needs this alongside `headerScrollLeft`. */
  protected readonly bodyScrollWidth = signal(0);
  /** One per rendered section, in document order — read in the scroll handler to figure out
   * which section's label is currently pinned at the sticky boundary. See `#sectionAnchor` in
   * the template and the constructor's scroll listener. */
  private readonly sectionAnchors = viewChildren("sectionAnchor", { read: ElementRef });
  /** The names-table's single shared `<tbody>` (every section's rows, not one per section) —
   * read only for its own bottom edge, to derive `mirrorPushProgress`'s last-section clamp. See
   * that signal's own doc comment for why this has to be a plain, binding-independent
   * measurement rather than the current anchor's own rect. */
  private readonly namesTbody = viewChild<ElementRef<HTMLElement>>("namesTbody");
  /** The section whose *names-table* label is currently sitting at the sticky boundary — drives
   * which section's aggregation row gets mirrored into `dayGridMirror`. `null` before any
   * section has actually reached that boundary (matching the label's own look at that point:
   * still at its natural, unstuck position, so there's nothing to mirror yet). */
  protected readonly currentSectionId = signal<string | null>(null);
  protected readonly _currentSection = computed(
    () => this.sections().find((s) => s.typeId === this.currentSectionId()) ?? null,
  );
  /** How many px the *currently* pinned section's label (and its mirrored aggregation row) is
   * translated upward — 0 while there's no section right behind it about to take over, ramping
   * up to `ROW_H` (fully off-screen) exactly as the *next* section's own row reaches the sticky
   * boundary. Only the current section is ever `position: sticky` (see `sectionLabelClass`) — a
   * plain unconditional sticky on every row, the original design, made the handoff between two
   * sections an instant pop (the new row's sticky engagement landing on the exact same pixel the
   * old one was still glued to, with the later-in-DOM one simply painting over the earlier one)
   * rather than the "old one gets physically pushed out of the way" look being asked for here.
   * Driven off the *next* section's real (never-sticky, so never artificially held in place)
   * `getBoundingClientRect().top` — see the constructor's scroll handler for the derivation. */
  protected readonly pushProgress = signal(0);
  /** What the mirror's own translateY should be — equal to `pushProgress` during a section-to-
   * section handoff (see that signal's own doc comment), but diverges from it for the *last*
   * section: once the names-table's single shared `<tbody>` (every section's rows, not one per
   * section) runs out of rows beneath the sticky boundary, native CSS `position: sticky` clamps
   * `td.sticky` upward on its own — zero JS transform involved, so `pushProgress` (which only
   * ever reacts to a *next* section's anchor, and there is none for the last one) stays at 0
   * throughout. The mirror sits in a structurally separate container (see the class doc
   * comment's "three independent pieces") whose own sticky containing block ends a few pixels
   * later, so it never gets clamped at the same scroll position — left alone, it stays glued to
   * `top: boundary` while the label drifts upward beside it. Derived from `#namesTbody`'s own
   * bottom edge (see the constructor) rather than the current anchor's rect: the anchor's
   * *sticky engagement* itself depends on `currentSectionId`, which this same scroll tick may
   * have just changed — reading its rect before Angular re-renders that class binding caught a
   * stale, not-yet-sticky position (confirmed live: a full section-height jump right as a new
   * section first reaches the boundary). `#namesTbody`'s bottom is a plain DOM measurement with
   * no such binding in between, so it can never lag a tick behind. */
  protected readonly mirrorPushProgress = signal(0);
  /** The mobile pinned overlay's own translateY — the same section-handoff push as
   * `pushProgress`, applied to the pinned band (see the template's `grid-mobile-pinned`). Mobile
   * has no last-section clamp: the pinned band is the only pinned element there, and its own
   * native sticky release plus `pastGrid` handle the end of the grid. */
  protected readonly mobilePinnedPush = signal(0);
  /** True once the grid's own last row has scrolled above the sticky boundary entirely — nothing
   * in this component has any business staying pinned to the top of the page once its own content
   * has nothing left to anchor against; without this, every sticky piece here (this component
   * relies entirely on page-level sticky, with no bounding "overflow" ancestor of its own to clip
   * against) would otherwise stay glued in place forever, floating over whatever page content
   * comes after this grid (Station Assets, on /spotting/:lineId/details). */
  protected readonly pastGrid = signal(false);
  private readonly gridContainer = viewChild<ElementRef<HTMLElement>>("gridContainer");

  /** Set once the grid has auto-scrolled today's column into view, so a later month-navigation
   * re-render (which recomputes `columns()` too) never fights a user's own manual scroll
   * position — this is strictly an on-first-load behavior. */
  private hasScrolledToToday = false;

  protected readonly sections = computed<GridSection[]>(() =>
    buildGridSections(this.vehicleTypes(), this.statusFilter()),
  );

  protected readonly monthGroups = computed<MonthGroup[]>(() => buildMonthGroups(this.months()));

  protected readonly columns = computed<GridColumn[]>(() =>
    this.monthGroups().flatMap((g) => g.columns),
  );
  protected readonly gridWidth = computed(() => this.columns().length * COL_W);

  private readonly _range = computed(() => {
    const cols = this.columns();
    return { start: cols[0].dateKey, end: cols[cols.length - 1].dateKey };
  });

  protected readonly resource = graphqlResource<
    LineSpottingGridQueryData,
    LineSpottingGridQueryVars
  >(() => ({
    query: LINE_SPOTTING_GRID_QUERY,
    variables: { lineId: this.lineId(), start: this._range().start, end: this._range().end },
  }));

  /** Whether the skeleton should show instead of the grid — deliberately *not* `resource.isLoading()`:
   * `graphqlResource`'s `isLoading` only ever reports `true` for this resource's very first fetch
   * (by design, so background *retries* after an error don't re-flash the skeleton — see that
   * function's own doc comment). It stays `false` forever after the first success, including
   * while a genuinely new fetch is in flight for different variables (e.g. month navigation
   * shifting `_range()`, or switching `lineId`). Gating on that left the grid mounted with the
   * *previous* range's already-loaded data during such a refetch — confirmed live: every month-nav
   * click flashed the previous window's spotting counts, keyed by `vehicleId|dateKey`, under the
   * *new* date columns before the new response landed. `resource.data()` itself doesn't have this
   * problem — it's cleared back to `undefined` synchronously the moment the request's variables
   * actually change (Angular's resource only carries the previous value over when the recomputed
   * request is reference-equal to the last one, true for a same-variables retry, false for a real
   * variable change) — so checking for its absence is what actually tracks "is there a fetch in
   * flight for what's currently asked for", not just "has this resource ever loaded before". */
  protected readonly isAwaitingCurrentView = computed(
    () => !this.resource.data() && !this.resource.hasError(),
  );

  /** `${vehicleId}|${dateKey}` → count, and the grid's own current max (for intensity scaling
   * relative to what's actually visible in this window, not some app-wide constant). */
  protected readonly _countsByKey = computed(() =>
    buildCountsByKey(this.resource.data()?.lines[0]?.vehicleSpottingTrends ?? []),
  );

  protected readonly _maxCount = computed(() => Math.max(1, ...this._countsByKey().values()));

  /** False on the server and through the client's first (hydration) render, true from the first
   * `afterNextRender` on: the body (about 10k cells for a big line, scrolled to today only on the
   * client) is never server-rendered. See the `@Component` note. */
  protected readonly _rendered = signal(false);

  /** The rendered grid's height, so the skeleton standing in for it (on the server, then while a
   * window loads) holds the same space: the day header plus one `ROW_H` row per section label and
   * per expanded vehicle. Below 768px every label and vehicle row has a name row above it. */
  protected readonly skeletonHeight = computed(() => {
    const rows = this.sections().reduce(
      (total, section) => total + 1 + (this.isCollapsed(section.typeId) ? 0 : section.rows.length),
      0,
    );
    return DAY_GRID_HEADER_H + rows * ROW_H * (this.isNarrow() ? 2 : 1);
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    // Keep-alive retains stale data, so silently revalidate when the details route is re-entered.
    revalidateOnReturn(isSpottingDetailsRoute, () => {
      this.resource.reload();
    });

    // Captured here (still in an injection context), so the effect() created inside
    // afterNextRender's callback below — which runs *outside* one — can be told explicitly
    // which injector to use instead of throwing NG0203.
    const injector = inject(Injector);

    // Keeps `isNarrow` live across viewport resizes/rotations. Guarded exactly like the field's
    // own initialiser: browser-only, and tolerant of environments without `matchMedia` (the SSR
    // shim, or a test that never stubs it).
    if (injectIsBrowser() && typeof window.matchMedia === "function") {
      const mediaQuery = window.matchMedia("(min-width: 768px)");
      const onChange = (event: MediaQueryListEvent) => this.isNarrow.set(!event.matches);
      mediaQuery.addEventListener("change", onChange);
      destroyRef.onDestroy(() => mediaQuery.removeEventListener("change", onChange));
    }

    // Brings "today" into view on first load rather than leaving the grid scrolled to the
    // start of the (oldest-first) date range — the ref only exists once loading finishes, so
    // this effect naturally waits for that; `hasScrolledToToday` then stops it from ever
    // running again on a later month-navigation re-render.
    const scrollToTodayRef = effect(() => {
      const el = this.bodyScroll()?.nativeElement;
      if (!el || this.hasScrolledToToday) {
        return;
      }
      const idx = this.columns().findIndex((c) => c.isToday);
      if (idx === -1) {
        return;
      }
      this.hasScrolledToToday = true;
      const target = Math.max(0, idx * COL_W - el.clientWidth / 2 + COL_W / 2);
      el.scrollLeft = target;
      this.headerScrollLeft.set(el.scrollLeft);

      // Re-verify shortly after: confirmed live that #bodyScroll's *native* scrollLeft can
      // silently reset back to 0 a moment after this runs (observed via a MutationObserver:
      // the element is briefly detached and reattached, with no accompanying change to any
      // signal this effect — or any other in this component — tracks, so nothing would ever
      // naturally re-trigger a fix). No app-level state changes when this happens: `resource`
      // stays loaded, `sections()`/`columns()` are untouched, and the reset is invisible until
      // a section's aggregation row later gets pinned and switches from this (silently
      // desynced) native-scroll view to the `dayGridMirror` header-driven one, which reads
      // `headerScrollLeft` instead — the two disagreeing is what actually reads as "the data
      // changes and shifts" once that happens. Re-querying `bodyScroll()` fresh (rather than
      // reusing `el`) covers both the "same node, scroll silently reset" case and the "node
      // actually got replaced" case in one check. A couple of checks spaced out is a
      // pragmatic guard against a timing quirk we don't have full visibility into — not a
      // generic retry loop — so this deliberately doesn't re-verify indefinitely.
      for (const delayMs of [1000, 3000]) {
        const timer = setTimeout(() => {
          const currentEl = this.bodyScroll()?.nativeElement;
          if (currentEl && currentEl.scrollLeft !== target) {
            currentEl.scrollLeft = target;
            this.headerScrollLeft.set(currentEl.scrollLeft);
          }
        }, delayMs);
        destroyRef.onDestroy(() => clearTimeout(timer));
      }
    });
    destroyRef.onDestroy(() => scrollToTodayRef.destroy());

    afterNextRender(() => {
      this._rendered.set(true);

      // Re-measures whenever the set of rendered month-label elements changes (navigating
      // the visible month window swaps in differently-worded labels, e.g. "Jun 2026" →
      // "Sep 2026", each with its own real width) — not on every scroll tick, since a
      // label's rendered width never changes just because the page scrolled. Created here,
      // not in the constructor directly: `getBoundingClientRect()` doesn't exist on
      // Angular's server-side DOM shim, and this whole callback only ever runs client-side.
      const monthLabelWidthsRef = effect(
        () => {
          const widths: Record<string, number> = {};
          for (const el of this.monthLabelEls()) {
            const key = el.nativeElement.dataset["monthKey"];
            if (key) {
              widths[key] = el.nativeElement.getBoundingClientRect().width;
            }
          }
          this.monthLabelWidths.set(widths);
        },
        { injector },
      );
      destroyRef.onDestroy(() => monthLabelWidthsRef.destroy());

      // Tracks this grid's own visible viewport width — see monthLabelShift's own doc
      // comment for why the "don't show a label until enough of its month is visible" rule
      // needs this, not just headerScrollLeft. ResizeObserver over a plain window resize
      // listener: this element's own width can change independent of the window (e.g. the
      // page's content column narrowing/widening at a breakpoint) too. A reactive `effect()`
      // (not a one-time `if (el)` check run only at this single afterNextRender callback) —
      // #bodyScroll doesn't exist yet the first time this runs, since that first run lands
      // right after the *loading skeleton*'s render, before the day-grid (and #bodyScroll)
      // ever mounts; a one-time check left bodyScrollWidth stuck at 0 forever, which pushed
      // every month label fully off-screen (see monthLabelShift's own clamp math). The same
      // reactivity also re-attaches on every later loading→loaded remount (e.g. a month-nav
      // refetch tears down and recreates #bodyScroll), where a one-time check would otherwise
      // keep observing a now-detached element instead of the fresh one.
      let bodyScrollResizeObserver: ResizeObserver | undefined;
      const bodyScrollWidthRef = effect(
        () => {
          bodyScrollResizeObserver?.disconnect();
          const el = this.bodyScroll()?.nativeElement;
          if (!el || typeof ResizeObserver === "undefined") {
            return;
          }
          this.bodyScrollWidth.set(el.clientWidth);
          bodyScrollResizeObserver = new ResizeObserver(() =>
            this.bodyScrollWidth.set(el.clientWidth),
          );
          bodyScrollResizeObserver.observe(el);
        },
        { injector },
      );
      destroyRef.onDestroy(() => {
        bodyScrollResizeObserver?.disconnect();
        bodyScrollWidthRef.destroy();
      });

      // Two independent reasons to react to the *page's* own scroll (not bodyScroll's — this
      // grid never scrolls vertically itself, see the class doc comment):
      //  1. Figure out which section's names-table label is currently pinned at the sticky
      //     boundary, by directly measuring where each one actually is right now — cheap
      //     (there are only ever as many sections as vehicle types on this line) and, unlike
      //     IntersectionObserver's threshold-crossing callbacks, gives an unambiguous answer
      //     on every tick rather than needing to reconstruct "current" from partial events.
      //  2. Dismiss any open cell tooltip — the tooltip is a normal (non-portal) element
      //     anchored to its cell (see the template), so scrolling *should* move it along with
      //     that cell, but leaving it open while the page scrolls means it drifts past the
      //     sticky header the whole way, which is exactly the "tooltip scrolling all over the
      //     page" behavior this closes off instead.
      const onPageScroll = () => {
        this.hoveredCell.set(null);

        const containerEl = this.gridContainer()?.nativeElement;
        const past = containerEl
          ? containerEl.getBoundingClientRect().bottom <= this.stickyOffset()
          : false;
        this.pastGrid.set(past);
        if (past) {
          this.currentSectionId.set(null);
          this.pushProgress.set(0);
          this.mirrorPushProgress.set(0);
          this.mobilePinnedPush.set(0);
          return;
        }

        const boundary = this.stickyOffset() + DAY_GRID_HEADER_H;
        const anchors = this.sectionAnchors();
        let currentIdx = -1;
        for (let i = 0; i < anchors.length; i++) {
          if (anchors[i].nativeElement.getBoundingClientRect().top <= boundary + 0.5) {
            currentIdx = i;
          } else {
            // Sections render in document order with monotonically increasing
            // positions — once one hasn't reached the boundary yet, none after it
            // have either.
            break;
          }
        }
        this.currentSectionId.set(
          currentIdx >= 0 ? (anchors[currentIdx].nativeElement.dataset["typeId"] ?? null) : null,
        );

        // The section right behind the current one is never itself `position: sticky`
        // (see sectionLabelClass) — its own getBoundingClientRect().top is therefore its
        // real, always-accurate flow position, decreasing smoothly as the page scrolls
        // regardless of whatever the current section's row is doing. Once it's a full
        // ROW_H below the boundary there's nothing to push yet (progress 0); by the time
        // it reaches the boundary itself (progress ROW_H, current fully pushed away) it's
        // exactly the point `currentIdx` above flips to it on the *next* scroll tick —
        // continuous, so there's no visible seam at the handoff.
        // On mobile the pinned band is two rows tall — the full-width name/label row stacked
        // directly above its own date/totals row (see MOBILE_PINNED_H) — so the handoff and
        // last-section clamps below must use that taller height, not ROW_H. On desktop
        // pinnedH === ROW_H, so this is a no-op there.
        const pinnedH = this.isNarrow() ? this.MOBILE_PINNED_H : ROW_H;
        const next = currentIdx >= 0 ? anchors[currentIdx + 1] : undefined;
        let handoffPush = 0;
        if (next) {
          const nextTop = next.nativeElement.getBoundingClientRect().top;
          handoffPush = Math.min(pinnedH, Math.max(0, boundary + pinnedH - nextTop));
        }
        this.pushProgress.set(handoffPush);

        // Last-section clamp (see mirrorPushProgress's own doc comment): once
        // #namesTbody's bottom edge is less than ROW_H below the boundary, native sticky
        // is clamping td.sticky upward by exactly that shortfall regardless of any JS
        // transform. Only ever relevant for the last section (every earlier one hits
        // `handoffPush` first, well before its own tbody could run out of room), so taking
        // the max keeps this a no-op everywhere else. Same hydration-staleness fallback as
        // line-details.page.ts's own `fleetSummaryAnchor` — a disconnected ElementRef here
        // (confirmed live, straight after hydration) reads back a zeroed rect, which reads
        // as "boundary is way past the tbody's own bottom" and produces a huge bogus clamp.
        const namesTbodyRef = this.namesTbody()?.nativeElement;
        const namesTbodyEl = namesTbodyRef?.isConnected
          ? namesTbodyRef
          : document.querySelector<HTMLElement>(".vehicle-spotting-grid-names-tbody");
        const tbodyBottom = namesTbodyEl?.getBoundingClientRect().bottom ?? Infinity;
        const lastSectionClamp = Math.max(0, boundary + pinnedH - tbodyBottom);
        this.mirrorPushProgress.set(Math.max(handoffPush, lastSectionClamp));
        this.mobilePinnedPush.set(handoffPush);
      };

      onPageScroll();
      window.addEventListener("scroll", onPageScroll, { passive: true });
      destroyRef.onDestroy(() => window.removeEventListener("scroll", onPageScroll));

      // Sections/columns can change (month navigation, status filter, line switch) with no
      // scroll event of their own — re-run whenever the anchors themselves change so
      // `currentSectionId` doesn't linger pointing at a section that no longer renders (or
      // no longer renders where it used to).
      const rescanRef = effect(
        () => {
          this.sectionAnchors();
          onPageScroll();
        },
        { injector },
      );
      destroyRef.onDestroy(() => rescanRef.destroy());
    });
  }

  protected countFor(vehicleId: string, dateKey: string): number {
    return spottingCountFor(this._countsByKey(), vehicleId, dateKey);
  }

  /** Sum of every visible (post-filter) vehicle's count in `section`, for one date column — the
   * per-vehicle-type total shown in both the inline and sticky-mirrored aggregation rows. */
  protected aggregateFor(section: GridSection, dateKey: string): number {
    return aggregateSpottingsFor(section, dateKey, this._countsByKey());
  }

  /** How far right a month group's label should slide — the derivation lives in
   * `vehicle-spotting-grid.layout.util.ts`'s `monthLabelShift`; this delegates with the
   * component's own measured slide inputs (per-label width, header scroll, body viewport width). */
  protected monthLabelShift(group: MonthGroup): number {
    return computeMonthLabelShift(group, {
      labelWidth: this.monthLabelWidths()[group.key],
      headerScrollLeft: this.headerScrollLeft(),
      bodyScrollWidth: this.bodyScrollWidth(),
    });
  }

  protected readonly dayHeaderClass = buildDayHeaderClass;

  protected onBodyScroll(event: Event): void {
    this.headerScrollLeft.set((event.target as HTMLElement).scrollLeft);
  }

  /** Only the *current* section's label is ever actually `position: sticky` — every other
   * section's row sits in plain normal flow (scrolled past already, or not reached yet). See
   * `pushProgress`'s own doc comment for why: with every row unconditionally sticky (the
   * original design), two sections glued at the exact same boundary pixel is an instant,
   * unanimated swap — the later-in-DOM one just paints over the earlier one the moment it
   * arrives. Restricting stickiness to one row at a time, combined with the translateY driven
   * by `pushProgress`, is what turns that into an actual "old one slides up and out" handoff. */
  protected sectionLabelClass(typeId: string): string {
    const isCurrent = typeId === this.currentSectionId() && !this.pastGrid();
    return [
      "bg-muted text-muted-foreground z-[6] cursor-pointer border-t border-b px-2 py-1 font-semibold whitespace-nowrap select-none",
      isCurrent ? "sticky" : "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  /** The one look shared by the mobile type label's two rendered copies, the in-flow row and the
   * pinned overlay. Pinning swaps one for the other, so they must be pixel-identical or the label
   * visibly jumps (font size, colour, borders) as it anchors; desktop has no such jump because its
   * pinned label is the same element. The overlay sits outside `<table class="text-xs">`, hence the
   * explicit `text-xs`. */
  protected mobileTypeLabelClass(): string {
    return MOBILE_TYPE_LABEL_CLASS;
  }

  /** translateY for the currently-pinned section's label — see `pushProgress`'s own doc comment.
   * A no-op (0) for every section that isn't the current one; those aren't sticky at all (see
   * `sectionLabelClass`), so a transform on them would have nothing to visibly act on anyway. */
  protected sectionPushShift(typeId: string): number {
    return typeId === this.currentSectionId() ? this.pushProgress() : 0;
  }

  protected isCollapsed(typeId: string): boolean {
    return this.collapsedTypes().has(typeId);
  }

  protected toggleCollapsed(typeId: string): void {
    this.collapsedTypes.update((current) => {
      const next = new Set(current);
      if (next.has(typeId)) {
        next.delete(typeId);
      } else {
        next.add(typeId);
      }
      return next;
    });
  }

  /** Collapses/expands whichever section is currently pinned in the mobile overlay — the label
   * there is a second control for the same toggle as the in-flow mobile type row. */
  protected toggleCurrentSection(): void {
    const id = this.currentSectionId();
    if (id) {
      this.toggleCollapsed(id);
    }
  }

  /** The one hover listener for every date cell: `mouseover` bubbles to the body `<tbody>`, the
   * row's `data-vehicle-id` / `data-label` name the vehicle and the cell's index in its row names
   * the column. Mouse rather than pointer events, as the per-cell `mouseenter` was: a tap fires
   * compatibility mouse events that keep its tooltip open until the next tap, where a touch
   * `pointerleave` fires on finger lift. Any other cell (a totals or name row) clears the tooltip.
   *
   * Pops the tooltip toward whichever side of the *viewport* currently has more room — there's
   * no bounded scroll container to measure against any more (see the class doc comment), so
   * this compares against the window itself rather than a local wrapper's rect. Also measures
   * the cell's position relative to `#bodyScroll` (see `hoveredCellPos`) — the tooltip renders
   * outside the table entirely now, so it needs that position handed to it rather than being
   * able to rely on living inside the hovered cell itself. */
  protected onBodyMouseOver(event: MouseEvent): void {
    const cell = event.target instanceof Element ? event.target.closest("td") : null;
    const vehicleId = cell?.parentElement?.dataset["vehicleId"];
    const column = cell ? this.columns()[cell.cellIndex] : undefined;
    if (!cell || !vehicleId || !column) {
      this.hoveredCell.set(null);
      return;
    }
    const current = this.hoveredCell();
    if (current?.vehicleId === vehicleId && current.dateKey === column.dateKey) {
      return; // still the same cell, e.g. the pointer moved onto its pill
    }
    const label = cell.parentElement?.dataset["label"] ?? "";
    this.hoveredCell.set({ vehicleId, label, dateKey: column.dateKey });
    const cellRect = cell.getBoundingClientRect();
    const bodyEl = this.bodyScroll()?.nativeElement;
    if (bodyEl) {
      const bodyRect = bodyEl.getBoundingClientRect();
      this.hoveredCellPos.set({
        top: cellRect.top - bodyRect.top + bodyEl.scrollTop,
        left: cellRect.left - bodyRect.left + bodyEl.scrollLeft,
      });
    }
    const roomAbove = cellRect.top;
    const roomBelow = window.innerHeight - cellRect.bottom;
    this.tooltipAbove.set(roomAbove > roomBelow);
  }
}
