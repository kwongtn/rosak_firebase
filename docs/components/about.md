# Component: about

## 📌 Purpose & Scope

- **Core Responsibility:** The public `/about` page: project intro, sub-projects grid, team roster,
  open-source tech stack, and external community projects. All content is one Firestore document
  (`public/about`), read once per visit over the Firestore REST API. Admins edit it in-page through
  `AboutEditorComponent` (form-only child); the page owns visibility and persistence (`setDoc` on
  save).
- **Domain/Layer:** Angular Presentation (standalone, lazy-loaded routed page). Server-rendered:
  `app.routes.server.ts` maps `/about` to `RenderMode.Server`, so crawlers and link previews get the
  text and the page's meta tags. The response is the same for every visitor (the server always
  renders signed out).

## 🔌 Interface & Data Flow

- **Inputs / Signals:** `AboutPage` is route-level (`loadComponent` in `app.routes.ts`, path
  `about`, title `"MLPTF | About"`). No `@Input`s or route params; all data comes from the
  `public/about` document.
- **Editor (`AboutEditorComponent`, `app-about-editor`, `features/about/editor/about-editor.component.ts`):**
  - Inputs: `initial` (`PublicAboutDocument | undefined`). The draft is built from it **once**, in
    `ngOnInit`; a later change to `initial` never overwrites an open draft. `undefined` (no doc yet) starts
    empty. `saving` (default `false`) disables both buttons, relabels Save "Saving…", and makes
    `submit()` return early.
  - Outputs: `submitted` (emits `sanitizeDraft(draft)`, ready for Firestore) and `dismissed` (Cancel).
  - Owns the draft (`_draft`, exposed read-only as `draft`) and every add/remove/update helper. It
    does not touch Firestore, toasts or visibility.
- **Page wiring:** `[initial]="data()" [saving]="saving()" (submitted)="saveDoc($event)"
(dismissed)="cancelEdit()"`, inside `@if (isAdmin() && editMode())`.
- **Outputs / Events / API:**
  - The page has no `@Output`s; it is a leaf page.
  - The document comes from `publicDocResource<PublicAboutDocument>("about")`
    (`core/firestore/public-doc.ts`): one `httpResource` GET of the REST API, rendered on the server
    and handed to the browser by the SSR transfer cache, so the browser makes no Firestore request
    on a first load. The read gives up after 5 s on the server, so a stalled Firestore cannot hold
    the render, and after 20 s in the browser, so a slow link ends in the error state with its
    Retry button. When the server read fails (anything but a missing document, which is the empty
    state), the server renders the error state, answers **503** through `RESPONSE_INIT` (so an edge
    cache that stores only 200s never keeps the error page and a crawler tries again later) and
    puts nothing in the transfer cache; the browser then reads again, its first pass shows the
    skeleton, and it hydrates without error. There is no live listener: a remote edit shows on the
    next visit.
  - Page meta: the constructor sets `description`, `og:title`, `og:description` and `og:type` via
    `Meta.updateTag`. They are in the server HTML, so link-preview scrapers (WhatsApp, Telegram)
    see them beside the site-wide `og:site_name`, `og:image` (`share-card.png`), `og:image:alt` and
    `twitter:card` from `index.html`.
  - Template signals: `isLoading`, `isError` (+ `retry()`), `data` (the resource's decoded
    document, passed to the editor as `initial`), `aboutProject`, `projects` (display-filtered, query-matched,
    sorted oldest-first by `startDate`), `personnel` (display-filtered, query-matched, sorted by
    `order`, `socials` normalized), `activePersonnel` / `retiredPersonnel` (split on `retired`),
    `techStacks`, `communityProjects`, `isEmptyDoc`, `noResults`, `sectionLinks` (jump targets, only
    for sections with content), `statusVariant(status)`, `projectStart(project)`,
    `personPeriod(person)`, `isAdmin` (from `AuthService`), `failedIcons` + `iconFailed(url)`,
    `initialsOf` (icon fallback).
