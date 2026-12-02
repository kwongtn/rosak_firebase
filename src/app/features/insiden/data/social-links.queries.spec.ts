import { Kind, parse, print, type FieldNode, type OperationDefinitionNode } from "graphql";
import { describe, expect, it } from "vitest";

import { selectedUnder } from "../../../../testing/graphql-selection";
import { PUBLIC_SOCIAL_MEDIA_LINKS_QUERY } from "./social-links.queries";

/* ---------------------------------------------------------------------- *
 * Why this file parses the document instead of trusting `PublicSocialMediaLink`
 * ---------------------------------------------------------------------- *
 *
 * A GraphQL document is a STRING. Nothing checks it against the type it populates, and the type
 * describes a RESPONSE, not a REQUEST — so every field below can be deleted and `npm run build`
 * still passes. `strict` and `strictNullChecks` are OFF here, so the compiler cannot even report
 * that a consumer is about to read `undefined` off a payload that stopped carrying the key. That
 * is why these assertions exist and why they parse rather than trust the type.
 *
 * THE DEFECT THIS DOCUMENT ALREADY SHIPPED: `position` was missing from the selection. My Links is
 * one of the two callers of `reorderSocialMediaLinks`, which is a PERMUTATION of one existing
 * sibling set — the server renumbers the ids it is given `10, 20, 30, …` from the ORDER THEY
 * ARRIVE IN. The run therefore has to be read off the STORED order (`position` ASC, `id` as the
 * tie-break), and these rows arrive `occurredAt DESC, id DESC`, a different ordering. Without the
 * field the first reorder wrote the arrival order over the conversation's sequence, so a
 * conversation the backend assembled oldest-first came back reversed and nothing round-tripped.
 * The type gained an OPTIONAL `position` in the same change, which is precisely the shape of hole
 * `strictNullChecks: off` cannot report.
 *
 * THE TECHNIQUE: parse the document with `graphql` (`selectedUnder`, `src/testing/graphql-selection.ts`)
 * instead of matching its text. A parse reads `lines { id code displayName }` as one field with its
 * own selection however the document is laid out (the exported text is minified onto one line),
 * and it reads `parentId @include(if: $withTree)` as a field with a directive rather than as
 * four names.
 *
 * A NOTE ON WHAT IS *NOT* REPEATED HERE, so this file does not become the third copy of one
 * assertion: `sublinks`' ABSENCE is already pinned from the /insiden side
 * (`links-section.component.spec.ts`, read off the request that host sends), again from the
 * situasi side, and again from the incident card's two-document check. It is the same constant
 * and the same reason, so a fourth copy adds no coverage.
 */

/** `node { … }` of `PUBLIC_SOCIAL_MEDIA_LINKS_QUERY`, as the path `selectedUnder` walks. This is what
 *  every host on this document turns into a `LinkCardItem` or a My Links row. */
const ROW_PATH = ["publicSocialMediaLinks", "edges", "node"];

/** The field names `node { … }` selects directly, tree fields included (they sit behind `$withTree`,
 *  which does not stop a field from being named in the document). */
const rowFields = (): string[] => selectedUnder(PUBLIC_SOCIAL_MEDIA_LINKS_QUERY, ...ROW_PATH);

/** What one relation of the row selects, e.g. `lines { id code displayName }`. Throws when the row
 *  selects no such relation, so a deleted one cannot read as an empty selection. */
const relationFields = (relation: string): string[] =>
  selectedUnder(PUBLIC_SOCIAL_MEDIA_LINKS_QUERY, ...ROW_PATH, relation);

/** The row's fields and the directives each one carries, printed: `parentId` maps to
 *  `["@include(if: $withTree)"]`, `id` to `[]`. */
function rowDirectives(): Record<string, string[]> {
  const operation = parse(PUBLIC_SOCIAL_MEDIA_LINKS_QUERY)
    .definitions[0] as OperationDefinitionNode;
  let fields = operation.selectionSet.selections.filter(
    (selection): selection is FieldNode => selection.kind === Kind.FIELD,
  );
  for (const name of ROW_PATH) {
    const child = fields.find((field) => field.name.value === name);
    fields = (child?.selectionSet?.selections ?? []).filter(
      (selection): selection is FieldNode => selection.kind === Kind.FIELD,
    );
  }
  return Object.fromEntries(
    fields.map((field) => [field.name.value, (field.directives ?? []).map((d) => print(d))]),
  );
}

/** Every field a consumer of this document READS, with the CONSUMER that makes each one required.
 *
 *  The four conversation-tree fields (`position`, `parentId`, `isThreadRoot`, `sublinkCount`) sit
 *  behind `$withTree`, which only My Links passes: they are asserted here as NAMED in the document,
 *  and the `$withTree` block below pins that they are conditional. My Links reads three of them;
 *  nothing reads `isThreadRoot`, which is selected with the others because the switch is one, not
 *  four (its entry below says so).
 *
 *  The `because` half is the point: a bare field list gives no clue what breaks the day someone
 *  deletes a line, so the annotation is interpolated into the test NAME — it is what fails, not
 *  just what is written down.
 *
 *  ⚠️ The consumers are NOT all My Links. This is a SHARED document (the /insiden tab, the situasi
 *  tab, the per-incident card's continuation pages and My Links all send it), and a field is
 *  required if ANY of them reads it. My Links itself has NO edit path — it renders its own row and
 *  never opens `LinkSheetService` — so the four M2M relations below are pinned for the OTHER hosts
 *  (`app-link-list`'s edit pencil → `LinkSheetService.openEdit` → `LinkFormComponent.submit`), which
 *  is the surface where an omitted relation is not an absence but an instruction to erase the
 *  link's tags. */
