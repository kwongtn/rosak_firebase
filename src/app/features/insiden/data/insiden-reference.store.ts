import { Injectable, computed, signal } from "@angular/core";
import { graphqlResource } from "../../../core/graphql/graphql-client";
import type { AssetMultiSelectOption } from "../asset-multi-select/asset-multi-select.component";
import { INSIDEN_REFERENCE_QUERY, type InsidenReferenceQueryData } from "./insiden.queries";

type ReferenceLine = InsidenReferenceQueryData["lines"][number];
type ReferenceVehicle = ReferenceLine["vehicleTypes"][number]["vehicles"][number];
type ReferenceStation = InsidenReferenceQueryData["stations"][number];
type ReferenceCategory = InsidenReferenceQueryData["calendarIncidentCategories"][number];

/**
 * App-lifetime holder of the incident reference data: every line with its vehicles, every station
 * and every category (about 67 KB, 8 KB gzipped). The incident form, the link form and the two
 * console pages (approval queue, links triage) all tag with it, so one read serves them instead of
 * each asking again, and again on every console tab switch. Root-provided like `SpottingLinesStore`:
 * a component-scoped resource dies with its page, and the next page would ask again.
 *
 * Nothing is requested until `start()`: the approval queue needs the data only once a row is
 * opened, and the forms are created on their first open. `start()` is idempotent and the read is
 * not repeated, so a later consumer finds it answered and shows its options at once. Use
 * `resource.reload()` to refresh it. The lookups are computed once per answer and shared by every
 * consumer: read them, never change them.
 */
@Injectable({ providedIn: "root" })
export class InsidenReferenceStore {
  private readonly _started = signal(false);

  /**
   * The read, with `graphqlResource`'s own loading, error, retry and `reload()` surface. It is
   * public anonymous data, so it carries no auth and is the same for every viewer.
   */
  readonly resource = graphqlResource<InsidenReferenceQueryData>(() =>
    this._started() ? { query: INSIDEN_REFERENCE_QUERY } : undefined,
  );

  /** Starts the read on the first call; later calls do nothing. Call from the surface that needs it. */
  start(): void {
    this._started.set(true);
  }

  readonly lines = computed(() => this.resource.data()?.lines ?? []);
  private readonly _stations = computed(() => this.resource.data()?.stations ?? []);
  private readonly _categories = computed(
    () => this.resource.data()?.calendarIncidentCategories ?? [],
  );

  readonly linesById = computed<ReadonlyMap<string, ReferenceLine>>(
    () => new Map(this.lines().map((line) => [line.id, line])),
  );
  readonly stationsById = computed<ReadonlyMap<string, ReferenceStation>>(
    () => new Map(this._stations().map((station) => [station.id, station])),
  );
  readonly categoriesById = computed<ReadonlyMap<string, ReferenceCategory>>(
    () => new Map(this._categories().map((category) => [category.id, category])),
  );

  readonly vehiclesById = computed<ReadonlyMap<string, ReferenceVehicle>>(() => {
    const vehicles = new Map<string, ReferenceVehicle>();
    for (const line of this.lines()) {
      for (const vehicleType of line.vehicleTypes) {
        for (const vehicle of vehicleType.vehicles) {
          vehicles.set(vehicle.id, vehicle);
        }
      }
    }
    return vehicles;
  });

  /**
   * A vehicle's true line memberships (the codes of every line it runs on), over ALL lines and not
   * a selected-filtered view: a vehicle's parent codes should not disappear because its line got
   * unchecked.
   */
  readonly vehicleParentCodes = computed<ReadonlyMap<string, string[]>>(() => {
    const codesByVehicle = new Map<string, string[]>();
    for (const line of this.lines()) {
      for (const vehicleType of line.vehicleTypes) {
        for (const vehicle of vehicleType.vehicles) {
          const codes = codesByVehicle.get(vehicle.id);
          if (!codes) {
            codesByVehicle.set(vehicle.id, [line.code]);
          } else if (!codes.includes(line.code)) {
            codes.push(line.code);
          }
        }
      }
    }
    return codesByVehicle;
  });

  readonly lineOptions = computed<AssetMultiSelectOption[]>(() =>
    this.lines().map((line) => ({ id: line.id, label: `${line.code} — ${line.displayName}` })),
  );
  readonly stationOptions = computed<AssetMultiSelectOption[]>(() =>
    this._stations().map((station) => ({
      id: station.id,
      label: station.displayName,
      parentCodes: (station.lines ?? []).map((line) => line.code),
    })),
  );
  readonly categoryOptions = computed<AssetMultiSelectOption[]>(() =>
    this._categories().map((category) => ({ id: category.id, label: category.name })),
  );
}
