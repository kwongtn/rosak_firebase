import { describe, expect, it } from "vitest";

import { CONSOLE_EVENTS_QUERY } from "./console.queries";

/** A selection set's text with every run of whitespace collapsed, so a spec reads a query like a sentence. */
function flat(query: string): string {
  return query.replace(/\s+/g, " ");
}

describe("CONSOLE_EVENTS_QUERY", () => {
  it("selects what a queue row renders", () => {
    const query = flat(CONSOLE_EVENTS_QUERY);

    expect(query).toContain("eventsCount");
    expect(query).toContain("runNumber mediaCount wheelStatus");
    expect(query).toContain(
      "vehicle { id identificationNo vehicleType { internalName } lines { id code } }",
    );
    expect(query).toContain("reporter { shortId nickname }");
  });

  it("asks for nothing the queue does not read: no isMine, no vehicle status", () => {
    // The row shows the spotting's own status, and the moderation queue has no "yours" tag. Both
    // rode every page of 20 rows (about 820 bytes).
    const query = flat(CONSOLE_EVENTS_QUERY);

    expect(query).not.toMatch(/\bisMine\b/);
    expect(query).not.toMatch(/vehicle \{ id status\b/);
  });
});
