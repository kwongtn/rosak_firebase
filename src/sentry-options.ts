import type { BrowserOptions } from "@sentry/angular";
import { buildInfo } from "./build-info";
import { environment } from "./environments/environment";

/**
 * The handful of Sentry init options shared between the browser SDK (main.ts) and the SSR
 * server's own Node SDK (server.ts) — release/environment/dsn need to agree between the two so
 * a single deploy's client- and server-side errors land under the same release in Sentry, rather
 * than each entry point computing its own slightly-different version of the same three values.
 * Everything integration- or sampling-related stays local to each entry point instead: browser
 * tracing/replay and Node's own instrumentation are genuinely different SDKs with different
 * concerns, and forcing them through one shared options object would just obscure that.
 */
export const sentrySharedOptions = {
  dsn: environment.sentry.dsn,
  // Off without a DSN. The server SDK would otherwise fall back to a SENTRY_DSN variable.
  enabled: environment.sentry.dsn !== undefined,
  environment: environment.environmentName,
  /** The current deploy's full 40-character git hash (see scripts/generate-build-info.mjs) —
   * ties every error report to exactly the build that produced it. scripts/sentry-sourcemaps.mjs
   * names the Sentry release with this same value (read from public/version.json), so both must
   * stay the full hash. */
  release: buildInfo.hash,
  /** Distinguishes this rewrite's reports from the old app's, which reports to the same Sentry
   * project (see environment.ts's own comment) — filterable in Sentry without needing a second
   * project provisioned before this could ship. */
  initialScope: { tags: { app: "web-next" } },
  // The two settings below keep what the SDK did before v11, whose defaults differ.
  // v11 streams spans one by one by default, and scope tags such as `app` do not reach them.
  traceLifecycle: "static" as const,
  // v11 adds a stack to `captureMessage()` and, in the browser, to captured strings, which regroups
  // issues.
  attachStacktrace: false,
};

/**
 * What the SDK may attach to events on its own. Left unset, v11 collects all of it (client IP,
 * cookies, headers, HTTP bodies, GraphQL variables), and this app sends `firebase-auth-key` headers,
 * GraphQL bodies and photo uploads. Never remove a line here to fall back on a default.
 */
const dataCollection: BrowserOptions["dataCollection"] = {
  userInfo: false,
  cookies: false,
  httpBodies: [],
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: false, variables: false },
};

/** The browser sends the values of these two headers only. A failed request's event still lists its
 * other header names, each with the value "[Filtered]". */
export const sentryBrowserDataCollection: BrowserOptions["dataCollection"] = {
  ...dataCollection,
  httpHeaders: { request: { allow: ["user-agent", "referer"] }, response: false },
};

/** The SSR server has always sent its request headers; these name parts mark the ones to filter,
 * on top of the credentials the SDK filters itself. */
const PERSONAL_HEADERS = ["forwarded", "-ip", "remote-", "via", "-user"];

export const sentryServerDataCollection: BrowserOptions["dataCollection"] = {
  ...dataCollection,
  httpHeaders: { request: { deny: PERSONAL_HEADERS }, response: { deny: PERSONAL_HEADERS } },
};

/**
 * Noise filters for the browser SDK only (`main.ts`), applied by Sentry's inbound filters before an
 * event leaves the page. The server SDK has no extensions or third-party scripts to filter.
 *
 * `ignoreErrors` matches an error's message, or `Type: message`, as text (a plain string matches as
 * a substring). `denyUrls` matches the file of the innermost stack frame, so it drops what a script
 * outside this app threw, and never an error thrown by our own chunks.
 *
 * "Failed to fetch" is deliberately not in `ignoreErrors`: a message filter cannot tell an
 * extension's failed request from ours, and `new-version.service.ts` and the tracker capture their
 * own network failures on purpose. An extension's one is dropped by `denyUrls` through its frame.
 */
export const sentryBrowserFilters: { ignoreErrors: (string | RegExp)[]; denyUrls: RegExp[] } = {
  ignoreErrors: [
    // Both browser spellings. The observer reports a layout that settled a frame late: harmless.
    "ResizeObserver loop",
    // A fetch or other task cancelled on purpose, by a navigation or a newer request.
    /^AbortError\b/,
  ],
  denyUrls: [
    // Scripts a browser extension injects into the page.
    /^(?:chrome|moz|safari(?:-web)?)-extension:\/\//i,
    // The AdSense loader of index.html and the ad frames it adds.
    /googlesyndication\.com|doubleclick\.net|adtrafficquality\.google/i,
    // gtag.js, which Firebase Analytics loads.
    /googletagmanager\.com|google-analytics\.com/i,
  ],
};
