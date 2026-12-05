import { Component, computed, input, output } from "@angular/core";
import { RouterLink } from "@angular/router";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronRight } from "@ng-icons/lucide";

import { classWord, unitName } from "../data/status-labels.util";
import { UnitStateComponent } from "../unit-state/unit-state.component";
import type { FinderUnit } from "./station-finder.queries";
import { finderLines } from "./station-finder.util";

/**
 * One lift or escalator on the finder: its station, name, state and age. The whole card links to
 * the station page, where the vote buttons are; there are none here (spec 9.2).
 */
@Component({
  selector: "app-finder-row",
  imports: [RouterLink, NgIcon, UnitStateComponent],
  providers: [provideIcons({ lucideChevronRight })],
  host: { class: "block" },
  template: `
    <a
      [routerLink]="['/station', unit().asset.station.id]"
      class="border-border bg-card hover:bg-muted focus-visible:ring-ring flex flex-col gap-2 rounded-lg border p-3 outline-none focus-visible:ring-3"
      data-testid="finder-row"
      [attr.data-unit]="unit().asset.id"
      (click)="opened.emit(unit().asset.station.id)"
    >
      <!-- With large text the chevron wraps, so the station name keeps whole words. -->
      <span class="flex flex-wrap items-center gap-x-2">
        <span class="max-w-full flex-1 text-base font-semibold break-words">
          {{ unit().asset.station.displayName }}
        </span>
        <ng-icon name="lucideChevronRight" class="ml-auto size-4 shrink-0" aria-hidden="true" />
      </span>
      <span class="text-base wrap-anywhere">
        @if (showClass() && kindWord()) {
          <span class="text-muted-foreground">{{ kindWord() }} · </span>
        }
        {{ name() }}
      </span>
      <!-- On every unit that has one: a quiet twin is not on this board, so the finder cannot
           tell which names are shared (spec 6.3). -->
      @if (unit().asset.longDescription) {
        <span class="text-muted-foreground text-sm wrap-anywhere">{{
          unit().asset.longDescription
        }}</span>
      }
      <app-unit-state [unit]="unit()" />
      @for (line of lines(); track $index) {
        <span class="text-muted-foreground text-sm">{{ line }}</span>
      }
    </a>
  `,
})
export class FinderRowComponent {
  readonly unit = input.required<FinderUnit>();
  /** Epoch ms, for "x h ago". */
  readonly now = input.required<number>();
  /** Say "Lift" or "Escalator" before the name, in a list that mixes them. */
  readonly showClass = input(false);
  /** The station id, as its link is opened. */
  readonly opened = output<string>();

  protected readonly name = computed(() => unitName(this.unit().asset));
  protected readonly kindWord = computed(() => classWord(this.unit().asset));
  protected readonly lines = computed(() => finderLines(this.unit(), this.now()));
}
