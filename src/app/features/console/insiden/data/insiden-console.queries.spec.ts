import { describe, expect, it } from "vitest";

import { selectedUnder } from "../../../../../testing/graphql-selection";
import { PENDING_INCIDENTS_QUERY, SOCIAL_MEDIA_LINKS_QUERY } from "./insiden-console.queries";

/* ---------------------------------------------------------------------- *
 * Why this file parses the document instead of trusting `SocialMediaLinkRow`
 * ---------------------------------------------------------------------- *
 *
 * A GraphQL document is a STRING. Nothing checks it against the type it populates, and the type
 * describes a RESPONSE, not a REQUEST — so every field below can be deleted from the document and
 * `npm run build` still passes. `strict` and `strictNullChecks` are OFF in this repo, so the
 * compiler cannot even report that a consumer is about to read `undefined`. That is the entire
 * reason these tests exist.
 *
 * This defect class has ALREADY bitten this document twice, both times invisibly:
 *
 *   1. `position` was missing. `reorderSocialMediaLinks` is a PERMUTATION of one existing sibling
 *      set — it renumbers the ids it is given `10, 20, 30, …` from the ORDER THEY ARRIVE IN — so
 *      the payload must be the run in the STORED order (`position` ASC, `id` tie-break). Without
 *      the field, `siblingsOf`/`compareStoredSequence` sorted nothing meaningful and the console
 *      wrote the table's `occurredAt DESC, id DESC` triage order as the conversation's sequence: a
 *      conversation the backend assembled oldest-first came back reversed, and the reorder
 *      round-tripped nothing.
 *   2. `vehicles`/`stations`/`categories`/`lines` were missing from a document whose consumers
 *      write. `SocialMediaLinkInput` is REPLACE-NOT-PATCH (the backend assigns `title` and calls
 *      `.set()` on all four M2M relations unconditionally), so an omitted relation is not an
 *      absence — it is an instruction to erase the link's tags. `linkStatusInput` re-sends the
 *      whole row on every Approve and every Hide.
 *
 * THE TECHNIQUE, and why it is a parse rather than a substring match: the document's arguments
 * name fields too (`occurredAfter`, `lineId`, …), so `expect(doc).toContain("lineId")` cannot say
 * whether it found the argument or the selection. (The `#` prose that explains the document, and
 * NAMES `sublinks`, `position` and `parentId`, is stripped by `gql` before the exported text is
 * built.) `selectedUnder` (`src/testing/graphql-selection.ts`) parses the document with `graphql`
 * and answers the field names under a path, so a nested `user { … }` / `lines { … }` is its own
 * selection however the text is laid out, and a path the document does not select throws instead
 * of reading as empty. The assertions read off the one constant that goes on the wire.
 */

/** What `SOCIAL_MEDIA_LINKS_QUERY`'s root selection names (the fields on one queue row), or, given a
 *  relation, what that relation selects. */
const queueRow = (...path: string[]): string[] =>
  selectedUnder(SOCIAL_MEDIA_LINKS_QUERY, "socialMediaLinks", ...path);

/** Every field the console's queue table and its two writers READ, with the CONSUMER that makes
 *  each one required.
 *
 *  The `because` half is the point of the test: a bare field list gives no clue what breaks the day
 *  someone deletes a line, and it is interpolated into the test name so the annotation is what
 *  fails, not just what is documented. */
const REQUIRED_ROW_FIELDS: Array<{ field: string; because: string }> = [
  {
    field: "position",
    because:
      "siblingsOf/compareStoredSequence build the reorderSocialMediaLinks payload from the STORED order and runOrderIsKnown refuses without it — drop it and the console writes the table's occurredAt order as the new sequence",
  },
  {
    field: "parentId",
    because:
      "_depths walks it for the depth indent, siblingsOf keys the sibling run on it, the Ungroup button gates on it, and it IS the parentId argument sent to reorderSocialMediaLinks",
  },
  {
    field: "sublinkCount",
    because:
      "the conversation chip's number (threadLabel(sublinkCount + 1)) and the gate on confirmThreadCoupling — never isThreadRoot",
  },
  {
    field: "occurredAt",
    because:
      "the queue's sort column, the displayed event instant, and re-sent verbatim by linkStatusInput — the field is tri-state, so a replace-not-patch omission resets every approved row's event time",
  },
  {
    field: "id",
    because:
      "every mutation argument and every id in the reorder payload is built from it (deleteLink, markCompleted, reorderSiblings)",
  },
  {
    field: "url",
    because:
      "the table links to it, and SocialMediaLinkInput.url is NON-NULL — linkStatusInput re-sends it on every Approve and every Hide",
  },
  {
    field: "title",
    because:
      "the backend ASSIGNS title unconditionally, so linkStatusInput re-sending an unselected title blanks it",
  },
  {
    field: "created",
    because:
      "the Submitted column an admin moderates against, and buildUpdatedLink's `?? link.created` fallback for a deliberately cleared event time",
  },
  {
    field: "completed",
    because:
      "the queue's own mark-handled flag: its column, its Mark-complete button's gate, and the default Pending filter",
  },
  {
    field: "completedAt",
    because: "the detail panel's completion timestamp",
  },
  {
    field: "completedBy",
    because: "the detail panel names the completing admin (`by {{ completedBy }}`)",
  },
  {
    field: "status",
    because:
      "the queue's status verbs all gate on it: Approve only while PENDING_APPROVAL, Unhide only while HIDDEN, Hide on every row that isn't already HIDDEN",
  },
  {
    field: "isAutomated",
    because: "the Official chip on an auto-ingested operator post",
  },
];

