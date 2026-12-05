import { Routes } from "@angular/router";
import { pathWithOptionalParamMatcher } from "./core/routing/optional-param-matcher";

export const routes: Routes = [
  {
    // The front page and its route-scoped providers (HomeStore & co., see home.routes.ts) load
    // lazily, so none of it is in the initial bundle. `pathMatch: "full"` is mandatory: an
    // empty path is a prefix of every URL, so without it the router would fetch this chunk on
    // every first navigation (/tracker, /spotting, ...) just to look for a matching child.
    path: "",
    pathMatch: "full",
    title: "MLPTF | Live Network Board",
    loadChildren: () => import("./features/home/home.routes").then((m) => m.HOME_ROUTES),
  },
  {
    path: "spotting",
    title: "MLPTF | TranSPOT",
    loadChildren: () =>
      import("./features/spotting/spotting.routes").then((m) => m.SPOTTING_ROUTES),
  },
  {
    path: "profile",
    title: "MLPTF | Profile",
    loadChildren: () => import("./features/profile/profile.routes").then((m) => m.PROFILE_ROUTES),
  },
  {
    path: "tracker",
    title: "MLPTF | Tracker",
    loadChildren: () => import("./features/tracker/tracker.routes").then((m) => m.TRACKER_ROUTES),
  },
  {
    path: "about",
    title: "MLPTF | About",
    loadComponent: () => import("./features/about/about.page").then((m) => m.AboutPage),
  },
  {
    path: "gdpr",
    title: "MLPTF | GDPR",
    loadComponent: () => import("./features/gdpr/gdpr.page").then((m) => m.GdprPage),
  },
  {
    path: "methodology",
    title: "MLPTF | Methodology",
    loadComponent: () =>
      import("./features/methodology/methodology.page").then((m) => m.MethodologyPage),
  },
  {
    // Matches /gallery and /gallery/:mediaId as ONE route rather than two sibling entries — see
    // the matcher's own doc comment for why that distinction matters here: the default
    // RouteReuseStrategy would otherwise destroy and recreate GalleryPage on every photo
    // open/close, discarding its already-loaded feed instead of just updating `mediaIdParam`.
    matcher: pathWithOptionalParamMatcher("gallery", "mediaId"),
    title: "MLPTF | Gallery",
    loadComponent: () => import("./features/gallery/gallery.page").then((m) => m.GalleryPage),
  },
  {
    // Same reasoning as /gallery above. /insiden alone defaults to today (see InsidenPage's
    // `dateParam` input) rather than redirecting into a dated URL, so the common case doesn't
    // wear a date in its address bar that's just "today" restated.
    matcher: pathWithOptionalParamMatcher("insiden", "date"),
    title: "MLPTF | Insiden",
    loadComponent: () => import("./features/insiden/insiden.page").then((m) => m.InsidenPage),
  },
  {
    // The station finder. Its title says nothing about equipment (ASSET_FAULTS may be off); the
    // page titles itself once the flag lets it show.
    path: "station",
    title: "MLPTF | Station",
    loadComponent: () =>
      import("./features/station-faults/station-index/station-index.component").then(
        (m) => m.StationIndexPage,
      ),
  },
  {
    // One station: its lines, incidents, rider reports and assets. Station names in incident cards,
    // the report station strip, spotting history and the assets tab link here. The page names the
    // tab after the station once it has loaded; this title covers the wait.
    path: "station/:id",
    title: "MLPTF | Station",
    loadComponent: () => import("./features/station/station.page").then((m) => m.StationPage),
  },
  {
    // One lift or escalator at a station: its state, What happened and earlier issues. Every unit
    // row's History link opens it; the page names the tab after the unit once it has loaded. The
    // title until then says nothing about equipment: ASSET_FAULTS may be off.
    path: "station/:id/unit/:assetId",
    title: "MLPTF | Station",
    loadComponent: () =>
      import("./features/station-faults/unit-page/unit-page.component").then((m) => m.UnitPage),
  },
  {
    path: "console",
    title: "MLPTF | Console",
    loadChildren: () => import("./features/console/console.routes").then((m) => m.CONSOLE_ROUTES),
  },
  {
    path: "**",
    title: "MLPTF | Page not found",
    loadComponent: () => import("./features/not-found/not-found.page").then((m) => m.NotFoundPage),
  },
];
