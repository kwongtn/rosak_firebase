# Component: methodology

## 📌 Purpose & Scope

- **Core Responsibility:** Publishes the public **"How this is counted"** page at `/methodology`
  (`MethodologyPage` + `MethodologySectionComponent`) and the **code-first registry**
  (`src/app/core/methodology/`) that both that page and every `app-info-popover` read copy from. It
  owns presentation, structure and anti-drift. The substance of each rule (formulas, thresholds,
  clocks, episode rules) stays in its owning sibling spec and is only referenced here.
- **Domain/Layer:** Angular Presentation (`src/app/features/methodology/`) over a pure data layer
  (`src/app/core/methodology/`). The route is a `loadComponent` entry in `src/app/app.routes.ts`
  (after `gdpr`, title `"MLPTF | Methodology"`) with `RenderMode.Server` in
  `src/app/app.routes.server.ts`, so the whole method is in the initial HTML for crawlers and link
  previews. The copy is code, not Firestore. The one backend read is the lift and escalator
  thresholds and flag (below).

### The registry (one registry, two readers)

Under `src/app/core/methodology/`:

- `methodology.constants.ts`: `METHODOLOGY_CONSTANTS`, every number that appears in copy, each tagged
  with its owning `source` spec (seven at present). Header comments separate frontend rules and
  display caps from values that mirror backend values. A mirrored value (the service-day hour and bucket
  count, the push cooldown) is pinned only against frontend code, so a backend change fails no test and has
  to be mirrored by hand. Transit numbers (reliability, episodes,
  arrivals, staleness windows) are backend-owned and do not belong here.
- `methodology.content.ts`: `METHODOLOGY_SECTIONS` (9 anchored sections, every one `inProgress: true`
  except `equipment`) and `METRIC_DOCS` (one `MetricDoc` per metric, keyed by `id`), with the
  `MethodologySection` and `MetricDoc` interfaces.
- `methodology-render.util.ts`: `renderMethodologyCopy()`, `methodologyTokenValues()`, `metricDoc(id)`,
  `metricTooltip(id)`, `section(id)`, `isReviewStale(lastReviewed, now?)`.
- `asset-rules.queries.ts` and `asset-rule-tokens.util.ts`: `ASSET_RULES_QUERY` (`assetRules`, the
  lift and escalator thresholds riders see, plus `enabled`, which is no threshold) and
  `assetRuleTokens(rules)`, which turns one answer into `{{assetRules.<field>}}` values with their
  units ("1 day", "2 riders").

### Backend-owned numbers: the `equipment` section

A section with `backendValues: true` takes its numbers from the backend, never from
`METHODOLOGY_CONSTANTS`. `MethodologyPage` reads `ASSET_RULES_QUERY` through `graphqlResource()`
(anonymous, so the server render holds the numbers and hydration reuses them) and passes the token
values into each section as `values`. Until they arrive the section lists no definition, and the page
projects "Loading the current numbers…", or a retry banner after a failure, into it. A landed section
(`inProgress: false`) lists every definition in full (`<dl>`), not as popovers.

While `assetRules.enabled` is true the `equipment` section also ends with the open-data download
(`<open-data-download />`, projected by the page: link, ODbL line and OpenStreetMap credit; see
`station.md`). Its metric `equipment.open-data` says what the file holds and carries no licence or
attribution text.

Metrics `equipment.states`, `equipment.tally` and `equipment.closed-shown` are also read by popovers
on the station, unit and finder pages, which pass no backend values: their `summary` holds no token, and the registry spec checks
that every `summary` renders from constants alone.

**Loading.** No file in the initial graph imports the registry, so it ships as a shared lazy chunk
(about 20 kB, nearly all of it section and `MetricDoc` prose) fetched by the first page that reads
it: home, `/methodology` and every page with a metric popover. A static import from `main.ts`,
`app.config.ts`, `app.routes.ts` or anything they import moves it into `main` (see
`docs/COMPONENTS.md` → Initial bundle).

**Two readers.** `/methodology` renders `MetricDoc.definition` through `renderMethodologyCopy()`.
Every `InfoPopover` on a metric renders `metricTooltip(id)`: the optional `summary` (tooltip-sized),
falling back to `definition`. A summary is only ever a shorter phrasing of the definition beside it
(METHODOLOGY_DOCS.md §6.1), so the page and the tooltip cannot disagree. `metricDoc()`,
`metricTooltip()` and `section()` **throw** on an unknown id, so a typo fails a test instead of
rendering `undefined`.

### Token rule: never a literal in copy

