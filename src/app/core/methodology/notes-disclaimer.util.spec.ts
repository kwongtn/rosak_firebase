import { describe, expect, it } from "vitest";

import { notesDisclaimer } from "./notes-disclaimer.util";

const BASE =
  "Riders write these notes. We do not check them before they appear, and they may be wrong. " +
  "We do not show who wrote them. Flag a note that names or describes a person, or is abusive.";

describe("notesDisclaimer: product spec 8.4", () => {
  it("leaves the address sentence out while no contact address is set", () => {
    expect(notesDisclaimer("")).toBe(BASE);
  });

  it("says where to write without an account once an address is set", () => {
    expect(notesDisclaimer("help@example.org")).toBe(
      `${BASE} No account? Write to help@example.org.`,
    );
  });
});
