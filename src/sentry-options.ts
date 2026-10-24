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
