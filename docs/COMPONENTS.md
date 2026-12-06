# System Component Registry & Architecture Map

_Compiled from `docs/components/*.md` — covers all 12 top-level features under `src/app/features/`.
This file is topology + feature index; per-feature interfaces, state, and extension points live in
those docs._

## High-Level System Topology

The app is a single Angular (standalone components, Signals-first) frontend with three parallel
integrations — most features use one; several straddle two:

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Angular Feature Pages (src/app/features/*)                             │
│  home · gallery · gdpr · about · methodology · spotting · profile ·     │
│  console · insiden · station · tracker · not-found                      │
└───────┬───────────────────┬───────────────────┬─────────────────────────┘
        │                   │                   │
        ▼                   ▼                   ▼
┌───────────────┐   ┌───────────────┐   ┌───────────────────────────┐
│ Shared Core    │   │ Firebase SDK   │   │ External / static feeds   │
│ Services       │   │ (direct)       │   │                            │
│ (src/app/core) │   │                │   │                            │
│                │   │                │   │                            │
│ GraphQLClient /│   │ Firestore REST │   │ GTFS-realtime protobuf     │
│ graphqlResource│   │ read, no SDK   │   │ feeds (per-operator)       │
│ AuthService    │   │ (public/gdpr,  │   │ GTFS-static stops.txt      │
│ RecaptchaService│  │  public/about) │   │ (via /api/gtfs-proxy,      │
│ ImageUploadSvc │   │ Firebase       │   │ CORS workaround)           │
│ (+IndexedDB Q) │   │ Storage        │   │ Railway GeoJSON overlay    │
│ ThemeService   │   │ (tracker       │   │ (Firebase Storage)         │
│ observeHeight  │   │  railway file) │   │ thecatapi/dog.ceo (404 pg) │
│ PushService    │   │ Messaging      │   │                            │
│ (web push)     │   │ (web push)     │   │                            │
└───────┬────────┘   └────────────────┘   └────────────────────────────┘
        │
        ▼
┌───────────────────────────────┐
│ Django / Strawberry GraphQL    │   one legacy REST endpoint:
│ backend (rosak_backend)        │◄──operation/line_vehicles_status_
│ spotting · profile · console · │   trend_count (spotting's
│ insiden query/mutate here      │   VehicleStatusTrendComponent —
└────────────────────────────────┘   no GraphQL equivalent exists yet)
```

The backend also serves `operation/equipment.csv`, the open-data download of the lifts and
escalators (public, off while `ASSET_FAULTS` is off). Its CORS settings let this site's origin read
the body but expose none of the `X-Export-*` headers (source, licence, time, row count, truncated).
The web only links to it, from `/station` and `/methodology` (`domain-ui/open-data-download`, built
on `environment.backendUrl` like the other REST calls), and never `fetch()`es it: a navigation needs
no CORS, and `Content-Disposition: attachment` saves the file under the name the backend gives it.

**Cross-cutting UI layers** used by nearly every feature: `src/app/ui/*` (Spartan/Helm primitives —
button, badge, skeleton, sheet, table, toast…, plus `app-avatar` and `app-external-link-icon`),
`src/app/domain-ui/*` (status badges, activity heatmap — thin wrappers over the shared enums in
`core/graphql/types.ts` — and the licence pieces: `osm-credit`, "© OpenStreetMap contributors", and
`open-data-download`, the equipment CSV link with its licence), and `src/app/shell/*` (page chrome: `AppNavComponent`,
`AppFooterComponent`, account panel, compact nav, offline strip). `shell/nav-config.ts` holds the
one `NAV_LINKS` module list (the compact nav renders it minus the active module) and the one
`CONSOLE_LINKS` list; the logo (`<svg app-brand-logo>`), the "Report a bug" button
(`<button app-report-bug-button>`) and the admin Console hover menu (`<div app-console-menu>`) are
shared by `<app-nav>` and `<app-compact-nav>`, so a change to one reaches both. `HlmSheet` stays mounted once it has
opened. While it is closed its focus trap is off and its panel is `inert`, so nothing in it can take
focus or reach a screen reader. While open the panel is a modal dialog (`role="dialog"`, `aria-modal`)
named by the heading marked `hlmSheetTitle` (`ui/sheet/sheet.spec.ts` fails for a sheet without one),
and the sheet renders one Close button over the header's top-right corner, last in the DOM so that
opening focuses the first control (as shadcn's sheet does). Focus moves in on every open and goes
back on close to what had it at open (past a sheet that handed over to another, as the report
chooser does), unless the page already moved it out of the sheet. `HlmSheetBody` always scrolls: a
sheet whose list should fill the spare height makes the body `flex flex-col` and gives the list a
floor (the line status sheet), so a short screen scrolls the body rather than hiding fields. A
`side="bottom"` sheet with `[narrow]="true"` is a centred `max-w-lg` column from `sm` up, so its Close
sits beside a short prompt (the line alert pre-prompt); no other sheet's panel or Close moves.
Every open `HlmSheet` holds the root `ScrollLock` (`ui/sheet/scroll-lock.ts`) once, so the page
unlocks only when the last open sheet lets go, whatever order they open and close in. The scrim is
`z-[48]`: above the sticky nav (`z-[45]`) and under the `z-50` panel, so it dims the nav.
`HlmButton` defaults a `<button>` to `type="button"` (an `<a>` gets no `type`); a submit button says
`type="submit"`. `size="xl"` (`h-11`, 44px) is the main action on touch screens; the icon sizes
(`icon` 32px, `icon-sm` 28px) stay at least 24px, the floor for flag and info buttons. The
`app-info-popover` trigger centres a transparent 24px hit area on its 16px glyph. Its button is named
"What is <label>?" unless `ariaLabel` gives another name, and `aria-describedby` points at a `hidden`
copy of the definition, so the description is there before the panel opens (a spec reading a host's
`textContent` sees that copy too). `HlmIconButton` (`<button hlmIconBtn aria-label="…">`, `ui/icon-button/icon-button.ts`) is the bare
round icon-only button (`size-8`, hover tint, focus ring, always `type="button"`) behind every sheet's "Close"
button (`HlmSheet`) and `<button app-report-bug-button>` (a host directive there); a consumer `class` (`size-7`, `-mr-1.5`)
overrides its defaults through `hlm()`. It needs `aria-label` or `aria-labelledby` and logs a dev-mode
`console.warn` without one; `hlmBtn size="icon"` stays the bordered/filled form. There is no Helm primitive yet for
dropdown menu panels, segmented filter chips or dashed empty-state boxes: those stay hand-written class strings
(and `media-viewer` still carries its own icon-button string).

**Shell nav and footer.** `<app-nav>` always renders both its inline link row and its collapsed
"current module" menu, and CSS picks one: the host is the named size container `@container/nav`, the
row shows from `@5xl` (64rem of bar width), the long wordmark from `@7xl` (80rem), and the menu's
trigger and popover are `@5xl/nav:hidden` (`app-nav-module-menu.component.ts` must keep the same
breakpoint). The server HTML therefore carries every module link, the first paint is the final one,
and nothing is measured with JavaScript. The logo link names itself with an `aria-label`, because
its wordmark is hidden below 80rem. `container-type` applies style and inline-size containment but
not layout containment (CSS Conditional 5), so the fixed sheets inside the bar still anchor to the
viewport. `e2e/app-nav.spec.ts` pins the breakpoints, the touch sheet's anchor and what a hover or a
finger landing fetches, in Chromium; Firefox and Safari have not been run. `TrackerPreloadService`
(`shell/app-nav/`) imports the tracker's two chunks, `features/tracker/tracker-shell.page` (what
`tracker.routes.ts` lazy-loads) and `features/tracker/map/tracker-map.component` (L7 and Mapbox GL,
which the shell's `@defer` loads once it has rendered), when a pointer enters or focus reaches a
Tracker link in the bar (a finger landing fires `pointerenter` too): once per page load, never while
Data Saver is on (`navigator.connection.saveData`) or the browser is offline (the import would fail
and raise the "You're offline" toast twice, for a page nobody has asked for yet), through the
`LOAD_TRACKER` token so specs never load the map. The router has no preloading strategy.
`<app-footer>` asks `{backendUrl}version/` in the browser only, so the server HTML has the frontend
build line alone, and a failed request leaves the backend line out.

`HlmCard`, `HlmCardContent`, `HlmSkeleton` and `HlmTr` merge a consumer `class`
through `hlm()`, so a `gap-3 p-4` or `rounded-full` on them wins; the other card and table parts keep
static host classes (known conflicts, handled by the consumer: `!text-end` on `hlmTh` in the incident
history table, `flex-row` on `hlmCardHeader` on the about page). `styles.css` defines `--success`, `--warning` and `--info` with `-foreground`
variants, light and dark, as `bg-success`, `text-info-foreground` and so on: `--X` is the accent for
an icon, dot, fill or large text, `--X-foreground` is small text on a `bg-X/15` tint (not on a solid `bg-X`, unlike `--primary-foreground`). Red is
`--destructive` for text on the page, a card or a popover, and `--destructive-foreground` for text on a
`bg-destructive/N` tint (the badge, the destructive button, the error box and the retry banner).
`--input` is the form-control border (input, select, checkbox) and keeps 3:1 against those surfaces;
`--border` stays the decorative divider. `HlmInput`, `HlmNativeSelect` and `HlmCombobox` draw 16px
text (`text-base`), because iOS Safari zooms the page into any focused field under 16px; a consumer
class never shrinks it (`ui/input/input.spec.ts` scans the templates). `src/app/ui/theme-contrast.spec.ts` measures every one of
these pairs from `styles.css` in both themes. Badge variants, toast icons, the home hero and the vote
buttons use them; other components still use raw palette utilities.

**Cross-cutting core** (`src/app/core/*`, no per-feature doc):

- `core/graphql/`: `graphqlResource()` reads (`data()` and `errors()` never throw; `data()` keeps the
  last good payload while the SAME request fails or retries, and a changed request clears it) and
  `GraphQLClient.request` writes. `toastSubmitFailure(toast)` is what a form's submit `catch` calls
  for any error the client did not already toast, before rethrowing to Sentry. A `graphqlResource`
  read is anonymous (`ANONYMOUS`) unless it passes `{ authenticated: true }`, which waits for
  `AuthService.whenReady` before its first request (once; it does not refetch on sign-in or
  sign-out) and is then signed by the auth interceptor (`core/http/` below);
  `authenticated: "when-possible"` also reads unsigned when no token can be got (the station
  equipment board). `GraphQLClient.request`
  is signed for a signed-in viewer; call sites pass no token. `request()`'s fourth argument takes
  `timeout` (ms, handed to `HttpClient`, which then rejects with a status-0 `HttpErrorResponse`),
  `quiet` (no "GraphQL Error" toast from the client, for a background caller that toasts itself;
  Sentry still gets it) and `anonymous` (sent with `ANONYMOUS`, for a continuation page of an
  anonymous `graphqlResource` list: home feed, gallery, links tab, incident card links; and for the
  unit page's older issues, which read no viewer field). Every
  document literal in a `*.queries.ts` module is written with the `gql` tag (`core/graphql/gql.ts`),
  which strips `#` comments and cuts every run of whitespace to one space once, when the module
  loads (string and block string values are kept byte for byte, interpolations are joined in first).
  A request therefore posts the document and not its rationale: the home feed's first-page body is
  2.1 kB where it was 11.7 kB. Keep the explanation in `#` comments inside the literal, where it sits
  beside the field it explains; `documents.spec.ts` fails for a literal written without the tag
  (fragments and a document built inside a function included) and for an exported document that is
  not already minified. The comments still ship in the JavaScript chunk, they just are not sent, and
  a GraphQL error's `locations` count in the minified text (always line 1).
- `core/http/auth.interceptor.ts` (eager, registered in `app.config.ts`): `authInterceptor` adds
  the signed-in viewer's Firebase ID token as `firebase-auth-key` to every request whose URL starts
  with `backendGraphqlUrl` or `backendUrl`, and sets `transferCache: false` on it (the SSR transfer
  cache keys on method, URL and body, not headers, so it would answer a signed-in viewer with the
  server's anonymous render). It reads `AuthService` through the `AUTH_SESSION` token, which the
  service fills when it starts, because importing the service would put Firebase Auth in `main`.
  A signed-out viewer's request goes out at once and unsigned; a failed token refresh fails the
  request with Firebase's error before anything is sent, unless the request carries
  `ANONYMOUS_IF_NO_TOKEN` (a read whose anonymous answer is public): that one goes out unsigned
  and the error goes to the `ErrorHandler`, once for all the requests that share a
  `TOKEN_FAILURE_REPORT` (a `graphqlResource` shares one between its reads, so a page view reports
  once). A public read opts out with
  `new HttpContext().set(ANONYMOUS, true)` (the footer's backend version, the vehicle status trend).
  The AI service's `Authorization: Bearer` call to its own API is not a backend request and keeps
  its own token.
- `core/auth/`: `AuthService` (lazy, with Firebase Auth). `whenReady` resolves once Firebase has
  restored or ruled out a session, also when the admin claim cannot be read (offline with an
  expired token: `isAdmin` stays `false` and the error goes to the `ErrorHandler`). Every auth
  state change runs `claimSessionDrafts(uid)` (see `core/util/` below).
- Sentry is off in development builds (browser and server render): `environment.development.ts` has
  no DSN and `sentry-options.ts` sets `enabled` from it, so `ng serve`, unit tests and e2e send
  nothing, and "Report a bug" cannot send there. Production and staging builds report.
- `core/sentry/`: Session Replay is a dynamic `import()` after bootstrap, at idle (`main.ts`). The
  "Report a bug" widget loads on first use through `FeedbackService.openForm()` (browser only; one
  shared in-flight open; the current theme is applied on every open). Both load `?lazy` private
  copies of the Sentry packages, and `scripts/check-sentry-lazy.mjs` (end of `npm run generate`)
  fails the build if first-load code names replay or feedback. `main.ts` spreads
  `sentryBrowserFilters` (`src/sentry-options.ts`, spec beside it) into `Sentry.init`: `ignoreErrors`
  for the ResizeObserver loop messages and `AbortError`, `denyUrls` for browser extensions, the
  AdSense scripts and gtag.js. `denyUrls` looks at the innermost stack frame, so it drops what a
  script outside the app threw and never what our own chunks threw. "Failed to fetch" is not in
  `ignoreErrors` on purpose: the version poll and the tracker capture their own network failures, and
  an extension's one is dropped through its frame. `sentry-options.ts` also turns off what Sentry 11
  would otherwise attach on its own (`dataCollection`: client IP, cookies, bodies, and the browser's
  headers except `User-Agent` and `Referer`) and keeps v10's whole transactions
  (`traceLifecycle: "static"`) and stack-less messages. Session replay samples 10% of sessions and
  every session with an error; to tune the 10% against the quota, compare the replays accepted this
  month
  (Sentry: Stats > Replays) with the plan (Settings > Subscription), then lower
  `replaysSessionSampleRate` in `main.ts` to 0.01 to 0.02.
- `core/analytics/`: `AnalyticsService` (root, injected by `App`) logs one GA4 `page_view` per
  `NavigationEnd`, with the route pattern (`/profile/:id`) as `page_path` and never the URL with its ids,
  query or fragment. The Firebase SDK is fetched with `import()` once the browser is idle after the
  first render (`requestIdleCallback` capped at 2 s, a 2 s timer in Safari), the app and analytics
  chunks in parallel; a navigation that ends before then is queued and sent in order, and a browser
  where `isSupported()` is false drops the queue. A failed fetch of the SDK goes to Sentry directly
  and drops the queue too: it is never rethrown or sent to the `ErrorHandler`, because
  `NewVersionService` answers a chunk-load error with its offline or "page couldn't load" toast, on a
  page that rendered fine. The SDK's own `page_view` is off (`send_page_view: false`) and collection
  is on in production only. `analytics.service.spec.ts` walks the real route table.
- `core/upload/`: `ImageUploadService.triggerUpload` is the only place an image leaves the device.
  Right before the `FormData` is built, `withoutGps()` runs `stripGps` (lossless Exif GPS removal for
  JPEG, TIFF and PNG) once per queued file. `PhotoPickerComponent` accepts every image (`image/*` or an
  empty type); formats `stripGps` cannot clean (HEIC, WebP, AVIF, ...) upload as they are, GPS
  included, by the owner's choice. The endpoint answers `201` with an empty body, or with
  `{"status": "AWAITING_REVIEW"}` for a photo it holds until a moderator checks it; the service
  toasts that once per batch. A 404 with no body (the upload view's answer when the incident or
  spotting the photo was for is gone) or a 413 (nginx refused the size) is final: the photo leaves
  the queue and IndexedDB, and the batch toasts "Photo not sent" once per reason. Every other failure
  (status 0, 401, 403, 5xx, a 400, a 404 with a page from a missing route or a proxy) is sent again
  every second with no limit (audit F045). These toasts are the only messages it shows itself.
  `heldOrRefusedCount` counts the held and refused photos of the current run (reset when a photo
  lands on an empty queue, raised before `pendingCount` drops); `<app-nav>` toasts "Uploads
  complete" when `pendingCount` returns to 0 only if that count is 0.
- `core/export/`: file downloads of data the page already holds. `csv.util.ts` (`toCsv` is pure and always
  emits a header row; `downloadCsv`) and `json.util.ts` (`downloadJson`) share one contract: the platform
  flag is a parameter and the download is a no-op on the server. Consumers: home's Pro lines widget (CSV),
  profile's spotting history (CSV and JSON) and tracker's info panel (CSV).
- `core/time/kl-date.ts`: `klDateKey(now?)`, the Asia/Kuala_Lumpur `YYYY-MM-DD` (fixed UTC+8, the
  same in every zone), is the one "today" for `/insiden`, its calendar and the link list. `klInstant(value)` reads a backend datetime as a Kuala Lumpur instant: a naive `YYYY-MM-DDTHH:mm[:ss[.fraction]]` is Kuala Lumpur wall time, a date-only value is Kuala Lumpur midnight, a value with `Z` or an offset keeps it, and anything else is `NaN`. `klDateTimeLocal(now?)` prints the Kuala Lumpur wall clock as `YYYY-MM-DDTHH:mm`. Guard `Number.isNaN(klInstant(x))` before `klDateKey` or `klDateTimeLocal`, which throw a `RangeError` on `NaN`; never `new Date(naive)`, which reads the process zone.
- `core/network/`: `OnlineService.isOnline` (root signal: `navigator.onLine` at startup, then the
  window's `online`/`offline` events; always `true` on the server). `false` is reliable, `true` only
  means a network exists. Read by `OfflineStripComponent` (`shell/offline-strip/`: a slim
  non-blocking "You're offline" line under `<app-nav>` and at the bottom of `<app-compact-nav>`; its
  host is a permanent `role="status"` `aria-live="polite"` region, empty while online) and by
  `NewVersionService`. `PollingSource` (`core/polling/`) reads `navigator.onLine` itself, the way it
  reads `document.hidden`: offline pauses the beat, and the `online` event refreshes at once (not
  while hidden, never for a "Never" beat).
- `core/offline/`: `ReportOutboxService` (root, lazy), the outbox for line status reports the
  server could not take (audit F211). Storage is `localStorage` key `rosak:report-outbox:v2`, because
  it must survive a killed tab and holds at most one small entry per line; IndexedDB was not used,
  since `core/upload/upload-queue-db.ts` is hard-wired to one store of photo records. The build
  before `stationIdsVersion` keeps its outbox under `rosak:report-outbox:v1` and rewrites that whole
  list without the fields it does not know, so an open tab of it would have stripped the version
  from this build's entries. The service reads both keys (the newer entry wins for a line) and the
  next save moves the v1 entries to v2 and removes v1, only once v2 holds them.
  `enqueue(report, statusWindowMinutes)` keeps one entry per line (latest wins) and records
  `queuedAt`, the Firebase uid, the line's own `statusWindowMinutes` from the board and
  `stationIdsVersion: 2` (`Station` ids). An entry without that version and with stations holds
  `StationLine` ids: it is never sent, `hasQueued` ignores it, and the next flush of its account
  drops it with a toast (one without stations is sent as usual). The backend
  stamps a report on arrival and takes no client time, so an entry is dropped once it is older than
  that window, the longest it could still have counted had it arrived on time.
  `REPORT_OUTBOX_FALLBACK_WINDOW_MINUTES` (15) is a frontend fallback for a caller that did not know
  the window, not a copy of the backend's. `flush(send)` first awaits `AuthService.whenReady`,
  outside its busy flag and the Web Lock, so a slow session restore blocks no other flush. It then
  runs only online, one at a time, inside the Web Lock `rosak:report-outbox` where the browser has
  one (so two tabs that reconnect together send a report once), and re-reads storage first. It drops
  expired entries with a toast to the account that queued them. For the signed-in account only, it
  then sends the rest oldest first through the caller's sender. `isRetryableSendFailure(err)`, which
  the line-status sheet also uses to decide what to queue, keeps the entry and everything after it
  for the next try on a status-0 `HttpErrorResponse` (a dead link or a request timeout),
  502/503/504 or `auth/network-request-failed`; that is not rethrown, since the submit that queued it
  already reached Sentry. Any other answer drops the entry and toasts why: a `GraphQLRequestError`
  (the server's message), a payload that is not `ok`, or another HTTP error, which also goes to the
  `ErrorHandler`. An empty outbox returns before the session wait and the lock, so the home route can
  flush on every board beat for the price of one storage read.
  `core/` cannot import the feature's mutation, so the service registers no trigger of its own. The
  home route registers one (`features/home/data/report-outbox-flush.ts`, see
  [home](components/home.md) → Line-status sheet). `app.routes.spec.ts` keeps `core/offline/` out of
  the initial bundle.
- `core/push/`: web push alerts for a rider's lines (audit F294), every file lazy.
  `PushService` (root, `push.service.ts`) keeps this browser's FCM token and the lines registered
  with it in `localStorage` key `rosak:push:v1` (`push-storage.ts`, through the web-storage
  wrappers; nothing is stored while no line has alerts, so "a token is stored" means "alerts are
  on"). `availability()` is, most blocking first, `unconfigured` (no VAPID key), `install` (a tab
  on iOS or iPadOS: `navigator.standalone === false` with touch points), `unsupported`, `blocked`
  (permission denied), `signed-out` or `ready`. The permission is read again on every tap
  (`syncPermission()`, which the bell and `subscribe` call), because the rider can change it in the
  site settings at any time. `subscribe(line)` calls `Notification.requestPermission()` (unless
  already granted) before its first `await`, because the prompt needs the tap's user activation,
  then `getToken(messaging, { vapidKey })` and `registerPushToken(token, lineIds)` with the FULL list
  (the backend replaces it).
  `unsubscribe(lineId)` re-registers the rest, or calls `unregisterPushToken(token)` once none is
  left, and `turnOff()` unregisters. State changes only after the backend said `ok`. A failure is
  toasted and reported, never thrown. A `storage` event for the key from another tab replaces the
  in-memory state, so a sign-out there (or a bell tapped there) is this tab's state too. Firebase
  Messaging is a further dynamic `import()` on first use, loaded once for the token and the
  listener, and `firebaseApp()` reuses the app that Auth created. A visible tab gets no system
  notification, so `onMessage` shows an info toast with the title, the body and an "Open" link
  (`ToastService.info(title, description, link)`). The link opens on this origin:
  `linkOnOrigin(link, origin)` keeps the path, query and fragment, because the backend's
  `FRONTEND_BASE_URL` need not be the site the rider is on (a staging or preview origin).
  - `push-loader.ts`: `FCM_VAPID_KEY` (token, from `environment.fcm.vapidKey`) and
    `injectPushService()`, the only way a control reaches the service: a signal that is `null` until
    a dynamic import lands after the first render and `AuthService.whenReady` has resolved (so a
    signed-in rider is never offered the sign-in while Firebase restores the session). In a build
    without a key it loads nothing and stays `null`. Consumers: home's alert bell on pinned rows and profile's Alerts card.
  - `AuthService` drives two hooks through its own dynamic import, and only when a token is stored:
    `resume()` after a sign-in reads `pushSubscription(token)` once (the backend's lines win, and
    `null`, an unknown token or another account's, clears them; offline or on a failed read the
    stored lines stand). With permission granted it starts the foreground listener and, when the
    backend still has lines, asks the SDK for the current token: a token FCM replaced is registered
    with the same lines, quietly. `forget()` runs before `signOut`, because `unregisterPushToken`
    needs the session that registered the token. It clears the stored state at once and awaits
    nothing: it asks for the ID token while that account is signed in and sends the unregister
    when the token arrives, so an expired token's refresh on a dead link cannot hold the sign-out.
  - The backend sends one notification per device for a newly approved MAJOR incident on any line
    that device follows (one, however many of the incident's lines it follows), and at most one
    push per line every 30 minutes, with `webpush.fcm_options.link` set to
    `{FRONTEND_BASE_URL}/insiden/<start date>` (`rosak_backend/docs/components/incident.md` → Web
    push). That rule is published as the
    `incidents.push-alerts` metric. `app.routes.spec.ts` keeps `core/push/` out of the initial
    bundle.
- `core/util/dom-event.util.ts`: `eventValue(event)`, the typed `$event.target.value` for an `input`
  or `change` handler. A component exposes it as `protected readonly eventValue = eventValue` and the
  template calls `eventValue($event)`, so no template needs `$any`.
- `core/util/concurrency.util.ts`: `runWithConcurrency(items, limit, worker)`, a sliding window of at
  most `limit` workers: the next item starts the moment one finishes, and the call resolves once
  every item has been tried. A worker that throws never stops the others and never rejects the
  call; the errors come back in the order they happened. A `limit` that is not a whole number of 1
  or more throws a `RangeError` instead of silently dropping the items. Its one caller is the photo
  upload queue (`ImageUploadService`, bounded by `environment.upload.concurrency`).
- `core/util/web-storage.util.ts`: `readStorageItem` / `writeStorageItem` / `removeStorageItem` over
  `"local" | "session"`, the try/catch wrappers `PreferencesService` keeps for itself (a failed read
  is `null`, a failed write or removal is dropped). Used by the outbox, the line alerts and the two
  report drafts (home's line-status sheet, spotting's report form), which live in `sessionStorage`
  under `SESSION_DRAFT_PREFIX` (`rosak:draft:`). A draft is one account's typing: `claimSessionDrafts(uid)`
  records the uid this tab's drafts belong to (`rosak:draft-owner`) and removes every draft when a
  different account, or nobody, is signed in, so a sign-out in another tab still counts once this
  page restores its session; a draft saved while signed out survives the sign-in.
  `readSessionDraft(key, uid)` hides a draft recorded for another account, for the moment before a
  new page knows who is signed in.
- `core/version/`: `NewVersionService` polls `/version.json` every 10 minutes while online
  (`cache: "no-store"` plus an `ngsw-bypass` header, so neither the HTTP cache nor the service worker
  answers it) and prompts for a reload on a failed same-origin chunk only.
  `promptReloadForNewVersion()` (also called by `AppErrorHandler` for router chunk errors) checks
  `OnlineService` first: offline it toasts "You're offline. This page needs a connection." on every
  failed attempt. Online it asks `/version.json` (5 s timeout) before blaming a deploy, because in a
  tunnel `navigator.onLine` stays `true` on a link that carries nothing. No answer gives the same
  offline toast, this build's hash gives "This page couldn't load. Check your connection and try
  again.", and only a different hash sets `hasNewVersion` and lights the update button. That
  button's click (`reloadForNewVersion()`) clears Cache Storage, the worker's precache included,
  and reloads. Offline it does neither and toasts "You're offline. Reconnect to load the new
  version." instead.
- **Installable app and service worker** (no `core/` module):
  - `public/manifest.webmanifest`: "MLPTF", `display: standalone`, `start_url: "/"`, background and
    theme `#fafcff` (the light `--background`). Icons in `public/icons/`: 192 and 512 PNG, a
    maskable 512 and an opaque 180 `apple-touch-icon.png` (iOS paints transparency black). They
    were rasterised once from `favicons/default.svg` and are not regenerated like `favicon.svg`, so
    re-rasterise them by hand if the logo changes. `src/index.html` links the manifest and the touch
    icon and sets two `theme-color` metas (`#fafcff` light, `#080e16` dark). They follow the OS
    scheme, not an in-app `ThemeService` override.
  - `app.config.ts` registers `ngsw-worker.js` with `provideServiceWorker`: `enabled: !isDevMode()`,
    `registrationStrategy: "registerWhenStable:30000"`, never on the server. Only `angular.json`'s
    production configuration sets `"serviceWorker": "ngsw-config.json"`, so `ng serve` and the e2e
    dev build have no worker.
  - `ngsw-config.json`: group `app` prefetches `/*.css`, `/*.js` (all hashed; about 1.5 MB gzip
    today, 0.67 MB of it the two tracker chunks) and `/index.csr.html`, the CSR shell, but not
    `/firebase-messaging-sw.js`, which the browser fetches itself as a worker script. Group
    `media` caches images lazily. `navigationRequestStrategy` is `freshness` with the default
    `navigationUrls`, so every navigation goes to the network first and SSR answers it. Only when
    that request fails does the worker serve the cached CSR shell. The SSR HTML itself is never
    cached. `index` must stay `/index.csr.html`: `ng build` overwrites it with the CSR shell's name
    whatever the config says, so a static offline page cannot be the fallback. There is no data
    group: GraphQL reads are POSTs and ngsw caches only GET and HEAD, so the board has no offline
    data yet. `src/app/ngsw-config.spec.ts` runs the real ngsw generator over a fake build output
    to pin these rules.
  - Offline, in-app navigation to a lazy route works from the precache. A full reload or a cold
    open offline (the home-screen icon included) boots the app from the CSR shell, the path
    `RenderMode.Client` routes already take: the nav and the offline strip render, reads show their
    error states, and the `online` event refreshes the board on reconnect. Until the worker has
    installed and finished its prefetch (a first visit: up to 30 s, then the download), an offline
    reload still gets the browser's own error page.
  - `src/server.ts` serves `browser/` with a one-year `max-age`, except the files
    `staticCacheControl()` (`src/server-cache-control.ts`) lists: the worker files (the FCM worker
    too), `ngsw.json`, the web app manifest, `icons/`, `index.csr.html` and `version.json` get
    `no-cache`, since their names survive a deploy.
  - **A second worker, for web push only:** `public/firebase-messaging-sw.js`. It is generated on
    every `npm run generate` by `scripts/generate-firebase-config.mjs` (builder
    `scripts/firebase-messaging-sw.mjs`, spec `src/app/firebase-messaging-sw.spec.ts`) and
    gitignored, like `favicon.svg`, because a worker cannot import the app and needs the Firebase
    config as literals. It loads the compat SDK of the installed `firebase` version from
    `www.gstatic.com` through `importScripts` (the one external script the app loads this way) and
    calls `firebase.messaging()`, which shows a notification that arrives while no tab is visible.
    Its own `notificationclick` handler runs before the SDK's: it focuses a tab already on the
    alert's page, or opens it, always on this origin (the link's path, query and fragment, built
    with URL setters so a `//host` path stays a path). The SDK registers the file on the first
    `getToken()` at its default scope `/firebase-cloud-messaging-push-scope`, so the worker
    controls no page and never meets `ngsw-worker.js` at `/`. `ng serve`, which has no ngsw, serves
    it too.
  - **To turn the line alerts on:** in the Firebase console, open Project settings, then Cloud
    Messaging, then Web Push certificates, and generate a key pair. Paste the public key as the
    value of `FCM_VAPID_KEY` in `apphosting.yaml` (and in `apphosting.staging.yaml` for staging).
    The key is public, because the browser receives it. `scripts/generate-runtime-config.mjs` writes
    it into `environment.fcm.vapidKey`. While it is empty, every bell is an aria-disabled "Alerts are
    not set up yet", the profile has no Alerts card, and no push code is downloaded. Locally,
    `FCM_VAPID_KEY=<key> npm start` turns them on. The backend must send from an https
    `FRONTEND_BASE_URL`, and its Celery worker needs the same `GOOGLE_APPLICATION_CREDENTIALS` as
    the API.
  - `@angular/service-worker` declares the exact `@angular/core` version as a peer dependency: bump
    it together with the other `@angular/*` packages.
  - **To disable it:** remove `"serviceWorker"` from `angular.json` and `provideServiceWorker` from
    `app.config.ts`, then deploy. An installed worker that gets a 404 for `/ngsw.json` (the app's
    not-found page) deletes its caches and unregisters itself. `enabled: false` alone is not
    enough: it stops new registrations but leaves installed workers running. In an emergency,
    serve the emitted `safety-worker.js` as `ngsw-worker.js`: it unregisters itself and clears the
    caches.
- **SSR server** (`src/server.ts` and `src/server-cache-control.ts`; no `core/` module): Express runs
  `compression()`, the GTFS proxy, `express.static` and then the SSR handler, in that order
  (`server.spec.ts` pins it from the source text). `compression()` picks brotli or gzip from the
  request and leaves alone images and other types that are already compressed, a response with
  `Cache-Control: no-transform` and a HEAD, so `curl -I` shows no `content-encoding`: read a GET with
  `curl -s -D - -o /dev/null -H 'Accept-Encoding: gzip'`. Measured on a local build (2026-11-14,
  staging `46b72d5b` with this branch), the home page's HTML went from 155,500 B to 24,815 B over
  brotli (25,717 B over gzip), the main script from 141,498 B to 45,693 B over gzip (46,434 B over
  brotli) and the tracker map chunk from 2.27 MB to 569 kB over brotli (597 kB over gzip).
  `ssrCacheControl()` stamps the edge-cache policy on a 200 GET of a server-rendered route: `/` 20 s
  with 60 s stale; `/methodology`, `/gallery`, `/insiden`, `/spotting` (and any
  path below the last three), `/station`, `/station/:id` and `/station/:id/unit/:assetId` 30 s with 300 s stale; `/about` and `/gdpr` 600 s. A path with no
  row is never cached: `/profile` and `/console` are client-rendered, and `/tracker` is server-rendered
  but has no row yet (it was not in the audit's list and its render cost is unmeasured; add one if the
  Cloud Run log shows it among the slow renders). On any path, a redirect, an error status, a response
  that names its own `Cache-Control` and a response that sets a cookie are left alone (Cloud CDN would
  not store a `Set-Cookie` response either). Only the status separates a failed render from a good
  one: a GraphQL-backed page that shows a failed read with a 200 (gallery, insiden, methodology, spotting, station)
  is cached with its error state for its window, while `/about` and `/gdpr` answer 503 on a failed read
  (`publicDocResource`) and so are never stored; set `RESPONSE_INIT.status = 503` on a failed server
  read to get the same. A new server-rendered route gets a row and a spec row only if its HTML is the
  same for every visitor: the server renders logged out, so anything that varies by viewer stays
  `RenderMode.Client`. `/methodology` is on the 30 s policy because it holds the backend's lift and
  escalator thresholds.
  Not known: whether an App Hosting rollout purges the CDN (`MISTAKES.md` says it does), and whether
  the CDN keeps one copy per `Accept-Encoding` (`compression()` sends `Vary: Accept-Encoding`). Check
  both right after the next rollout: the `age` header of `/methodology` (if the CDN is not purged, an
  edge copy can name pre-deploy chunks for up to its window), and that a GET with no `Accept-Encoding`
  still comes back without a `content-encoding`. The `ssr-smoke` CI job asks `/` and the main script
  for gzip, expects a `cache-control` on `/` and `/methodology`, and checks that `/share-card.png` comes
  back with no `content-encoding`. `runConfig` in `apphosting.yaml` (0 to 4 instances, concurrency 20,
  1 CPU, 512 MiB) is unchanged, because its numbers are unmeasured: change
  them only after reading Cloud Run's request latency by revision, startup latency, memory utilization
  and instance count for a week or more (Cloud Run, `rosak-backend`, `us-central1`). The Firebase tools
  return only the latest 100 log lines, a few minutes of traffic. For reference, the built server on a
  12-core machine (three runs, load average 1.6 to 6.8) listens after 0.24 to 0.31 s at 105 MB RSS,
  renders its first `/methodology` in 0.45 to 0.60 s and `/` in 0.49 to 0.82 s, and holds 178 MB after
  those and two repeat requests.
- **Resource hints** (`src/index.html`): `preconnect` with a `dns-prefetch` fallback for the API origin
  (`crossorigin`, because the app reads it with fetch, which sends no cookies and so uses its own
  connection) and for `i.imgur.com` (a plain one: images use the credentialed connection; the
  gallery opens two dozen photos at once). `dns-prefetch` alone for `firebase.googleapis.com` and
  `firebaseinstallations.googleapis.com`. The list comes from a cold load of each route in headless
  Chromium (Pixel 7 and desktop): every page reaches the Firebase config and installations hosts,
  `googletagmanager.com` and `google-analytics.com` after the first render, and the mobile profile also
  opens the Firebase Auth iframe (`apis.google.com`, `rosak-7223b.firebaseapp.com`,
  `www.googleapis.com`) at once. `/about` and `/gdpr` read their Firestore document on the server (REST,
  handed to the browser in the page state), so a cold load sends no request to
  `firestore.googleapis.com` and that host has no hint; only a retry after a server 503 reads it. Only
  the API and Imgur are certain and early enough to earn a preconnect. The Firebase hosts get a DNS
  lookup, not a connection, because Analytics starts at idle and nothing on the render path waits for
  them. The API hint is the production origin: `BACKEND_URL` is a build-time value and `index.html` is
  not templated, so a staging build opens one connection it never uses. The AdSense `<script async>`
  is the first request to its host and needs no hint. Every comment in `index.html` is shipped in
  every page, so keep them short and put the reasoning here. Delaying the AdSense loader is not done: it
  would move the `<script>` into a service that appends it on idle, only on a route with an ad slot
  (`AdSlotComponent` pushes onto the `adsbygoogle` queue, so it already works before the script
  arrives), keep a `<meta name="google-adsense-account" content="ca-pub-3632544969292535">` in
  `index.html` for site verification and re-run Auto ads on client-side navigations; measure a
  throttled mobile trace with and without the loader first, and watch fill and viewability after.
- **Sheet hosts** (home, `/insiden`, `/spotting`, every Situasi tab) mount the form of a closed sheet
  behind `@defer (when <sheet>.isOpen(); prefetch on idle)`, so its reads stay out of SSR and
  TransferState. Footers reach the form through a string-locator `viewChild`, null-safe.
- **Hydration** (`provideClientHydration` in `app.config.ts`): Angular 22 enables incremental
  hydration, and event replay with it, by default. `withNoIncrementalHydration()` turns it off, and
  `withIncrementalHydration()` is deprecated since v22.0.0 (`provideClientHydration()` in
  `packages/platform-browser/src/hydration.ts` of angular/angular, and the incremental hydration
  guide on angular.dev). In the installed 22.2.3 the default call returns 7 more providers than
  `provideClientHydration(withNoIncrementalHydration())`. So `withIncrementalHydration()` would
  change nothing, and a `@defer (... hydrate on ...)` trigger works with no config change. None of
  the six `@defer` blocks has one: four hold the form of a closed sheet (home, `/spotting`,
  `/insiden`, the link sheet), one the client-rendered `/about` editor and one the line overview's
  vehicle lists below the first (`on idle`, F218). On a sheet a `hydrate` trigger would make the
  server render the form and its reads again, and on the lists it would bring back the markup F218
  left out of the server HTML. It also costs initial JS on every route: adding
  `hydrate on viewport` to the lists' `@defer` took `Initial total` from 828.55 kB to 835.17 kB
  (+6.62 kB, 223.65 to 225.23 kB transferred). So none is used.
  Measured 2026-11-13 on the rebased branch, a production build against the local API: the
  `ng-state` script is 15,071 bytes on `/` (9,826 decoded for the lines board's read, 2,970 for
  hydration data), 40,114 on `/spotting/4` (34,559 for the line's own vehicle read, 2,788 for
  hydration data) and 4,720 on `/insiden` (1,698 for hydration data); the audit measured 141,213
  on `/`. The HTML is 112,083, 165,167 and 84,316 bytes. About 2.2, 1.4 and 2.2 kB of that state
  is the local API's `debugToolbar` field, which production does not send. To repeat it: run
  `npm run generate` with `BACKEND_URL=http://localhost:8000/` and
  `BACKEND_GRAPHQL_URL=http://localhost:8000/graphql/` set, then `npx ng build`, serve it with
  `NG_ALLOWED_HOSTS=localhost PORT=43xx node dist/web/server/server.mjs`, fetch each page with
  `curl -s` and measure its `<script id="ng-state">` element. Run `npm run generate` again
  afterwards to restore the production config.
- **Unit-test isolation** (no `core/` module): `@angular/build:unit-test` runs Vitest with
  `isolate: false` (its default; `ng test --isolate` flips it, at roughly three times the run time
  here). One worker process then runs many spec files on ONE jsdom window (DOM, storage,
  `location`, `navigator`, `URL`) and ONE module cache. Vitest runs the previous run's failed and
  slowest files first, so a leak shows up as a flake in an innocent file that passes alone or on a
  rerun. Rules that keep the suite independent of file order:
  - Restore what a spec changes: spy (`vi.spyOn`, then `vi.restoreAllMocks()`) rather than define
    and `delete`. Never delete `URL.createObjectURL`: the test DOM's `URL` has its own, which
    converts a jsdom Blob for Node, and without it `mapbox-gl` (loaded by the L7 specs) throws
    `The "obj" argument must be an instance of Blob` at import.
  - `src/test-setup.ts` empties the toast list before every test: ordinary app code writes to that
    process-wide store, so specs are not asked to clean up after it. It also lifts Vitest's limits
    of 5 s a test and 10 s a hook to 15 s and 30 s, because a component's first render takes up to
    8 s when the machine is busy. `vi.waitFor` keeps its own 1 s default (`vi.setConfig` cannot
    change it): pass `{ timeout }` where a wait covers a slow first render.
  - A spec that `vi.mock`s a module starts with `vi.hoisted(() => vi.resetModules())` and ends with
    `afterAll(() => vi.resetModules())`. Mocks are per file, the module cache is not: without the
    first, the unit under test keeps the bindings of whichever file loaded it first (a Sentry
    assertion that never fires); without the second, the next file gets modules still bound to
    these mocks. Where the unit has a DI seam (`LOAD_FEEDBACK`, `UPLOAD_ERROR_REPORTER`), stub it
    through TestBed instead of mocking the module.
  - `src/test-hygiene.spec.ts` fails the suite for a spec that calls `vi.mock` without that pair or
    deletes a member of `URL`. It reads spec source with regexes, so a leak written another way
    slips past: chase those with the seeded single-worker run below.
  - To chase an order-dependent failure, run one worker in a fixed or seeded order with a
    throwaway `--runner-config` file: `test: { maxWorkers: 1, fileParallelism: false }` plus
    `sequence: { sequencer }` (a class whose `sort(files)` returns the order) or
    `sequence: { shuffle: { files: true }, seed: 11 }`.
- **Contract and accessibility specs**: `core/graphql/documents.spec.ts` validates every query and
  mutation string in the `*.queries.ts` / `*.mutations.ts` modules under `src/app` against
  `core/graphql/schema.graphql`, a snapshot of the backend SDL, requires each to be already minified,
  requires every document literal in a `*.queries.ts` module to be written with `gql`, and checks that
  each string-literal union named after a schema enum, in `core/graphql/types.ts` or a feature
  `*.queries.ts`, lists that enum's values (lowercase stored TextChoices spellings are ignored on
  purpose). After a backend schema change, run `npm run schema:refresh` (needs the Docker backend; set
  `ROSAK_BACKEND_COMPOSE` outside `../rosak_backend`) and commit the snapshot: the spec is only as
  fresh as the last refresh, and nothing in CI compares it with the backend yet. A known mismatch is
  listed in the spec's (now empty) `KNOWN_DRIFT` map and runs as `it.fails`. `src/testing/axe.ts` exports
  `expectNoAxeViolations(fixture)`; `src/testing/naive-myt.ts` holds the naive Kuala Lumpur time fixtures (`naiveMyt`, `mytInstant`, `SPEC_ZONES`): axe-core with structural rules only (names, roles, ARIA, forms,
  list structure); jsdom has no layout, so contrast and target size belong to the browser passes.
  Await it after `detectChanges()`.
- **Server-render specs**: `renderOnServer()` in `src/testing/server-render.ts` runs a component
  through the real server path (`renderApplication` with `provideClientHydration`; DOM emulation
  off, so it reuses the shared jsdom document and puts its head back afterwards) against a
  recording backend. Its options carry the response `init` and extra `providers`. It returns the
  HTML, the requests, the URLs left in TransferState and the response `init` (a page's 503 lands
  there). `sentBody()` and `reparsedBody()` give the body as the server sent it and as a browser's
  parser rebuilds it: they differ exactly when hydration would fail with NG0500 (a `<p>` in a
  `<p>`, a `<div>` in a `<p>`, a table row without `<tbody>`), which a `TestBed` spec cannot see.
  A page that needs the shell removed does it with `TestBed.overrideComponent` before rendering.
  Used by the /about and /gdpr page specs and `core/firestore/public-doc.server.spec.ts`;
  `src/testing/firestore-rest.ts` (`restDocument`, `flushPublicDoc`) encodes a plain document into
  the Firestore REST API's typed JSON for them.

**Content models coexist by design:**

- **GraphQL-backed, dynamic:** home, spotting, profile, console, insiden, station —
  user/admin-generated data, queried live from the Django backend.
- **Firestore-backed, hand-edited CMS:** gdpr, about — single documents (`public/gdpr`,
  `public/about`) edited by an admin, read once per visit over the Firestore REST API with
  `publicDocResource()` (`core/firestore/public-doc.ts`, an `httpResource` GET plus a typed-JSON
  decoder) and server-rendered (`RenderMode.Server`). Same pattern in both (`computed()`
  projections over the resource's `data()`). No visitor loads the Firestore SDK: only the About
  editor's save imports `firebase/firestore`, on demand.
- **Code-first static content:** methodology — `/methodology` reads a typed TypeScript registry
  (`src/app/core/methodology/`: `methodology.constants.ts` + `methodology.content.ts`) and is
  `RenderMode.Server` for indexability. Its one backend read is `assetRules`, for the lift and
  escalator section's numbers. The same registry feeds every `app-info-popover`, so page and
  tooltips cannot drift.
- **tracker** is the outlier: no app-backend involvement — it polls third-party GTFS feeds directly.
- **gallery** and **not-found** are the purely read/decorative leaves — gallery reads the GraphQL
  backend read-only; not-found only calls cosmetic third-party image APIs.

## Initial bundle

`angular.json`'s production budget fails the build when the **initial total** passes 1 MB: `main`,
every chunk it imports statically, and `styles.css` (Angular counts 1 kB as 1000 bytes). The 500 kB
warning always fires and is accepted. Never raise the error budget; move the import instead. To see
what is initial, run `npx ng build --stats-json` and walk `dist/web/browser-stats.json` (an esbuild
metafile) from `main-*.js` through its `import-statement` imports. The list below sums the
metafile's per-input `bytesInOutput`, which overstates the emitted size by about a fifth; "Last
measured" quotes the file sizes the build prints.

**Eager, and why** (2026-11-14):

- The framework, about 520 kB: Angular core, common, platform-browser, router and service worker,
  rxjs and Spartan Brain (the toaster), behind `App`, `app.config.ts` and its app initializers.
- The `@defer (on idle)` trigger runtime, 0.2 kB of the Angular core chunk: `line-overview.page.ts`
  renders every vehicle list below the first behind it. `on viewport` there would add 1.7 kB instead
  (same local build on `5a4a9dbb`), so the trigger stays `on idle`.
- Sentry's base SDK, about 230 kB (`@sentry/core` 124 kB, `@sentry/browser-utils` 49 kB,
  `@sentry/browser` 44 kB, `@sentry/angular` 6 kB, `@sentry/conventions` 5 kB and 2 kB of
  `@sentry/feedback` constants and send code; measured on 11.23.0, 2026-12-05): `main.ts` calls
  `Sentry.init()` before bootstrap and `AppErrorHandler` wraps `Sentry.createErrorHandler()`. Replay and feedback are lazy
  (`core/sentry/`).
- About 22 kB of app code: the services the app initializers start (new-version check, scroll
  memory), the analytics service, the route reuse strategy, the toaster, the nav progress bar, theme,
  network state, the auth interceptor and the environment.

Everything else is lazy, the front page included (`features/home/home.routes.ts`, see
[home](components/home.md) → Route). So are the shell (the pages import it), `AuthService` with
Firebase Auth (a shared chunk of about 91 kB), the Firebase app and Analytics SDK
(`AnalyticsService` fetches them with `import()` on idle; the util and app part is a 33 kB chunk that
Firebase Auth and the other Firebase users share), `GraphQLClient`, `PreferencesService`, the
methodology registry and the report outbox. So are markdown (`ngx-markdown` and `marked`:
`IncidentCardComponent`, the only renderer, lists `provideMarkdown()` in its own `providers`) and
reCAPTCHA with `@angular/forms` (the console's `spotting` route provides the ng-recaptcha-2
services for `ConsolePage`). A static import of any of them from `main.ts`, `app.config.ts`,
`app.routes.ts` or anything they import moves it into `main`, and a provider listed in
`app.config.ts` is such an import. `app.routes.spec.ts` walks the static imports from `main.ts` and
fails when it reaches `features/`, `shell/` or
`core/{auth,graphql,preferences,methodology,offline,push}/`. A second test there fails when any file
the walk reaches imports `ngx-markdown`, `marked`, `ng-recaptcha-2` or `@angular/forms`, and a third
when one imports a `firebase/*` package statically. All three read app source only, so they cannot
see a package that another package imports: check the metafile after adding a dependency to the
eager graph.

**Last measured** (`npx ng build`, 2026-10-22, after the home route's providers moved out of
`app.routes.ts`):

- `Initial total | 997.74 kB | 260.00 kB` became `Initial total | 841.90 kB | 223.49 kB`.
- `main` went from 393.21 kB to 237.37 kB. The other initial files did not change: Angular core,
  common, platform-browser and rxjs 276.42 kB, router and Spartan Brain 133.45 kB, `@sentry/core`
  91.76 kB, `styles` 100.88 kB and a 2.02 kB shared chunk.
- Lazy: the front page's chunk is 174.80 kB (page, store and queries; the page alone was 142.53 kB),
  and four shared chunks are new: `@firebase/auth` 91.08 kB, the methodology registry 20.45 kB,
  `PreferencesService` 4.43 kB and `GraphQLClient` 3.02 kB. The `@ng-icons/core` chunk grew from
  8.23 kB to 10.60 kB, and every other lazy chunk by 0.05 to 0.12 kB of import lines.
- A cold load of `/` fetches the same code in more files (headless Chromium against the local API,
  idle prefetches included: 42 files and 1,452,540 bytes before, 46 files and 1,450,760 bytes
  after). `/insiden` fetches 36 kB less (1,422,438 bytes before, 1,386,281 after). The SSR HTML of
  `/` and `/insiden` is the same.
- At `0a57ec4`, with the later packages merged, the table reads
  `Initial total | 842.04 kB | 223.51 kB`. `main` is unchanged at 237.37 kB, and `styles` grew from
  100.88 kB to 101.01 kB.
- The typical week in a line's expanded panel (`line-week-profile`, its util, query document and two
  registry tokens), measured on `c14b955` (the push and station packages merged) and on the branch:
  `Initial total | 843.51 kB | 223.94 kB` became `843.67 kB | 224.00 kB`. All of the 0.16 kB is
  `styles` (101.38 kB to 101.54 kB); `main` stays 238.08 kB. The front page's lazy `home-routes` chunk
  grew from 193.00 kB to 201.00 kB (40.23 kB to 41.99 kB transferred).
- At `28bc9b2`, the final gate of the feature pass (Prettier clean, 222 test files and 3481 tests
  passed), the table reads `Initial total | 843.67 kB | 223.93 kB`, and the budget warning reports
  `total of 843.42 kB`, which leaves about 156 kB under the 1 MB error budget. That is 1.63 kB above
  the 842.04 kB at `0a57ec4`, and the wave 2 packages account for all of it: the station page 0.20 kB
  (`842.24 kB`), the line alerts 1.27 kB (`843.51 kB` with the station page) and the typical week
  0.16 kB, all of it `styles`. The typical week bullet above quotes 224.00 kB for the transfer size
  from that package's own build, and the gate printed 223.93 kB.
- At `a1134965`, the tip of the audit quality pass (265 test files and 4035 tests passed), the table
  reads `Initial total | 840.33 kB | 224.58 kB`, which is 3.34 kB below the 843.67 kB at `28bc9b2`.
  Limiting Tailwind's source detection to `src/` (F404) took 5.28 kB off `styles` (the total read
  838.39 kB right after it), and the later packages added 1.94 kB, the last 0.45 kB of it from the auth
  interceptor package (839.88 kB before it).
- F120 moved markdown and reCAPTCHA out of `main` (2026-11-13, `npx ng build --stats-json` on the
  staging tip after the tracker package, then on the branch):
  `Initial total | 828.55 kB | 223.65 kB` became `729.10 kB | 199.37 kB` (the raw total repeats
  from build to build; the transfer size moves by about 0.03 kB with the build-info hash, and four
  builds of the branch printed 199.34 to 199.37 kB), and `main` went from 259.10 kB to 159.66 kB.
  The other initial files did not change. By the metafile's
  `bytesInOutput`, `main` held 53,313 bytes of `marked`, 15,878 of `ngx-markdown`, 47,957 of
  `@angular/forms` and 4,052 of `ng-recaptcha-2` before, and none of them after.
- Lazy after F120: `ngx-markdown` and `marked` share one chunk with `IncidentCardComponent`
  (84.79 kB, 23.68 kB transferred), which `/insiden`, the spotting line page and
  `/console/insiden/pending` import. `ng-recaptcha-2` is in the console routes chunk (0.86 kB
  before, 4.16 kB after), which imports the `@angular/forms` chunk (`forms.mjs`, 38.59 kB), so
  every console route loads both, `/console/links` included, now lazily. The initial JS is 99,444
  bytes smaller on every route (746,468 to 647,024 bytes on disk). Adding each route's lazy chunks
  (the initial JS plus the static `import-statement` closure of the route's lazy chunks in
  `browser-stats.json`: its routes file where it has one, and its page; sizes on disk), `/insiden`
  went from 1,154,627 to 1,111,582 bytes, the spotting line page from 1,148,516 to 1,105,492,
  `/console/spotting` from 997,793 to 941,095, `/console/links` from 1,053,041 to 996,266 and
  `/console/insiden/pending` from 1,171,237 to 1,170,165. No route got larger.
- The methodology registry (F425) is a lazy chunk of 28.24 kB (`methodology.content.ts` with its
  constants and renderer; measured before the lift and escalator section), imported only by the home
  route, `/insiden`, the line details page, `/profile`, `/methodology`, `/station`, `/station/:id` and
  its unit page. Nothing in the initial set reaches it.
- F555 (2026-11-14, `npx ng build` on the staging tip `46b72d5b`, then on the branch):
  `AnalyticsService` imports `firebase/app` and `firebase/analytics` with `import()` on idle instead of
  at the top of the file. `Initial total | 729.08 kB | 199.29 kB` became `681.67 kB | 185.37 kB`, which is
  47.41 kB raw and 13.92 kB transferred less (the transfer size moves by about 0.03 kB with the
  build-info hash). `main` went from 159.63 kB to 141.50 kB, the 29.20 kB chunk (Firebase app,
  installations and idb) left the initial files and the router chunk went from 86.43 kB to 86.35 kB.
  The SDK now arrives as lazy chunks, fetched in parallel: the Firebase util and app chunk (32.87 kB,
  which Firebase Auth and the other Firebase users import too), analytics (11.44 kB) and installations
  (8.02 kB). In headless Chromium (Pixel 7 viewport, local build, Firebase and gtag hosts stubbed) the
  first request to `firebase.googleapis.com` used to go out 230 to 600 ms after navigation start, before
  the `load` event (measured on `5a4a9dbb`). Now the idle callback runs 25 to 80 ms after the first render
  and never timed out in 14 runs (`5a4a9dbb`), and on the page's own clock the request goes out 0.43 to
  1.0 s after navigation start (three runs on each of `/`, `/methodology`, `/gallery`, `/about`, `/gdpr`
  and `/tracker`, one `/gdpr` outlier at 2.3 s): after `load` everywhere except `/gallery`, whose 22
  photos hold `load` back to 1.1 to 1.4 s. Each of those routes logged exactly one `page_view`, a client
  navigation (`/methodology` to `/insiden`) one more, and a landing on `/about` or `/gdpr` sent no
  request to `firestore.googleapis.com`. With the analytics chunk's request aborted the page showed no
  toast and no page error.

**Dependency update** (2026-12-05): `Initial total` went from 684.46 kB to 724.52 kB. Measured one
branch at a time, Angular 22.3 and the minor releases added about 13 kB and Sentry 11 about 27 kB.
Angular 22.3 also merges the eager shared chunks into `main`.

**Next candidates**, smallest risk first:

1. Sentry: the largest, about 230 kB, and the riskiest. Deferring `Sentry.init()` needs a buffer
   that keeps errors thrown before it loads and flushes them into Sentry, an `ErrorHandler` that
   works before and after, and `scripts/check-sentry-lazy.mjs` kept green.
2. One reCAPTCHA stack: `ConsolePage.markAsRead` runs on `ng-recaptcha-2`, while the profile's
   `my-spottings` uses the root `core/recaptcha/recaptcha.service.ts` (`execute(action)`), and both
   ask for a v3 token for `environment.captcha.siteKey`. Moving the console to the root service
   drops the three providers on the `spotting` route and `ng-recaptcha-2` from the console routes
   chunk (4.16 kB to 0.86 kB), and `/console/links` would stop loading the `@angular/forms` chunk
   (38.59 kB); `/console/spotting` still needs it for `HlmCheckbox`. It changes the token path of a
   mutation the backend enforces, so it needs its own change and spec.

## Component Catalog

All features are Angular presentation layers under `src/app/features/<name>/`. "Deps" are key
dependencies; "Extend" is the primary extension point. Full detail is in each linked doc.

- **home** (`features/home/` — page + hero/feed/line-pulse/line-status/refresh-control/report/pro
  groups + route-scoped store; [doc](components/home.md)) — Public landing page at `""`: a Today /
  Last Week rolling link feed (login-gated submit, duplicate detection, votes) under a hero (stat
  tiles, intent CTAs, refresh donut) over the **network board** — a three-group partition of the
  line read (`Needs attention`, `My lines`, `All lines`) with a five-intent report chooser, a
  draft-first line-status sheet (its draft saved per line, and a report the server cannot take
  queued in the outbox and flushed on reconnect), an alert bell on each pinned row (web push,
  `core/push/`), 24-hour history strips and a per-line typical-week heat strip in each expanded
  line, and, for `?view=pro`, a
  bento dashboard (extra filters, heat grid, CSV export, ongoing incidents, Line HQ, `/` `r` `p`
  shortcuts).
  - Deps: `graphqlResource`/`GraphQLClient`, `AuthService`; route-scoped
    `HomeStore`/`HomeViewModeService` (the one writer of `?view=`)/`LineStatusSheetService` and the
    outbox flush (`provideReportOutboxFlush()`); root
    `ReportChooserService`/`IncidentSheetService`/`PreferencesService`/`ReportOutboxService`/
    `OnlineService`; `core/url-state`,
    `core/export/csv.util.ts`; insiden's `AssetMultiSelectComponent`, `VoteButtonComponent`,
    `app-link-thread`; spotting's `humanizeSince`.
  - Extend: the `home-*.queries.ts` GraphQL contract files (`pulseLinks.isAutomated` is what makes
    "official" mean anything); `HomeStore` (polling beat, cursor pagination, `userVote` overlay,
    board derivations, `isStale`); pure utils (`passenger-status`, `network-summary`, `status-confidence`,
    `status-history-display`, `week-profile-display`, `feed-url`, `feed-day-groups`, `feed-filter` — all
    `*.util.ts`);
    `LinkSheetService` prefill, `LineStatusSheetService.openFor(id, { presetStatus })`,
    `ReportChooserService` intent seam; `HOME_FEED_COLLAPSE_VARS` on every feed read;
    `ui/motion/tick-up.directive.ts` (`hlmTickUp`, the one number-reveal primitive) + the
    `--animate-*` `@theme` tokens (all motion is inert under `prefers-reduced-motion`).
- **gallery** (`features/gallery/` — page + 3 child components + pure utils;
  [doc](components/gallery.md)) — Paginated, year-grouped public photo feed with a full-screen
  lightbox, driven by a Relay-style GraphQL connection. A shared `/gallery/:mediaId` link opens from
  one `media(id)` fetch (on the server too) with per-photo share tags. The lightbox steps between
  photos (arrow keys, swipe, buttons; fetching the next page at the end of the feed) and shares a
  photo's link. A year jump is one `medias(filters: { createdYear })` request that restarts the list
  at that year. Thumbnails and the lightbox photo are served at Imgur sizes through `srcset`.
  - Deps: `graphqlResource`/`GraphQLClient`, `ToastService`, `Title`/`Meta`, Hlm button/skeleton.
  - Extend: reusable `JustifiedGridComponent` (CSS-only layout, so the server renders the photos)
    and `MediaViewerComponent` (modal dialog; input/output driven, no gallery coupling: optional
    `prev`/`next`/`sharePath` inputs and a `navigate` output, plain without them, as in insiden);
    pure `getImgurThumbnail()`/`imgurFit()`/`imgurSrcset()`/`mediaLabel()`.
- **gdpr** (`features/gdpr/` — single page; [doc](components/gdpr.md)) — Read-only GDPR compliance
  checklist rendered from a hand-edited Firestore doc.
  - Deps: `publicDocResource()` (`public/gdpr` over Firestore REST, server-rendered),
    `HlmBadge`/`HlmSkeleton`.
  - Extend: the `GdprDetail`/`GdprDetailChild` schema is additive; new checklist fields need no
    component changes.
- **about** (`features/about/` — single page; [doc](components/about.md)) — About page (project
  blurb, sub-projects, personnel, tech stack, community projects) from a Firestore doc, with an
  in-page admin editor (`AboutEditorComponent`, form-only child loaded with `@defer`; the page owns
  the save, `SAVE_ABOUT_DOC`).
  - Deps: `publicDocResource()` (`public/about` over Firestore REST, server-rendered);
    `firebase/firestore` only inside `SAVE_ABOUT_DOC`, a dynamic import on the first save; Hlm
    Card/Badge/Button/Skeleton; `app-avatar`.
  - Extend: schema-driven `@for` over `display`-flagged arrays; `STATUS_VARIANT` lookup for new
    project statuses.
- **methodology** (`features/methodology/` — page + section component over `core/methodology/`;
  [doc](components/methodology.md)) — Public "How this is counted" page: 9 anchored method sections,
  each naming its owning spec and rendering the in-progress state until that spec's code lands
  (lifts and escalators has landed, with the backend's thresholds); the one registry that also feeds
  every `app-info-popover`.
  - Deps: `core/methodology/` registry, `graphqlResource` (`ASSET_RULES_QUERY`), `Meta`,
    `RouterLink`, `app-info-popover`, `app-disclaimer-note`, `RetryBannerComponent`.
  - Extend: `methodology.constants.ts` / `methodology.content.ts` (add a `MetricDoc` + token);
    `renderMethodologyCopy()`; the `InfoPopover` `extraTpl` input.
- **spotting** (`features/spotting/` — flagship; 7 subcomponent groups + route-scoped store;
  [doc](components/spotting.md)) — Crowd-sourced train/rolling-stock spotting log: browse per-line
  fleet/history/incidents, submit spotting reports.
  - Deps: `graphqlResource`/`GraphQLClient`, `AuthService`, `ImageUploadService`/compression,
    `@angular/forms/signals`, domain-ui badges/heatmap.
  - Extend: `ReportSheetService` (cross-page sheet trigger seam); `report-form.schema.ts`
    (declarative validation); `spotting.queries.ts` (single GraphQL contract seam, including the
    one-vehicle `VEHICLE_HEADER_QUERY` behind the vehicle page).
- **profile** (`features/profile/` — page +
  `user-card`/`fleet-progress`/`alerts`/`my-spottings`/`my-links`; [doc](components/profile.md)) —
  Signed-in user's dashboard: identity, editable nickname, spotting stats/heatmap, own-profile fleet
  progress (distinct vehicles spotted per line, with the missing ones listed), this browser's line
  alerts (own profile), deletable and exportable (CSV/JSON) spotting history, own submitted links
  with thread grouping. Vehicle numbers link to the vehicle page, the owner can copy a share link,
  and the tab is titled after the spotter.
  - Deps: `GraphQLClient`, `AuthService`, `RecaptchaService`, domain-ui heatmap/badges, `core/export`,
    `core/push` (`injectPushService()`), the methodology registry (`fleet.progress`,
    `incidents.push-alerts`).
  - Extend: `data/profile.queries.ts` (single seam for query/type changes); `UserCardComponent`'s
    `isOwnProfile` input picks the own branch (signed-in identity, edit, privacy, votes) or the
    public branch (the owner's nickname, no controls). `data/fleet-progress.util.ts` and
    `data/my-spottings-export.util.ts` are the pure seams for the collection view and the export columns.
    `favouriteVehicles` beyond its default count is requested on the own profile only, in the Fleet
    progress card's own non-blocking request (the resolver ignores `spottingDataPublic`).
- **console** (`features/console/` — admin-only; spotting page + `insiden/pending` incident queue +
  `insiden/links` link triage at `/console/links`; [doc](components/console.md)) — Admin moderation
  queues: crowd-submitted spotting events (filter, paginate, bulk mark-as-read), pending incidents
  (approve/reject + full editor), and social-media link triage (filters,
  Approve/Hide/Mark-completed/Delete, full edit sheet, accordion over the link tree with
  context-gated row verbs).
  - Deps: `GraphQLClient`, `AuthService`, `adminOnlyGuard`, `ReCaptchaV3Service`.
  - Extend: `FilterFormModel`/`buildFilters()` additive per-field pattern; `useBulkActions`
    (`core/composables/use-bulk-actions.ts`: always-on `checkedIds` + `anchorId` selection with
    shift-click range-select; pure `toggleCheckedRange` exported beside it); the link table's single
    `linkStatusInput()` builder (replace-not-patch payload) and the shared
    `link-thread-selection.util.ts` helpers (also used by profile's My Links).
- **not-found** (`features/not-found/` — single page; [doc](components/not-found.md)) — Catch-all
  404 with SSR-correct HTTP status, deterministic per-URL joke messaging, and a two-screen layout
  (pet photo one screen down, viewport-pinned footer).
  - Deps: `Router`/`Location`, `LineStatusBadge`, cat/dog public image APIs.
  - Extend: `NOT_FOUND_MESSAGES` + `NOT_FOUND_SCROLL_LINES` static content pools; the pet-photo
    block is isolated behind `@if`/platform guard.
- **insiden** (`features/insiden/` — page + form + card + calendar + the shared link components
  `link-card`/`link-list`/`link-sheet`/`link-thread` + vote; [doc](components/insiden.md)) —
  Community incident reporting: month calendar + day-scoped list + ongoing/long-running pinning;
  line/severity/"My lines" filters over the loaded month (URL-synced); "Add to calendar" (`.ics`)
  per incident and "Export month" (`.csv`/`.ics`); a lazily read "Last 12 months" chart; create/edit
  incidents through the approval lifecycle, chronology status/votes/deletion requests,
  per-incident links with infinite scroll, in-page photo viewer.
  - Deps: `graphqlResource`, `GraphQLClient`, `AuthService`, `ImageUploadService`,
    `MediaViewerComponent` (from gallery), `PhotoPickerComponent` (from spotting), `klDateKey`
    (`core/time`), `ngx-markdown`, `InfiniteScrollDirective`, `PreferencesService` (pinned lines),
    `core/url-state`, `core/export/{csv,ics}.util.ts`, the methodology registry.
  - Extend: `insiden.queries.ts` (flat-query seam: the lean `INSIDEN_MONTH_QUERY` for the calendar,
    chips, counts and export, the full `INSIDEN_INCIDENTS_QUERY` for cards only, the line tab's
    `LINE_INCIDENT_IDS_QUERY`); `incident-filter.util.ts` (a new filter
    axis), `incident-export.util.ts` (CSV columns / event fields), `core/export/ics.util.ts`,
    `insiden-history.queries.ts` + `incident-monthly.util.ts` (the "Last 12 months" read); `SEVERITY_*`/`CHRONOLOGY_DOT` lookup
    tables; `RetryableResource` structural interface; pure utils (`canEditIncident`,
    `incidentLinkLine`, `incidentToForm`, `chronologyStatusLabel`, `linkDisplayInstant`,
    `isoToOccurredAtInput`/`occurredAtInputToIso`, `link-thread-selection` helpers);
    `app-link-thread` is the named extension point for any grouped link row.
- **station** (`features/station/` — single page + `data/` query module and one pure util, plus
  `features/station-faults/` for its lifts and escalators; [doc](components/station.md)) — Public,
  server-rendered `/station/:id`: the lines that serve a station with their current status, its lifts
  and escalators with what riders report about them (read in the browser; riders report, vote and
  undo there), the approved incidents tagged with it (in effect now, then the newest 10 others, each
  linking to its day on `/insiden`), and the rider reports that name it among each serving line's
  newest 10 (a browser-only read). The tab and the share tags are titled after the station, and an
  unknown id renders the 404 page. Station names in incident cards, the report station strip of an
  expanded line on the front page, spotting history origins and destinations, and the line page's
  assets tab link here (the station names inside a line card's report rows are still plain text).
  Each lift and escalator row's **History** opens the lazy, server-rendered unit page
  `/station/:id/unit/:assetId` (the moderator alerts' "Unit page" link): its identity on the server,
  and in the browser its state, What happened as an ordered list, and its earlier issues.
  `/station` is the lazy station finder (`station-faults/station-index/`): a station picker, the
  lifts and escalators with problems everywhere and the recent fixes; the front page's card links to
  it while `ASSET_FAULTS` is on. Moderators (`station-faults/moderation/`, lazy) get **To review**
  first on `/station` and, on a unit page, moderator votes, **Hide note** / **Keep note** and
  **More**.
  - Deps: `graphqlResource`, `Title`/`Meta`, `RouterLink`, domain-ui `line-status-badge`,
    `NotFoundPage`, home's incident and passenger-status utils, spotting's `humanizeSince`, the
    methodology registry (`incidents.station`, `station.reports`, `equipment.states`,
    `equipment.tally`, `equipment.closed-shown`). `station-faults` adds `GraphQLClient`, `AuthService`, `core/time` and the
    `ui` sheet, and the domain-ui `osm-credit` (shown wherever a unit from OpenStreetMap is) and
    `open-data-download`.
  - Extend: `data/station.queries.ts` (one server read whose only variable is the route's id;
    `stationReportsRequest` for the per-line reports), `data/station-reports.util.ts`
    (`stationTaggedReports`, the swap point for a backend station filter on reports);
    `station-faults/data/` (`fault.queries.ts` contract seam, `status-labels.util.ts` wording,
    `operator-contacts.ts` operator table).
- **tracker** (`features/tracker/` — shell + map + status-card + info-panel, 4 root-provided
  services; [doc](components/tracker.md)) — Full-bleed live WebGL map of GTFS-realtime vehicles +
  GTFS-static stops + railway overlay, with opt-in layers via a draft/Apply flow.
  - Deps: `GtfsRealtimeService`/`GtfsStaticService`/`LayerSelectionService`/`GeojsonStorageService`
    (root), the `@antv/l7-*` packages (never the `@antv/l7` barrel, which bundles MapLibre GL too),
    Firebase Storage, `/api/gtfs-proxy`. Server-rendered, with the map in an `@defer` block. The
    map draws no attribution control, so the page credits OpenStreetMap (the base map and the
    railway line) and, while a stops or realtime layer is on, data.gov.my (CC BY 4.0), over the map.
  - Extend: `layer-config.ts` checkbox catalogs (data-only new-feed addition); the `InfoPanelKind`
    union; the draft/applied/undo signal-triplet contract in `LayerSelectionService`.

## Cross-Component Feature Opportunities

Every feature doc proposes LLM/embedding features, but there is no AI infrastructure — no `core/ai`
service, LLM client, or embeddings store.

1. **Unified "service health" digest (spotting + insiden + tracker).** The three share a
   status/severity vocabulary (`core/graphql/types.ts` enums, `domain-ui` badges); one "what's
   happening now" summary component on a shared surface beats three one-off summarizers.
2. **One AI vision pipeline for uploaded photos (gallery + spotting + insiden).**
   `ImageUploadService`/`ImageCompressionService` is the single upload queue behind spotting and
   insiden photos (and, indirectly, gallery's bot-ingested media). A pre-/post-upload hook there
   yields alt-text, duplicate detection, and moderation for all three and for console's review
   queue. `ImageUploadService.withoutGps()` is already one such pre-upload hook.
3. **Shared "CMS AI editor" for gdpr + about.** Both are a single Firestore doc with the same
   `publicDocResource` + `computed()` projections shape (gdpr read-only, about with an in-page
   admin editor); one schema-aware drafting tool over `PublicGdprDocument`/`PublicAboutDocument`
   covers both with no page changes.
4. **Missing component — a provider-agnostic LLM/embedding gateway** (auth, rate-limiting, caching),
   injectable like `GraphQLClient`/`ToastService`. Prerequisite for 1–3 and every per-feature AI
   idea.

## Cross-Component Feature Opportunities (Non-AI)

Synthesized from each feature doc's `Potential Feature Opportunities`. Per-feature bullets for 1–3:
[`MISTAKES.md`](../MISTAKES.md#cross-component-opportunities).

1. **URL-state sync (signal ↔ query param).** Shared helper exists:
   `core/url-state/query-param.util.ts` (pure read helpers, one browser-gated merge/replace write;
   defaults are never written to the URL). Adopted by home (`?view=`/`?sort=`/`?line=`/`?q=`) and
   insiden (`?lines=`/`?severity=`/`?mine=`); spotting's line-overview writes `sort`/`dir` through
   `writeQueryParams`/`queryParamForWrite` (it keeps its own `isSortColumn` read guard).
   Not yet adopted: gdpr (item deep-links), about (section anchors), spotting filters, console
   (shareable filter views), insiden (per-incident expand state), tracker (map/layer views).
   Elsewhere only path params are bound.
2. **Client-side export.** `core/export/csv.util.ts` (`toCsv` is pure, always emits a header row
   and does not defuse spreadsheet formulas: a cell of user-written text goes through its exported
   `neutralizeSpreadsheetFormula`; `downloadText` is the browser-gated Blob + anchor download,
   spelled `downloadCsv` / `downloadIcs`), `core/export/json.util.ts` (`downloadJson`) and `core/export/ics.util.ts`
   (`buildIcs`: RFC 5545 escaping, 75-octet folding, KL `TZID` times, pure) exist. Consumers: home's
   Pro lines widget (CSV), profile's spotting history (CSV and JSON, paged from the API) and insiden
   ("Add to calendar" and "Export month", `.csv`/`.ics`) and tracker's info panel (CSV). Still wanted, with data already client-side and no backend change: console (filtered
   queue), gallery (per-year zip). No zip helper yet. `downloadJson` still copies the blob-and-anchor
   steps that `downloadText` now holds once for CSV and iCalendar; point it at `downloadText`.
3. **User preferences / persistence.** `core/preferences/preferences.service.ts`
   (`PreferencesService`, localStorage key `rosak:preferences:v1`) holds home's pinned lines, view
   mode, density, etc.; home is the only writer, and insiden's "My lines" filter reads the
   pinned lines. The report drafts (home's line-status sheet per line, spotting's report form in one
   slot) live in `sessionStorage`, and the status-report outbox (`core/offline/`) and this browser's
   line alerts (`core/push/`) in `localStorage`, all through `core/util/web-storage.util.ts`. Still
   missing: tracker saved layer presets, profile settings. The only other persistence is the upload queue's IndexedDB.
4. **"Select rows, then act" bulk actions (console + profile).** **Status: split (2026-10-01)** —
   there are two shared implementations, not the one extraction originally asked for:
   `core/composables/use-bulk-actions.ts` (console's spotting queue: always-on selection,
   `checkedIds` `Set<string>`, `anchorId`, single toggle + Shift-click range-select over
   `orderedIds`, pure `toggleCheckedRange()` with its own spec; one consumer, `ConsolePage`) and
   `features/insiden/data/link-thread-selection.util.ts`
   (`toggleSelection`/`areAllSelected`/`canGroup`/`canNest`/`selectedWithin`/`threadLabel`; read by
   console's `/console/links` and profile's "My Submitted Links"). Remaining gap: profile's
   **proposed** bulk-delete of spotting entries has no selection UI. A future extraction should pick
   **one** of the two rather than add a third, and keep the immutability contract both honour
   (results are written straight into a signal, so an in-place mutation is invisible to change
   detection). No mode toggle is left to lift.
