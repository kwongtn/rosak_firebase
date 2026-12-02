# Monthly Summary — 2026-11

## Overview

- **Performance pass** (Oct 24 to Nov 14, paused Nov 13): the 56 open or partly fixed findings of the performance theme of the [2026-10-21 audit](../../../audit/2026-10-21.md). One backend package and seventeen frontend packages in two waves of isolated worktrees, each reviewed from two angles and landed on `staging` one at a time. 48 are fixed (F120 among them), 6 partly fixed (F201, F205, F349, F351, F416, F600) and 2 stay open as owner decisions (F405, F545).
- **Server rendering**: `/tracker` renders on the server with the map deferred. `/about` and `/gdpr` read their Firestore document over REST, render on the server and are cached at the edge for 600 s. The SSR server compresses HTML and JavaScript and caches routes by a path-to-policy table.
- **Payloads and reads**: one fleet read per line, one insiden reference read, a lean month read, ten incident cards at a time on the line page's Insiden tab, one request for a gallery year jump and a paged visitor history. GraphQL documents are posted without their comments (the feed's first-page POST body went from 11,706 B to 2,107 B), and four unread selections are gone.
- **Bundle and hydration**: markdown, reCAPTCHA and forms left `main`, the Firebase Analytics SDK loads on idle, the map stylesheet left `styles` and MapLibre left the tracker chunk. `InfoPopover` hydrates in place and the Pro dashboard is its own chunk. The `ng build` Initial total went from 842.69 kB to 679.82 kB.
- **Browser work**: tracker feeds pause in a hidden tab and only the visible layer UI is built. Photo compression decodes once (a 48 MP photo went from 19,202 ms to 1,182 ms). The console links queue patches one row.
- Suite at **302 files / 4870 tests** (Nov 14; 1 expected fail, F148; `ng build` 679.82 kB initial). Deploy the backend first: the production API lags staging.

---

## Highlights

| Date              | Highlight                                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Nov 14](./14.md) | **tracker**: server-rendered page with a deferred map (desktop FCP 148 ms against 5,160 ms before), L7 imported per package, an info panel that pages 100 rows of a 4,106-stop layer, feeds paused in a hidden tab |
| [Nov 14](./14.md) | **about/gdpr**: Firestore REST read, `RenderMode.Server`, a skeleton sized to the page, mirrored tech-stack icons (an admin still has to point the document at them, F416)                                         |
| [Nov 14](./14.md) | **spotting**: the details page HTML went from 1,815,587 B to 122,492 B; one fleet read per line; the roster and month bounds hydrate cleanly                                                                       |
| [Nov 14](./14.md) | **insiden/console**: a lean month read with a month cache, a shared reference store, ten cards at a time on the line page; the links queue patches and locks one row                                               |
| [Nov 14](./14.md) | **home/gallery/profile**: popovers hydrate in place, the Pro dashboard and two sheets load on demand; the viewer loads the 1024 px photo and the grid a srcset; the visitor history is paged                       |
| [Nov 14](./14.md) | **platform**: compression, a path-to-policy edge-cache table, Sentry browser filters, resource hints and a lazy Firebase Analytics SDK                                                                             |
| [Nov 14](./14.md) | **graphql**: the `gql` tag posts documents minified (F349), and four unread selections plus the flat hosts' tree fields are gone (F353)                                                                            |
| [Nov 14](./14.md) | **open decisions**: one map engine (F272), Cloud Run `minInstances` (F405), cookie-based SSR (F545), a WebGL vehicle layer (F600), the two F252 resolver choices, and the backend-first deploy order               |

---

## Tests & Gates

| Day                               | Suite (files / tests)                                      |
| --------------------------------- | ---------------------------------------------------------- |
| Nov 14 (performance pass, wave 1) | 299 / 4846 (1 expected fail; `ng build` 679.82 kB initial) |
| Nov 14 (performance pass, wave 2) | 302 / 4870 (1 expected fail; `ng build` 679.82 kB initial) |

The pass started from 268 / 4368 at `5a4a9dbb` (Oct 24). The backend suite runs 712 tests (692 before).

---

## Commit Statistics

- The performance pass adds 193 commits from `5a4a9dbb` to `9157b82e` (64 perf, 54 test, 47 docs, 24 fix, 3 chore, 1 feat), logged in [14.md](./14.md). Work began on Oct 24, and every commit landed on `staging` on Nov 13 and 14.

---

## Daily Logs

- [14.md](./14.md)
