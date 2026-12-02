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

/** The `href` of every `<link rel="...">` of one kind in the static page. */
function hints(html: string, rel: "preconnect" | "dns-prefetch"): string[] {
  return [...html.matchAll(new RegExp(`<link\\s+rel="${rel}"\\s+href="([^"]+)"`, "g"))].map(
    ([, href]) => href,
  );
}

/**
 * `index.html` is not templated, so the API origin in its resource hints is typed in by hand. This
 * keeps it equal to the production `BACKEND_URL` of `apphosting.yaml`, and each preconnect paired
 * with the DNS lookup older browsers fall back to. Paths are relative to the project root, where
 * `ng test` runs.
 */
describe("index.html resource hints", () => {
  const html = fs.readFileSync("src/index.html", "utf8");
  const yaml = fs.readFileSync("apphosting.yaml", "utf8");

  it("preconnects to the production API origin", () => {
    const backendUrl = /variable: BACKEND_URL\s+value: (\S+)/.exec(yaml)?.[1];

    expect(backendUrl).toMatch(/^https:\/\//);
    expect(hints(html, "preconnect")).toContain(new URL(backendUrl ?? "").origin);
  });

  it("preconnects to Imgur, where the gallery's photos come from", () => {
    expect(hints(html, "preconnect")).toContain("https://i.imgur.com");
  });

  it("pairs every preconnect with a dns-prefetch of the same origin", () => {
    expect(hints(html, "dns-prefetch")).toEqual(expect.arrayContaining(hints(html, "preconnect")));
  });
});
