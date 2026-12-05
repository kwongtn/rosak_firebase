# Component: station

## 📌 Purpose & Scope

- **Core Responsibility:** The public `/station/:id` page. Riders think in stations ("Is KL Sentral OK?"), and this is the one page organised around one. It shows the station's name, the lines that serve it as chips with their current status, its lifts and escalators with what riders report about them (`features/station-faults/`, read in the browser), the approved incidents tagged with it (those in effect now, then the newest of the rest, each linking to its day on `/insiden`), and the rider status reports that name it among each serving line's newest. Station names in incident cards, the front page's report station strip, spotting history and the line page's assets tab link here (see Inbound links); the names inside a line card's report rows do not yet.
- **Domain/Layer:** Angular Presentation (standalone, lazy-routed page, a `data/` layer of one query module and one pure utility). The page's own `data/` layer only reads. The writes (a rider's reports, votes and undo) belong to the lifts and escalators section it hosts, `features/station-faults/`.

## 🔌 Interface & Data Flow

**`StationPage`** (`station.page.ts` + `station.page.html`, `app-station`). Route: `station/:id` in `app.routes.ts` (`loadComponent`, title `MLPTF | Station` until the station has loaded). `app.routes.server.ts` renders it `RenderMode.Server`, so the HTML of a shared link already holds the station, its lines, its incidents and its share tags. It holds no unit state: there the equipment section says only "Checking rider reports…".

- **Input:** `id = input.required<string>()`, bound from the route param by `withComponentInputBinding()`. Going from one station to another reuses the instance, and the read follows the input.
- **Output:** none (routed page). Links out: a line chip opens `/spotting/<lineId>/details`. An incident row opens `/insiden/<YYYY-MM-DD>`, the day it starts (`incidentDayKey`), or `/insiden` when the datetime cannot be read.
- **Title and share tags:** once the station has loaded, an effect sets the title `<name> | MLPTF`, `name="description"`, `og:title` and `og:description` (`<name> station on MLPTF: the lines that serve it, incidents in effect now and recent rider reports.`). It reads the title and description it replaces, and its cleanup puts them back and removes `og:title` and `og:description` (`index.html` has neither). This is the gallery photo route's pattern. The page sets no `og:image`, so the site-wide share card stays. On the server the effect runs before the HTML is written, so a link preview shows the station.
- **Not found:** a non-numeric `id`, or an answer with no station, renders `<app-not-found>` inside the page (`data-testid="station-not-found"`) and sets the title `MLPTF | Page not found`. `NotFoundPage` sets the HTTP 404 on the server (`RESPONSE_INIT`), so `/station/99999` and `/station/kl-sentral` answer 404. A non-numeric id sends no request, because the backend rejects one with a GraphQL error that would read as a failed load (retry banner, toast, Sentry event). It is not a redirect. A failed read is not "not found" either: it shows the retry banner.

**GraphQL** (`data/station.queries.ts`, no codegen; field names checked against the local schema):

- **`STATION_PAGE_QUERY`** (`StationPage($id: ID!)`) is the one server-rendered read. Its only variable is the route's `id`, so the server render and the hydrated page send the same request and the browser takes the transferred answer.
  - `stations(filters: { id: $id })` with `id displayName lines { id code displayName status passengerStatus }`. `Station.lines` returns `Line`, so `status` and `passengerStatus` are the two fields the front page board reads for a line's current state. Never select `StationLine.stations` or `StationLine.lines` (both raise). No assets are selected: this answer is cached for every visitor, so it must hold no unit state, and the equipment section reads its own board. `location` is not selected: the page draws no map, and 191 of the 226 stations have no coordinates.
  - `current: calendarIncidents(filters: { status: LIVE, activeNow: true, stations: { id: $id } }, order: { startDatetime: DESC })`, and `history:` the same with `activeNow: false`. Both select `id startDatetime severity title`. 🔴 `status: LIVE` is required on both: the root field has no status gate, so without it anonymous callers get drafts, pending and rejected reports. `activeNow` is the backend's clock (started, and not ended or open-ended, both edges inclusive), and `false` is its exact complement, so the two lists never share an incident and no date computed here enters the variables. The `stations` filter matches incidents tagged with the station (`CalendarIncident.stations`, the join moderators edit), once each.
  - shortcut: `calendarIncidents` takes no limit, so `history` is the station's whole approved history (four scalars an incident) and the page shows the newest `STATION_INCIDENT_HISTORY_LIMIT` (10). Ask the backend for a limit argument if a station's history grows large.