const REQUIRED_ROW_FIELDS: Array<{ field: string; because: string }> = [
  {
    field: "position",
    because:
      "My Links' compareStoredSequence/_runOrderIsKnown build the reorderSocialMediaLinks payload from the STORED order — drop it and the first reorder writes the arrived occurredAt order as the new sequence",
  },
  {
    field: "parentId",
    because:
      "My Links keys every sibling run on it, walks it for the depth indent, gates Ungroup on it, and sends it as reorderSocialMediaLinks' parentId",
  },
  {
    field: "isThreadRoot",
    because:
      "it travels with the other three tree fields (one $withTree switch, not four); no host reads it, and its doc comment says why it must never decide whether a row expands",
  },
  {
    field: "sublinkCount",
    because:
      "My Links' conversation badge is threadLabel(sublinkCount + 1) — the raw descendant count would delete the badge off a root with exactly one sublink",
  },
  {
    field: "occurredAt",
    because:
      "app-link-card displays it as the event instant and groupLinksByDay buckets the day headers on it; dropping it makes the card fall back to created and the incident card's one list label its top ten rows by a different instant than the rows below",
  },
  {
    field: "created",
    because:
      "the card's `occurredAt ?? created` fallback, groupLinksByDay's other key, My Links' own row timestamp, and the reset target of an explicit occurredAt: null",
  },
  {
    field: "id",
    because:
      "every structural mutation names rows by it (track, group, nest, ungroup, reorder) and the keyset cursor is built on it",
  },
  {
    field: "url",
    because: "the card's href, its favicon lookup and its urlParts line",
  },
  {
    field: "title",
    because: "the card's headline and My Links' row label",
  },
  {
    field: "status",
    because:
      "app-link-list splits Approved from Pending on it, app-link-card prints the Pending pill from it, and My Links' badge label reads it",
  },
  {
    field: "completed",
    because:
      "my-links-status.util falls back to it for a pre-Task-10 row that carries no status at all, so a row with neither reads as unapproved",
  },
  {
    field: "voteScore",
    because: "app-link-card's netScore — the vote control renders a zero it did not ask for",
  },
  {
    field: "userVote",
    because:
      "app-link-list binds `[userVote]` as the card's optimistic starting value; without it every card opens its overlay at 0",
  },
  {
    field: "lines",
    because:
      "app-link-card prints a line-code badge per entry AND the shared edit sheet re-sends every id as lineIds — replace-not-patch, so an empty list erases the line tags",
  },
];

/** The three M2M relations the shared edit sheet round-trips and the card/panel do not display.
 *  Each is read as `.map(x => x.id)`, so BOTH the relation and its `id` are load-bearing. */
const EDIT_ROUND_TRIP_RELATIONS = ["vehicles", "stations", "categories"];

describe("PUBLIC_SOCIAL_MEDIA_LINKS_QUERY row selection", () => {
  it.each(REQUIRED_ROW_FIELDS)("selects $field because $because", ({ field }) => {
    expect(rowFields()).toContain(field);
  });

  it("selects voteBreakdown with both halves, because app-link-card renders the vote control's two tallies", () => {
    expect(relationFields("voteBreakdown")).toEqual(["upvotes", "downvotes"]);
  });

  it("selects user with shortId because canEditLink matches the caller's uid prefix against it — without it NO edit pencil is ever shown to a submitter", () => {
    expect(relationFields("user")).toContain("shortId");
  });

  it.each(EDIT_ROUND_TRIP_RELATIONS)(
    "selects $relation, because app-link-list's edit pencil opens the shared sheet and SocialMediaLinkInput is replace-not-patch — an omitted relation WIPES the link's tags",
    (relation) => {
      expect(rowFields()).toContain(relation);
    },
  );

  it.each(EDIT_ROUND_TRIP_RELATIONS)(
    "selects $relation with its `id`, because LinkFormComponent hydrates the multi-select from it and sends those ids back",
    (relation) => {
      expect(relationFields(relation)).toContain("id");
    },
  );
});

describe("PUBLIC_SOCIAL_MEDIA_LINKS_QUERY $withTree", () => {
  /** The four fields only My Links asks for (it reads three). Everything else on the row is
   *  unconditional. */
  const TREE_FIELDS = ["parentId", "isThreadRoot", "sublinkCount", "position"];

  it("declares $withTree as a nullable Boolean defaulting to false, so a host that omits it asks for no tree", () => {
    const operation = parse(PUBLIC_SOCIAL_MEDIA_LINKS_QUERY)
      .definitions[0] as OperationDefinitionNode;
    const declared = operation.variableDefinitions?.find(
      (definition) => definition.variable.name.value === "withTree",
    );
    expect(declared && print(declared)).toBe("$withTree: Boolean = false");
  });

  it.each(TREE_FIELDS)("puts %s behind @include(if: $withTree)", (field) => {
    expect(rowDirectives()[field]).toEqual(["@include(if: $withTree)"]);
  });

  it("gates nothing else: every other field on the row is sent to every host", () => {
    // A directive added to, say, `lines` would silently empty a flat host's rows (and the edit
    // sheet's tags with them) with no compile error.
    const gated = Object.entries(rowDirectives())
      .filter(([, directives]) => directives.length > 0)
      .map(([field]) => field);
    expect(gated.sort()).toEqual([...TREE_FIELDS].sort());
  });
});
