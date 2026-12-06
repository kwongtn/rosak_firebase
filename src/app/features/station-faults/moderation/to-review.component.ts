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
import { RouterLink } from "@angular/router";

import { injectIsBrowser } from "../../../core/composables/is-browser";
import { graphqlResource } from "../../../core/graphql/graphql-client";
import { OsmCredit, fromOsm } from "../../../domain-ui/osm-credit/osm-credit";
import { RetryBannerComponent } from "../../../ui/retry-banner/retry-banner.component";
import { FaultActionsService } from "../data/fault-actions.service";
import { focusIsLost } from "../data/fault-sheet.service";
import { classedName, spokenUnit } from "../data/status-labels.util";
import { noteClaimText } from "../data/timeline.util";
import {
  MODERATOR_GATE_QUERY,
  TO_REVIEW_QUERY,
  type ModeratedEntry,
  type ModerationItem,
  type ModeratorGateData,
  type ToReviewData,
} from "./moderation.queries";
import type { ModerationAnswer } from "./moderation.service";
import { MOD_TEXT, QUEUE_CAP, queueGroups, reasonLine } from "./moderation.util";
import { ModeratorNoteComponent } from "./moderator-note.component";

/**
 * **To review** at the top of `/station` (product spec 7.10, 9.2): what moderators are asked to
 * check, grouped by why, each entry with where it can be acted on. A flagged note and a team claim
 * are settled from their row; anything else on the unit's page.
 *
 * Only for a viewer the backend calls a moderator, and only while `ASSET_FAULTS` is on. The finder
 * renders it for a signed-in account, anew for each one, and loads it lazily.
 */
@Component({
  selector: "app-to-review",
  imports: [RouterLink, RetryBannerComponent, ModeratorNoteComponent, OsmCredit],
  host: { class: "contents" },
  template: `
    @if (allowed()) {
      <section
        class="flex flex-col gap-4"
        aria-labelledby="to-review-heading"
        data-testid="to-review"
      >
        <h2 id="to-review-heading" class="text-xl font-semibold">To review</h2>
        @if (queue.hasError()) {
          <app-retry-banner [resource]="queue" message="Couldn't load To review." />
        }
        @if (groups(); as list) {
          @for (group of list; track group.reason) {
            <div class="flex flex-col gap-2">
              <h3 class="text-base font-semibold">
                {{ group.heading }} ({{ group.cut ? cap + "+" : group.items.length }})
              </h3>
              @if (group.cut) {
                <p class="text-muted-foreground text-sm" data-testid="review-cut">
                  Only the {{ cap }} oldest are listed.
                </p>
              }
              <ul class="flex flex-col gap-2">
                @for (item of group.items; track key(item)) {
                  <li
                    #row
                    tabindex="-1"
                    class="border-border focus-visible:ring-ring flex flex-col gap-2 rounded-lg border p-3 outline-none focus-visible:ring-3"
                    data-testid="review-item"
                  >
                    @if (item.reason === "FLAGGED_NOTE" && !item.issue) {
                      <!-- Its issue is dismissed or its unit hidden: there is no page to open. -->
                      <p class="text-base font-semibold wrap-anywhere">{{ title(item) }}</p>
                    } @else {
                      <a
                        [routerLink]="['/station', item.asset.station.id, 'unit', item.asset.id]"
                        class="focus-visible:ring-ring inline-flex min-h-11 items-center self-start rounded-md text-base font-semibold wrap-anywhere underline underline-offset-4 outline-none focus-visible:ring-3"
                      >
                        {{ title(item) }}
                      </a>
                    }
                    <p class="text-base">{{ reason(item) }}</p>
                    @if (
                      item.entry &&
                      (item.reason === "FLAGGED_NOTE" || item.reason === "TEAM_MARK_CLAIM")
                    ) {
                      @if (item.reason === "FLAGGED_NOTE") {
                        <p class="text-muted-foreground text-sm">{{ claimText(item.entry) }}:</p>
                      }
                      <app-moderator-note
                        [entry]="item.entry"
                        [about]="about(item, item.entry)"
                        [teamClaim]="item.reason === 'TEAM_MARK_CLAIM'"
                        [inQueue]="true"
                        [notesShown]="notesShown()"
                        (answered)="answered($event, row)"
                      />
                    }
                  </li>
                }
              </ul>
            </div>
          } @empty {
            <p class="text-base">Nothing to review.</p>
          }
          @if (credited()) {
            <osm-credit />
          }
        } @else if (!queue.hasError()) {
          <p class="text-muted-foreground text-base">Loading To review…</p>
        }
      </section>
    }
    <!-- Exists before its text changes, and outlives the list when the account is refused. -->
    <p
      #statusLine
      role="status"
      tabindex="-1"
      class="text-base font-medium outline-none"
      [class.sr-only]="!status()"
      data-testid="to-review-status"
    >
      {{ status() }}
    </p>
  `,
})
export class ToReviewComponent {
  private readonly actions = inject(FaultActionsService);
  private readonly injector = inject(Injector);
  protected readonly cap = QUEUE_CAP;

