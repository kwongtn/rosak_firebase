import {
  Kind,
  buildSchema,
  isEnumType,
  parse,
  validate,
  type DocumentNode,
  type GraphQLSchema,
} from "graphql";
import { describe, expect, it } from "vitest";
import { stationReportsRequest } from "../../features/station/data/station.queries";
import { minifyDocument } from "./gql";

/**
 * The schema contract, checked without a network call: every query and mutation string under
 * `src/app` must validate against `schema.graphql`, the SDL snapshot of the backend. A backend
 * rename or removal otherwise shows up first as a runtime "Cannot query field" error. Refresh the
 * snapshot with `npm run schema:refresh` (needs the backend running in Docker).
 */

/** Node's fs, typed by hand: the runner is Node, but the spec type-check has no Node types. */
const fs = (
  globalThis as unknown as {
    process: { getBuiltinModule(id: "node:fs"): { readFileSync(p: string, enc: "utf8"): string } };
  }
).process.getBuiltinModule("node:fs");

/** Vite's glob import, typed by hand: the spec type-check has no `vite/client` types. */
const documentModules = (
  import.meta as unknown as {
    glob(pattern: string, options: { eager: true }): Record<string, Record<string, unknown>>;
  }
).glob("/src/app/**/*.{queries,mutations}.ts", { eager: true });

/** The `*.queries.ts` files as raw text: their string-literal unions are types, with no runtime export. */
const queryModuleSources = (
  import.meta as unknown as {
    glob(
      pattern: string,
      options: { query: string; import: string; eager: true },
    ): Record<string, string>;
  }
).glob("/src/app/**/*.queries.ts", { query: "?raw", import: "default", eager: true });

/**
 * Documents or unions known to disagree with the schema today: the name the test uses, then the
 * finding that fixes it. The case runs as `it.fails`, so fixing the drift fails it until the entry
 * is removed.
 */
const KNOWN_DRIFT = new Map<string, string>();

const schema: GraphQLSchema = buildSchema(
  fs.readFileSync("src/app/core/graphql/schema.graphql", "utf8"),
);

// Only strings that start like an operation count; one of those that fails to parse is a failure
// (reported by the test), not a string to skip.
const OPERATION_START = /^\s*(?:query|mutation|subscription)\b/;

