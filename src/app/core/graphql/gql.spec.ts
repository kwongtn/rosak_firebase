import { parse, print } from "graphql";
import { describe, expect, it } from "vitest";

import { gql, minifyDocument } from "./gql";

/** What a server reads out of a document: the printed AST, which has no comments or layout. */
const meaning = (source: string): string => print(parse(source));

/** Written with `\\"` so the text holds `\"`, GraphQL's escape for a quote inside a string. */
const NOTE = '"a # b \\" # c"';
const BLOCK = '"""\n      keep   this\n        # and this \\""" too\n    """';

describe("minifyDocument", () => {
  it("drops comment lines and trailing comments, and cuts every gap to one space", () => {
    const source =
      "\n  # why\n  query Q(\n    $id: ID!  # the one\n  ) {\n\titem(id: $id)\n  }\n# end";
    expect(minifyDocument(source)).toBe("query Q( $id: ID! ) { item(id: $id) }");
  });

  it("treats CRLF and a comment glued to a token like any other gap", () => {
    expect(minifyDocument("query {\r\n  a#note\r\n  b\r\n}\r\n")).toBe("query { a b }");
  });

  it("keeps a # inside a string, even after an escaped quote", () => {
    const source = `query { item(note: ${NOTE}, other: "#") } # gone`;
    expect(minifyDocument(source)).toBe(`query { item(note: ${NOTE}, other: "#") }`);
  });

  it("keeps a string's own spaces", () => {
    expect(minifyDocument('query { item(note: "  two  spaces  ") }')).toBe(
      'query { item(note: "  two  spaces  ") }',
    );
  });

  it("keeps a block string byte for byte: its lines, indentation, # and escaped quotes", () => {
    const source = `query {\n    item(note: ${BLOCK})  # gone\n  }`;
    expect(minifyDocument(source)).toBe(`query { item(note: ${BLOCK}) }`);
  });

  it("reads the same document after minifying, strings and block strings included", () => {
    const source = `
      # leading
      query Q($id: ID! = "#7", $n: Int) { # trailing
        item(id: $id, note: ${NOTE}, block: ${BLOCK}) {
          ...Fields # tail
        }
      }
      fragment Fields on Item { description }
    `;
    expect(meaning(minifyDocument(source))).toBe(meaning(source));
  });

  it("is idempotent, so a minified fragment can be interpolated into another document", () => {
    const once = minifyDocument(`query {\n  # c\n  a(s: ${NOTE}) {\n    b\n  }\n}`);
    expect(minifyDocument(once)).toBe(once);
  });

  it("returns an empty text for a document that is only comments and gaps", () => {
    expect(minifyDocument("\n  # nothing\n\t\n")).toBe("");
  });

  it("stays linear on an unterminated block string full of escapes", () => {
    // 80 kB takes a few milliseconds. A scan that restarted at every `\"""` would take seconds, so
    // half a second leaves a wide margin for a loaded runner and still fails that case.
    const started = performance.now();
    minifyDocument(`query { a(s: """${'\\"""'.repeat(20_000)} }`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("gql", () => {
  it("minifies a document literal", () => {
    const query = gql`
      # why
      query Q {
        a
      }
    `;
    expect(query).toBe("query Q { a }");
  });

  it("joins interpolations in before it minifies, so a shared fragment is part of the document", () => {
    const FIELDS = gql`
      fragment F on T {
        a # one
      }
    `;
    const count = 3;
    const query = gql`
      query Q {
        t(count: ${count}) {
          ...F
        }
      }
      ${FIELDS}
    `;
    expect(query).toBe("query Q { t(count: 3) { ...F } } fragment F on T { a }");
  });
});
