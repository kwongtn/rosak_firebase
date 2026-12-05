import { describe, expect, it } from "vitest";

import { NoteDrafts, draftKey } from "./note-drafts";

describe("NoteDrafts: typed notes, kept in memory", () => {
  it("names a draft by its box and unit", () => {
    expect(draftKey("report", "42")).toBe("report:42");
    expect(draftKey("add-team", "new")).toBe("add-team:new");
  });

  it("holds typed text, unmarked until a send leaves it unsaved", () => {
    const drafts = new NoteDrafts();
    expect(drafts.text("report:42")).toBe("");
    drafts.type("report:42", "Doors stuck");
    expect(drafts.text("report:42")).toBe("Doors stuck");
    expect(drafts.isUnsaved("report:42")).toBe(false);
    drafts.keep("report:42", "Doors stuck");
    expect(drafts.isUnsaved("report:42")).toBe(true);
    // Editing keeps the mark: it is still the note the server did not take.
    drafts.type("report:42", "Doors stuck again");
    expect(drafts.isUnsaved("report:42")).toBe(true);
    drafts.settle("report:42");
    expect(drafts.isUnsaved("report:42")).toBe(false);
    expect(drafts.text("report:42")).toBe("Doors stuck again");
  });

  it("keeps a refused note that the box was emptied of, and clears one that was saved", () => {
    const drafts = new NoteDrafts();
    drafts.keep("add:42", "No sign of staff");
    drafts.type("add:42", "");
    expect(drafts.isUnsaved("add:42")).toBe(true);
    drafts.clear("add:42");
    expect(drafts.text("add:42")).toBe("");
    expect(drafts.isUnsaved("add:42")).toBe(false);
  });

  it("starts a box afresh without dropping unsaved notes or other boxes", () => {
    const drafts = new NoteDrafts();
    drafts.type("report:1", "typed, never sent");
    drafts.keep("report:2", "refused");
    drafts.type("team:3", "another box");
    drafts.startAfresh("report");
    expect(drafts.text("report:1")).toBe("");
    expect(drafts.text("report:2")).toBe("refused");
    expect(drafts.text("team:3")).toBe("another box");
  });

  it("drops everything when the account is left", () => {
    const drafts = new NoteDrafts();
    drafts.keep("report:1", "mine");
    drafts.type("team:3", "mine too");
    drafts.clearAll();
    expect(drafts.text("report:1")).toBe("");
    expect(drafts.text("team:3")).toBe("");
    expect(drafts.isUnsaved("report:1")).toBe(false);
  });
});
