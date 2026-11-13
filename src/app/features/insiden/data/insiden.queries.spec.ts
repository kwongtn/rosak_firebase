import { Kind, parse, type FieldNode, type OperationDefinitionNode } from "graphql";
import { describe, expect, it } from "vitest";

import {
  INSIDEN_INCIDENTS_QUERY,
  INSIDEN_MONTH_QUERY,
  LINE_INCIDENT_IDS_QUERY,
  type CalendarIncidentSummary,
  type LineIncidentRef,
} from "./insiden.queries";

/*
 * A GraphQL document is a STRING: nothing checks it against the type that mirrors its answer, so a
 * field added to `CalendarIncidentSummary` but not to the lean read (or the other way round) would
 * pass the build and arrive `undefined`. These pin each lean document to its type.
 */

/** The fields `document` selects directly on `calendarIncidents`. */
function calendarIncidentFields(document: string): string[] {
  const operation = parse(document).definitions[0] as OperationDefinitionNode;
  const root = operation.selectionSet.selections[0] as FieldNode;
  return (root.selectionSet?.selections ?? [])
    .filter((selection): selection is FieldNode => selection.kind === Kind.FIELD)
    .map((field) => field.name.value);
}

const SUMMARY_FIELDS = [
  "id",
  "startDatetime",
  "endDatetime",
  "severity",
  "title",
  "brief",
  "longTerm",
  "status",
  "lines",
  "stations",
] as const satisfies readonly (keyof CalendarIncidentSummary)[];
// Fails to type-check when the type gains a key this list lacks.
const summaryKeysListed: Record<
  Exclude<keyof CalendarIncidentSummary, (typeof SUMMARY_FIELDS)[number]>,
  never
> = {};

const REF_FIELDS = [
  "id",
  "startDatetime",
  "endDatetime",
] as const satisfies readonly (keyof LineIncidentRef)[];
const refKeysListed: Record<
  Exclude<keyof LineIncidentRef, (typeof REF_FIELDS)[number]>,
  never
> = {};

describe("insiden.queries lean documents", () => {
  it("INSIDEN_MONTH_QUERY selects exactly the fields of CalendarIncidentSummary", () => {
    expect(summaryKeysListed).toEqual({});
    expect(calendarIncidentFields(INSIDEN_MONTH_QUERY).sort()).toEqual([...SUMMARY_FIELDS].sort());
  });

  it("LINE_INCIDENT_IDS_QUERY selects exactly the fields of LineIncidentRef, for one line", () => {
    expect(refKeysListed).toEqual({});
    expect(calendarIncidentFields(LINE_INCIDENT_IDS_QUERY).sort()).toEqual([...REF_FIELDS].sort());
    expect(LINE_INCIDENT_IDS_QUERY.replace(/\s+/g, " ")).toContain(
      "calendarIncidents(filters: { lines: { id: $lineId } })",
    );
  });

  it("never selects lastUpdated in the full document: nothing reads it, and it rides every incident", () => {
    // A selection rule rather than a contract rule: the field was selected, copied into the row type
    // and read by nothing, so re-adding it is a deliberate, red change.
    expect(calendarIncidentFields(INSIDEN_INCIDENTS_QUERY)).not.toContain("lastUpdated");
  });

  it("keeps the heavy fields in the full document only", () => {
    for (const heavy of ["details", "chronologies", "links", "medias"]) {
      expect(calendarIncidentFields(INSIDEN_INCIDENTS_QUERY)).toContain(heavy);
      expect(calendarIncidentFields(INSIDEN_MONTH_QUERY)).not.toContain(heavy);
    }
  });
});
