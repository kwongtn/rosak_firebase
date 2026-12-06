import { Component } from "@angular/core";

/**
 * Stop positions, rail stations among them, are data.gov.my's GTFS static feeds (CC BY 4.0): the
 * credit shows wherever they do.
 */
@Component({
  selector: "app-stops-credit",
  template: `
    <p class="text-muted-foreground text-xs" data-testid="stops-credit">
      Stop positions:
      <a
        href="https://developer.data.gov.my/realtime-api/gtfs-static"
        target="_blank"
        rel="noopener noreferrer"
        class="underline"
        >data.gov.my<span class="sr-only"> (opens in new tab)</span></a
      >
      (<a
        href="https://creativecommons.org/licenses/by/4.0/"
        target="_blank"
        rel="noopener noreferrer"
        class="underline"
        >CC BY 4.0<span class="sr-only"> (opens in new tab)</span></a
      >)
    </p>
  `,
})
export class StopsCreditComponent {}