- **`stationReportsRequest(lineIds)`** builds the reports read: one aliased `lineStatusReports(lineId: $lineN, first: $first)` per serving line (`line0`, `line1`, …, in the order of `station.lines`) in ONE request, each selecting `id status delayMinutes notes created stations { id }` through a fragment. `$first` is `STATION_REPORTS_PER_LINE` (10). The line ids travel as variables, never inside the document text. It throws for an empty list, which would be an invalid document. The read is browser-only (its request function returns `undefined` on the server), so the server HTML does not wait on a supporting read and renders the section's skeleton. The backend has no station filter on reports, so this is a bounded search: KL Sentral's eight lines make one request of eight aliases, at most 80 rows.
- **`stationTaggedReports(data, lines, stationId)`** (`data/station-reports.util.ts`, pure) keeps the reports that name the station, attaches the line (`id`, `code`) that alias `line<i>` was asked for, and sorts newest first by `created`, then by id so equal times keep one order. A missing or null alias adds nothing. `created` is the backend's offset-free ISO string, so comparing the strings compares the times.

**Dependencies:**

- `graphqlResource()` (`core/graphql/`) for both reads; `injectIsBrowser()` gates the reports read.
- `Title` and `Meta` (`@angular/platform-browser`), `RouterLink`, `DatePipe`, `NgTemplateOutlet` (one incident-row template for both lists).
- `StationEquipmentComponent` (`features/station-faults/`), given the loaded `station()`.
- `domain-ui`: `LineStatusBadge`, reused unchanged.
- `ui`: `HlmBadge`, `HlmSkeleton`, `InfoPopover`, `RetryBannerComponent`; `shell`: `AppNavComponent`, `AppFooterComponent`.
- `NotFoundPage` (`features/not-found/`), rendered inline for an unknown station.
- From home (`features/home/data/`): `incidentDayKey`, `incidentDayLabel`, `incidentSeverityLabel`, `incidentSeverityVariant` (`incident-notices.util.ts`), `passengerLabel`, `passengerVariant` (`passenger-status.util.ts`), and the types `HomeIncidentSeverity` and `PassengerStatus` (type-only imports). From spotting: `humanizeSince`.
- The methodology registry (`metricDoc`, `metricTooltip`): metrics `incidents.station` (section `episodes`) and `station.reports` (section `line-status`), constants `STATION_INCIDENT_HISTORY_LIMIT` and `STATION_REPORTS_PER_LINE` (both 10, caps this client chooses). Both metrics have `ownerRoute: null`, because there is no bare `/station` route for the registry to resolve.

**Inbound links.** Each of these renders a station name as a `RouterLink` to `['/station', station.id]`. A host or spec that renders one needs the router (`provideRouter([])` in a spec).

| Where                                                                         | Element                                                                   | `data-testid`                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------- |
| insiden `IncidentCardComponent` (every incident card)                         | `<a hlmBadge variant="outline">`, the badge look kept                     | `incident-station`                      |
| home `LineStatusReportsComponent` (the station strip of an expanded line)     | `<a hlmBadge variant="neutral">`, count inside, then a hidden `report(s)` | `station-strip-link`                    |
| spotting `SpottingHistoryComponent` (vehicle page)                            | underlined text links, origin then destination                            | `history-origin`, `history-destination` |
| spotting `StationAssetsSectionComponent` (`/spotting/:lineId/details/assets`) | the station heading's name                                                | `station-assets-station`                |

The strip groups reports by display name. The backend keeps display names unique (a DB constraint on `Station.display_name`), so each chip is one station and links to its id.

## ⚙️ Internal State & Logic