/** The four M2M relations the two writers re-send. Each is read as `.map(x => x.id)`, so BOTH the
 *  relation and its `id` are load-bearing. */
const WRITTEN_RELATIONS = ["lines", "vehicles", "stations", "categories"];

describe("SOCIAL_MEDIA_LINKS_QUERY row selection", () => {
  it.each(REQUIRED_ROW_FIELDS)("selects $field because $because", ({ field }) => {
    expect(queueRow()).toContain(field);
  });

  it.each(WRITTEN_RELATIONS)(
    "selects $relation, because saveLinkEdit sends the complete editable set and an omitted relation WIPES the link's tags (the input is replace-not-patch)",
    (relation) => {
      expect(queueRow()).toContain(relation);
    },
  );

  it.each(WRITTEN_RELATIONS)(
    "selects $relation with its `id`, because linkStatusInput and saveLinkEdit both map it to the payload's id list",
    (relation) => {
      expect(queueRow(relation)).toContain("id");
    },
  );

  it("selects user with both nickname and shortId, because the submitter column falls back `nickname || shortId`", () => {
    expect(queueRow("user")).toEqual(["nickname", "shortId"]);
  });

  it("selects categories with `name`, because the queue's tag column prints a badge per category and the detail panel tracks it by id", () => {
    // The one relation where the console READS a field beyond `id`: the other three are mapped to
    // id lists and their display labels are resolved from INSIDEN_REFERENCE_QUERY, so `id` alone
    // is what they owe. `categories` additionally owes `name` — the tag cell renders
    // `{{ category.name }}`, and a row selected without it renders a column of empty badges.
    expect(queueRow("categories")).toEqual(["id", "name"]);
  });

  it("selects isThreadRoot because confirmThreadCoupling picks its confirm copy from it — this is the ONE place the console reads a root marker", () => {
    // Worth stating explicitly because it is easy to misread as a defensive selection: the chip
    // and the Hide gate are both on `sublinkCount > 0`, but the CONFIRM wording branches on
    // `link.isThreadRoot` ("Root of a conversation" vs "Links below this row"), so the field has a
    // real reader on this surface.
    expect(queueRow()).toContain("isThreadRoot");
  });

  it("does NOT select sublinks: the queue is one flat row per link, hierarchy by depth indent", () => {
    // Absence is as load-bearing as presence here. This document already returns every link in the
    // conversation, so nesting would duplicate them in the payload and let a HIDDEN row's URL and
    // title travel inside a nested field — and the flat table has no expansion to render it in.
    // Asserted on the PARSED selection, not on the raw string: the doc comment above the document
    // names `sublinks` while explaining why it is absent.
    expect(queueRow()).not.toContain("sublinks");
  });

  it("does NOT select vote fields: the queue renders no vote control, so they are payload and resolver fan-out for nothing", () => {
    // The mirror rule to `sublinks`: this surface never votes, never shows a score, and widening
    // or re-adding the vote triple on every row of an admin queue costs a resolver hit per row.
    expect(queueRow()).not.toContain("voteScore");
    expect(queueRow()).not.toContain("userVote");
    expect(queueRow()).not.toContain("voteBreakdown");
  });
});

describe("PENDING_INCIDENTS_QUERY row selection", () => {
  it("does NOT select lastUpdated: the approval queue never shows or compares it", () => {
    // A selection rule rather than a contract rule: the field travelled on every pending row and
    // was copied into the row type, and nothing read it. Re-adding it is a deliberate, red change.
    expect(selectedUnder(PENDING_INCIDENTS_QUERY, "pendingCalendarIncidents")).not.toContain(
      "lastUpdated",
    );
  });
});
