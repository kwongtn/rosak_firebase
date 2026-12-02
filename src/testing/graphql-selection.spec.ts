import { describe, expect, it } from "vitest";

import { selectedUnder } from "./graphql-selection";

const DOCUMENT = /* GraphQL */ `
  query Sample($id: ID!) {
    count
    # a comment that names isMine is not a selection
    rows(filters: { id: $id }) {
      id
      owner {
        id
        status
      }
      ...RowTail
    }
  }
  fragment RowTail on Row {
    tail
  }
`;

describe("selectedUnder", () => {
  it("lists the fields of the top level, and of a nested selection", () => {
    expect(selectedUnder(DOCUMENT)).toEqual(["count", "rows"]);
    expect(selectedUnder(DOCUMENT, "rows")).toEqual(["id", "owner"]);
    expect(selectedUnder(DOCUMENT, "rows", "owner")).toEqual(["id", "status"]);
  });

  it("refuses a path that is not a field set, so a typo cannot pass as an empty selection", () => {
    expect(() => selectedUnder(DOCUMENT, "rows", "id")).toThrow("rows > id");
    expect(() => selectedUnder(DOCUMENT, "nothing")).toThrow("nothing");
  });
});