// A template literal that opens like a document, with the word in front of its backtick (the tag).
const DOCUMENT_LITERAL =
  /(\w*)`\s*(?:(?:query|mutation|subscription)\s+\w+\s*[({]|fragment\s+\w+\s+on\b)/g;

interface QueryDocument {
  name: string;
  source: string;
}

const documents: QueryDocument[] = Object.entries(documentModules).flatMap(([path, exports]) =>
  Object.entries(exports)
    .filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && OPERATION_START.test(entry[1]),
    )
    .map(([exportName, source]) => ({
      name: `${path.replace("/src/app/", "")} ${exportName}`,
      source,
    })),
);

/**
 * `types.ts` unions whose name differs from the schema enum they mirror (their doc comments name it
 * as `spotting.enums.*`). Without the alias the spec would skip them, or compare `WheelStatus` with
 * the unrelated schema enum that merely has the same values today.
 */
const ENUM_ALIAS: Record<string, string> = {
  SpottingType: "SpottingEventType",
  WheelStatus: "SpottingWheelStatus",
};
const enumNameOf = (unionName: string): string => ENUM_ALIAS[unionName] ?? unionName;

function testFor(name: string): typeof it {
  return KNOWN_DRIFT.has(name) ? (it.fails as typeof it) : it;
}

describe("GraphQL documents against schema.graphql", () => {
  it("finds the documents it is meant to validate", () => {
    // A glob that matched nothing would pass every check below.
    expect(documents.length).toBeGreaterThan(50);
  });

  it("posts every exported document minified: none sends its comments or indentation", () => {
    const unminified = documents.filter(({ source }) => minifyDocument(source) !== source);
    expect(unminified.map(({ name }) => name)).toEqual([]);
  });

  it("writes every document literal with the gql tag, fragments and runtime-built ones included", () => {
    // The check above sees only exported strings that start like an operation: a fragment, a
    // constant that is not exported or a `query:` built inside a function would pass it unminified.
    const literals = Object.entries(queryModuleSources).flatMap(([path, source]) =>
      Array.from(source.matchAll(DOCUMENT_LITERAL), ([literal, tag]) => ({
        name: `${path.replace("/src/app/", "")} ${literal.trim()}`,
        tag,
      })),
    );
    // A pattern that stopped matching would pass the check below.
    expect(literals.length).toBeGreaterThanOrEqual(documents.length);
    expect(literals.filter(({ tag }) => tag !== "gql").map(({ name }) => name)).toEqual([]);
  });

  for (const { name, source } of documents) {
    testFor(name)(`${name} is valid`, () => {
      const document: DocumentNode = parse(source);
      expect(document.definitions.some((d) => d.kind === Kind.OPERATION_DEFINITION)).toBe(true);
      expect(validate(schema, document).map((error) => error.message)).toEqual([]);
    });
  }

  it("station.queries stationReportsRequest is valid for several lines", () => {
    // The one document built at runtime (an aliased `lineStatusReports` per line), so no exported
    // string covers it.
    const { query } = stationReportsRequest(["1", "2"]);
    expect(validate(schema, parse(query)).map((error) => error.message)).toEqual([]);
  });
});

/** Every `export type X = "A" | "B"` string-literal union in one source text, as `[name, values]`. */
function stringUnionsIn(source: string): [string, string[]][] {
  return Array.from(
    source.matchAll(/export type (\w+)\s*=\s*((?:\|?\s*"[^"]*"\s*)+);/g),
    ([, name, body]) => [name, Array.from(body.matchAll(/"([^"]*)"/g), (m) => m[1])],
  );
}

const schemaEnums = new Map(
  Object.values(schema.getTypeMap())
    .filter(isEnumType)
    .map((type) => [type.name, type.getValues().map((value) => value.name)]),
);

describe("string-literal unions in core/graphql/types.ts against schema enums", () => {
  const source = fs.readFileSync("src/app/core/graphql/types.ts", "utf8");
  const named = stringUnionsIn(source).filter(([name]) => schemaEnums.has(enumNameOf(name)));

  it("finds unions named after a schema enum", () => {
    expect(named.length).toBeGreaterThan(3);
  });

  for (const [name, values] of named) {
    testFor(name)(`${name} lists the values of enum ${enumNameOf(name)}`, () => {
      expect([...values].sort()).toEqual([...(schemaEnums.get(enumNameOf(name)) ?? [])].sort());
    });
  }
});

describe("string-literal unions in feature *.queries.ts files against schema enums", () => {
  const named = Object.entries(queryModuleSources).flatMap(([path, source]) =>
    stringUnionsIn(source)
      .filter(([name]) => schemaEnums.has(enumNameOf(name)))
      .map(([name, values]) => ({
        name: `${path.replace("/src/app/", "")} ${name}`,
        enumName: enumNameOf(name),
        values,
      })),
  );

  it("finds unions named after a schema enum", () => {
    // CalendarIncidentSeverity (insiden and console) and CalendarIncidentStatus today.
    expect(named.length).toBeGreaterThanOrEqual(3);
  });

  for (const { name, enumName, values } of named) {
    testFor(name)(`${name} lists the values of enum ${enumName}`, () => {
      // Lowercase members are the stored TextChoices spellings the dual-casing contract keeps on
      // purpose (see insiden.queries.ts); only the GraphQL spellings must match the enum.
      const graphqlSpellings = values.filter((value) => value === value.toUpperCase());
      expect([...graphqlSpellings].sort()).toEqual([...(schemaEnums.get(enumName) ?? [])].sort());
    });
  }
});
