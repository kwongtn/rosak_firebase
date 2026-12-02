import type { LineIncidentRef } from "../../../insiden/data/insiden.queries";

/**
 * The order the line tab lists a line's incidents in: ongoing (`endDatetime === null`) first, then
 * newest-first by `startDatetime`. The API already narrowed the list to the line. Pure: the input
 * array is never mutated.
 */
export function orderLineIncidents<T extends LineIncidentRef>(incidents: readonly T[]): T[] {
  return [...incidents].sort(
    (a, b) =>
      (a.endDatetime === null ? 0 : 1) - (b.endDatetime === null ? 0 : 1) ||
      b.startDatetime.localeCompare(a.startDatetime),
  );
}

/** A `CalendarIncidentFilter` matching any of a set of incidents. */
export interface IncidentIdsFilter {
  id: string;
  OR?: IncidentIdsFilter;
}

/**
 * `ids` as one `CalendarIncidentFilter`: `{ id: a, OR: { id: b, OR: … } }`. The filter's `id` takes
 * one id and has no `in` lookup, so a set of incidents is an OR chain. `undefined` for no ids, which
 * the caller turns into no request.
 */
export function incidentIdsFilter(ids: readonly string[]): IncidentIdsFilter | undefined {
  return ids.reduceRight<IncidentIdsFilter | undefined>(
    (rest, id) => (rest ? { id, OR: rest } : { id }),
    undefined,
  );
}