- **Signals:** `_hasNumericId` (`/^\d+$/` on the id), `resource` (no request for a non-numeric id), `station` (the first of `stations`), `isNotFound` (`!_hasNumericId()` or an answered, empty `stations`; `data()` is `undefined` while a request is in flight and `hasError()` covers a failed one, so neither counts), `currentIncidents` and `recentIncidents` (`IncidentRow`: severity word and badge variant, title, start day label, link; `recentIncidents` is sliced to `STATION_INCIDENT_HISTORY_LIMIT` in the order the backend sent), `_lineIds` (a `computed` with value equality on the joined ids, so an equal station answer never sends the reports read again: see `MISTAKES.md`, "a new but equal request object re-reads"), `reportsResource`, and `reports` (`undefined` until the reports answer lands, so the template can tell loading from none).
- **Line chips:** the line's code, its `line-status-badge`, and for an `ACTIVE` line that riders have reported in its current window, the passenger-status badge. That is the board's rule: a badge other than Active is the whole story. The chip's `title` is the line's full name.
- **States and test ids:** `station-loading` (skeleton until the first answer), the retry banner on a failed read, then:
  - Header `station-header`: `station-name` (the page's `h1`), `station-lines` (a list named "Lines at this station") of `station-line` links with `station-line-status` and `station-line-passenger`.
  - Lifts and escalators `app-station-equipment` (`station-equipment`), right under the header and above the incidents (see Lifts and escalators below).
  - Incidents `station-incidents` with `station-incidents-popover`: `station-current` holds `station-current-incident` rows or `station-current-empty`, `station-history` holds `station-history-incident` rows or `station-history-empty`, and each row's link is `station-incident-link` (severity word, title, start day).
  - Recent rider reports `station-reports` (only for a station with lines) with `station-reports-popover`: `station-report` rows (`station-report-line`, the status badge, the delay, `station-report-time`, the notes), `station-reports-empty`, `station-reports-loading` (also the server HTML), or the section's own retry banner.
- **Phone padding:** the page container has `pb-28` below `sm`, so the footer stays clear of the equipment section's sticky **Report a problem** bar.
- **Dates:** an incident row's day (`22 Oct 2026`) is `incidentDayLabel(startDatetime, "d MMM y")`: the day is read from the naive Kuala Lumpur string and written with `formatDate` in `UTC`, like the row's link, so no machine's zone, and no DST jump at midnight, can make the server and the browser print different days. A datetime that cannot be read prints no day and links to `/insiden`. Report times use `humanizeSince` with the exact time on `title`, browser-only, so they cannot break hydration.
- **No refresh:** the page's own reads happen once. They do not poll and do not revalidate on return, so an incident that starts while the page is open shows on the next visit. The equipment board re-reads on its own (see below).
- **Specs:** `station.page.spec.ts` (TestBed with `HttpTestingController`: the read's variables, every state above, the share tags and their cleanup, the two not-found cases, the equipment section's place above the incidents with the component itself stubbed, and the two constants pinned against the registry), `data/station.queries.spec.ts` (the id as the only variable, the `activeNow` split, no location and no assets, and `stationReportsRequest`: one request, ids as variables, no reporter selected, an empty list refused), `data/station-reports.util.spec.ts` (the filter, the order and the alias mapping).
- **Local data:** 226 stations, 35 with a location, none with an asset, and every incident is a `DRAFT`. Locally both incident lists therefore show their empty states, and the equipment section says the station's lifts and escalators are not listed yet. To see an incident, set one station-tagged `CalendarIncident` to `status="live"` (and `end_datetime=None` for In effect now) with a queryset `update()` in `manage.py shell`, and put it back afterwards.

## 🛗 Lifts and escalators (`features/station-faults/`)

What riders and moderators of this site report about the station's units (it is not the operator's data), and the way to report it.

**`StationEquipmentComponent`** (`app-station-equipment`): `station = input.required<FaultStation>()` (`id`, `displayName`, `lines { id code displayName }`), no outputs. It provides `FaultActionsService` and `FaultSheetService`, so the rows, the banner and the report sheet share one board and one set of row states.

