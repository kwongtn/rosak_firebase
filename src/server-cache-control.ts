/**
 * Edge-cache policies for the SSR responses of `server.ts`.
 *
 * `s-maxage` lets the CDN hold a rendered page, and `stale-while-revalidate` lets it serve a stale
 * copy for a while longer as it refetches, so a traffic spike (or a crawler walking /spotting)
 * re-renders a page at most once per window instead of once per request. That is safe because the
 * server always renders logged out, so these pages are the same for every visitor; the routes
 * that depend on the viewer (/profile, /console, /tracker) are client-rendered and have no policy.
 */
export const HOME_CACHE_CONTROL = "public, s-maxage=20, stale-while-revalidate=60";

/** Static copy that only changes with a deploy. */
const METHODOLOGY_CACHE_CONTROL = "public, s-maxage=600, stale-while-revalidate=3600";

/** Live public data (votes, spottings, photos): a short window keeps it fresh. */
const LIVE_CACHE_CONTROL = "public, s-maxage=30, stale-while-revalidate=300";

/** Hand-edited Firestore pages: an admin edit shows up within the window. */
const CMS_CACHE_CONTROL = "public, s-maxage=600";

/**
 * The cacheable SSR routes, as `[path, policy]`; a path that matches none is never cached. A route
 * with sub-paths (`/spotting/**`) is listed once, and each pattern accepts one trailing slash.
 */
const SSR_CACHE_POLICIES: readonly (readonly [RegExp, string])[] = [
  [/^\/$/, HOME_CACHE_CONTROL],
  [/^\/methodology\/?$/, METHODOLOGY_CACHE_CONTROL],
  [/^\/(?:gallery|insiden|spotting)(?:\/.*)?$/, LIVE_CACHE_CONTROL],
  [/^\/station\/[^/]+\/?$/, LIVE_CACHE_CONTROL],
  [/^\/(?:about|gdpr)\/?$/, CMS_CACHE_CONTROL],
];

/**
 * The `Cache-Control` value to stamp on an SSR response, or `null` to leave the response alone.
 *
 * Only a 200 GET of a path in the table above is cacheable. A response that already names its own
 * policy, or sets a cookie (a cookie means it may be personal), is never touched.
 */
export function ssrCacheControl(
  method: string,
  path: string,
  status: number,
  headers: Headers,
): string | null {
  if (
    method !== "GET" ||
    status !== 200 ||
    headers.has("cache-control") ||
    headers.has("set-cookie")
  ) {
    return null;
  }
  return SSR_CACHE_POLICIES.find(([route]) => route.test(path))?.[1] ?? null;
}

/**
 * The files in `browser/` that keep their name across deploys while their content changes: the
 * service worker and its manifest, the Firebase Cloud Messaging worker, the web app manifest and its
 * icons, the CSR shell and `/version.json`. Hashed chunks are not in this list.
 */
const UNHASHED_STATIC_FILE =
  /^(?:ngsw\.json|ngsw-worker\.js|safety-worker\.js|worker-basic\.min\.js|firebase-messaging-sw\.js|manifest\.webmanifest|index\.csr\.html|version\.json|icons\/[^/]+)$/;

/**
 * The `Cache-Control` value for a static file served from `browser/` (`relativePath` is relative to
 * that folder), or `null` to keep express.static's one-year `max-age`.
 *
 * The files above get `no-cache`: browsers and the CDN may store them but must revalidate
 * (a cheap 304) before each use, so a deploy reaches them at once.
 */
export function staticCacheControl(relativePath: string): string | null {
  return UNHASHED_STATIC_FILE.test(relativePath) ? "no-cache" : null;
}
