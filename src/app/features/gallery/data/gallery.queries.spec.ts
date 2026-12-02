import { describe, expect, it } from "vitest";

import { selectedUnder } from "../../../../testing/graphql-selection";
import { MEDIAS_QUERY } from "./gallery.queries";

describe("MEDIAS_QUERY", () => {
  it("never selects the connection's totalCount: nothing reads it and the backend must count the whole filtered set to answer", () => {
    // The year slider's counts come from MEDIA_YEAR_COUNTS_QUERY, so the page has no use for it.
    expect(selectedUnder(MEDIAS_QUERY, "medias")).not.toContain("totalCount");
  });
});