- **Board read:** `STATION_BOARD_QUERY` (`data/fault.queries.ts`): `assetRules` (`enabled`, `ridersToClose`, `quietCloseHours`, `nudgeDaysReported`, `nudgeDaysConfirmed`, `undoMinutes`), `assetClasses`, `canModerateAssets` and `unitBoard(stationId:)`, the station id as the only variable. Browser-only and `authenticated: true`: the first read waits for the session, and a signed-in viewer gets their own `mySide`, `myLastEntry` and `viewerCanSay…`. It is read again on sign-in or sign-out, after the rider's own write gets an answer, when the tab becomes visible, and from the retry banner. After a sign-out or an account change, until the re-read lands (and through a failed one), the board is shown without the previous viewer's side, "Your vote", Undo and moderator rights, with both buttons tappable. It does not poll; a minute tick keeps "x min ago" current.
- **Before the data:** the server HTML (cached for every visitor) and the waiting browser show "Checking rider reports…" and **Trapped in a lift?**, never "No current reports" and never a vote. A failed first read shows the retry banner "Couldn't load reports." with **Trapped in a lift?** under it.
- **Loaded, top to bottom:** the paused line; the lift banner with the operator block; the state of a report on an unlisted unit (while the sheet is closed); a kept send for a unit the board no longer lists ("Not sent: … That unit is no longer listed." with **Discard** only); **Lifts** (shown even when none is a lift, with a ⓘ whose text lives in the component, and **Trapped in a lift?**); **Escalators (not for wheelchairs or prams)**; "This list may be incomplete."; **Report a problem**, fixed to the bottom below `sm`. A station with no units says they are not listed yet and offers **Report a broken one**.
- **Paused** (`assetRules.enabled` false, viewer not a moderator): "Reporting is paused. These may be out of date." (only "Reporting is paused." when the station lists no unit), no report, vote or Undo buttons, and the rider count as text.
- **Order and collapse:** within each class, units with a problem come first, then the rest, each in the backend's order. An escalator with no current reports (`NO_CURRENT_REPORTS`) when first listed starts collapsed behind "Show N with no current reports"; a recently closed one ("Riders say it works again", "Working, checked", …) stays in view. A collapsed one shows once its state changes or the rider acts on it. Once shown, a row keeps its place: a re-read neither re-sorts nor collapses, until the page is reloaded.
- **Lift banner** (`data/lift-banner.util.ts`, lifts only): `out` when a lift is under team maintenance or confirmed broken, else `maybe` when one is unknown, reported broken, or may still be broken. It words both groups, and shows one lift's evidence when exactly one is out, or, with none out, exactly one may not work. A team-marked lift's evidence is the team mark ("Marked by the MLPTF team, 1 Dec"), also when riders' reports are open on it.

**Components**

| Component (selector)                                   | Inputs; outputs                                                    | What it draws                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `UnitRowComponent` (`app-unit-row`)                    | `unit`, `showClass`, `showHint`, `inSheet`; `reportBroken`, `sent` | One unit: name, state, the lines under it, buttons, inline questions, status line |
| `UnitStateComponent` (`app-unit-state`)                | `unit`                                                             | The state in words, icon and colour; green only for `CHECKED_WORKING`             |
| `SendStatusComponent` (`app-send-status`)              | `unitKey`; `sent` (`{ result, input }`)                            | A send outside a row (an unlisted unit)                                           |
| `OperatorContactComponent` (`app-operator-contact`)    | `operators`, `mode` (`ask`, `tell`), `station`, `units`, `at`      | **Call**, and **WhatsApp** where it exists, with a prefilled message              |
| `TrappedInLiftComponent` (`app-trapped-in-lift`)       | none                                                               | Disclosure: alarm or intercom, `tel:999`, SaveME 999; the site is not monitored   |
| `ReportSheetComponent` (`app-fault-report-sheet`)      | none                                                               | The report sheet, behind `@defer (when sheet.isOpen(); prefetch on idle)`         |
| `AddUnitStepComponent` (`app-add-unit-step`)           | `form` (model), `stationId`, `lines`, `busy`; `submitted`          | The "Not in this list" form; it checks and builds the input, the sheet sends it   |
| `PlateNumberFieldComponent` (`app-plate-number-field`) | `fieldId`, `value` (model), `error`                                | The optional plate-number box (`labelSeen`), marked "Only moderators see this"    |