Any number or rule in copy is a `{{TOKEN}}`, resolved at render time by `renderMethodologyCopy()`
from `METHODOLOGY_CONSTANTS`, or for `{{assetRules.*}}` from the backend's answer. A consuming template must **never** type the digit. An unknown token
**throws** (the global `ErrorHandler` is Sentry-backed), and a raw `{{` must never reach the DOM.
`MethodologySectionComponent` routes its body and its `lastReviewed` line through the renderer too.
To change a documented value, edit the constant, not the prose.

### Popover guidance

Every non-obvious number or status gets an `app-info-popover` whose `content` is `metricTooltip(id)`,
never a typed literal. A popover carries **one short paragraph**. Anything longer belongs on
`/methodology`, and the popover's optional `link` (`{ text, routerLink, fragment }`) points at the
owning anchor (`/methodology#<sectionId>`). Consumers are many (`grep -rl '<app-info-popover'`). The
home status chip (`status-info-chip.component.ts`) takes a `linkFragment` input (default
`line-status`), and the passenger chip in `line-pulse-card.component.ts` passes `sightings`. The ad
slot's disclosure is another consumer. DATA_PROVENANCE.md's planned `ProvenanceChipComponent` should
compose the same component rather than re-implement hover and tap (not built yet).

**SSR: popovers hydrate in place.** `InfoPopover` carries no `ngSkipHydration`, so the server's
trigger markup (and any label projected into it) is reused on the client, never discarded and
rebuilt. That holds only because nothing is projected into the panel: the panel renders inside
`@if (_open())` and never exists on the server, so a projected node there has no DOM home, the
hydration serializer throws `NG0502` mid-stream, and `@angular/ssr` swallows the throw and serves a
22-byte `Internal server error.` behind HTTP 200. Panel extras therefore come in through the
`extraTpl` template input, stamped only while the panel is open. `status-info-chip.server.spec.ts`
renders a chip with extras through the real server path (`renderApplication`) and asserts the
popover host carries an `ngh` annotation and no `ngskiphydration`. A jsdom `TestBed` spec cannot
catch this class of failure, so a new conditionally rendered slot, or any other content that differs
between the server and the first client render, needs a server-render spec too. See `MISTAKES.md`
entries `[2026-09-24]` (SSR/hydration) and `[2026-10-07]` (projection inside an `ng-template`
stamped by `ngTemplateOutlet` renders empty).

### In-progress rule

A section whose owning spec has landed its **prose but not its code** renders the "in progress" state
(`data-testid="in-progress"`), naming the owning spec, and **no number**. Never invent a formula or
threshold. Every section but `equipment` is in this state. Spec files live in `z_ideas/` (outside this repo);
see `z_ideas/completed/METHODOLOGY_DOCS.md`. When a sibling spec's code lands, flip its section's
`inProgress` to `false`. Numbers then come from the registry or the backend query, never a literal.

### `ownerRoute: null`: the one documented exception

Sections link to a feature route, **except** `reliability` (its `/review` route is created by
MONTHLY_REVIEW.md, not this work), `limitations` (no owning route) and `equipment` (its pages are
`/station/:id`, which needs an id, and the finder `/station`, which `/methodology` must not link to
while `ASSET_FAULTS` is off). All carry `ownerRoute: null`. An in-progress one renders
its `sourceSpec` filename instead of a link; the landed `equipment` shows neither. Do not invent a
route to satisfy the link rule.

### CMS overlay (documented, **not built**)

If editors later need to edit prose, a `public/methodology` Firestore document keyed by section id
would merge **under** code. Code wins for any section containing a `{{TOKEN}}`, so CMS text can only
replace token-free prose. Formulas stay in code; editorial prose becomes editable. This is
deliberately not built: there is no `onSnapshot`, no editor, and the page stays
`RenderMode.Server`.

### Anti-drift layers

1. **One registry, two readers.** The registry spec enforces that every `summary` renders without an
   unresolved `{{` and is strictly shorter than its `definition`.
2. **Tokens, not digits.** A test mutates a constant and asserts the rendered output changes; an
   unknown token must throw.
3. **Registry completeness.** Every `MetricDoc` has a valid `sectionId`, an `ownerRoute` present in
   `app.routes.ts` (or `null`), a `sourceSpec` ending in `.md`, and a parseable, non-future
   `lastReviewed`. Every section has at least one metric.
4. **Owning-spec rule + PR checklist.** Sibling specs reference constants by name and link to
   `/methodology#<id>` instead of restating values. `.github/pull_request_template.md` requires a
   registry update, a `lastReviewed` bump and `npm test -- --no-watch` when a documented value changes.

## 🔌 Interface & Data Flow

- **`MethodologyPage`** (`features/methodology/methodology.page.ts`): no inputs or outputs. Exposes
  `sections = METHODOLOGY_SECTIONS` to its template, reads `ASSET_RULES_QUERY` (`rules`,
  `assetValues`, `openData`) and sets `<meta name="description">` in the
  constructor (`inject(Meta).updateTag(...)`). Renders `<app-nav>`, `<h1>How this is counted</h1>`, an
  inline `<app-disclaimer-note>`, one `<app-methodology-section>` per section, a footer
  `<app-disclaimer-note>`, and `<app-footer>`.
