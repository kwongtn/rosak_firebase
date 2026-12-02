import type { AssetMultiSelectOption } from "../../../insiden/asset-multi-select/asset-multi-select.component";
import type { InsidenReferenceQueryData } from "../../../insiden/data/insiden.queries";

/** The reference line shape, indexed off the query data so this module has no
 *  dependency on the (unexported) element interface. */
type ReferenceLine = InsidenReferenceQueryData["lines"][number];

export type ReferenceData = InsidenReferenceQueryData | undefined;

function vehicleOptionsFromLines(
  lines: readonly (ReferenceLine | undefined)[],
  parentCodes: ReadonlyMap<string, string[]>,
): AssetMultiSelectOption[] {
  const seen = new Set<string>();
  const options: AssetMultiSelectOption[] = [];
  for (const line of lines) {
    if (!line) continue;
    for (const vehicleType of line.vehicleTypes) {
      for (const vehicle of vehicleType.vehicles) {
        if (seen.has(vehicle.id)) continue;
        seen.add(vehicle.id);
        options.push({
          id: vehicle.id,
          label: vehicle.identificationNo,
          parentCodes: parentCodes.get(vehicle.id),
        });
      }
    }
  }
  return options;
}

/** Filter controls reuse the same parent-filtering pattern, keyed on the FILTER
 *  line instead of the edit form's selection. */
export function filterVehicleOptionsOf(
  data: ReferenceData,
  filterLineId: string,
  linesById: ReadonlyMap<string, ReferenceLine>,
  parentCodes: ReadonlyMap<string, string[]>,
): AssetMultiSelectOption[] {
  const line = filterLineId ? linesById.get(filterLineId) : undefined;
  const lines = line ? [line] : [...linesById.values()];
  return vehicleOptionsFromLines(lines, parentCodes);
}

export function filterStationOptionsOf(
  data: ReferenceData,
  filterLineId: string,
): AssetMultiSelectOption[] {
  const stations = filterLineId
    ? (data?.stations ?? []).filter((station) =>
        (station.lines ?? []).some((line) => line.id === filterLineId),
      )
    : (data?.stations ?? []);
  return stations.map((station) => ({
    id: station.id,
    label: station.displayName,
    parentCodes: (station.lines ?? []).map((line) => line.code),
  }));
}