  protected readonly gate = graphqlResource<ModeratorGateData>(
    () => ({ query: MODERATOR_GATE_QUERY }),
    { authenticated: true },
  );
  /** Refused since the gate was read. */
  private readonly lost = signal(false);
  protected readonly allowed = computed(() => {
    const gate = this.gate.data();
    return !this.lost() && gate?.canModerateAssets === true && gate.assetRules.enabled;
  });
  protected readonly queue = graphqlResource<ToReviewData>(
    () => (this.allowed() ? { query: TO_REVIEW_QUERY } : undefined),
    { authenticated: true },
  );
  protected readonly notesShown = computed(
    () => this.gate.data()?.assetRules.notesEnabled === true,
  );
  protected readonly groups = computed(() => {
    const items = this.queue.data()?.assetModerationQueue;
    return items ? queueGroups(items, this.notesShown()) : null;
  });
  /** OpenStreetMap is credited under a list that names its units. */
  protected readonly credited = computed(
    () => !!this.groups()?.some((group) => group.items.some((item) => fromOsm(item.asset))),
  );
  protected readonly status = signal("");
  private readonly statusLine = viewChild<ElementRef<HTMLElement>>("statusLine");

  constructor() {
    effect(() => {
      if (!this.queue.errors()?.some((error) => error.message === "Moderators only.")) return;
      untracked(() => {
        this.lost.set(true);
        this.status.set(MOD_TEXT.notModerator);
      });
    });
    if (!injectIsBrowser()) return;
    const onVisible = (): void => {
      if (document.visibilityState !== "visible") return;
      this.gate.reload();
      this.queue.reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    inject(DestroyRef).onDestroy(() => document.removeEventListener("visibilitychange", onVisible));
  }

  protected key({ reason, asset, issue, entry }: ModerationItem): string {
    return [reason, asset.id, issue?.id, entry?.id].join("|");
  }

  protected title({ asset }: ModerationItem): string {
    return `${asset.station.displayName} · ${classedName(asset)}`;
  }

  protected reason(item: ModerationItem): string {
    // The gate is read before the list, so its rules are there.
    return reasonLine(item, this.gate.data()!.assetRules, this.actions.now());
  }

  protected claimText(entry: ModeratedEntry): string {
    return noteClaimText(entry, this.actions.now());
  }

  /** What a row's buttons act on, for their names. */
  protected about({ asset }: ModerationItem, entry: ModeratedEntry): string {
    return `${this.claimText(entry)}, ${spokenUnit(asset)} at ${asset.station.displayName}`;
  }

  protected answered(answer: ModerationAnswer, row: HTMLElement): void {
    this.status.set(answer.text);
    if (answer.status === "failed") return;
    if (answer.status === "lost") this.lost.set(true);
    else this.queue.reload();
    // The buttons that had the focus are gone, and the row may go: the next row takes it.
    const near = row.nextElementSibling ?? row.previousElementSibling;
    afterNextRender(
      () => {
        if (!focusIsLost()) return;
        const home = near?.isConnected ? (near as HTMLElement) : this.statusLine()?.nativeElement;
        home?.focus();
      },
      { injector: this.injector },
    );
  }
}