- **`MethodologySectionComponent`** (inputs `section` (required) and `values`, the backend's tokens):
  renders the anchored `<section [id]>`, the "Last reviewed" date, the body, the in-progress note, the
  owning-route link (or the `sourceSpec` of an in-progress section when `ownerRoute` is `null`), and
  its metrics, each with its own `lastReviewed` beside it (`data-testid="metric-reviewed"`): one
  `app-info-popover` each while in progress, a definition list once landed. It projects content after
  them.
  The body, the section's `lastReviewed` and each metric's `content` go through `renderMethodologyCopy()`.
  A section or metric whose `lastReviewed` is more than `STALE_REVIEW_MONTHS` (6) old, by
  `isReviewStale()` against the clock, gets a "Needs review" pill (`data-testid="needs-review"`), shown
  only while `AuthService.isAdmin()` is true: it is an editorial to-do, and the page is public and
  server-rendered. The dates stay public. The pill never fails a build, because a calendar date must not
  break CI.
- **`InfoPopover`** (`src/app/ui/info-popover/info-popover.ts`, selector `app-info-popover`). Inputs:
  - `label`, `content` (already-rendered text), `link`, `testId`
  - `align`: `"start" | "end" | "center"`
  - `showIcon` (default `true`; `false` drops the "i" glyph)
  - `showMethodologyLink` (default `true`; `false` drops the link and demotes the panel to a tooltip)
  - `iconPosition`: `"start" | "end"` (default `"start"`; `"end"` puts the glyph after the content, as
    in the ad slot's "ADVERTISEMENT ⓘ")
  - `triggerClasses` (extra Tailwind classes merged onto the trigger `<button>`, e.g. a wider hover
    target)
  - `triggerTpl` (a consumer-owned trigger control: the component renders no button or glyph of its
    own, and `triggerClasses` does not apply)
  - `extraTpl` (a `TemplateRef` stamped under the definition while the panel is open: the home
    chip's window, breakdown and legend, and line details' in-service breakdown)
  - Projection: the default slot is the trigger label, rendered inside the trigger button.
- **`DisclaimerNote`** (`src/app/ui/disclaimer-note/disclaimer-note.ts`, `app-disclaimer-note`): one
  canonical string, `variant: "inline" | "footer"`, no data dependencies or browser APIs (identical on
  the server). The schedule-derived rail sentence was removed on purpose, because the app shows live
  GTFS data, not schedule estimates. Don't re-add it.
- **Dependencies:** `@angular/platform-browser` (`Meta`), `@angular/router` (`RouterLink`), the
  registry under `core/methodology/`, `graphqlResource()` for `ASSET_RULES_QUERY`,
  `RetryBannerComponent`, the shared UI primitives above, and shell chrome (`AppNavComponent`,
  `AppFooterComponent`). No Firebase.
- **Cache:** the server render takes the 30 s live-data window (`server-cache-control.ts`), because
  it holds the backend's thresholds.
- **Specs:** `methodology.page.spec.ts` and `methodology-section.component.spec.ts`;
  `methodology.content.spec.ts` (the registry, and that no `equipment` copy types a number);
  `asset-rule-tokens.util.spec.ts`; `testing/asset-thresholds.ts` is a sample whose numbers differ
  from the backend's on purpose; `e2e/station-ssr.spec.ts` checks the server HTML holds them, and
  the download only while reporting is on.

## ⚙️ Internal State & Logic

- Signals only, no RxJS. `InfoPopover` owns `_open`, `_hoverCapable` (set in `afterNextRender` from
  `matchMedia("(hover: hover) and (pointer: fine)")`; "no hover" until probed), `_panelId` (empty until
  `afterNextRender`, so SSR and hydration agree), and `_flipAbove`.
- **Popover behaviour contract:**
  - The trigger is a real `<button type="button">` with `aria-label`, `aria-expanded` and `aria-controls`.
  - The panel is a non-modal `role="dialog"` (`tabindex="-1"`) when it renders a link (`showMethodologyLink()`
    on and `link` set). Otherwise it is `role="tooltip"`.
  - Escape closes and returns focus to the trigger. An outside click closes. Focus moving into the panel does not close it.
  - Width is clamped (`max-w-[calc(100vw-2rem)]`; the 14rem minimum gives way to it, so the panel
    fits a 320px screen at 200% text), and `align` picks the edge. Position is measured on open and
    clamped to the viewport: shifted horizontally to stay on screen, and flipped above the trigger
    when there is no room below.
- **Hover is tracked on the host** (`mouseenter` / `mouseleave` on `app-info-popover`), so the
  absolutely positioned panel counts as hovered while the cursor crosses onto it. Leaving schedules
  a close after `HOVER_CLOSE_DELAY_MS` (300 ms): short enough that moving between pills feels
  immediate, long enough to reach the panel and its "How this is counted" link. Re-entering cancels
  the pending close. Escape and outside click close immediately and cancel it. The timer is cleared on destroy.
- **One open panel app-wide** (`InfoPopoverRegistry`, `providedIn: "root"`). Every open path (hover,
  focus, click, tap) claims the slot and closes the previous holder. Every close path (delay, Escape,
  outside click, blur, tap-toggle, destroy) releases it. Moving from pill A to pill B is atomic: there
  is no moment where both panels are open. The panel is `absolute … z-50`, above the nav (`z-[45]`)
  and mobile bar (`z-30`), so it wins hit-testing over the pills it overlaps. Those pills never get
  `mouseenter`, so A stays open and no other panel opens under the cursor.
- The renderer computes token values fresh on each call (`methodologyTokenValues()`), so a test or a
  future CMS overlay that mutates a constant is reflected immediately, not frozen at module load.
- **Home copy is folded in:** `PASSENGER_INFO` and `LINE_STATUS_INFO`
  (`features/home/data/status-info.util.ts`) build their `StatusInfo` from `metricDoc(id)`, and
  `PASSENGER_METRIC` (`features/home/data/line-status-metrics.util.ts`) reads the same definitions. The
  home specs keep their test ids and visible text.

## 🧩 Extension Points & Hooks

- **Add a metric:** add a `MetricDoc` to `METRIC_DOCS` (a `{{TOKEN}}` if it has a number, and a
  `summary` if the definition is too long to read in a tooltip). Surface it with an `InfoPopover`
  whose `content` is `metricTooltip(id)`. The completeness spec enforces the rest. No page or template change.
- **Add a documented number:** add a `METHODOLOGY_CONSTANTS` entry (`value` plus owning `source`) and
  reference its `{{TOKEN}}` in copy. Never type the value.
- **Flip a section live:** set `inProgress: false` once the owning spec's code lands, and render the
  numbers from the registry. For backend-owned values set `backendValues: true`, fetch them in
  `MethodologyPage` and use tokens (`equipment` is the example).
- **A new lift or escalator threshold:** add the field to `ASSET_RULES_QUERY`, to `AssetThresholds`
  and its unit in `asset-rule-tokens.util.ts`, to `SAMPLE_THRESHOLDS`, and use its token in a
  `MetricDoc`.
- **Wire the `sources` section to the backend:** when DATA_PROVENANCE.md's public `dataSources` query
  lands, read it via `graphqlResource()` and render provider, license, sourceUrl and coverage from it.
  The section then drops its in-progress state. Never hardcode a license string: the one exception is
  the site's own download licence in `open-data-download`, which a spec keeps out of the registry
  and out of every other part of this page. Not wired yet; only a comment in `methodology.page.ts`
  mentions it.
- **New `InfoPopover` consumer:** compose `app-info-popover`; don't re-implement hover, tap, Escape or
  outside-click handling. Projected trigger content sits inside a `<button>`, so keep it to a short
  label: a heading goes beside an icon-only popover (the home hero's `h1` does), and panel extras go
  through `extraTpl`, never through projection. Hover is tracked on the **host**, so when only a small
  pill should be the hotspot, use a shrink-wrapped position (`self-center`, not a stretched flex
  child). The ad slot does exactly this, so the panel does not open from anywhere across the caption
  row. Reach for `iconPosition` / `triggerClasses` rather than a second glyph or a second pill's
  padding.
- **Route and chrome:** the route is registered through `loadComponent`, so it can be moved, guarded or
  given resolvers without touching the page. The footer link is the only nav entry. It is deliberately
  **not** in `NAV_LINKS` (`src/app/shell/nav-config.ts`), which is the app's module switcher.

## 💡 Potential Feature Opportunities

- **Deep-linked per-metric anchors:** each `MetricDoc.id` is stable. Rendering a per-metric `<a id>`
  (with popovers linking to `#<metricId>`) would let a shared link land on one definition. Not rendered today.
- **Search/filter over definitions:** `METRIC_DOCS` is plain data, so a client-side filter over
  `title` / `definition` needs no schema change. The page has no search today.

## 💡 Potential AI Feature Opportunities

- **Plain-language definition drafting:** every definition is one registry string with a known
  `sourceSpec`, so an AI assistant could draft or tighten it, with the registry as the single diff target.
- **"What changed" summary:** the registry is versioned in git. An AI diff summary over
  `methodology.content.ts` and `methodology.constants.ts` could tell admins which documented rule moved
  and which `lastReviewed` dates need bumping.
