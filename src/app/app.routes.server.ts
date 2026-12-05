import { RenderMode, ServerRoute } from "@angular/ssr";

export const serverRoutes: ServerRoute[] = [
  // The '' entry renders the community front page (see app.routes.ts) — no longer a redirect to
  // /spotting. It still needs its own entry here, ahead of the wildcard entry below: with no
  // more specific match in *this* route tree it would otherwise fall through to that wildcard.
  {
    path: "",
    renderMode: RenderMode.Server,
  },
  // /spotting/** carries live, frequently-changing public data — good for shareable/indexable
  // links, but not a candidate for build-time prerendering (see the rewrite plan's SSR notes).
  {
    path: "spotting/**",
    renderMode: RenderMode.Server,
  },
  // /profile is entirely personal, auth-gated data — SSR can't fetch anything real for it
  // (the server always renders logged-out), so there's no SSR benefit; render client-only.
  {
    path: "profile/**",
    renderMode: RenderMode.Client,
  },
  // /tracker's WebGL map (@antv/l7) needs a real browser canvas/GL context, so the shell defers it
  // (`@defer` content never renders on the server). Everything else on the page is plain markup:
  // the server sends the nav, the layer card and the map skeleton, and they paint before the map
  // chunk arrives instead of after it.
  {
    path: "tracker/**",
    renderMode: RenderMode.Server,
  },
  // /about and /gdpr are public, hand-edited Firestore docs read over the REST API (no SDK), so the
  // server renders their text for crawlers, link previews and privacy reviewers.
  {
    path: "about",
    renderMode: RenderMode.Server,
  },
  {
    path: "gdpr",
    renderMode: RenderMode.Server,
  },
  // Server (not Prerender): spec recommends Server; the sources section will gain a dataSources
  // fetch; never Client — this page must be indexable.
  {
    path: "methodology",
    renderMode: RenderMode.Server,
  },
  // /gallery is fully public with real, request-independent GraphQL data (same reasoning as
  // /spotting) — good for shareable/indexable links.
  {
    path: "gallery/**",
    renderMode: RenderMode.Server,
  },
  // /insiden/:date carries an unbounded, admin-edited date param — same reasoning as
  // /spotting/**: not prerenderable (there's no fixed set of param values to enumerate up
  // front), but genuinely live public data, so still worth serving over SSR rather than
  // falling back to client-only.
  {
    path: "insiden/**",
    renderMode: RenderMode.Server,
  },
  // /station, the finder: its server HTML holds the flag's answer only; every report is read in the
  // browser, so the HTML is the same for everyone and cacheable.
  {
    path: "station",
    renderMode: RenderMode.Server,
  },
  // /station/:id is public, request-independent GraphQL data (same reasoning as /gallery), and its
  // server HTML carries the station's title and share tags for link previews.
  {
    path: "station/:id",
    renderMode: RenderMode.Server,
  },
  // /station/:id/unit/:assetId renders the unit's identity only (its name, its station, Trapped in
  // a lift?), and nothing of it unless ASSET_FAULTS is on: the state is read in the browser, so the
  // HTML is the same for everyone and cacheable.
  {
    path: "station/:id/unit/:assetId",
    renderMode: RenderMode.Server,
  },
  // /console is admin-only, auth-gated routes — SSR cannot authenticate the session, so render client-only.
  {
    path: "console/**",
    renderMode: RenderMode.Client,
  },
  // Was RenderMode.Prerender, but Angular's SSR route analysis can't statically enumerate a
  // matcher-based route (see /gallery, /insiden above) for prerendering purposes, and errors on
  // the whole tree if any route mode still claims it can. Now that '' has its own entry above,
  // this one only ever matches a genuinely unmatched path (app.routes.ts's own wildcard renders
  // NotFoundPage for it) — not content worth prerendering in the first place — so Server is a
  // safe, correct substitute either way.
  //
  // No `status: 404` here: Angular SSR's route extraction gives every matcher-based client route
  // (/gallery, /insiden) the path '**', so they can only ever match THIS entry in the server
  // route tree — a `status: 404` here would stamp 404 onto those perfectly valid pages (the
  // staging /insiden bug). NotFoundPage sets the real HTTP 404 itself via RESPONSE_INIT instead
  // (see not-found.page.ts), so genuinely unknown paths still 404 to a crawler or uptime check.
  {
    path: "**",
    renderMode: RenderMode.Server,
  },
];
