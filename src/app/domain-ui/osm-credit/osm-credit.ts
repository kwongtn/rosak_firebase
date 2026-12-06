import { Component } from "@angular/core";

/** Whether a unit's details came from OpenStreetMap, which what shows it must credit (ODbL),
 *  verified or not. */
export const fromOsm = (unit: { source: string }): boolean => unit.source === "OSM";

/** The credit OpenStreetMap data carries wherever it shows. One per list or page is enough. */
@Component({
  selector: "osm-credit",
  host: { class: "block" },
  template: `
    <a
      href="https://www.openstreetmap.org/copyright"
      target="_blank"
      rel="noopener noreferrer"
      class="text-muted-foreground focus-visible:ring-ring inline-flex min-h-11 items-center rounded-md text-sm underline underline-offset-4 outline-none focus-visible:ring-3"
      data-testid="osm-credit"
    >
      © OpenStreetMap contributors<span class="sr-only"> (opens in new tab)</span>
    </a>
  `,
})
export class OsmCredit {}
