import { describe, expect, it } from "vitest";

/**
 * Node's fs, typed by hand: the runner is Node, but the spec type-check has no Node types.
 * `process.getBuiltinModule` needs Node 22.3+; `engines` and CI pin 24.
 */
const fs = (
  globalThis as unknown as {
    process: {
      getBuiltinModule(id: "node:fs"): { readFileSync(path: string, encoding: "utf8"): string };
    };
  }
).process.getBuiltinModule("node:fs");

/**
 * `server.ts` starts Sentry and the Angular engine when it is imported, so a spec cannot load it and
 * make requests. This reads its source instead. The `ssr-smoke` CI job is the check on the built
 * server: it asks `/` and a script for gzip.
 *
 * shortcut: the order is read from source text, so a refactor that moves the middleware into
 * another file fails here and needs the markers updated; extract an app factory the spec can call
 * if more of the server's wiring needs a test.
 */
describe("server.ts middleware order", () => {
  const source = fs.readFileSync("src/server.ts", "utf8");

  /** Where a pattern first appears in the source; fails when it is not there at all. */
  function indexOf(pattern: RegExp): number {
    const index = source.search(pattern);
    expect(index, `${pattern} in src/server.ts`).toBeGreaterThan(-1);
    return index;
  }

  it("compresses before it serves a static file and before it renders a page", () => {
    const compress = indexOf(/app\.use\(compression\(\)\)/);

    expect(compress).toBeLessThan(indexOf(/express\.static\(/));
    expect(compress).toBeLessThan(indexOf(/angularApp\s*\.handle\(/));
  });
});
