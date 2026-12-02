import { describe, expect, it } from "vitest";

import { selectedUnder } from "../../../../testing/graphql-selection";
import {
  FLEET_FAVOURITES_COUNT,
  GET_FLEET_PROGRESS_QUERY,
  GET_MY_EVENTS_QUERY,
  GET_PUBLIC_SPOTTINGS_QUERY,
  GET_PUBLIC_USER_QUERY,
  GET_USER_DATA_QUERY,
  LINE_FLEET_QUERY,
} from "./profile.queries";

/** A selection set's text with every run of whitespace collapsed, so a spec reads a query like a sentence. */
function flat(query: string): string {
  return query.replace(/\s+/g, " ");
}

/** The `ProfileCore` fragment definition both profile reads carry, to the end of the document. */
function fragmentOf(query: string): string {
  return flat(query.slice(query.indexOf("fragment ProfileCore")));
}

describe("profile queries", () => {
  describe("the ProfileCore fragment", () => {
    it("is spread by both profile reads, which each carry one copy of it", () => {
      for (const query of [GET_USER_DATA_QUERY, GET_PUBLIC_USER_QUERY]) {
        expect(flat(query)).toContain("...ProfileCore");
        expect(flat(query).match(/fragment ProfileCore on UserScalar/g)).toHaveLength(1);
      }
    });

    it("is the same selection in the own and the public document, so the two cannot drift", () => {
      expect(fragmentOf(GET_PUBLIC_USER_QUERY)).toBe(fragmentOf(GET_USER_DATA_QUERY));
    });

    it("selects the stats, the heatmap trend, the best month and day and the favourite train", () => {
      const fragment = fragmentOf(GET_USER_DATA_QUERY);

      expect(fragment).toMatch(/^fragment ProfileCore on UserScalar \{ nickname spottingsCount /);
      expect(fragment).toContain("mediaCount spottingDataPublic");
      expect(fragment).toContain(
        "spottingTrends(typeGroup: $typeGroup, freeRange: $freeRange) { dateKey year month day eventType count }",
      );
      expect(fragment).toContain(
        "withMostEntriesMonth: withMostEntries(type: MONTH) { dateKey year month day count }",
      );
      expect(fragment).toContain(
        "withMostEntriesDay: withMostEntries(type: DAY) { dateKey year month day count }",
      );
      expect(fragment).toContain("favouriteVehicles {");
    });

    it("reads the two variables it uses, declared by both documents", () => {
      for (const query of [GET_USER_DATA_QUERY, GET_PUBLIC_USER_QUERY]) {
        expect(flat(query)).toMatch(/\$typeGroup: Boolean, \$freeRange: Boolean\)/);
      }
    });
  });

  describe("votes cast", () => {
    it("rides the owner's profile read as a root field beside `user`", () => {
      expect(flat(GET_USER_DATA_QUERY)).toMatch(/\{ user \{ \.\.\.ProfileCore \} myVotesCast \}/);
    });

    it("is never asked of a visitor's read: it is the caller's own total", () => {
      expect(GET_PUBLIC_USER_QUERY).not.toContain("myVotesCast");
    });
  });

  describe("favouriteVehicles", () => {
    it("is requested with no count on a public profile, whatever else changes", () => {
      // 🔴 The resolver ignores spottingDataPublic. A count above the default here would publish every
      // vehicle an opted-out user has spotted (see the Public Profiles & Privacy section of profile.md).
      const query = flat(GET_PUBLIC_USER_QUERY);

      expect(query).toMatch(/favouriteVehicles \{/);
      expect(query).not.toMatch(/favouriteVehicles\s*\(/);
    });

    it("keeps the default count on the owner's blocking query too, so the first paint never waits for the whole list", () => {
      // The whole list resolves Vehicle.lines once per vehicle (about 1.3 s for a 406-vehicle spotter),
      // and the Fleet progress card that needs it sits below the fold, so it has its own request.
      const query = flat(GET_USER_DATA_QUERY);

      expect(query).toMatch(/favouriteVehicles \{/);
      expect(query).not.toMatch(/favouriteVehicles\s*\(/);
      expect(query).not.toContain("totalVehicleCount");
    });

    it("is requested in full by the fleet-progress read, with each line's fleet size", () => {
      const query = flat(GET_FLEET_PROGRESS_QUERY);

      expect(query).toContain(`favouriteVehicles(count: ${FLEET_FAVOURITES_COUNT})`);
      expect(query).toMatch(/vehicle \{ id lines \{ id code totalVehicleCount \} \}/);
    });

    it("is read from the caller's own `user` in the fleet-progress read, never from publicUser", () => {
      // 🔴 The count is only safe on the caller's own data: the resolver ignores spottingDataPublic.
      const query = flat(GET_FLEET_PROGRESS_QUERY);

      expect(query).toMatch(/\buser \{ favouriteVehicles/);
      expect(query).not.toContain("publicUser");
    });

    it("selects the vehicle id and its lines' ids on both profile queries, which the vehicle links need", () => {
      for (const query of [GET_USER_DATA_QUERY, GET_PUBLIC_USER_QUERY]) {
        expect(flat(query)).toMatch(
          /favouriteVehicles \{ vehicle \{ id identificationNo lines \{ id code \} \} count \}/,
        );
      }
    });
  });

  it("selects the vehicle id and its lines' ids on every history row, public and own", () => {
    const row = /vehicle \{ id identificationNo vehicleType \{ internalName \} lines \{ id code/;

    expect(flat(GET_MY_EVENTS_QUERY)).toMatch(row);
    expect(flat(GET_PUBLIC_SPOTTINGS_QUERY)).toMatch(row);
  });

  it("asks for nothing a history row and the export do not read: no isMine, no vehicle status", () => {
    // `isMine` is always true on the owner's list and false on a public one, and the row shows the
    // spotting's own status, not the vehicle's. Both rode every page of 20 rows (about 820 bytes).
    // The lists are exact, so no other field slips in.
    const row = ["id", "spottingDate", "notes", "created", "status", "type", "runNumber"];
    expect(selectedUnder(GET_MY_EVENTS_QUERY, "events")).toEqual([
      ...row,
      "mediaCount",
      "originStation",
      "destinationStation",
      "vehicle",
    ]);
    expect(selectedUnder(GET_PUBLIC_SPOTTINGS_QUERY, "publicUser", "spottings")).toEqual([
      ...row,
      "mediaCount",
      "vehicle",
    ]);
    const vehicle = ["id", "identificationNo", "vehicleType", "lines"];
    expect(selectedUnder(GET_MY_EVENTS_QUERY, "events", "vehicle")).toEqual(vehicle);
    expect(selectedUnder(GET_PUBLIC_SPOTTINGS_QUERY, "publicUser", "spottings", "vehicle")).toEqual(
      vehicle,
    );
  });

  it("selects the origin and destination stations the export writes, on the owner's history only", () => {
    expect(flat(GET_MY_EVENTS_QUERY)).toMatch(/originStation \{ displayName \}/);
    expect(flat(GET_MY_EVENTS_QUERY)).toMatch(/destinationStation \{ displayName \}/);
    expect(GET_PUBLIC_SPOTTINGS_QUERY).not.toContain("originStation");
  });

  describe("a visitor's history", () => {
    it("is not part of the public profile read, which would send every row of a long history", () => {
      // `\bspottings\b` does not match `spottingsCount`.
      expect(flat(GET_PUBLIC_USER_QUERY)).not.toMatch(/\bspottings\b/);
    });

    it("is read one page at a time, by the profile's uid", () => {
      expect(flat(GET_PUBLIC_SPOTTINGS_QUERY)).toContain(
        "query GetPublicSpottings($id: ID!, $limit: Int!, $offset: Int!) { publicUser(id: $id) { spottings(limit: $limit, offset: $offset) {",
      );
    });
  });

  it("reads a line's roster by line id", () => {
    expect(flat(LINE_FLEET_QUERY)).toContain(
      "lines(filters: { id: $lineId }) { id vehicles { id identificationNo } }",
    );
  });
});
