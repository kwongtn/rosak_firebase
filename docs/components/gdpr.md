# Component: gdpr

## 📌 Purpose & Scope

- **Core Responsibility:** Renders the public `/gdpr` compliance page: a read-only checklist of GDPR requirements, authored by an admin. Each item is flagged adhered / not adhered, with rich-text detail and an optional note, grouped into sections. The component owns no business logic. It is a thin presentation shell over one Firestore document.
- **Domain/Layer:** Angular Presentation. A standalone, route-level page, `GdprPage` (`selector: "app-gdpr"`), lazy-loaded via `loadComponent` in `app.routes.ts`. Server-rendered (`RenderMode.Server` in `app.routes.server.ts`), so crawlers and privacy reviewers who do not run JavaScript get the full text.

## 🔌 Interface & Data Flow

- **Inputs:** none. Routed page; all content comes from the `public/gdpr` document.
- **Outputs:** none (leaf page). Template-facing signals:
  - `isLoading: Signal<boolean>`: the first read, and a retry after an error.
  - `isError: Signal<boolean>`: a failed read, until a retry starts. Shows an error banner with a Retry button. A missing document (404) is not an error: it shows the empty message.
  - `definition`, `intro: Signal<string>` (default `""`); `details: Signal<GdprDetail[]>` (default `[]`).
- **Data source:** one read per visit of Firestore doc `public/gdpr` over the REST API, `publicDocResource<PublicGdprDocument>("gdpr")` (`core/firestore/public-doc.ts`), typed as `PublicGdprDocument` (`src/app/features/gdpr/data/gdpr.model.ts`; `GdprDetail` and `GdprDetailChild` describe the groups and items). The server renders it and the SSR transfer cache hands the answer to the browser, so a first load makes no Firestore request in the browser and loads no Firestore SDK. The read gives up after 5 s on the server (20 s in the browser), so a stalled Firestore renders the error state instead of holding the response; the server then answers 503, so an edge cache that stores only 200s never keeps that page, and the browser reads again. A missing document (404) is the empty state with a normal 200. This is admin-edited CMS content that the app never writes.
- **Dependencies:**
  - `publicDocResource()` (`core/firestore/public-doc.ts`): the REST read and its typed-JSON decoder, shared with `/about`. No token and no API key: the deployed Firestore rules (the repo holds no rules file) allow anyone to read `public/**`.
  - `HlmBadge` (`ui/badge/badge.ts`): the "Adhered" / "Not adhered" pill (`variant="success" | "destructive"`). `HlmSkeleton` (`ui/skeleton/skeleton.ts`): loading blocks. `HlmButton`: Retry.
  - `AppNavComponent` and `AppFooterComponent` (`shell/`): shared chrome, not gdpr-specific.

## ⚙️ Internal State & Logic

- **Signals only.** No RxJS, no store.
  - `isLoading` and `isError` come from the resource; `definition`, `intro`, `details` are `computed()` projections over its `data()` with `""` / `[]` fallbacks, so the template never null-checks the raw document.
- **Lifecycle:** no lifecycle hooks and no live listener. Each visit reads the document once; a remote edit shows on the next visit. `retry()` reloads the resource, and the skeleton shows while it runs.
- **Loading layout:** two skeleton blocks (`data-testid="gdpr-loading"`). `<main>` is `min-h-screen` in every state, so on a client-side navigation the footer stays below the fold until the text lands (layout shift measured in Chromium on a client-side navigation: at most 0.001 on desktop and mobile). The skeleton is not shaped like the content: the number of groups and items is data, so there is no real layout to match, and the screen-height floor is what keeps the swap from moving anything.
- **Expand/collapse is not component-managed.** Each item is a native `<details open>`, which owns its open/closed state in the DOM. This replaces the legacy ng-zorro `nz-collapse-panel` + `isCollapsed` bookkeeping (see the header comment in `gdpr.page.ts`).
- **Trusted HTML:** `definition`, `intro`, `child.details` and `child.notes` are bound with `[innerHTML]` (Angular's sanitizer strips scripts, on the server too). They render as rich text from the CMS document, not escaped text. Each sits in a `<div>`, never a `<p>`: the admin HTML holds `<p>`s, and a browser parsing a `<p>` inside a `<p>` out of the server HTML splits it, which fails hydration with NG0500.
- **Empty state:** when `details` is empty, the page shows "No GDPR information has been published yet."

## 🧩 Extension Points & Hooks

- **Route swap-in:** registered purely through `loadComponent` in `app.routes.ts`. The page can be moved, guarded, or given resolvers without touching the component.
- **Schema growth:** `GdprDetail` / `GdprDetailChild` are the sole contract with the CMS document. Adding optional fields (severity, last-reviewed date, reference link) is additive as long as consumers default sensibly.
- **Status states:** `HlmBadge` takes a `variant` input. New states (e.g. "partial", "in progress") can be added as a model field mapped to existing variants (`warning`, `info`), without changing the badge.
- **Loading / error / empty branches:** the `isLoading`, `isError` and empty-details branches in the template. Richer states (e.g. partial data) would extend these branches.
- **SSR:** the route is server-rendered from the REST read. A new `[innerHTML]` binding needs a host that may hold block content (`div`, not `p` or `span`), or hydration fails on the first admin paragraph. `gdpr.page.server.spec.ts` renders the real template through the server path (`renderOnServer`, `src/testing/server-render.ts`) with admin HTML full of `<p>`s and compares the body the server sent with the one a browser's parser rebuilds; a new binding is covered by adding its content to that spec's document.

## 💡 Potential Feature Opportunities

- **Filter by adherence ("show only not-adhered").** Ready now. Every `GdprDetailChild` carries the `adhered` boolean the badge renders from, and the template tracks children by `child.title`. A `computed()` filter over `details()`, driven by a small filter signal, needs no schema change.
- **Deep-link to one item.** Ready now. `group.title` / `child.title` are already the `@for` track keys, so they work as stable identifiers. Slugify them into element `id`s and read a URL fragment inside the browser guard. A shared link could then scroll to and expand one item. (The template has no `id` attributes yet.)
- **Bulk expand/collapse all.** Not ready. Native `<details open>` has no component-side state to toggle. Replace it with a signal-backed open set (e.g. `WritableSignal<Set<string>>` keyed by title) before "Expand all" / "Collapse all" is possible.
- **"Last reviewed" date per item.** Not ready. `GdprDetail` / `GdprDetailChild` have no timestamp field. It has to be added to the `public/gdpr` document and to whatever admin tool authors it before any model or template change.

## 💡 Potential AI Feature Opportunities

- **Compliance drafting/review assistant.** Each item has an adherence flag plus free-form rich-text `details` / `notes`. An AI assistant could draft that copy for admins editing the Firestore doc, or flag inconsistencies (e.g. "not adhered" items with no explanatory notes). See COMPONENTS.md, AI cross-cutting item 3, for the shared CMS-editor idea.
- **Plain-language / multilingual summaries.** `definition`, `intro` and `details` are static rich text. An AI layer could generate on-demand plain-language or translated summaries per section, without changing the CMS schema.
- **Change-aware notifications.** An AI-generated "what changed since your last visit" summary, triggered when an admin updates `public/gdpr`, needs the previous version stored somewhere: the page reads only the current document, once per visit.
