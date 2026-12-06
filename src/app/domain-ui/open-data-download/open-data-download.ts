import { Component } from "@angular/core";

import { environment } from "../../../environments/environment";
import { OsmCredit } from "../osm-credit/osm-credit";

/**
 * The equipment list as open data (ODbL): the download, its licence and the OpenStreetMap credit.
 * Show it only while reporting is on: the backend answers 404 otherwise.
 *
 * A plain link on purpose: a navigation needs no CORS, and `Content-Disposition: attachment` saves
 * the file under the name the backend gives it. A script could read the body but none of the
 * `X-Export-*` headers (source, licence, time, row count, whether the list was cut off), so keep it
 * a link.
 */
@Component({
  selector: "open-data-download",
  imports: [OsmCredit],
  host: { class: "flex flex-col items-start", "data-testid": "open-data-download" },
  template: `
    <a
      [href]="url"
      class="focus-visible:ring-ring inline-flex min-h-11 items-center rounded-md text-base underline underline-offset-4 outline-none focus-visible:ring-3"
      data-testid="open-data-link"
    >
      Download the equipment list (CSV)
    </a>
    <div class="flex flex-wrap items-center gap-x-4">
      <a
        href="https://opendatacommons.org/licenses/odbl/1-0/"
        target="_blank"
        rel="noopener noreferrer"
        class="text-muted-foreground focus-visible:ring-ring inline-flex min-h-11 items-center rounded-md text-sm underline underline-offset-4 outline-none focus-visible:ring-3"
        data-testid="odbl-link"
      >
        Open Database Licence (ODbL) 1.0<span class="sr-only"> (opens in new tab)</span>
      </a>
      <osm-credit />
    </div>
  `,
})
export class OpenDataDownload {
  protected readonly url = `${environment.backendUrl}operation/equipment.csv`;
}