- A row with an open issue has **Still broken** and **It works now** with the server's tallies; the viewer's side is `aria-pressed`. Without one it has **Report broken** (not in the sheet), plus **It works now** on a team-marked unit.
- **It works now** asks first (a moderator's send carries the issue's `lastBrokenAt` as shown), and an escalator's **Still broken** asks which problem.
- **Still broken?** shows over the vote buttons when the open issue's `lastEntryAt` is at least `assetRules.nudgeDaysReported` days old (`nudgeDaysConfirmed` once the issue was ever confirmed), while the viewer can tap either button (`stillBrokenDue` in `status-labels.util.ts`). The unit page gets it from the same row.
- **Undo** shows on the viewer's latest "broken" or "works" for `assetRules.undoMinutes`.
- The add-unit form's platform and entrance chips are the ones already listed at the station (`listedPlaces` in `add-unit.util.ts`), plus "Other" (a short box) and "Not sure"; a station with none listed offers only those two.
- **More details** holds the plate-number box ("Is there a number on a plate or sticker? Copy it exactly", optional, at most 120 characters, sent as `labelSeen`) on the add-unit form, and on a listed unit's "broken" report while the unit has no `officialid`. A kept "Not sent" keeps it for Retry. `AddUnitStep` emits `submitted` as `{ input, extra }` (`extra`: problem and `labelSeen`).
- `longDescription` ("how to find it") shows on the page and in the sheet's "Which one?" list only where two units of a class share a name (`twinIds` in `status-labels.util.ts`), and always on the sheet's chosen unit.
- **Trapped in a lift?** is English only. Its wording needs a safety review before release.

**Services and utilities** (`data/`)

