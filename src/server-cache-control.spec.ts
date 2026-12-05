import { describe, expect, it } from "vitest";
import { HOME_CACHE_CONTROL, ssrCacheControl, staticCacheControl } from "./server-cache-control";

const LIVE = "public, s-maxage=30, stale-while-revalidate=300";
const METHODOLOGY = "public, s-maxage=600, stale-while-revalidate=3600";
const CMS = "public, s-maxage=600";

/** The policy for a response that rendered fine: a 200 GET that names no policy and sets no cookie. */
function policyFor(
  path: string,
  { method = "GET", status = 200, headers = {} as Record<string, string> } = {},
): string | null {
  return ssrCacheControl(method, path, status, new Headers(headers));
}

describe("ssrCacheControl", () => {
  it("uses the exact 20s / 60s window the home page is cached for", () => {
    expect(HOME_CACHE_CONTROL).toBe("public, s-maxage=20, stale-while-revalidate=60");
    expect(policyFor("/")).toBe("public, s-maxage=20, stale-while-revalidate=60");
  });

  it.each([["/methodology"], ["/methodology/"]])(
    "caches the static methodology page for 10 minutes, revalidating for an hour: %s",
    (path) => {
      expect(policyFor(path)).toBe(METHODOLOGY);
    },
  );

  it.each([
    ["/gallery"],
    ["/gallery/9f2c"],
    ["/insiden"],
    ["/insiden/2026-10-21"],
    ["/spotting"],
    ["/spotting/4"],
    ["/spotting/4/details"],
    ["/spotting/4/details/situasi"],
    ["/spotting/4/vehicle/12"],
    ["/station/17"],
    ["/station/17/"],
    ["/station/17/unit/42"],
    ["/station/17/unit/42/"],
  ])("caches live public data for 30 s, revalidating for 5 minutes: %s", (path) => {
    expect(policyFor(path)).toBe(LIVE);
  });

  it.each([["/about"], ["/gdpr"], ["/about/"]])(
    "caches the hand-edited Firestore pages for 10 minutes: %s",
    (path) => {
      expect(policyFor(path)).toBe(CMS);
    },
  );

  it.each([
    ["the client-rendered, signed-in pages", "/profile"],
    ["a profile id", "/profile/Fq3x9UidOfSomeone"],
    ["the console", "/console"],
    ["a console tab", "/console/spotting"],
    ["the tracker, server-rendered but not in the table (see its comment)", "/tracker"],
    ["the CSR shell file", "/index.html"],
    ["a double slash", "//"],
    ["an empty query marker", "/?"],
    ["a station list without an id", "/station"],
    ["a station with a sub-path", "/station/17/lines"],
    ["a unit path without a unit", "/station/17/unit"],
    ["a unit with a sub-path", "/station/17/unit/42/history"],
    ["a path that only starts with a cached name", "/spotting-old"],
    ["a path that only starts with a cached name", "/gallerysomething"],
    ["an unknown page", "/nowhere"],
    ["the GTFS proxy", "/api/gtfs-proxy"],
  ])("never caches %s: %s", (_label, path) => {
    expect(policyFor(path)).toBeNull();
  });

  it.each([
    ["a redirect", 301],
    ["a temporary redirect", 302],
    ["a not-modified answer", 304],
    ["a client error", 404],
    ["a server error", 500],
  ])("never caches %s, even on a cacheable path", (_label, status) => {
    expect(policyFor("/", { status })).toBeNull();
    expect(policyFor("/methodology", { status })).toBeNull();
    expect(policyFor("/spotting/4", { status })).toBeNull();
    expect(policyFor("/about", { status })).toBeNull();
  });

  it.each([
    ["a POST", "POST"],
    ["a HEAD", "HEAD"],
    ["an OPTIONS", "OPTIONS"],
  ])("leaves %s to the default policy", (_label, method) => {
    expect(policyFor("/", { method })).toBeNull();
    expect(policyFor("/gallery", { method })).toBeNull();
  });

  it.each([["no-store"], ["private"], ["public, max-age=5"]])(
    "does not override a Cache-Control the response already set: %s",
    (cacheControl) => {
      const headers = { "Cache-Control": cacheControl };
      expect(policyFor("/", { headers })).toBeNull();
      expect(policyFor("/methodology", { headers })).toBeNull();
      expect(policyFor("/insiden", { headers })).toBeNull();
    },
  );

  it("never caches a response that sets a cookie", () => {
    const headers = { "Set-Cookie": "session=abc; HttpOnly" };
    expect(policyFor("/", { headers })).toBeNull();
    expect(policyFor("/methodology", { headers })).toBeNull();
    expect(policyFor("/spotting/4", { headers })).toBeNull();
    expect(policyFor("/gdpr", { headers })).toBeNull();
  });

  it("never caches a response with several cookies either", () => {
    const headers = new Headers();
    headers.append("Set-Cookie", "a=1");
    headers.append("Set-Cookie", "b=2");
    expect(ssrCacheControl("GET", "/gallery", 200, headers)).toBeNull();
  });

  it("ignores the other headers a response carries", () => {
    const headers = { "Content-Type": "text/html", Vary: "Accept-Encoding", ETag: 'W/"x"' };
    expect(policyFor("/gallery", { headers })).toBe(LIVE);
  });
});

describe("staticCacheControl", () => {
  it.each([
    ["ngsw.json"],
    ["ngsw-worker.js"],
    ["safety-worker.js"],
    ["worker-basic.min.js"],
    ["firebase-messaging-sw.js"],
    ["manifest.webmanifest"],
    ["icons/icon-192.png"],
    ["icons/apple-touch-icon.png"],
    ["index.csr.html"],
    ["version.json"],
  ])("revalidates %s, whose name survives a deploy", (path) => {
    expect(staticCacheControl(path)).toBe("no-cache");
  });

  it.each([["main-NMF5H2WK.js"], ["chunk-D4-DL31Z2.js"], ["styles-XBTPHFWG.css"], ["media/x.png"]])(
    "leaves the one-year max-age on %s",
    (path) => {
      expect(staticCacheControl(path)).toBeNull();
    },
  );

  it("matches whole paths only", () => {
    expect(staticCacheControl("chunk-ngsw.json")).toBeNull();
    expect(staticCacheControl("icons/nested/icon.png")).toBeNull();
  });
});
