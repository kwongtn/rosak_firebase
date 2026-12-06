import { describe, expect, it } from "vitest";

import {
  STATION_BOARD_QUERY,
  UNIT_BOARD_QUERY,
  UNIT_ISSUES_QUERY,
  UNIT_PAGE_QUERY,
} from "./fault.queries";

/** The text of the first `name { … }` selection (one level of nesting is enough here). */
function selection(document: string, name: string): string {
  const match = new RegExp(`${name}(?:\\([^)]*\\))? \\{((?:[^{}]|\\{[^{}]*\\})*)\\}`).exec(
    document,
  );
  if (!match) throw new Error(`no ${name} selection`);
  return match[1].trim();
}

describe("UNIT_PAGE_QUERY: the unit page's server-rendered read", () => {
  it("takes the route's two ids, and finds the unit only at that station", () => {
    expect(UNIT_PAGE_QUERY).toContain("query UnitPage($stationId: ID!, $assetId: ID!)");
    expect(UNIT_PAGE_QUERY).toContain(
      "assets(filters: { id: $assetId, station: { id: $stationId } })",
    );
    expect(UNIT_PAGE_QUERY).toContain("stations(filters: { id: $stationId })");
  });

  it("reads where the unit's details came from, which says whether OpenStreetMap is credited", () => {
    expect(selection(UNIT_PAGE_QUERY, "assets")).toMatch(/\bsource\b/);
  });

  it("holds the unit's identity only: no state, no issue, nothing per viewer", () => {
    // The HTML it renders is cached for every visitor (server-cache-control.ts).
    for (const field of [
      "unitBoard",
      "openIssues",
      "lastClosed",
      "myLastEntry",
      "mySide",
      "viewerCanSay",
      "isVerified",
      "status",
    ]) {
      expect(UNIT_PAGE_QUERY).not.toMatch(new RegExp(`\\b${field}`));
    }
  });
});

describe("UNIT_BOARD_QUERY: the unit page's browser read", () => {
  it("reads one unit by its id, and its history", () => {
    expect(UNIT_BOARD_QUERY).toContain("query UnitBoard($assetId: ID!)");
    expect(UNIT_BOARD_QUERY).toContain("unitBoard(assetId: $assetId)");
    expect(UNIT_BOARD_QUERY).toContain("assetIssues(assetId: $assetId, first: 20)");
    expect(selection(UNIT_BOARD_QUERY, "pageInfo")).toBe("hasNextPage endCursor");
    expect(UNIT_BOARD_QUERY).toMatch(/phases \{ state startedAt endedAt brokenCount worksCount/);
  });

  it("never selects the unit's station (one query per unit, or a cycle back to every asset)", () => {
    expect(selection(UNIT_BOARD_QUERY, "unitBoard")).not.toMatch(/\bstation\b/);
    expect(UNIT_BOARD_QUERY).not.toMatch(/\bstation \{/);
  });

  it("reads the same rules, classes and moderator flag as the station board", () => {
    expect(selection(UNIT_BOARD_QUERY, "assetRules")).toBe(
      selection(STATION_BOARD_QUERY, "assetRules"),
    );
    expect(selection(UNIT_BOARD_QUERY, "assetClasses")).toBe(
      selection(STATION_BOARD_QUERY, "assetClasses"),
    );
    expect(UNIT_BOARD_QUERY).toContain("canModerateAssets");
  });
});

describe("UNIT_ISSUES_QUERY: Show older issues", () => {
  it("reads the next page of the unit's issues after a cursor, with the timeline fields", () => {
    expect(UNIT_ISSUES_QUERY).toContain("query UnitIssues($assetId: ID!, $after: String!)");
    expect(UNIT_ISSUES_QUERY).toContain("assetIssues(assetId: $assetId, first: 20, after: $after)");
    expect(selection(UNIT_ISSUES_QUERY, "pageInfo")).toBe("hasNextPage endCursor");
    expect(UNIT_ISSUES_QUERY).toContain("...TimelineFields");
    expect(UNIT_ISSUES_QUERY).not.toMatch(/\b(unitBoard|station)\b/);
  });
});