- `fault-actions.service.ts`: the board, each unit's `RowState` (`signing-in`, `sending`, `message`, `not-sent`, `not-signed-in`), every write and the undo.
- `fault-sheet.service.ts`: `isOpen`, `start` (`pick`, `unit`, `add`) and `open()`; every open starts fresh.
- `fault.queries.ts`: the board, `SIMILAR_UNITS_QUERY`, the report-problem, report-working and retract mutations, and their types. Times are naive Kuala Lumpur strings; `lastBrokenAt` goes back exactly as received.
- `status-labels.util.ts`: the state labels, the lines under them, button names and result messages, on the Kuala Lumpur clock.
- `lift-banner.util.ts`; `operator-contacts.ts` (phone numbers, hours and the `Line.code` to operator table: Rapid KL, KTMB, ERL; recheck them before release); `pending-send.util.ts`; `add-unit.util.ts` (checks that mirror the backend model's validators).
- Config: `environment.assetFaults.contactAddress` is the runtime config's `assetContactAddress` (build variable `ASSET_CONTACT_ADDRESS`, empty by default). A blocked account reads "This account cannot report equipment.", followed by "Questions: <address>." when it is set.

**Send flow**

1. The `clientKey` is made at the tap (`newClientKey()`: `crypto.randomUUID`, or a v4 UUID from `crypto.getRandomValues` in browsers without it). A signed-out rider's tap calls `login()` inside the click (the popup needs it), then the send waits for the session. Vote and send buttons wait until Firebase knows the session, so a signed-in rider gets no popup.
2. Before the request, the send is kept in `localStorage` (`rosak:asset-fault-pending:v1`), one per uid per station and unit (unlisted units share the key `new`). A result from the server, success or error code, removes it. Without a uid nothing is kept.
3. No answer (network failure, 20 s timeout) or a refused GraphQL request: "Not sent: …" with **Retry** and **Discard**, restored after a reload for the same account, on a row that never collapses; a kept send for a unit that has gone keeps its own block with **Discard**. Another account, or a signed-out viewer, never sees or sends it. Nothing is resent automatically. Retry reuses the input and key; "It works now" asks its question again, and a "broken" tapped over an hour ago asks "Is it still broken?". While such a question is open, **Retry** and **Discard** are hidden, and its answer acts only if that kept send is still the row's (same `clientKey`): one discarded, sent or dropped with its account meanwhile is neither sent nor discarded.
4. Sign-in that ends without a user: "Not sent: you are not signed in.", **Try again** and **Copy link** (for in-app browsers).
5. An answer is worded on the unit's status line and the board is read again; a read already in flight (the sign-in re-read, which went out before the write) is let land first, because `reload()` is ignored while a new request loads. Tallies change only from that read: nothing is optimistic.

**Report sheet** (bottom sheet below 640px, side panel from 640px)

| Step      | Title                                                     | Content                                                                                                            |
| --------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pick`    | Report at `<station>`                                     | "Which one?": lifts then escalators, problems first; **Not in this list**                                          |
| `unit`    | Report this lift as not working, or Report this escalator | The unit's row; with no open issue, the send button (an escalator names its problem). A unit that has gone says so |
| `add`     | Not in this list                                          | The add-unit form                                                                                                  |
| `similar` | Is it this one?                                           | Listed units that may be the same: **Yes, this one** or **No, a different one: send**                              |
| `sent`    | Sent                                                      | The server's words, the operator to tell, **Undo**, **Done**                                                       |

- Every open starts with an empty add-unit form and clears the last unlisted unit's answer ("Sent. …"); a "Not sent" or "not signed in" for it stays.
- **Report a problem** opens `pick` (`add` at a station with no units), a row's **Report broken** opens `unit`, and **Report a broken one** opens `add`.
- Sending the add-unit form starts sign-in inside the tap and looks for similar units meanwhile. A failed lookup counts as no match. The server makes the same check on every send that is not marked `isDifferentUnit` and answers `SIMILAR_UNIT`; that answer, to the form, Retry or **Try again** alike, opens `similar` with what was sent (details, problem and plate number).
- `sent` follows only `RECORDED` or `SENT_TO_MODERATORS`; any other answer stays on its step, worded. After an unlisted unit is added, `sent` names it by the name the board's re-read lists it under ("lift KJ: Street to ticket level") in the message to the operator and in Undo's name, or "new lift" when the re-read does not list it.
- **Trapped in a lift?** is on every step except `sent` and an escalator's `unit`.

**Accessibility**

- Each sheet step's heading takes focus. An inline question takes focus and gives it back to the button. A failed add-unit check focuses the first invalid field, opening **More details** if needed.
- Action buttons are 44px (`size="xl"`); the radio and checkbox chips are at least that tall.
- A button that would do nothing (sending, signing in, session unknown, a repeat the server would ignore) is `aria-disabled`, so it stays focusable.
- The row and send status lines are `role="status"` and exist before their text changes. A state is words, icon and colour, and a vote button's name includes its tally and unit. Each line under the vote buttons describes its own button: "Your vote, …" only the selected side, the "works" lines **It works now**, the signed-out hint and the status line both.
- While the section exists, `html` has `scroll-padding-bottom` (5.5rem plus the safe-area inset), so a focused control is not hidden under the sticky bar (WCAG 2.4.11). The bar pads its bottom by the safe-area inset too.
- The escalator toggle's `aria-controls` names the list only while the list is rendered.

**Test ids** (`data-testid`)

- Section: `station-equipment`, `equipment-checking`, `equipment-paused`, `equipment-none`, `report-broken-one`, `lift-banner` (with `data-tone`), `lift-banner-text`, `lift-banner-evidence`, `new-unit-pending`, `gone-send`, `gone-send-discard`, `lifts`, `lifts-popover`, `lifts-none`, `escalators`, `escalators-toggle`, `equipment-incomplete`, `report-bar`, `report-problem`.
- Unit row: `unit-row` (with `data-unit`), `unit-name`, `unit-hint`, `unit-state` (with `data-tone`), `unit-info`, `vote-buttons`, `vote-broken`, `vote-works`, `report-broken`, `your-vote`, `works-not-counted`, `works-needed`, `still-broken-nudge`, `signed-out-hint`, `undo`, `unit-status-line`, `retry`, `discard`, `try-again`, `copy-link`.
- Row questions: `works-question`, `works-yes`, `works-no`, `problem-question`, `problem-choice`, `problem-back`, `still-broken-question`, `still-broken-yes`, `still-broken-no`.
- Send status: `send-status`, `send-status-line`, `send-status-question`, `send-status-retry`, `send-status-discard`, `send-status-try-again`, `send-status-copy-link`.
- Sheet: `fault-sheet`, `fault-sheet-title`, `sheet-pick`, `sheet-pick-unit` (with `data-unit`), `sheet-pick-hint`, `sheet-not-listed`, `sheet-unit`, `sheet-problem`, `sheet-lift-only`, `sheet-more-toggle`, `plate-number`, `sheet-send`, `sheet-back`, `sheet-unit-gone`, `sheet-similar`, `sheet-similar-unit`, `sheet-similar-yes`, `sheet-similar-no`, `sheet-similar-back`, `sheet-sent`, `sheet-sent-text`, `sheet-undo`, `sheet-done`.
- Add unit: `add-unit`, `add-kind`, `add-level`, `add-problem`, `add-lift-only`, `add-line`, `add-platform`, `add-platform-other`, `add-entrance`, `add-entrance-other`, `add-more-toggle`, `add-more`, `add-direction`, `add-gates`, `add-floor-labels`, `add-location-hint`, `plate-number`, `add-send`.
- Operator and trapped: `operator-contact`, `operator`, `operator-whatsapp`, `operator-call`, `operator-hours`, `trapped-toggle`, `trapped-panel`, `trapped-call`.

**Specs**

- `station-equipment/station-equipment.component.spec.ts`: server against browser render, a failed read, order and collapse, the banner, empty and paused states, rows and votes, kept sends, sign-in, Undo, each server answer's words (spec 9.3: daily limit, blocked, new account, repeat, moderators told, refused Undo), the re-read on tab visible, an axe check.
- `report-sheet/report-sheet.component.spec.ts`: the pick list, lift and escalator reports, a unit that goes away, the plate number, "Not in this list" and "Is it this one?", signed-out cases.
- `data/`: `status-labels`, `lift-banner`, `operator-contacts`, `pending-send` and `add-unit` specs.
- Harness `src/testing/fault-harness.ts` (real services, HTTP answered by operation name, stub `AuthService`) and fixtures `src/testing/fault-fixtures.ts`. `scripts/generate-runtime-config.test.mjs` covers `ASSET_CONTACT_ADDRESS`.

## 🧩 Extension Points & Hooks

- **`data/station.queries.ts`** is the single GraphQL seam. A new field on the page goes into `STATION_PAGE_QUERY` with its interface; keep the route's `id` its only variable, so hydration keeps reusing the server answer.
- **`stationTaggedReports`** is the swap point for a station filter on reports: once the backend has one, a single station-filtered read replaces the aliased per-line read and this client-side filter.
- **A new station mention elsewhere:** `[routerLink]="['/station', station.id]"` on the element that shows the name, `RouterLink` in the component's `imports`, and `provideRouter([])` in its spec, with an `href` assertion.
- **A new section** reads `station()` and sits in the loaded branch of `station.page.html`, beside the others.
- **Lifts and escalators** (`features/station-faults/data/`): `fault.queries.ts` is the GraphQL contract seam, `status-labels.util.ts` the one place for state and result wording, `lift-banner.util.ts` the banner's rules, and `operator-contacts.ts` the operator table.

## 💡 Potential Feature Opportunities

- **A bounded incident history.** `calendarIncidents` has no limit argument, so `history` is the station's whole approved history. Ready once the backend adds one: request `STATION_INCIDENT_HISTORY_LIMIT` and drop the client slice.
- **Reports filtered by station.** `lineStatusReports` takes a line only, so the list is a search of each serving line's newest 10 and reaches back only a short time on a busy line (the `station.reports` metric says so). A backend station argument, or a `Station.statusReports` connection, would make it a real per-station list that can page.
- **The station names in a report row.** A line card's report rows show their stations as one truncated line of text (`report-station`); only the strip above them links to station pages. Each name as its own link needs a layout that still truncates.
- **A station index or search.** Nothing lists the stations, so the page is reached only through a station name somewhere else. A searchable list of the 226 stations at `/station` would be an entry point and would let the two metrics name an `ownerRoute`.
- **Live refresh.** The incidents and reports are read once (see Internal State). The front page board's `PollingSource` beat, or `revalidateOnReturn`, would keep In effect now current while the page stays open.
- **Nearest station, or a map.** Not ready: 191 of the 226 stations have no `location`. Fill the coordinates before building either.

## 💡 Potential AI Feature Opportunities

- **A one-line station digest.** The page already holds the inputs: the serving lines' statuses, the incidents in effect now and the reports that name the station. A model could summarise them as "KL Sentral: ERL crowded, no incident in effect", which suits a share preview or a notification. It should cite the counts it summarises, and say nothing when the data is empty.