- **Dependencies:**
  - `core/firestore/public-doc.ts`: `publicDocResource()` (the read) and its typed-JSON decoder.
    The REST read carries no token and no API key (and is marked `ANONYMOUS`, as every public
    cacheable read is). The deployed Firestore rules (the repo holds no rules file) allow anyone to
    read `public/**`: `match /public/{document=**} { allow read; … }`.
  - `SAVE_ABOUT_DOC` (exported from `about.page.ts`): an `InjectionToken` whose root factory does
    the write. It loads `firebase/firestore` with a dynamic `import()` on the first save, so only
    an admin who saves downloads the Firestore SDK chunk; `firebase/app` (`getApps`/`initializeApp`)
    is already in the initial bundle through `AnalyticsService`. Specs provide a spy for it.
  - `src/environments/environment.ts`: `environment.firebase`, its `projectId` for the REST URL and
    the config to initialize or reuse the app on save.
  - `src/app/core/auth/auth.service.ts`: `isAdmin` signal (Firebase `admin` custom claim) gates the
    Edit button and editor. `idToken()` is not needed: Firestore security rules, not GraphQL, enforce
    write access on `public/about`.
  - `features/about/editor/about-editor.component.ts`: loaded with `@defer (on immediate)`, so
    visitors who never edit never download it. Imports `HlmButton`, `HlmCardImports`, `HlmCheckbox`,
    `HlmInput`, `HlmNativeSelect`.
  - `@angular/platform-browser` `Meta` (page meta) and `DOCUMENT` (`jumpTo` scroll and focus).
  - `features/about/data/about.model.ts`: type-only contract for the doc (`PublicAboutDocument`,
    `Personnel`, `PersonnelSocial`, `TechStack`, `CommunityProject`, `Project`, `ProjectStatus`).
    `Personnel` has `retired` (collapsed group) and month-precision `startDate`/`endDate` strings
    (empty end = "Present").
  - `features/about/data/about-edit.util.ts`: pure helpers shared by both halves.
    - Editor: `draftFromDoc()` (normalizes missing fields; keeps a missing `display` as hidden),
      `sanitizeDraft()` (drops nameless rows, coerces undefined fields), and the
      `emptyProject`/`emptyPersonnel`/`emptyTechStack`/`emptySocial`/`emptyCommunityProject` factories.
    - Page: `filterAndSortProjects`, `filterPersonnel`, `filterTechStacks`, `filterCommunityProjects`.
    - Display: `formatPeriod`, `formatElapsed`, `formatPersonPeriod(person, now?)`,
      `formatProjectStart`. Labels are deterministic and locale-free ("MMM YYYY - MMM YYYY · N years
      M months"). `formatProjectStart` returns "Started MMM YYYY", or `""` for a `planned` project or
      one with no parseable start. A `Present` end counts to the Kuala Lumpur month of `now`, and the `now` argument keeps tenure testable.
  - `src/app/ui/avatar/avatar.ts`: `AvatarComponent` (`app-avatar`; inputs `name`, `src`,
    `size` = 48) and pure `initialsOf(name)`. Team cards use it.
  - `src/app/ui/external-link-icon/external-link-icon.ts`: `ExternalLinkIconComponent`
    (`app-external-link-icon`), a decorative `aria-hidden` arrow beside the sr-only
    "(opens in new tab)" cue on every `target="_blank"` link.
  - `src/app/shell/app-nav/app-nav.component.ts`, `src/app/shell/app-footer/app-footer.component.ts`:
    page chrome.
  - `src/app/ui/*`: the page uses `HlmBadge`, `HlmButton`, `HlmCardImports`, `HlmInput` (search),
    `HlmSkeleton`, plus `AvatarComponent` (and its `initialsOf`), `ExternalLinkIconComponent`,
    `AdSlotComponent`, and `ToastService` (save/error feedback).

## ⚙️ Internal State & Logic

- Signals only (no RxJS, no `BehaviorSubject`).
- **Page state:** `isLoading`, `isError` and `data` come from `publicDocResource`: `isLoading` is
  the first read (and a retry after an error), `isError` a failed read until a retry starts, and a
  missing document (404) reads as `data() === undefined`, the empty state, not as an error. Page
  signals are `editMode`, `saving`, `searchTerm` and `failedIcons`. Template reads are `computed()`s
  over `data`, built from the pure filters in `about-edit.util.ts`. The team grid splits `personnel` into
  `activePersonnel` and `retiredPersonnel`, so retired people render inside a collapsed
  `<details data-testid="personnel-retired">`.
- **Search:** `searchTerm` feeds the same `computed()`s, so the page filters as you type. "Clear"
  calls `clearSearch()`. Search does not match the `aboutProject` intro, which is always visible
  (intentional). The search box and jump nav are hidden in edit mode.
- **Empty states:** a missing doc, or one with nothing visible, shows "Nothing has been published on
  this page yet." (`data-testid="about-empty"`) and hides the search box. A search with no matches
  shows "No results for “term”." (`data-testid="about-no-results"`, `role="status"`).
- **Jump nav:** an "On this page" `<nav>` of buttons (only when more than one section has content;
  hidden in edit mode) calls `jumpTo(id)`. It scrolls (`auto` under `prefers-reduced-motion`) and
  moves focus to the section `h2`. Ids: `projects`, `team`, `tech-stack`, `community`. A plain `#id`
  href would resolve against `<base href="/">`, so the page uses buttons.
- **Visibility and loading:** Edit shows only for admins, once the doc loads without error, and not
  while editing. `beginEdit()` sets `editMode`; `cancelEdit()` clears it. The editor chunk loads on
  Edit: a `@loading` skeleton (sr-only "Loading the editor…") shows meanwhile; if the chunk fails, an
  `@error` box (`role="alert"`) offers a Close button that calls `cancelEdit()`.
- **Persistence (`saveDoc`):** guarded by `saving` against double-submit. It calls the
  `SAVE_ABOUT_DOC` writer (`setDoc()` on `public/about`) with the sanitized doc. Success shows the
  saved doc at once through the resource's local `set()` (no read-back request), calls
  `cancelEdit()` and shows a "Saved" toast. Failure shows a "Save failed" toast and leaves the
  editor open with the draft intact.
- **Editor state:** `_draft` (`signal<PublicAboutDocument | undefined>`) is set from `initial` in
  `ngOnInit` and updated immutably by `patchDraft` and the per-section `updateX` / `addX` / `removeX`
  helpers. Socials nest under a person and take `(personIndex, socialIndex)`. Input values come from
  `valueOf($event)` / `numberOf($event)`, not `$any($event.target)`. Save and Cancel share one sticky
  bottom bar. Entry lists use the same grid as the public section (`grid grid-cols-1 gap-3
sm:grid-cols-2 lg:grid-cols-3`), so each edit cell lines up with the card it produces.
- **Headings:** one `h1` (`text-2xl font-bold`). Section `h2`s are `text-lg font-semibold`: "Projects",
  "About the team", "Tech Stack & Open Source", "Other Community Projects". The donate callout heading
  is an `h2` at `text-base`. The intro paragraph is `text-base` with `max-w-prose`. In the editor,
  "Edit about page" is an `h2` and its sub-sections are `h3`s (`text-sm font-semibold`).
- **Cards:** team cards show `app-avatar` (image, or initials when there is no `avatar` or it fails
  to load). Project cards show "Started Jan 2024" from `projectStart()` when the project is live and
  has a valid start date. Every `target="_blank"` link (GitHub button, socials, tech stack and
  community cards) shows `app-external-link-icon` beside its sr-only cue.
- **Loading layout:** the skeleton (`data-testid="about-loading"`) follows the page's own layout:
  a search bar, four jump-link chips, the intro, a methodology link and a row of three project
  cards in the projects grid. `<main>` is `min-h-screen` in every state, so on a client-side
  navigation the footer and the footer ads stay below the fold from the first frame (Angular paints
  the static title row one frame before the first update renders the skeleton) until the text
  lands. A server load has no swap: the text is in the HTML.
- **Images:** team avatars go through `app-avatar`. Tech-stack and community icons render at a
  fixed 32 px (`width`/`height` attributes, `size-8 object-contain`, lazy); one that fails to load
  (`(error)` → `iconFailed(url)`, also replayed when it fails before hydration) is swapped for the
  name's initials in a 32 px tile (`data-testid="icon-fallback"`, `aria-hidden`), so a dead host
  leaves no gap and the row keeps its height. Every image, avatars and the Open Collective button
  included, is requested with `referrerpolicy="no-referrer"`. 64x64 WebP copies of the current
  tech icons live in `public/about-icons/` (`angular`, `antv`, `django`, `firebase`, `kubernetes`,
  `postgresql`, `sentry`, `spartanng`, `strawberry`; served with the one-year static cache, so a
  changed icon needs a new file name); an `iconUrl` of `/about-icons/<name>.webp` uses them.
  Provenance: each file is the icon `public/about` linked at the time (the document was last edited on 2026-10-08), resized to
  64x64 with alpha kept. `sharp` is not installed, so it was done by hand with ImageMagick 7 and
  ffmpeg. The Firebase file is the last frame of its animated GIF, trimmed. The Sentry URL is dead
  (HTTP 418), so its file is the `getsentry` GitHub organisation avatar. A new icon repeats those
  steps.
- **Accessibility:** the search input has an `aria-label`; the error box is `role="alert"`; the
  skeleton is `aria-busy` with sr-only status text. Avatars (`alt=""`, initials `aria-hidden`), icon
  fallbacks and the arrow are decorative; the person's name or link text is always rendered beside
  them. Images have explicit `width`/`height` and `loading="lazy"`. New-tab links carry the sr-only
  cue. Focus-visible rings on card links, text links and `<summary>`.
- **Lifecycle:** no lifecycle hooks. Each navigation to `/about` creates the page and its resource,
  so the document is read once per visit (from the transfer cache on a first load).

## 🧩 Extension Points & Hooks

- **Schema-driven rendering:** each section (`projects`, `personnel`, `techStacks`,
  `communityProjects`) is an `@if`/`@for` over an array in the doc. `projects` and `personnel` are
  also gated by their `display` boolean. New entries appear with no code change; hiding one is an
  admin edit.
- **Period fields:** `Personnel.startDate`/`endDate` are `"YYYY-MM"` strings (native
  `<input type="month">`; the label comes from `formatPersonPeriod`). Legacy entries with no dates
  show no period line. `Project.startDate` is `YYYY-MM-DD` in the editor placeholder, but the display
  uses only year and month.
- **Admin editor seams:**
  - The `emptyX()` factories define the default shape of new rows. Add a field there to give it to
    all new rows.
  - `draftFromDoc()` is the normalization seam for legacy rows. Give any new field a default there,
    or old rows read it as `undefined`.
  - `sanitizeDraft()` decides which fields survive save (drops nameless placeholders, coerces
    undefineds). Validate new required fields here.
  - Editor section helpers follow one pattern: `updateIn(key, …)` plus `addX`/`removeX`. A new
    content array (e.g. `blog`) extends `PublicAboutDocument`, adds `emptyBlog()`, a template block,
    and the same helpers.
  - `saveDoc()` is the only persistence path. The editor emits the whole doc, so new fields need no
    change there.
- **Section anchors:** a new content section needs a stable `id` on its `h2`, a `sectionLinks` entry
  (with its `show` condition), and a `jumpTo` target.
- **Search/filter:** `searchTerm` feeds `filterAndSortProjects`, `filterPersonnel`,
  `filterTechStacks`, and `filterCommunityProjects`. An extra matchable field (e.g. project
  `startDate`) is a one-line change in the relevant filter.
- **Status mapping:** `STATUS_VARIANT` (in `about.page.ts`) maps `alpha` / `beta` / `stable` /
  `planned` to warning / info / success / neutral; unknown values fall back to `neutral`.
- **Shared UI:** compose `Hlm*` directives from `src/app/ui` (`hlmCard`, `hlmBadge`, `hlmBtn`, …).
  `app-avatar` and `app-external-link-icon` are reusable on any page that shows people or new-tab
  links.
- **Document shape is the seam:** a new top-level field is additive. Extend the interface, add an
  `empty*()` factory, a computed signal and a template block. No existing consumer breaks.
- **Specs:** `about.page.spec.ts` answers the REST read with `HttpTestingController` through
  `flushPublicDoc()` (`src/testing/firestore-rest.ts`, which encodes a plain doc into the REST
  API's typed JSON, or answers 404 or an error status) and provides a spy for `SAVE_ABOUT_DOC`; no
  module mocks. `afterEach` runs `httpMock.verify()`, so a second read fails the spec. A refused
  write is covered there: a "Save failed" toast, the editor still open with the draft, the old
  document still shown, no read-back. `about.page.save.spec.ts` covers the real `SAVE_ABOUT_DOC`
  factory (the `public/about` path, the payload, starting the app when none exists, a refused write
  reaching the caller) with the only module mocks, `firebase/app` and `firebase/firestore`, inside
  the `vi.resetModules()` pair.
  `about.page.server.spec.ts` renders the real template through the server path
  (`renderOnServer`, `src/testing/server-render.ts`) with the shell removed, and pins one read, the
  document's text and the meta tags in the HTML (not the skeleton), the answer in TransferState,
  the 503 on a failed read, the 200 with the empty message for a missing document, and that a
  browser's parser rebuilds the body the server sent (NG0500 otherwise).
  `core/firestore/public-doc.server.spec.ts` pins the same flow for the resource alone.
  Editor behaviour (draft from `initial`, emitted doc, Cancel, saving lock, per-person socials) is in
  `editor/about-editor.component.spec.ts`. Pure helpers, including `formatProjectStart`, are in
  `data/about-edit.util.spec.ts`. `ui/avatar/avatar.spec.ts` covers `initialsOf` and the fallback;
  `ui/external-link-icon/external-link-icon.spec.ts` covers the arrow.

## ⚠️ Known Gaps

- **Ad density:** three `app-ad-slot`s on `/about` (`aboutBetweenSections`, `footerEnd`,
  `footerEndRight`) all resolve to the same unit id (`core/ads/ads.config.ts`). The density comment in
  `about.page.html` counts two ("footerEnd + this = 2"), so it is out of date with the markup.
- **Stale drafts:** the page reads the document once per visit and the editor reads `initial` once,
  so an edit saved elsewhere in the meantime is not shown. An admin can save a stale copy over a
  newer edit.
- **Hot-linked images until the document changes:** the icons are mirrored in
  `public/about-icons/`, but `public/about` still points every `iconUrl` at its third-party URL
  (the Firebase GIF alone is 2.5 MB, the Sentry URL answers 418 and shows the fallback). Team
  avatars are not mirrored (personal photos stay out of the repo, so removing one stays a one-field
  edit) and are hot-linked at full size: 3.18 MB for four 48 px circles, 2.4 MB of it one imgur
  photo. Each host serves a small variant: imgur's `b` suffix (160 px), GitHub's `&s=96`, Google's
  `=s96`. Both are admin edits in the in-page editor. The way to self-host the avatars without
  putting photos in git is an editor upload to Firebase Storage that stores the path (a new editor
  feature). The document has no community projects today (`communityProjects` is empty), so there
  are no community icons to mirror. The icons use plain `<img>` with fixed `width`/`height`, not
  `NgOptimizedImage`: there is no image loader to build a `srcset` from, so the directive would add
  only dev warnings.
- **Editor inputs rely on placeholders:** most editor fields (project name, description, date, person
  name, order, title, avatar URL, social name and link, tech-stack and community-project fields) have
  a `placeholder` but no `<label>` or `aria-label`. Only the About textarea, the Status select, the
  period month inputs and the Show/Retired checkboxes have an accessible name.
- **`jumpTo` assumes `matchMedia`:** it calls `defaultView?.matchMedia(...)` with only optional
  chaining on the view, so a window without `matchMedia` throws.
- **Unused breakpoint:** the `md:` breakpoint is not used anywhere on this page.

## 💡 Potential Feature Opportunities

- **URL fragment deep-links (e.g. `/about#team`):** the jump nav and section ids (`projects`, `team`,
  `tech-stack`, `community`) exist. `AboutPage` takes no route params and never reads the fragment.
  Wiring it needs `ActivatedRoute` (or router fragment scrolling). The URL-state sync item in
  `docs/COMPONENTS.md` (Non-AI #1) covers the same need.
- **Admin undo / edit history:** `_draft` is ephemeral; cancelling discards unsaved work, and no undo
  stack or revision history is surfaced. Firestore keeps revision history in the Firebase console; an
  in-app view or a local undo stack would be additive on the editor's draft seam.
- **Bahasa Malaysia / i18n (deferred by owner):** English only for now.
- **Sitemap and robots (not started):** no `sitemap.xml` exists in `public/` or `src/`, and
  `public/robots.txt` has no `Sitemap:` line.

## 💡 Potential AI Feature Opportunities

- **AI-assisted CMS editing:** an "AI draft" button per section (generate or rewrite `aboutProject`
  copy, personnel bios, or project descriptions from short prompts) could fill draft fields through
  the same `patchDraft()` seam the manual form uses, before the admin reviews and saves.
- **Auto-summarized "what's new":** an AI summary of recent `projects` / `techStacks` changes, diffed
  against an earlier version of the doc, could appear as a "recently updated" callout. The page reads
  only the current version, so the earlier one has to be stored somewhere first (Firestore keeps no
  history the page can read).
- **Smart status/description QA:** the data is loose and hand-edited (optional `socials`, freeform
  `description`, manually chosen `ProjectStatus`). An LLM linter could flag inconsistent or stale
  entries, e.g. a `stable` project whose changelog implies otherwise, either before save or inside
  `sanitizeDraft()` as editor warnings.
