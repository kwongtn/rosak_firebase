import { Component } from "@angular/core";
import { RouterLink } from "@angular/router";
import { NgIcon, provideIcons } from "@ng-icons/core";
import { lucideChevronRight } from "@ng-icons/lucide";

import { injectAssetFaultsFlag } from "../data/asset-flag";

/**
 * The front page's link to the station finder (product spec 7.1), the one link riders get. Nothing
 * while `ASSET_FAULTS` is off or not yet known (spec 1.1a); it shows if the flag cannot be read.
 * A card on the front page rather than a footer link: a footer link would have to read the flag on
 * every page, and this reads it on the front page only.
 *
 * shortcut: the card keeps the flag its page was rendered or opened with, so after a switch-off an
 * open tab (or the edge cache's copy, up to 80 s) still shows it, and the finder it opens says the
 * page is not available. Read the flag again here if that matters.
 */
@Component({
  selector: "app-station-finder-card",
  imports: [RouterLink, NgIcon],
  providers: [provideIcons({ lucideChevronRight })],
  // No box of its own, so the page's column keeps no empty gap while there is nothing to show.
  host: { class: "contents" },
  template: `
    @if (equipment.shown()) {
      <a
        routerLink="/station"
        class="border-border bg-card hover:bg-muted focus-visible:ring-ring flex min-h-11 items-center justify-between gap-3 rounded-lg border p-3 outline-none focus-visible:ring-3"
        data-testid="home-station-finder"
      >
        <span class="flex min-w-0 flex-col">
          <span class="text-base font-semibold">Lifts and escalators</span>
          <span class="text-muted-foreground text-sm">Check a station before you travel</span>
        </span>
        <ng-icon name="lucideChevronRight" class="size-4 shrink-0" aria-hidden="true" />
      </a>
    }
  `,
})
export class StationFinderCardComponent {
  protected readonly equipment = injectAssetFaultsFlag();
}
