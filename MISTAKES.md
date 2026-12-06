# Known Defects & Traps — rosak_firebase

> Catalog of known defects, traps, and cross-component gaps so future agents don't repeat them.
> Entries are newest-first by heading date: `## [YYYY-MM-DD] Component: Title` with **Problem**,
> **Root Cause**, **Fix** (commit ref where there is one), **Prevention**. Entries sharing a root
> cause are merged (heading date = earliest; later recurrences are noted inline). Fully historical
> fixes are one-liners under `## Fixed`; per-feature "missing shared utility" findings are under
> `## Cross-Component Opportunities` (mirrors `docs/COMPONENTS.md` § Cross-Component Feature
> Opportunities). Last squashed 2026-10-21 (previous: 2026-09-28, `e3f16cd`); earlier detail:
> `git log -p -- MISTAKES.md`.

---

## [2026-12-06] station-faults: A comment said the backend sends no CORS headers for the download

**Problem**: A comment in `open-data-download.ts`, one in its spec and two component docs said the equipment download carries no CORS headers, so a script cannot read it. The backend does allow this site's origin (a script could read the body) and exposes none of the `X-Export-*` headers.
**Root Cause**: "CORS exposes none of its headers" was shortened to "no CORS headers" and written down without reading `CORS_ALLOWED_ORIGINS` and the missing `CORS_EXPOSE_HEADERS` in `rosak_backend/rosak/settings.py`.
**Fix**: Reworded in all four places (`23b46624`).
**Prevention**: State a CORS fact in two halves, read from the settings: which origins may read the body, and which response headers are exposed. A navigation to the file needs neither.

## [2026-12-06] tracker: The credit covered stop positions only, and the docs recorded that as a decision

**Problem**: A rider who switched on only a realtime layer (RapidBus KL, myBAS) saw vehicles from data.gov.my under a credits box that named only OpenStreetMap. `docs/components/tracker.md` said the realtime feeds "carry no credit here".
**Root Cause**: The credit was written for the one data set the task named (station positions) and keyed to the stops layers. Nobody checked the licence of the other feeds the page draws; data.gov.my licenses its GTFS Realtime feeds CC BY 4.0 like the static ones (taken from a reviewer's reading of its page, not re-read).
**Fix**: One credit, "Transit data: data.gov.my (CC BY 4.0)", for any stops or realtime layer, in the map box and in each such layer's info panel (`570b58fc`).
**Prevention**: Credit by data source, not by feature: for every layer a page draws, find its feed's licence. Treat "carries no credit" in a doc as a claim to verify.

## [2026-12-06] tests: Two specs passed when the behaviour broke

**Problem**: With `http://localhost:8000/operation/equipment.csv` written into `open-data-download.ts`, its spec and the finder and methodology specs still passed. With `target` and `rel` removed from both links of the data.gov.my credit, nothing failed.
**Root Cause**: The specs compared the link with `environment.backendUrl`, the same local address as the hard-coded one in the test build, so config and literal could not be told apart. No spec read the attributes that make an external link safe.
**Fix**: The download spec sets its own `environment.backendUrl` before creating the component and restores it after (`09a49745`). The credit component has a spec asserting address, `target` and `rel` of each link (`42fc65a3`).
**Prevention**: Compare a config-derived value with one the config does not hold, and put the build's value back after. Assert the attributes a link exists for. Break the code on purpose once and see the spec fail. The e2e specs cannot do the first: they build with the development configuration, whose backend URL is that same literal.

## [2026-12-06] tracker: The map showed no attribution, and a comment said it did

**Problem**: The tracker map draws OpenStreetMap-derived data (base map, railway line) and showed no credit; a comment in `tracker-map.component.ts` said the map library drew one.
**Root Cause**: Nobody checked it in a browser. The Mapbox and L7 setup here adds no attribution control.
**Fix**: The tracker shell shows the OpenStreetMap credit, and a data.gov.my credit while a stops layer is on (`f0965e55`; for realtime layers too from `570b58fc`). Mapbox's own credit is still open.
**Prevention**: Check a licence credit in a browser, with a style that names an attribution, before trusting a comment about library UI.

## [2026-12-06] tracker: A credit at a fixed offset was covered by the layer sheet bar at large text

**Problem**: A credit placed a fixed distance above the phone layer sheet sat under the bar at 320px with 200% text (the bar's top was at 512 where at most 440 was allowed).
**Root Cause**: The bar's height follows its content (its chips wrap), and a constant offset cannot follow it.
**Fix**: The sheet takes the credits through `<ng-content />` and places them above its own bar, hidden while it is expanded (`f0965e55`).
**Prevention**: Anything that must clear a content-sized bar belongs inside it. Test it at 320px with 200% text.

## [2026-12-06] station-faults: Widening a shared type broke a spec nobody had run

**Problem**: Adding `source` to `ModerationItem.asset` failed `npm run test:ci` at compile (TS2741 in `moderation.util.spec.ts`), because only the specs expected to change had been run.
**Root Cause**: A subset run does not compile the other specs that build the same type.
**Fix**: The fixture gets `source` (`e83bfd32`).
**Prevention**: After widening a shared type, run the whole `npm run test:ci` before the gate.

## [2026-12-06] station-faults: A note typed as moderators-only could become public

**Problem**: A re-read removed the "Only moderators see this note." box and **Yes** sent the claim without the typed note; a retried claim could carry that note to a unit with an open issue, where notes are public.
**Root Cause**: Who could read the note followed live state, and nothing checked it again at send.
**Fix**: The question remembers it showed the box, sends nothing when the claim can no longer take the note, and keeps the text as not sent; the server answers `CHANGED` to a note without `issueId` on an open issue (`3c0828e4`, `eb71377e`).
**Prevention**: When text is typed for a limited audience, check the audience again at send on both sides, and never drop typed text because a re-read removed its box.

## [2026-12-06] station-faults: An editable form stood beside a kept send

**Problem**: The add-unit form stayed editable while its report waited on **Retry** or **Try again**, which send the original input, so an edited note was ignored.
**Root Cause**: The listed-unit form hid itself in those states; the add-unit form did not get the same rule.
**Fix**: One rule for both (`4571acc6`).
**Prevention**: Where a button resends a stored input, show no editable copy of it.

## [2026-12-06] station: A moderator's check value was read at send, not when asked

**Problem**: A board re-read under the open **It works now** question moved the last "broken" time the send carried, so a newer report the moderator had not seen did not answer "This changed" and the issue closed.
**Root Cause**: `worksDraft` read the unit's `lastBrokenAt` at send time.
**Fix**: The question keeps the value from when it opens and the send carries it; Dismiss does the same (`9fcddf05`, `d7b25ec1`).
**Prevention**: Capture an optimistic-check value when its question or form is shown, and spec a re-read while it is open. Recurred 2026-12-06: that fix kept a fallback (`seen ?? issue.lastBrokenAt`), so a question asked with nothing open still closed an issue that arrived under it. The send now carries the captured value or none (`7852660f`); never fall back to the current value for an optimistic check.

## [2026-12-06] station: A question's chips left the screen at large text

**Problem**: At 320px and 390px with 200% text, the flag reasons, "Choose why first." and "Remove my note" ran off the screen.
**Root Cause**: A `fieldset` is never narrower than its widest content, the `lg` button does not wrap, and the timeline's dots and the note's indent narrowed the text further.
**Fix**: `min-w-0` on the fieldset, wrapping `xl` buttons, and a `@container` timeline that drops dots and indent under 16rem (`features/station-faults/note/timeline-note.component.ts`; `9769dceb`).
**Prevention**: Add each new question or chip group to `e2e/station-layout.spec.ts` and check it with `spills()` at 200% text. Recurred 2026-12-06: a **Same as…** choice's long word ran out of its button at 320px with 200% text, because the new check measured element boxes, not text (`1dc83e59`); add new screens to `e2e/station-layout.spec.ts` from the start.

## [2026-12-06] station: A read made anonymous gained viewer fields on another branch

**Problem**: One branch made **Show older issues** anonymous while another added `isMine` and `flaggedByMe` to the same query, so the merge conflicted and either side alone was wrong.
**Root Cause**: `anonymous: true` at a call site rests on the fields the query had that day, and nothing checks it later.
**Fix**: The call uses `anonymousIfNoToken` and a spec checks the token header (`2cf9704f`, `4f6b7a33`).
**Prevention**: When a query gains a viewer field, check every call that sends it with `anonymous: true`.

## [2026-12-06] station: What a re-render removes cannot announce or hold focus

**Problem**: The finder's `role="status"` node was removed when the answer landed, so a screen reader heard no result. A retry banner or the whole finder could also go with focus on it, leaving the rider on `<body>`.
**Root Cause**: The live region and the focused controls lived inside the `@if`/`@switch` branches that the answer changes.
**Fix**: One `finder-status` element outside those branches, and a focus move after the render when focus is lost (`features/station-faults/station-index/station-index.component.ts`; `4b04e4dc`, `9bd883ce`, `b549afc1`).
**Prevention**: Keep a live region outside every branch its answer changes, and test that it is the same node before and after. When a branch can remove a focused control, give focus a home and test `document.activeElement`.

## [2026-12-06] ui: Text beside an icon split words at large text

**Problem**: At 320px with 200% text a station name broke inside a word beside its chevron, and the spill check passed.
**Root Cause**: `min-w-0 wrap-anywhere` lets the text shrink to single letters instead of moving the icon.
**Fix**: `flex-wrap` on the row and `max-w-full flex-1 break-words` on the text, so the icon wraps first (`features/station-faults/station-index/finder-row.component.ts`).
**Prevention**: Layout checks that look for overflow do not see split words: use `splitWords`, or look.

## [2026-12-06] tests: A new read on the front page broke every home e2e spec

**Problem**: Adding a GraphQL operation to the front page failed all its browser specs.
**Root Cause**: The mock server fails a test on any operation nobody stubbed.
**Fix**: The mock answers `AssetFlag` "off" unless a spec stubs it.
**Prevention**: Give the mock a default answer when a read joins a page many specs load. A `gql` document runs at module load, so give a read another route needs its own file.

## [2026-12-06] station: A public read failed with the viewer's token

**Problem**: A signed-in rider whose ID token could not be refreshed saw "Couldn't load reports" although the lift states are public.
**Root Cause**: The board was read with `authenticated: true`, and the auth interceptor fails the whole request when no token can be got.
**Fix**: `authenticated: "when-possible"` (`ANONYMOUS_IF_NO_TOKEN`) sends such a read unsigned and reports the error (`5c08bfa3`).
**Prevention**: Use it for a signed read whose anonymous answer is public, never for a write.

## [2026-12-06] ui: `wrap-anywhere` on a flex item broke words in two

**Problem**: State badges read "Report/ed broken" at 320px with 200% text.
**Root Cause**: `overflow-wrap: anywhere` lowers min-content to one letter, so the flex layout shrank the text and broke inside words.
**Fix**: The text gets its own flex line (`flex-wrap`, `grow basis-0`) with `break-words` (`d091653a`).
**Prevention**: Prefer `break-words`; assert with `splitWords` (`e2e/helpers/layout.ts`) at 320px with 200% text.

## [2026-12-06] station-faults: A flag read that stalled hid the emergency help

**Problem**: On a weak signal the section, and **Trapped in a lift?** with it, never appeared.
**Root Cause**: The section waits for the flag, and an HTTP read has no time limit of its own.
**Fix**: `graphqlResource` takes a `timeout`; the flag read gives up after 8 s and counts as failed (`6dbe55f7`).
**Prevention**: Anything that holds back safety content on a request needs a time limit and a test that the request carries one.

## [2026-12-06] insiden: Editing dropped a row's other categories

**Problem**: Saving an edit of a link or incident with several categories kept only the first.
**Root Cause**: The single dropdown holds one id, and the submit sent just that one to a mutation that replaces the list.
**Fix**: Send the row's list while the shown category is unchanged (`68529764`).
**Prevention**: A control that shows part of a list must not be what the list is rebuilt from. Test an edit with two entries.

## [2026-12-06] forms: A dropdown showed the first option, not the value it held

**Problem**: Filters and edit forms showed the first option while holding another value, so a submit sent something the screen did not show.
**Root Cause**: `<select [value]>` with `@for` options: the value is set before the options exist and is not applied again.
**Fix**: `[selected]` on each option, and a placeholder for an empty or unlisted value (`5215a154`).
**Prevention**: No `[value]` on a select with `@for` options. Test with a held value that is not the first option.

## [2026-12-06] SSR: A re-read after hydration got the server's old answer

**Problem**: On cached HTML from before a switch-off, the equipment section stayed as "Reporting is paused".
**Root Cause**: Until the app is first stable, the transfer cache answers a matching request, `reload()` included.
**Fix**: Reload after `ApplicationRef.whenStable()` (`a13b60a1`).
**Prevention**: A read that must be fresh waits for stability. Test it through the built SSR server with another read held open.

## [2026-12-06] tests: Server HTML assertions depended on file order

**Problem**: A server spec failed only in some full runs.
**Root Cause**: `renderOnServer` reused the worker's `<head>`, with other specs' meta tags and CSS.
**Fix**: The render starts from an empty head (`bab4c4af`).
**Prevention**: A "does not contain" check on server HTML looks only at what that render produced (the toast styles name `--lift`).

## [2026-12-06] sentry: Development builds and test runs reported to production

**Problem**: `ng serve` and e2e builds sent envelopes through the production API's `/sentry/` tunnel; Playwright's request blocking missed the ones sent as a page unloads.
**Root Cause**: `environment.development.ts` carried the production DSN and tunnel, so that "Report a bug" worked locally.
**Fix**: No DSN or tunnel in development; `enabled` off when there is no DSN, so the server SDK cannot fall back to a `SENTRY_DSN` variable (`sentry-options.spec.ts`).
**Prevention**: A development build carries no production endpoint that writes. Test what it can send, not what it is meant to send.

## [2026-12-05] functions: The bundle never loaded, and no check noticed

**Problem**: `functions/lib` threw `app/no-app` on load, so no deploy could have passed function discovery. CI stayed green and the deploy steps were skipped for lack of WIF secrets.
**Root Cause**: `api.ts` called `admin.firestore()` at import with no `initializeApp()`, and no test imported it.
**Fix**: `initializeApp()` plus an HTTP spec that imports `index.ts` and pins the deploy manifest (`96514854`, `c04e3c00`).
**Prevention**: Keep `functions/src/api.spec.ts` importing `index.ts`. Stay on `firebase-functions/v1`: the bare import is the 2nd gen API since v6, and a 1st gen function cannot be upgraded under the same name. 1st gen runtimes stop at `nodejs22`.

## [2026-12-05] station-faults: A confirm button landed under the thumb once the buttons stacked

**Problem**: With large text, "Yes, it works" appeared where **It works now** was just tapped; in the sheet, a board re-read could also swap the two answers while the question was open.
**Root Cause**: The order was reasoned for buttons side by side, and computed from live data.
**Fix**: "No" is the upper answer when they stack and the answers stack no later than the votes (`daef1ce7`; the sheet case `a260ff8a`). The order is decided when the question opens (`98d65b91`).
**Prevention**: Test a two-tap confirm at 280 to 390 px with 130 to 200% text (`expectYesClearOfThumb` in `e2e/station-layout.spec.ts`), and keep a confirm's button order fixed while it is on screen.

## [2026-12-05] station-faults: A failed re-read left old states looking current

**Problem**: A broken lift could keep reading as working, with no warning.
**Root Cause**: `graphqlResource()` keeps the last data on failure; the loaded branch never read `hasError()`.
**Fix**: Retry banner above the kept states (`ab2a1d4b`).
**Prevention**: A view that renders resource data also renders its error.

## [2026-12-05] station-faults: An answer was off screen or unannounced

**Problem**: A tap seemed to do nothing: the answer was under the sticky bar, above the sheet's **Send**, or gone with its row.
**Root Cause**: Focus stays on the tapped control, and the row's live region leaves with the row.
**Fix**: Bring the status line into view; say "unit gone" from a region outside the list (`b221676f`, `8120013c`, `64e4669f`).
**Prevention**: For each async answer, check where it shows, and what says it if its row goes.

## [2026-12-05] station-faults: Per-viewer rows outlived the account

**Problem**: After sign-out or a switch, the next person saw the last account's answers.
**Root Cause**: Only "not-sent" rows were dropped.
**Fix**: Leaving an account drops all rows and ignores late answers (`bb9c46aa`).
**Prevention**: Clear per-viewer state as a whole; spec sign-out and switch.

## [2026-12-05] e2e: Waiting for every CSS transition hangs

**Problem**: `Promise.all(document.getAnimations().map((a) => a.finished))` timed out.
**Root Cause**: Transitions inside a closed `<details>` reach `finished` state but never resolve the promise.
**Fix**: Turn transitions off in the set-up (`8ae723e4`).
**Prevention**: Do not wait on document-wide animations.

## [2026-12-05] e2e: Playwright routing does not stop a request sent as the page unloads

**Problem**: A keepalive fetch or beacon sent on `pagehide` escapes `page.route` and `context.route`.
The development bundle's Sentry tunnel is the production API.
**Root Cause**: Routing intercepts a live page's requests; it is not containment.
**Fix**: Chromium `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost` and `--no-proxy-server`
(`71ac3d1e`).
**Prevention**: Block outside DNS in every browser run, standalone scripts and red runs included.
Write the block before the first test that opens a browser.

## [2026-12-05] ui: A fixed-height button spills its label at 200% text

**Problem**: Wrapped labels left the button (white on white when selected), and "Show older issues"
ran off a 320 px screen.
**Root Cause**: `size="xl"` was `h-11` and `whitespace-nowrap`.
**Fix**: `min-h-11`, padding and wrapping; rows of two buttons `flex-wrap` (`969860f0`).
**Prevention**: A touch target is a minimum height. `e2e/station-layout.spec.ts` checks boxes at 320
and 390 px with the root font doubled.

## [2026-12-05] ui: A rem minimum width beats a max-width at 200% text

**Problem**: The info popover ran off 320 and 390 px screens.
**Root Cause**: `min-w-56` is 448 px at 200% text, and CSS gives `min-width` priority over
`max-width`.
**Fix**: `min-w-[min(14rem,calc(100vw-2rem))]` (`5029143e`).
**Prevention**: Cap a rem minimum width with `min()` against the viewport.

## [2026-12-05] ui: A crowded flex button shrinks its icon first

**Problem**: The WhatsApp icon vanished at 320 px with 200% text.
**Root Cause**: A flex item shrinks before text wraps; adding `max-w-full` made it shrink.
**Fix**: `[&_ng-icon]:shrink-0` on the `xl` button (`50b031c0`).
**Prevention**: The layout spec now flags an icon narrower than it is tall.

## [2026-12-05] e2e: A wrong-type fixture passes, because e2e is not type-checked

**Problem**: A layout test showed "Reported broken undefined times" and passed.
**Root Cause**: A `FaultIssue` was passed where a `TimelineIssue` is needed. Nothing runs `tsc` over
`e2e/`.
**Fix**: The fixture (`01be8de0`).
**Prevention**: Type-check `e2e/` in the gate (suggested, not done).

## [2026-12-05] e2e: A page clock past the fake token's expiry breaks signed-in reads

**Problem**: A temporary spec saw a signed-in station page stall after a reload with the clock fixed.
**Root Cause**: Reproduced with the clock more than 24 h ahead: Firebase tries to refresh the fake
token, the request is blocked, and the authenticated board read fails.
**Fix**: None needed in the app.
**Prevention**: Keep a fixed clock at or before now in `loginAs` specs.

## [2026-12-05] station-faults: Trapped in a lift? was gone when the page could not load

**Problem**: A unit page that was loading, or whose read failed, showed no safety link and no way
back; a shared or alert link opened while the backend was down said only "Couldn't load this unit.",
and that page is cached at the edge. The station page's failure state had the same gap.
**Root Cause**: Content that needs no data sat inside the branch for loaded data.
**Fix**: Both stand outside the branches, from the route's id (`41e1cb33`).
**Prevention**: Keep safety content outside data branches, and spec the loading and failed states of
any page that carries it, including the server render.

## [2026-12-05] station-faults: a send in flight said "Not sent", and answers reached the wrong viewer

**Problem**: Opening another page while a vote was being sent showed "Not sent", even after it
succeeded. After a sign-out or account switch mid-send, the next viewer saw the previous tap's "Not
sent" and Retry.
**Root Cause**: The kept entry in storage is written before the request, and was the only record
other pages had: it cannot tell "on its way" from "failed". The answer was applied without asking who
was signed in.
**Fix**: A root-wide map of sends in flight, and an account check before wording the answer
(`387c0f9b`, `61f168ac`). The repeat fix then added a wait between check and message; the check moved
after it (`9ca20243`).
**Prevention**: A write that outlives its page needs an app-wide "in flight" record. Check the viewer
after the last `await` before showing anything, and again whenever an `await` is added.

## [2026-12-05] station-faults: older issues kept ghosts, crossed units and lost focus

**Problem**: A withdrawn issue stayed listed; the next unit sat on "Loading…" and showed the last
one's failure; the failure line might not be announced; the last page dropped focus to `<body>`.
**Root Cause**: Old pages were merged with a fresh first page without dropping what it proved gone;
loading and error state were not keyed by unit; the live region was `empty:hidden`; the button was
removed with nothing taking its focus.
**Fix**: `50016a33`, `104a4607`, `a85fae9f`, `0c0651db`.
**Prevention**: Key everything per unit when a page is reused. A live region exists (`sr-only`)
before its text. A merge with a fresh server page states what that page disproves.

## [2026-12-05] station-faults: focus fell to the page body when a control removed itself

**Problem**: Undo, "It works now", Retry, Done and a unit going away left keyboard and screen reader
users on `<body>`, often with nothing announced.
**Root Cause**: A re-read replaces the controls, and nothing owned focus afterwards. The sheet gives
focus back only to an opener that is still there.
**Fix**: Each host names where focus goes, only when it is lost (`c76be4f0`, `c0cfc34b`, `19742391`,
`19f638fa`, `a75fd2b0`).
**Prevention**: For every control an action can remove, name the element that takes focus and assert
`document.activeElement`. Treat only `<body>` or an `inert` panel as lost.

## [2026-12-05] station-faults: answers acted on views that were gone

**Problem**: NG0953 warnings after a row left the board, and NG0911 errors (an unhandled rejection)
when the page was left before an answer.
**Root Cause**: Promise callbacks outlive the component that started them.
**Fix**: `09f73d48`, `c53cc088`, `c0cfc34b`.
**Prevention**: A `.then` that emits or calls `afterNextRender` checks `DestroyRef.destroyed` first.

## [2026-12-05] station-faults: the unit page missed what the station page did

**Problem**: No Discard for a kept send on a gone unit, and no operator contact until reports loaded.
**Root Cause**: A second host of the same state was built without walking the first host's rules.
**Fix**: `8bac8fed`, `7261f72d`.
**Prevention**: When a second page hosts the same state, carry over each of the first page's specs.

## [2026-12-05] station-faults: "Lift" twice, and a repeat without its age

**Problem**: Units the backend names "Lift, entrance D" read "Lift · Lift, …". A repeat from a stale
page did not say how long ago.
**Root Cause**: The web added a class word without checking how the backend builds names, and worded
the repeat from the board read before the send.
**Fix**: `d22ab715`, `62f4a02a`.
**Prevention**: Check `operation/unit_names.py` before adding words around a unit's name. Word an
answer that depends on server state after reading that state again.

## [2026-12-05] station-faults: three specs passed on broken code

**Problem**: Specs for "the viewer's own side", "each opening its own list" and "dots are decoration"
passed with the behaviour broken.
**Root Cause**: The assertions did not tell right from wrong.
**Fix**: `f8ab40c6`.
**Prevention**: Break the code once and watch each new assertion fail.

## [2026-12-05] station-faults: the unit page kept a signed-out viewer's vote

**Problem**: After a sign-out or an account change, the unit page's row still showed the previous
viewer's side (`aria-pressed`) and Undo until the re-read landed, and kept them when the re-read
failed. The station page did not have this bug.
**Root Cause**: The page passed `actions.board.data().unitBoard[0]` to the row. The service's
`units()` passes the board through `withoutViewer` while it belongs to an earlier viewer; the raw
board does not.
**Fix**: The row takes `actions.units()[0]`. The timeline, which is the same for everyone, still
reads the board. (`8b7e6402`)
**Prevention**: Any page that binds `FaultActionsService` renders rows from `units()`, never from
`board.data()`. Copy the station page's sign-out and account-change specs with it.

## [2026-12-05] station-faults: graphqlResource reload() is ignored while a new request loads

**Problem**: After a signed-out rider tapped a vote, signed in and the write was answered, the row
could keep the old tally with no selected side and no Undo.
**Root Cause**: Signing in changes the board's request (a new viewer), so a re-read starts before
the write. `refresh()` called `board.reload()`, which returns false and does nothing while a new
request is loading; the only read was the one that left before the write.
**Fix**: `refresh()` waits for the in-flight read and reads again when `reload()` is refused
(`74b26a2a`).
**Prevention**: Check `reload()`'s return value; a read that must follow a write cannot rely on a read
that started before it.

## [2026-12-05] station-faults: a question's answer sent a discarded or another account's tap

**Problem**: Retry and Discard stayed on screen under "It works now?" / "Is it still broken?".
Discard then "Yes" sent the discarded tap; after an account change, "Yes" would send the old
account's tap as the new account.
**Root Cause**: The confirm handlers used the pending send captured when the question opened and did
not check that it was still the row's.
**Fix**: Hide Retry, Discard and Try again while a question is open; act only when the row's kept
send has the same `clientKey` (`2d9509c7`).
**Prevention**: An answer to a question about a kept send re-reads the current state before writing.

## [2026-12-05] station-faults: the previous viewer's side and Undo outlived sign-out

**Problem**: After sign-out or an account change, the board on screen kept the previous viewer's
selected side, Undo and moderator buttons until the re-read landed, and for good if it failed.
**Root Cause**: The resource keeps the last good payload while the new request loads.
**Fix**: The service strips viewer fields and moderator rights from the board kept from the previous
viewer (`55b33090`).
**Prevention**: Per-viewer fields in a kept payload must be dropped when the viewer changes.

## [2026-12-05] station-faults: kept "Not sent" hidden or lost

**Problem**: After a reload, a kept "Not sent" on a quiet escalator was folded away, and a kept send
for a unit no longer listed never showed and stayed in local storage.
**Root Cause**: The fold looked only at the unit's code; kept sends were shown only on rows.
**Fix**: Units with a row state never fold; gone units' kept sends get their own block with Discard
(`13cbe0e4`, `2ab8fd07`).
**Prevention**: Every kept send needs a visible place on screen, whatever the board says.

## [2026-12-05] station-faults: crypto.randomUUID missing in old in-app browsers

**Problem**: In browsers without `crypto.randomUUID` (older engines, such as old in-app browsers), a
vote tap threw and nothing was sent or kept.
**Root Cause**: The client key was made with `crypto.randomUUID()` alone.
**Fix**: `newClientKey()` falls back to a v4 UUID from `crypto.getRandomValues` (`c854bac0`).
**Prevention**: Check newer Web APIs before calling them in code that runs inside in-app browsers.

## [2026-12-05] station-faults: a kept "Not sent" tap outlived its account

**Problem**: A tap that failed to send is kept per account in `localStorage` and shown as "Not sent. Retry · Discard". After a sign-out or an account switch the row stayed, and Retry would have sent one rider's tap as another's.
**Root Cause**: The restore effect of `FaultActionsService` added the signed-in account's kept rows but never removed rows when the viewer changed, and no spec switched accounts. Found before release by a review of the code.
**Fix**: Rows keyed by the viewer are cleared and re-read when the viewer changes (`1c0fa6fc`), with a spec that switches accounts.
**Prevention**: State keyed by a viewer (rows, drafts, kept sends) must be cleared or re-read when the viewer changes; write the account-switch spec with the feature.

## [2026-12-05] home/line-status: the line status sheet hid its lower fields from a phone

**Problem**: On a phone (375x667, 320x568) and on a phone on its side (844x390), the line status sheet showed its header, status chips and Submit, but Delay, Notes, the station search and the station list sat below the body's edge where no swipe could reach them, and the station list was squeezed to an empty sliver (axe flagged it as `scrollable-region-focusable`, which was baselined instead of fixed). A long line name made it worse, and signed out the log in box touched "Line status" with no gap.
**Root Cause**: To let the station list fill a desktop panel, the sheet set `HlmSheetBody [scrollable]="false"`, which made the body `overflow-hidden` and a flex column, and gave the form and the list `min-h-0` so they could shrink to make room. That only works when everything fits: on a short screen the body clipped what did not fit instead of scrolling, and `min-h-0` let the list shrink to nothing first. The specs checked classes, and the layout was only looked at on a desktop.
**Fix**: The sheet body always scrolls (the `scrollable` input is removed). The line status body is a scrolling flex column, the form has no `min-h-0`, and the list grows above an 8rem floor (`grow shrink-0 basis-32`), so it fills a desktop panel and a phone scrolls the body instead (`789f3e84`).
**Prevention**: A body that cannot scroll hides fields on some screen; to make a list fill a panel, give it a floor and let its parent scroll, never `min-h-0` with `overflow-hidden`. Check a sheet at 320x568 and 844x390 as well as a desktop, with the longest names the data has, by reaching each field with touch (`e2e/sheet-layout.spec.ts` swipes with CDP touch events: Playwright's `synthesizeScrollGesture` does not scroll in headless Chromium). When axe flags a layout rule, fix it rather than baseline it.

## [2026-12-05] core/upload: a photo the server refused for good was sent again every second, forever

**Problem**: The upload queue put every failed photo back on the queue, whatever the answer. Once the backend answered 404 for a photo whose incident or spotting had been deleted, and nginx 413 for a file over its limit, such a photo was posted again every second for as long as the tab stayed open, and again after every reload (its IndexedDB record was never deleted), spending the rider's mobile data on an upload that could never succeed.
**Root Cause**: The queue kept the old app's "retry everything, no limit" rule, and the specs mocked `HttpClient.post`, so no spec ever produced a real `HttpErrorResponse` with a status to tell a permanent refusal from a dropped connection.
**Fix**: The upload view's 404 (no body) and nginx's 413 are final: the photo leaves the queue and IndexedDB, the counts drop as for a sent photo, and the batch toasts "Photo not sent" once per reason. Other answers still retry, a 404 with a page included, so a misrouted `/upload/` cannot empty the queue (`e3d2161a`, `72aecbd0`, `d93142fb`).
**Prevention**: When the backend gains a status for "this will never work", the client's retry rule must learn it in the same change. Treat only the answer the view itself sends as final, and test HTTP callers through `provideHttpClientTesting` with the statuses and bodies the server really sends. The bounded retry with backoff (audit F045) is still open: any other permanent answer (a 400, say) still retries forever.

## [2026-12-05] core/offline: an old build's tab could make a new tab drop a valid saved report

**Problem**: A rider with one tab on the previous build and one on the new build could lose a saved line status report. The new tab saved it under `rosak:report-outbox:v1` with `stationIdsVersion: 2`; the old tab, on its next change, rewrote the whole list keeping only the fields it knew, so the entry lost its version. The new tab then read it as holding `StationLine` ids and dropped it with "The station list changed in an app update".
**Root Cause**: A versioned field was added to a list that another build also rewrites whole. The version lived inside the entries, where the older writer could erase it, instead of in the storage key, which the older writer never touches.
**Fix**: The outbox is written under `rosak:report-outbox:v2`; v1 is read as well, its entries are the old build's (with stations: dropped with the existing toast; without: sent), and the next save moves them to v2, removing v1 only once v2 holds them (`cd67c1ff`).
**Prevention**: When the meaning of stored data changes and an older build may still be open in another tab, bump the storage key, not only a field inside the value. Read the old key for migration, never write it again.

## [2026-12-05] ui/sheet: the shared sheet was not a dialog for screen readers or keyboards (F029)

**Problem**: An open `HlmSheet` had no `role="dialog"`, no `aria-modal` and no name, so a screen reader read it as part of the page behind. Focus did not return to the control that opened it, and most sheets had no Close button a keyboard could reach; each consumer added its own X, or none. The line-alert bell patched its own dialog role on top.
**Root Cause**: The primitive was built for visuals (slide-in panel, scrim, focus trap) and left semantics and focus return to each consumer, which repeated or skipped them.
**Fix**: The sheet sets the dialog role, `aria-modal` and `aria-labelledby` (from `hlmSheetTitle`) while open, renders one Close button, and records the opener at open and focuses it on close, past a sheet that handed over to another (`f198dbf2`). The Close button sits last in the DOM: placed first, the trap's auto-capture moved focus off the Line field the spotting form focuses, and the combobox's 100 ms blur timer then shut the list the next click opened (caught by `e2e/spotting-report.spec.ts` before landing, `723164ae`).
**Prevention**: Put dialog semantics and focus return in the primitive, never in consumers. Anything added to the top of a focus-trapped panel changes where focus lands on open, so put it after the content. `ui/sheet/sheet.spec.ts` fails for a sheet whose heading lacks `hlmSheetTitle` or whose Close comes first; `e2e/sheet-dialog.spec.ts` walks two sheets by keyboard.

## [2026-12-05] theme: destructive tint text and form-control borders failed WCAG AA (F055, F455)

**Problem**: Red text on its own tint (destructive badge, destructive button, error box) measured 3.88:1 to 3.98:1 in light, under 4.5:1. Input, select and checkbox borders measured 1.3:1 to 1.6:1 in both themes, under the 3:1 a control's boundary needs. The home "Updated" label was 3.2:1.
**Root Cause**: The accent colour `--destructive` was reused as the text colour on its own 10 to 20 percent tint, which darkens the ground in light mode. `--input` was tuned to look like the decorative `--border`. No spec measured token pairs, and axe skips contrast for `oklch()` colours.
**Fix**: New `--destructive-foreground` for tint text, a darker `--input` in both themes, `text-green-700` on the light "Updated" label (`4cb89b31`).
**Prevention**: `ui/theme-contrast.spec.ts` converts the tokens in `styles.css` and fails any pair under its limit in either theme. Text on a `bg-X/N` tint uses `text-X-foreground`, never `text-X`.

## [2026-12-05] ui: focus rings drawn at half strength (F159)

**Problem**: Focus rings used `ring-ring/50` (and `outline-ring/50`, `ring-destructive/20` on invalid fields), about 2.1:1 against the page in both themes, under the 3:1 a focus indicator needs. Keyboard users could lose track of focus.
**Root Cause**: The shadcn defaults soften the ring for looks, and 42 call sites copied the class string.
**Fix**: Full-strength `ring-ring`, `ring-destructive` and `outline-ring` everywhere (`3dcb00b0`).
**Prevention**: `ui/theme-contrast.spec.ts` fails for any translucent focus ring utility in `src/app` or `styles.css`, and checks `--ring` against every surface.

## [2026-12-05] ui/input: fields under 16px made iOS Safari zoom the page (F158)

**Problem**: Inputs, selects and the combobox used 14px text, and some call sites shrank them to 12px. iOS Safari zooms into a focused field under 16px and often stays zoomed, so forms on phones jumped and clipped.
**Root Cause**: The primitives copied shadcn's `text-sm` desktop density, and consumers added `text-xs` for compact rows.
**Fix**: The primitives draw `text-base` (16px) at every width; the shrinking overrides are removed (`189b3ede`).
**Prevention**: `ui/input/input.spec.ts` checks the primitives and scans templates for a field with a class under 16px.

## [2026-12-05] home/line status sheet: reports named the wrong stations (`StationLine` ids sent as `Station` ids)

**Problem**: The sheet filled "Stations affected" from spotting's `STATION_LINES_QUERY`, so `submitLineStatusReport` got `StationLine` ids in `stationIds`. Both are integers: a report attached to whichever station had that number, or the save failed. On the local data the Monorail's two sets of ids nearly coincide and the Kelana Jaya Line's do not, so on some lines the reports looked right.
**Root Cause**: A read was reused for its labels by a second mutation that takes a different kind of id (`addEvent` maps `StationLine` ids to stations; `submitLineStatusReport` takes `Station` ids). `ID` carries no type, and the specs mocked the response, so any id passed.
**Fix**: The sheet reads `stations` filtered by line (`LINE_STATUS_STATIONS_QUERY`). Drafts and outbox entries are versioned so that older station selections are discarded, never sent (`25c91f63`).
**Prevention**: Before reusing a read for a mutation's ids, check in the backend which model that argument means. Version anything the browser saves that holds ids, because a change in their meaning cannot be read off the values.

## [2026-11-14] GraphQL documents: specs that read a document by its line layout broke when the documents were minified (F349)

**Problem**: Four specs found a document's fields by splitting its text on newlines and keeping one bare name per line, and two more dropped `#` lines before scanning. A leak check in `home.store.spec.ts` named a stray request by `query.split("\n")[1]`. Writing the documents with `gql` (F349) put each on one line, so the scanners read an empty selection and the leak check read `undefined`.
**Root Cause**: The specs assumed the layout of the source literal, not the document's structure.
**Fix**: Selections are read with `selectedUnder` (`src/testing/graphql-selection.ts`), including in the two specs that kept their own brace scanners (`5cface9c`, `94f60d07`), and the leak check names the operation with a regex (`34ea8cf5`).
**Prevention**: Read a document's selection with a parser, never from its text layout. Write new documents with `gql`; `documents.spec.ts` fails for a document literal written without it (`8bb753ba`).

## [2026-11-14] SSR server: HTML and JavaScript left the origin uncompressed, and only `/` had an edge-cache policy (F122, F123)

**Problem**: Production answered `GET /` and the main script with no `content-encoding` (2026-10-24: `main-7FWHKD45.js`, `content-length: 295683`). Cloud Run's request log of 2026-11-12 (build 2026-10-07) shows identity responses of 557 kB for `/` and 215 to 258 kB for `/spotting/<line>/vehicle/<id>`, each rendered per request (`/` 2.6 to 3.8 s, vehicle pages 1.9 to 2.6 s at the instance).
**Root Cause**: `server.ts` had no compression middleware and App Hosting's front end adds none. The cache helper matched the path `/` only, a rule meant to keep authenticated routes out, although every authenticated route is `RenderMode.Client`.
**Fix**: F122 (`206a309f`): `app.use(compression())` before the GTFS proxy, `express.static` and the SSR handler. F123 (`9fd5ecf1`): `ssrCacheControl()` reads a path-to-policy table (`/` 20 s + 60 s stale; `/methodology` 600 s + 3600 s; `/gallery`, `/insiden/**`, `/spotting/**`, `/station/:id` 30 s + 300 s; `/about`, `/gdpr` 600 s). Local build on staging `46b72d5b` plus the branch: `/` 155,500 B to 24,815 B (brotli), main script 141,498 B to 45,693 B (gzip), tracker map chunk 2.27 MB to 569 kB (brotli).
**Prevention**: Check encoding with a GET (`curl -s -D - -o /dev/null -H 'Accept-Encoding: gzip' <url>`): `compression()` never compresses a HEAD. A route joins the cache table only if its server render is the same for every visitor (the server renders logged out; anything per-viewer stays `RenderMode.Client`) and gets a spec row. The status guard sees only the HTTP status: a GraphQL-backed page that shows a failed read with a 200 (gallery, insiden, spotting, station) is cached with its error state for 30 s plus up to 300 s stale; `publicDocResource` answers 503 on a failed server read, and the other pages should copy that. `/methodology` is cached 600 s + 3600 s because it is static copy: drop the row or move it to the 30 s policy when its sources section fetches `dataSources`, or the edge serves stale provenance for up to 70 minutes. `/tracker` is server-rendered and deliberately has no row yet. After a rollout check the `age` header of `/methodology` and that a GET without `Accept-Encoding` gets no `content-encoding` (does the CDN honour `Vary`, does a rollout purge it); neither was checked, and production still runs build 2026-10-07-001.

## [2026-11-14] core/analytics: a background SDK fetch that failed raised the new-version toast on a page that rendered fine (F555)

**Problem**: Moving the Firebase Analytics SDK out of the first-load bundle (F555) made it background `import()` fetches at idle. An unhandled "Failed to fetch dynamically imported module" from one of them reaches `NewVersionService.listenForStaleChunkFailures`, which shows "You're offline" or "This page couldn't load", or lights the update button.
**Root Cause**: `NewVersionService` treats every unhandled chunk-load rejection as a stale chunk, and a fetch no user action awaits has no other handler.
**Fix**: `8cbf0656`: `AnalyticsService.start()` catches, drops the `page_view` queue and calls `Sentry.captureException(error)`. It does not rethrow and does not go through the `ErrorHandler` (`AppErrorHandler` routes chunk errors to the toast too). A spec in `analytics.service.spec.ts` pins it. Checked in headless Chromium with the analytics chunk request aborted: no toast, no page error.
**Prevention**: An `import()` that no user action awaits catches its own error and reports it to Sentry. `main.ts`'s Replay load stays an unhandled rejection on purpose, so it has the same exposure: give it the same catch if the toast shows up in Sentry.

## [2026-11-14] build/bundle: a root `provide*()` in `app.config.ts` is a static import, and the guard followed only relative imports (F120)

**Problem**: `provideMarkdown()` and the `ng-recaptcha-2` providers kept `ngx-markdown`, `marked`, `ng-recaptcha-2` and `@angular/forms` in `main` for every route: 99,444 B of initial JS on disk, and the Initial total was 828.55 kB.
**Root Cause**: A provider in the root config imports its whole chain. The 2026-10-22 guard in `app.routes.spec.ts` followed only relative imports, so it never saw a package that a root provider pulls in.
**Fix**: `42301496` provides markdown on `IncidentCardComponent`, and `d1e7b247` provides reCAPTCHA on the console `spotting` route. `1ff1c5f6` adds a second describe to `app.routes.spec.ts` that fails when a file `eagerSourceFiles()` returns imports `ngx-markdown`, `marked`, `ng-recaptcha-2` or `@angular/forms` (static, side-effect or re-export; `import type` is skipped, and the check runs against a real import line). Side-effect imports of all four in `app.config.ts` make it fail, naming the file. The Initial total went from 828.55 kB to 729.10 kB, and no route got larger.
**Prevention**: Provide a library where it is used, preferably in a lazy route's `providers`. The guard reads app source only, so it cannot see a package imported by another package: check `dist/web/browser-stats.json` after adding a dependency to the eager graph. Open follow-up (`docs/COMPONENTS.md` -> Next candidates 3): `ConsolePage`'s `ng-recaptcha-2` duplicates the root `RecaptchaService`, and moving the console to it would stop `/console/links` loading the 38.59 kB forms chunk.

## [2026-11-14] build/defer: a `@defer` trigger in a lazy route still costs initial bundle (F218)

**Problem**: `@defer (on viewport)` on the lazy line-overview page raised the `ng build` Initial total by 1.66 kB, and `@defer (on idle)` by 0.20 kB (local builds on `5a4a9dbb`, one config).
**Root Cause**: The trigger runtime lives in the Angular core chunk, which is initial. The first use of a trigger type anywhere pulls its runtime in (277.70 kB to 277.87 kB for `on idle`, to 279.30 kB for `on viewport`).
**Fix**: `on idle` only (`d15c5f77`).
**Prevention**: Compare the Initial total when a template first uses a new `@defer` trigger type.

## [2026-11-14] build/lazy: a lazy chunk saves parse time, not bytes, for a visitor with the service worker (F574)

**Problem**: Loading `jszip` and `papaparse` with `import()` was first described as a download saving ("papaparse is not downloaded unless Stops is used").
**Root Cause**: The `app` asset group in `ngsw-config.json` (`installMode` prefetch, `/*.js`) downloads every hashed `.js` chunk in the background, lazy ones included.
**Fix**: `b60ac326` keeps the lazy imports and records the correction in `docs/components/tracker.md` and the commit message. `tracker-shell-page` went from 362,661 B to 246,459 B raw (-116,202 B), so there is less to parse, not less to download.
**Prevention**: Quote a lazy chunk as parse time and first-load JS. A byte saving holds only for a visitor without the worker, or for a chunk the worker does not prefetch.

## [2026-11-14] build/chunks: a failed dynamic import is retried by a later `import()` in Chromium 156 (F065)

**Problem**: The first F065 fix and one reviewer reasoned that a failed dynamic import stays failed, so a hover preload that fails would break the click that follows.
**Root Cause**: The reasoning was a guess. In Chromium 156 a later `import()` of the same specifier retries a failed fetch (checked).
**Fix**: The "stays failed" reasoning is dropped from the code comment, the docs and the F065 commit message before landing (`bc38b070`, `50f94b37`, `2dfebb01`).
**Prevention**: Do not design around a failed import staying failed. Other engines are unchecked. Angular's `@defer` is a different layer: it caches a failed dependency for the life of the app (see the 2026-11-14 `home` entry on `@error`).

## [2026-11-14] SSR/hydration: incremental hydration is already on in Angular 22, so `withIncrementalHydration()` does nothing (F201, F540)

**Problem**: The audit said incremental hydration was not enabled and had to be added with `withIncrementalHydration()`.
**Root Cause**: That held up to Angular 21. Since v22.0.0, `provideClientHydration()` enables incremental hydration and event replay unless `withNoIncrementalHydration()` is passed, and `withIncrementalHydration()` is deprecated. A run of the installed 22.2.3 shows `provideClientHydration()` returning 7 more providers than `provideClientHydration(withNoIncrementalHydration())`.
**Fix**: None needed. `docs/COMPONENTS.md` -> Hydration records the sources and the numbers (`9942c6fc`).
**Prevention**: A `hydrate` trigger needs no config change. The first one adds about 6.62 kB to the initial JS of every route (828.55 kB to 835.17 kB), and on a closed-sheet `@defer` it would server-render the form and its reads again. Measure it against that cost before you add one.

## [2026-11-14] testing/hydration: a production build reports no NG0500 or NG0502, so a clean production console proves nothing (F051, F218)

**Problem**: A pass reported "No NG05xx errors" from a production build and Chromium, and that proved nothing about hydration.
**Root Cause**: Angular's hydration validators (`validateMatchingNode`, `validateNodeExists`) are called as `ngDevMode && ...`, so only a development build reports a mismatch.
**Fix**: The F051 and F218 hydration checks ran on a development build: `npx ng build --configuration development`, `NG_ALLOWED_HOSTS=localhost PORT=43xx node dist/web/server/server.mjs`, then the page in headless Chromium with the API's CORS handled by a route. A healthy page logs `Angular hydrated N component(s) and M node(s), K component(s) were skipped`, and a mismatch logs NG05xx.
**Prevention**: For any change to what the server renders, add a `renderOnServer()` spec that asserts `reparsedBody(html) === sentBody(html)`, and do the development-build browser pass once. A `DOMParser` check on the server HTML cannot see a nested `<p>` split either (see the `gdpr/SSR` entry).

## [2026-11-14] gdpr/SSR: a `<p [innerHTML]>` around admin HTML that holds `<p>`s fails hydration (NG0500) (F244)

**Problem**: After `/gdpr` moved to `RenderMode.Server`, Chromium threw NG0500 during hydration.
**Root Cause**: The document's `definition` starts with `<p>`. The server serialises `<p class=..><p>...</p></p>`, and the browser parser closes the outer `<p>` at the inner one, so the hydrated DOM no longer matches the template. A jsdom `TestBed` spec sets `innerHTML` as a property and never re-parses it, so a spec on the template DOM misses the browser's split. A `DOMParser` `querySelector('p p')` on the server HTML also finds nothing, because the parser has already split it.
**Fix**: `9a1ee04f`: both hosts are `<div>`. `aeeb5195` adds server specs that render the real pages and compare `reparsedBody(html)` (what a browser parser rebuilds) with `sentBody(html)`.
**Prevention**: Host admin or CMS `innerHTML` in an element that may hold block content (`div`), never in `p`, `span` or `a`. On any newly server-rendered route, add the content to a `renderOnServer` spec and check a real browser console for NG05xx, on a development build (see the `testing/hydration` entry).

## [2026-11-14] about/layout: a skeleton's `min-height` does not cover a client navigation's first frame (F290)

**Problem**: With `min-h-screen` on the skeleton, a client navigation to `/about` still measured CLS 0.064.
**Root Cause**: Angular paints a lazy route's static template (the title row and the footer) one frame before the first update renders its `@if` blocks, so the footer showed at the bottom of the viewport and then jumped.
**Fix**: `8ef50e41` puts the floor on `<main>`, which exists in the creation pass. After a client navigation the layout shift is 0 on `/about` and 0.0008 on `/gdpr` (mobile 390x844).
**Prevention**: Put a reserved height on an element that exists in the creation pass, and measure the client navigation itself (`pushState` plus `popstate`, so the shift is not excluded as recent input).

## [2026-11-14] tracker/bundle: the `@antv/l7` barrel bundled MapLibre GL next to Mapbox GL (F272)

**Problem**: The tracker chunk carried `maplibre-gl` (about 0.99 MB raw) that the page never runs.
**Root Cause**: `@antv/l7` has `sideEffects: true` and `export *`s `@antv/l7-maps`, whose index imports every adapter, so one import from the barrel keeps all of them even if Mapbox comes from a subpath.
**Fix**: `dae6822c` imports per package and takes Mapbox from `@antv/l7-maps/mapbox`. `892f4cb1` makes `test-hygiene.spec.ts` fail the suite on a static, side-effect or dynamic import of the barrel outside comments and specs. One staging chunk of 3.71 MB | 677.14 kB became `tracker-map-component` 2.27 MB plus `tracker-shell-page` 362.63 kB.
**Prevention**: Never import `@antv/l7`. After touching L7 imports, grep the built browser JS for `maplibre`.

## [2026-11-14] tracker/popups: tracking L7's `show` and `hide` events lost tap-opened popups and revived hidden ones (F600)

**Problem**: Tracking `show` and `hide` lost tap-opened popups, because a tap emits `open` and the next poll's `close()` shut them. It also revived popups the rider had hidden with the X, because the poll's `setOptions()` flipped `isShow` back and emitted `show`.
**Root Cause**: In L7 2.29.1, `addTo()` emits `open` and `remove()` emits `close`. `show` and `hide` fire only when `isShow` flips. `isShow` starts true, and the close button calls `hide()` (`isShow` false, the popup still open). `show()` is a no-op when already shown, and `setOptions()`, `setLnglat()` (`Marker.setLnglat` calls it on every poll) and `setHTML()` / `setDOMContent()` all call `show()`.
**Fix**: `7c0c18aa` reads `popup.isOpen() && popup.getIsShow()` before `MarkerLayer.clear()`, reopens those popups with `marker.openPopup()`, and builds the content in the `open` handler. `bcc36551` makes the unit spec's fakes follow the 2.29.1 contract, and `ef687f72` adds an e2e test that an open vehicle popup survives a refresh.
**Prevention**: `isShow` is only meaningful before the next redraw, because `Marker.setLnglat` shows a popup again. `isOpen()` is what keeps a hidden, redrawn popup closed at the poll after. Never call `setOptions` or `setHTML` on a popup nobody has open.

## [2026-11-14] styles/L7: `styles.css` said L7's CSS was "never wired in anywhere else", but the library injects it (F448)

**Problem**: `src/styles.css` imported two L7 stylesheets globally, and its comment said the CSS was never wired in anywhere else. The import was a second copy.
**Root Cause**: `@antv/l7-component` injects its compiled CSS into `<head>` when its module loads, and `@antv/l7-map`'s sheet styles nothing in a Mapbox-backed scene.
**Fix**: `3fae4314` removes the imports and the `.l7-popup-*` and `.l7-control-logo` overrides from `styles.css`. The overrides ship in `TrackerMapComponent`'s `ViewEncapsulation.None` styles. The global styles went from 97.02 kB to 82.08 kB.
**Prevention**: Before you import a library's CSS globally, walk `document.styleSheets` on the page to see whether its JS already injects it.

## [2026-11-14] tracker/realtime: a hidden tab kept polling every feed, and every poll paid a redirect (F121)

**Problem**: With the tab hidden, every applied feed kept fetching and decoding, and each `RtSource` ran a 100 ms `setInterval`. Every poll also paid a 301 hop, because the endpoints had no trailing slash.
**Root Cause**: `RtSource` was written before `PollingSource` learnt `visibilitychange`. The endpoints omitted the slash that `api.data.gov.my` redirects to.
**Fix**: `97d303f5`: `RtSource` follows `visibilitychange` (timers cleared, deadline kept, one catch-up fetch on return) and ticks once a second only while a poll is scheduled. `371ea966`: all 22 endpoints use the canonical trailing-slash form, and `layer-config.spec.ts` pins it. With the tab forced hidden for 25 s, feed requests went from 12 to 0 and ring DOM mutations from 23 per second to 0.
**Prevention**: A timer that exists only for display must stop with the display. Check an endpoint's canonical form with `curl -sI`: the slashless forms answer 301, and the canonical realtime ones answer 200.

## [2026-11-14] tracker/status-card: a breakpoint class hides a component but does not stop it (F273)

**Problem**: `/tracker` built `StatusCardComponent` and `MobileLayerSheetComponent` together and let a CSS class hide one of them. On a phone, the hidden desktop checklist re-rendered its rings ten times a second per feed.
**Root Cause**: `hidden sm:flex` hides a component but does not stop it. The obvious switch, a mobile default on the server, would drop the desktop card from the server HTML and pop it in after hydration on every desktop visit.
**Fix**: `03d1bcd8`: each host builds its layer UI only while it is on screen, behind an `@if` on `injectIsDesktopLayout()`. That signal is `null` until `afterNextRender` measures `(min-width: 40rem)`, and while it is `null` (the server, and hydration) both hosts build, so the first client render equals the server HTML. `layer-hosts.server.spec.ts` pins that. On a phone with the sheet closed, rings went from 6 to 0 and DOM nodes from 499 to 230.
**Prevention**: A breakpoint class is not a render switch. Start a viewport-dependent `@if` pair at `null` (both branches build) and measure in `afterNextRender`, pinned by a `renderApplication` spec, instead of `ngSkipHydration` or a mobile default that pops the desktop UI in. The cost is one hydration of the unneeded host on a phone, which was not timed.

## [2026-11-14] spotting/keep-alive: path-shape predicates made every retained page react to its siblings (F136)

**Problem**: `revalidateOnReturn(isSpottingDetailsRoute, ...)` and the situasi and insiden poll guards accepted any line, so each page kept by `ReusableRouteStrategy` (its router subscription stays alive while it is detached) was told to reload whenever any page of its kind was shown.
**Root Cause**: The predicates matched the URL shape only. Measured in a browser on staging `0e24d66b`, this sent no hidden request, because a detached page's own resource effects do not run and `reload()` only queues. The danger is a read that outlives the view, such as one held by a root store.
**Fix**: `94897539`: `lineRouteOf`, `detailsRouteOf` and `vehicleRouteOf` compare the URL with the instance's own ids. `37895ec9` pins them at the overview and situasi call sites with two retained pages behind the real router.
**Prevention**: A `revalidateOnReturn` hook or a poll guard must use an instance-aware predicate, and a read held in a root store must never be refreshed by a page that is not shown. Spec it with two retained pages through the real router, as the overview and situasi specs do.

## [2026-11-14] spotting/data: a per-key resource store must build its resources in the root injector under `untracked()` (F261)

**Problem**: `SpottingFleetStore.forLine(lineId)` is read from `computed()` and `effect()`, and a resource owns an effect. Angular refuses to create an effect inside a `computed()` or inside another effect.
**Root Cause**: A resource created inside a reactive context creates its effect in that context.
**Fix**: `9df73b04`: the store builds each `graphqlResource` in the root injector inside `untracked()`, so `forLine()` is safe in both. `spotting-fleet.store.spec.ts` reads it from a `computed` and from an `effect`.
**Prevention**: Use `runInInjectionContext(rootInjector)` inside `untracked()` for a per-key resource, with a spec that reads it from a `computed` and an `effect`.

## [2026-11-14] spotting/data: a never-evicted per-key resource store must not request keys the API can only answer with an error (F261)

**Problem**: A store entry for `/spotting/abc` would send `VehicleTypesByLine` with `id: "abc"`, which the API answers with the GraphQL error "Field id expected a number". The entry would retry every 5 s, doubling to 3 min, for the rest of the session.
**Root Cause**: A page-owned resource dies with its page, but a store entry is never evicted.
**Fix**: `e9c5927f`: the store's request function returns `undefined` for a line id that is not a number, as the vehicle and station pages do. A store spec pins it, and a mutation check confirms it fails without the guard.
**Prevention**: Validate the key before a store's request function returns a request. Entries are never evicted, so they stay bounded only by the numeric lines a visitor opens.

## [2026-11-14] graphql/CalendarIncidentFilter: `date.exact` alone also returns every open-ended incident that had started by that day (F038)

**Problem**: A page that reads `date: { exact }` and also reads `ongoing: true` downloaded each open-ended incident twice. With 10 synthetic open-ended incidents, the SSR of `/insiden` carried the same 61,423 B twice (ng-state 142,020 B).
**Root Cause**: `date.exact` means `start_date <= d AND (end IS NULL OR end_date >= d)`, so it also returns every open-ended incident that had started by the day.
**Fix**: `7d1ed9d9`: the day read carries `ongoing: false` (the backend ANDs `end IS NOT NULL` with `date.exact`), and `dayIncidents` merges the closed day read with the unresolved read's incidents by id. The ng-state of `/insiden` went from 142,020 B to 77,630 B.
**Prevention**: Read the backend filter before you combine two reads over the same table, and probe the live API with an open-ended incident.

## [2026-11-14] graphql/CalendarIncidentFilter: an `id` OR chain fails with "maximum recursion depth exceeded" from about 480 ids (F266)

**Problem**: The line page's Insiden tab named every shown id as one nested OR chain (`{id, OR: {id, OR: ...}}`), and the API failed it. Re-probed on the local API: 10, 104, 200, 300, 400 and 450 ids answer, and 480, 500 and 600 fail with "maximum recursion depth exceeded".
**Root Cause**: `id` takes one value and there is no `in` lookup, so a set of ids has to be a chain.
**Fix**: `96b546de`: the tab stops at `MAX_CARDS` = 200 and shows a note (`data-testid` `incidents-capped`) that the older incidents are on the Insiden calendar. The busiest line has 104 incidents. A `shortcut:` comment names the upgrade: read the cards a page of ids at a time.
**Prevention**: Never send an unbounded id list as an OR chain. A paginated `calendarIncidents` is an open backend ask, and until it exists the tab pages on the client over ids.

## [2026-11-14] core/graphql: a cache that reads a resource's own data must be filled by an effect into a plain signal and read untracked (F038)

**Problem**: After a request-key change, `graphqlResource` drops the old value, so an answer that is deep-equal to the old one is still a new object and reaches an effect that files it. A cache read inside a request function that is a `computed` or `linkedSignal` of the resource's own `data()` fails with a cycle error.
**Root Cause**: Only `reload()` keeps the old value and lets `retainDataIfEqual` swallow an identical answer. A request function that reads the resource's own data depends on itself.
**Fix**: `0d8ae9fa`, `0ebf9e6e`: `/insiden` keeps its month cache in a plain signal that an effect fills, and the request function reads it untracked. Entries are `{reloads, incidents}`, and a save bumps only `monthReloads`, so an older entry stays on screen (`0ebf9e6e`). `monthRequest` is a `computed`, so `monthHasError` asks the same question as the read. A `dayLoaded` second conjunct and a `retainDataIfEqual: false` option were tried and dropped as unneeded.
**Prevention**: Never derive a cache from the data of the resource that reads it. Fill it from an effect, and read it with `untracked()`. The cache has no expiry (a `shortcut:` comment and `docs/components/insiden.md` name the upgrade).

## [2026-11-14] e2e: the mock GraphQL server ignores variables, so two reads of one operation get the same rows (F038)

**Problem**: `/insiden` reads `CalendarIncidents` for the unresolved incidents and for the closed day with different filters, but the e2e mock replays one answer for both.
**Root Cause**: The mock GraphQL server is variable-agnostic: it answers by operation name.
**Fix**: `7d1ed9d9`: `dayIncidents` merges by id, so a row that both reads return shows once. `e2e/incident-workflows.spec.ts` passed 10 of 10 on the pre-rebase head, which covers that replay.
**Prevention**: A page that merges two reads of one operation must merge by id. Any change that adds or renames an `/insiden` read must stub it in the e2e configs, because the unstubbed-operation guard fails the test otherwise.

## [2026-11-14] console/links: narrowing a lock needs a new way to keep writes serial (F511)

**Problem**: After F511 the single-row verbs hold only their row, so Group, Ungroup and Move stayed enabled during an Approve, Hide, Unhide or Mark completed. The server reads a link and then saves the whole row, so a structural write that landed between that read and save was overwritten with the older parent or position: a success toast, then a refetch showing it had not stuck.
**Root Cause**: `isLoading` used to serialise every write, and the per-row hold did not cover the structural ones.
**Fix**: `87cdf4f6`: the three structural verbs await `queue.rowsIdle()` after taking `isLoading`.
**Prevention**: When a lock is narrowed, list every write that relied on the wide one and say what serialises it now.

## [2026-11-14] console/links: judge a local patch on the loaded row, not on a copy the caller holds (F511)

**Problem**: `completionPatch` read `completed` from the row it was handed, and the detail sheet hands in `selectedLink()`, a copy from the moment it opened. A row completed since then had its first `completedAt` overwritten locally until the next load.
**Root Cause**: The decision used a stale copy of the row.
**Fix**: `23527111`: `completionPatch(id)` reads `queue.links()`.
**Prevention**: A function that decides a patch from row state takes the id and reads the store when it runs.

## [2026-11-14] console/links: a local patch must carry the counters other rows derive from it (F511)

**Problem**: The single-row verbs patch the loaded row instead of refetching the whole table. A hide or unhide of a sublink changes the public `sublinkCount` of its ancestors, which the refetch used to recompute, so a patch that replaced only the row would leave their chips stale.
**Root Cause**: The server derives `sublinkCount` from the visibility of the children, and a local patch has no server to recompute it.
**Fix**: `037ac9a3`: `patchLink` moves the loaded ancestors' `sublinkCount` when a write flips public visibility (`withAncestorCountsAdjusted`), and it drops a row that the patch takes out of the applied view. `46b72d5b` makes the stops and guards of `withAncestorCountsAdjusted` actually tested.
**Prevention**: A local patch must also move every value that other rows derive from the patched one. Known gap: a loaded ancestor above an unloaded one keeps a stale `sublinkCount` until the next load (a `shortcut:` comment in `withAncestorCountsAdjusted`).

## [2026-11-14] home: a `@defer` block in the page flow shifts layout when it swaps in (F540)

**Problem**: Deferring the Pro dashboard (F540) made the `?view=pro` CLS 0.30 on a phone (0.49 on desktop) in an intermediate version of the change.
**Root Cause**: The block's content is created from the chunk promise outside change detection. Without a wrapper, the first frame paints unbound markup (`hlmBtn` 20 to 28 px, rows resize). With `@if (true)` there is one frame with neither the placeholder nor the content, and the footer jumped into view and back (0.07 + 0.11).
**Fix**: `df73f73c`: `@if (true)` inside the block plus a stable `min-h-screen` slot around the `@defer`. CLS is now about 0.001 (at most 0.0002 over 8 runs at 1x CPU).
**Prevention**: For a deferred block in the page flow (not inside a closed sheet), nest the content in `@if (true)` and give the surrounding element a min-height that covers the viewport part it occupies. Measure with a layout-shift `PerformanceObserver`: unit tests cannot see it.

## [2026-11-14] home: a deferred whole view needs an `@error` state (F540)

**Problem**: F540 made the Pro dashboard a `@defer (on immediate)` chunk with only an `@placeholder`. A failed chunk load left the 60vh skeleton for good.
**Root Cause**: Angular caches a failed `@defer` dependency for the life of the app and never retries it. With no `@error` block it reports only `NG0750` (the message is built under `ngDevMode` only), which `isChunkLoadError` does not match, so neither the reader nor the reload prompt hears about it.
**Fix**: `a2ea952c`: an `@error` block with the placeholder's footprint, `role="alert"`, Reload (`NewVersionService.reloadForNewVersion`) and Use the Rider view.
**Prevention**: A `@defer` that replaces a whole view gets an `@error` block. It stops the `ErrorHandler` report, and `AppErrorHandler` does not send chunk-load failures to Sentry anyway. The sheet-form defers and the board's Pro heat grid still have none.

## [2026-11-14] e2e: the gate does not run Playwright, so a restructure that moves a hover target breaks only CI (F096)

**Problem**: F096 moved the hero `h1` out of `app-info-popover`. `e2e/home.spec.ts` still hovered the `h1` to open the headline popover, and Prettier, Vitest and `ng build` all passed.
**Root Cause**: `InfoPopover` opens on `mouseenter` of its own host, and the e2e reached the popover through the heading it used to wrap.
**Fix**: `149ef8b6`: the test hovers the trigger by its accessible name (`getByRole("button", { name: "What is Lines running normally?" })`).
**Prevention**: When a change moves or re-parents a trigger, grep `e2e/` for its testid and run the matching Playwright test on a development build, with ports of your own.

## [2026-11-14] home/refresh-control: SSR said "Refreshing in 0s", and the stamp said "just now" on CDN-cached data (F363)

**Problem**: The server HTML said "Refreshing in 0s" beside an empty ring, and the tooltip said "Last updated just now" for data the server fetched up to 80 s earlier.
**Root Cause**: The server's `PollingSource` never starts, and the control stamped `Date.now()` at mount although the browser reuses the server's responses. The first fix then left the server's time armed after its first use, and the effect's pristine branch (also taken by the Last Week tab's first fetch) re-used it.
**Fix**: `6f69abbe`, `87a11780` and `b33b5e9a`. The label is `invisible` until the browser seeds the timer in `afterNextRender`, the ring is drawn only once seeded, and the stamp comes from a server timestamp in TransferState that is read and removed once and spent by the first stamp that uses it.
**Prevention**: Hide browser-seeded UI with a class (visibility), not removal, when its width feeds a wrapping neighbour: the 8 px between "0s" and "30s" re-wrapped the hero headline from 84 px to 112 px at a 352 px viewport. The first browser render must equal the server DOM, and seeding happens in `afterNextRender`. Any effect branch that can run again must stamp its own clock. Prove server markup with `renderOnServer`, not a `PLATFORM_ID` `"server"` jsdom `TestBed`, which produces neither HTML nor TransferState. A backtick in a comment inside an inline template literal closes it (see the 2026-09-30 `repo/ts` entry).

## [2026-11-14] gallery/images: an Imgur size letter on a small photo returns a bigger file, and `srcset` widths must be the real file widths (F124, F278)

**Problem**: A size letter on a small photo returned a bigger file: a 320x240 original of 20,103 B came back as 1024x768 at 121,657 B with `h`. A `srcset` `w` value must also be the width of the file it names.
**Root Cause**: Imgur's `m`, `l` and `h` always produce that long side, and the size letter names the long side. So a 3:4 photo's `m` and `l` are 240 and 480 px wide, and `h` is 769 (Imgur rounds up one pixel from the 768 worked out).
**Fix**: `013d8584`: `imgurFit` and `imgurSrcset` use the photo's own file when its long side is at most the size, and every `w` is the real file width. `getImgurThumbnail` ignores non-Imgur URLs.
**Prevention**: Never ask for a size at or above the photo's long side. Work out each `w` from the photo's own dimensions.

## [2026-11-14] gallery/images: an error fallback that only sets `src` does nothing while a `srcset` is present (F124, F278)

**Problem**: An `(error)` handler that only set `img.src` (to the file or the placeholder) did nothing while the image still had a `srcset`.
**Root Cause**: A `srcset` outranks a later `src`.
**Fix**: `240d71eb`: the grid and the viewer remove the `srcset` first and stop when `src` is already the placeholder.
**Prevention**: An `(error)` handler on an image with a `srcset` drops the `srcset` before it changes `src`, and ends at the placeholder.

## [2026-11-14] gallery/viewer: `width` and `height` attributes make an `<img>`'s box as wide as its container (F124)

**Problem**: The viewer's reserved box was 1128x816 around a 612x816 picture at 1440x900, so the rounded corners no longer hugged the photo.
**Root Cause**: `width` and `height` attributes on an `<img>` make its box as wide as its container, and the picture sits inside that box.
**Fix**: `d64e7748`: `lg:w-auto` gives a 613x816 box, the same before and after the load (measured in Chromium). Below `lg` the attribute stays, so a 768x1024 tablet keeps a 744x717 box around a 538x717 picture.
**Prevention**: Measure the box in the real built page with the file held back by a route. A replica without the app's Tailwind preflight (`img { height: auto }`) gave wrong phone numbers in review.

## [2026-11-14] gallery/grid: a flag that reads `selectedMedia()` flips at hydration on a shared link (F124, F278)

**Problem**: A grid whose eager and `srcset` flags read `selectedMedia()` flipped at hydration on a shared link.
**Root Cause**: The server HTML has the photo, but the browser's first pass does not, because its by-id request is still open.
**Fix**: `be00fdfc`: a `sharedLanding` flag, set by the route effect, which runs before the template's first pass on both sides, replaces the read of `selectedMedia()`. The 24 tiles behind a shared photo stay at the `m` size and lazy.
**Prevention**: A flag that changes server-rendered markup must come from state both sides have at the first pass (the route), not from a request the browser has not finished.

## [2026-11-14] shell/nav: a size container does not contain `position: fixed` descendants, so the container-query nav is safe (F198)

**Problem**: An earlier attempt dropped the recommended container-query nav for viewport breakpoints, fearing that `container-type` re-anchors the touch sheet.
**Root Cause**: `container-type: size` or `inline-size` applies style and (inline-)size containment only (CSS Conditional 5, section 5.1; MDN agrees). `contain: layout` would re-anchor fixed descendants. The fear was never tested.
**Fix**: `f80bf26e` keeps the container query. `2daf25f3` adds `e2e/app-nav.spec.ts`, which fails with `app-nav { contain: layout }` (the sheet's bottom is 60 instead of 839).
**Prevention**: Test a feared side effect in the browser before you drop a recommended design. The check is Chromium only so far: Firefox and Safari were not run, and an older css-contain-3 snapshot also listed layout.

## [2026-11-14] shell/preload: a preloader written before the heavy module moved behind `@defer` warmed the wrong chunk (F065)

**Problem**: The first F065 preload imported `tracker-shell.page`, which was then the 3.7 MB map page. After F245 that import is a 46 kB shell, and the 2.3 MB map is `tracker-map.component`, so the preload warmed only the shell. Both reviewers caught it only after the rebase.
**Root Cause**: The preloader named the module that held the heavy code when it was written, and the lazy boundary moved while the branch was open.
**Fix**: `50f94b37`: `LOAD_TRACKER` imports both `tracker-shell.page` and `map/tracker-map.component`, with the specifiers the route and the `@defer` block use, so each pair is one chunk. `2daf25f3` pins it in `e2e/app-nav.spec.ts` against the real loader.
**Prevention**: After a rebase over a lazy-boundary change, list the importers of the heavy chunk (`grep -l <chunk> dist/web/browser/*.js`) and run the e2e.

## [2026-11-14] core/upload: photo compression decoded the whole file about ten times on the main thread (F260, F197)

**Problem**: `resizeToSize` read the photo as a base64 data URL and decoded it again at every step of a binary search for the largest scale that fit 9 MB. A 48 MP photo cost 10 decodes, 9 draws and 9 encodes, 14 s of main-thread blocking and +840 MB in Chromium, and the output kept near-full resolution (5718x7625).
**Root Cause**: The search called `resizeImage(file)`, which took a `File` and so reloaded and decoded it each time. The specs faked the decoder and compared only output sizes, so the cost was invisible.
**Fix**: `97eb1c4d` decodes once with `createImageBitmap(file, { imageOrientation: 'from-image' })`, draws once onto a canvas capped at 4096 px, encodes once (one retry at 0.7 from the same canvas), closes the bitmap and empties the canvas. The spec counts decodes. The 48 MP photo now takes 1,182 ms with 576 ms blocked in 1 task and comes out at 3072x4096 (2.63 MB). `e2e/spotting-report.spec.ts` keeps one real-browser orientation case (`e2e7a28b`).
**Prevention**: Bound the output by capping pixels instead of searching on bytes, reuse the decoded bitmap, count decodes in specs, and keep one real-browser case for orientation, since jsdom has no decoder. Open: the 9 MB threshold; a worker for the remaining 0.4 to 0.6 s block; Safari 15.x and 16.1 are reported to ignore the Exif orientation when they decode a Blob (a documented shortcut in `decode()`); Firefox and Safari were not exercised; photos over 8192 px on the long edge are downscaled more than 2x with the default smoothing and were not judged by eye.

## [2026-11-14] profile: a measurement quoted without a saved harness, and a handoff that claimed a no-op rebase it had not checked (F420, F252)

**Problem**: F420 and F252 quoted precise dev-stack timings and row sizes with nothing saved. The handoff said staging was still `5a4a9dbb` when it was 110 commits ahead and had changed the very documents the branch moved (F351), so a staging spec failed after the rebase.
**Root Cause**: The figures were copied from scratch-script console output, and the staging tip was not re-read before the handoff. Re-measuring showed the profile card 0.2 to 0.5 s later, not 0.10 to 0.15 s, and that a busy machine (load 15 on 12 cores) doubles every figure.
**Fix**: The harness and the raw per-round output were saved next to the gate logs (`wt/.logs/profile/evidence`), the commit messages were reworded to the saved figures, and the branch was rebased and re-gated (`39ea7e91`, `a32294e2`, `488753bd`).
**Prevention**: Save the harness, the command, the worker count, the machine load and the raw output before you quote a number. Time a parallel-fetch change with the requests really in flight together, and report the request that got slower. Run `git rev-list --count HEAD..staging` before you call a rebase a no-op.

## [2026-11-14] tooling/measuring: a local SSR server and browser probes reach production telemetry (F245, F122)

**Problem**: Local probes of the built SSR server and of development builds filed events and page views in production tools. The built server's Sentry (production DSN) sends straight to ingest. The browser's Sentry tunnel POST is a CORS simple request, so CORS blocks reading the response, not sending it. GA and Firebase installations also fire from `localhost`. Outside App Hosting the server's runtime config falls back to the production API and Firestore URLs, so a local run reads them too.
**Root Cause**: Node's `fetch` ignores `http(s)_proxy`, but `@sentry/node-core` honours it, so a dead proxy blocks the server's Sentry ingest and leaves its own fetches alone.
**Fix**: Not a code fix. The tracker package disclosed its unguarded runs: the implementer's first baseline run and about 12 early headless loads, one `firebase.googleapis.com` webConfig request (403) in a hydrate check, and 9 Playwright page loads of the development build, whose Sentry tunnel is `api-community.mlptf.org.my/sentry/`. The platform package made a few read-only requests per route to the production API and Firestore. All of it carries environment `development` or `production` from `localhost` and may have filed a few sampled transactions or page views.
**Prevention**: Start the server with `https_proxy=http://127.0.0.1:9 http_proxy=http://127.0.0.1:9`. In Playwright, abort `/sentry/`, `sentry.io`, `google-analytics.com`, `googletagmanager.com`, `firebaseinstallations.googleapis.com`, `firebase.googleapis.com`, `firebaselogging` and `events.mapbox.com`. See also the 2026-10-22 `ci/smoke` entry.

## [2026-11-14] tooling/measuring: a local SSR measurement can run against the wrong backend or the wrong server without failing (F201, F244)

**Problem**: Two silent ways to measure the wrong thing. (a) A build made with the default `npm run generate` reads `https://api-community.mlptf.org.my`, which is not reachable from the sandbox, so `/spotting/4` rendered the error state: ng-state 3.6 kB and HTML 68 kB instead of 40 kB and 165 kB. (b) A failed listen (`EADDRINUSE`) is silent in `nohup` output, so the measurement ran against a sibling worktree's build. Recurred 2026-11-14 in the pass's own before and after numbers. The `c9b675dc` baseline was built with the default config, so it read the production API, whose schema lags staging. `/` and `/spotting/4` rendered GraphQL errors there, and after the pass `/gallery` rendered "No photos yet." (no `MediaFilter`). The final comparison rebuilt `5a4a9dbb` and `9157b82e` against the local API and served each on `:4200`, the local API's CORS origin.
**Root Cause**: The SSR build bakes the backend URL at build time. Sibling agents share the machine's ports, and a server that fails to listen exits quietly while an older one keeps answering.
**Fix**: Not a code fix. A measurement build sets `BACKEND_URL=http://localhost:8000/ BACKEND_GRAPHQL_URL=http://localhost:8000/graphql/` for `npm run generate`, then runs `npx ng build` directly, and runs `npm run generate` again afterwards so the generated configs are production again.
**Prevention**: Before you measure, check with `ss -ltnp` that the listening PID is yours, start the server on a private port, and stop it by PID afterwards. Read the ng-state and HTML sizes against a known good page, because an error state is small.

## [2026-11-14] tooling/measuring: the service worker, pre-hydration events and a raw-byte local server distort chunk-load measurements (F065, F121)

**Problem**: `page.route` did not see requests made through the Angular service worker of a production build. A throttle set to the link rate made chunks look about 5 times slower than a real link, and a pointer event before hydration was lost (focus is replayed late).
**Root Cause**: The Angular worker prefetches every hashed `.js` and answers from its cache. The local Express server sends raw bytes, so each rate is the link rate times 5.1. Listeners attach only at hydration.
**Fix**: Not a code fix. The F065 and F121 harnesses use `browser.newContext({ serviceWorkers: 'block' })`, wait for `app-root[ng-version]` plus about 1.5 s, and scale the throttle.
**Prevention**: Block service workers when you count requests or time chunk loads. For a before/after baseline build without touching git metadata, `git archive staging | tar -x` into a scratch directory, symlink `node_modules`, then `npm run generate` and `npx ng build` (generate tolerates no git). The development build takes about 16 s and also writes `dist/web/server/server.mjs` for a development SSR hydration check, which logs NG05xx where production does not.

## [2026-10-24] core/time: a naive Kuala Lumpur string subtracted from `Date.now()` is off by the viewer's zone (F090, F358, F438)

**Problem**: "x ago" and elapsed times were wrong for every viewer outside UTC+8. On a UTC server at 12:24 MYT, `humanizeSince` of a 09:00 MYT wall time said "less than a minute ago", and a Kuala Lumpur browser said "3 hours ago". A date-only value was counted in hours on the UTC server. The incident card's "Ongoing for" and "Lasted", and My Spottings' 3-day delete window, read the naive wall time in the browser's zone, so a UTC viewer saw a 10-minute-old ongoing incident as "Ongoing for 7 hours, 50 minutes".
**Root Cause**: `new Date(naive)` and `Date.parse(naive)` read a string with no offset in the process zone, so the instant moves by that zone's distance from Kuala Lumpur (8 h on the UTC SSR server). It is the same root cause as the 2026-10-21 time entry, part (b), in its elapsed-time form.
**Fix**: `53552f30` adds `klInstant()` to `core/time/kl-date.ts`: a naive value is Kuala Lumpur wall time, a date-only value is Kuala Lumpur midnight, a `Z` or an offset is kept, and anything else is `NaN`. `humanizeSince` reads through it (`7687b1bc`), and so do the card timers (`de102100`), the delete window (`2e98feed`) and the current service-hour index (`4bef7890`). About's `Present` month (`215f4302`) and the methodology review-stale flag (`4004e7b5`) count Kuala Lumpur days instead. The date specs run under `SPEC_ZONES` (`src/testing/naive-myt.ts`) in UTC, Kuala Lumpur and New York. The `Math.abs` that hides the sign in `elapsed-time.util.ts` is still open (F358).
**Prevention**: Never `new Date(x)` or `Date.parse(x)` a backend datetime that has no offset, and never subtract one from `Date.now()`. Call `klInstant(x)` and check `Number.isNaN` first, since `klDateKey` and `klDateTimeLocal` throw a `RangeError` on `NaN`. Test an elapsed-time or window rule under UTC and Asia/Kuala_Lumpur with a fixed clock: a Kuala Lumpur-only run passes the mutant that parses in the process zone.

## [2026-10-23] deps/sentry: Sentry 11 collects more by default than 10 did, and the gate cannot tell (F520)

**Problem**: Bumping `@sentry/angular` and `@sentry/node` from 10.69.0 to 11.8.0 compiled, passed every spec, kept Replay and feedback lazy and booted the SSR server, so nothing in the gate said the upgrade changed what the app sends to Sentry.
**Root Cause**: v11 replaces `sendDefaultPii` with a `dataCollection` option whose unset value collects client IP, cookies, request and response headers, HTTP bodies, GraphQL documents and variables, database query data and queue data. The app sends `firebase-auth-key` headers, GraphQL bodies and photo uploads, and `src/sentry-options.ts` sets no `dataCollection`. TypeScript and the specs do not cover what the SDK attaches to an event.
**Fix**: Done 2026-12-05 in the move to 11.23.0 (`e381f86a`): `src/sentry-options.ts` sets `dataCollection` and its spec pins it. The first bump was reverted before commit and only `@sentry/cli` moved, to 3.8.2 (`2745e71`). The recipe that compiled then: a `dataCollection` block in `sentrySharedOptions` with the v10 baseline from the "`sendDefaultPii` is replaced by `dataCollection`" section of `MIGRATION.md` in getsentry/sentry-javascript (`userInfo: false`, `cookies: false`, header deny lists, `httpBodies: []`, `graphQL: { document: false, variables: false }`), plus a spec that pins it.
**Prevention**: Treat a Sentry major as a privacy change, not a dependency change: read the `MIGRATION.md` section on defaults before the bump, write the baseline options explicitly and pin them with a spec, and only then run the gate. The same applies to any SDK that attaches request data on its own.

---

## [2026-10-22] core/http: a read that continues an anonymous list was signed once the interceptor signed everything (F191)

**Problem**: After the auth interceptor landed, a signed-in viewer's imperative reads that continue an anonymous `graphqlResource` list were signed, so one list mixed vote states. Page 1 of the links tab came from the anonymous resource (`userVote` 0) and the appended pages came back signed. The home feed's Load More (today and last week), the gallery's `loadMore` and photo deep link, and the incident card's `loadMoreLinks` had the same split.
**Root Cause**: Before the interceptor an imperative `GraphQLClient.request` was anonymous unless the caller attached the header by hand, and these continuation reads did not. The interceptor signs every backend request of a signed-in viewer unless it carries `ANONYMOUS`, and only `graphqlResource` (by default) and two REST reads set that, so an imperative read had no way to stay anonymous.
**Fix**: `0478a8e`: `GraphQLRequestOptions.anonymous` sets `ANONYMOUS` on the request, with an interceptor spec. `a68e144`: the home paged feeds, the gallery's `loadMore` and `openMediaById`, the links section's `loadMore` and the incident card's `loadMoreLinks` pass it, and their specs pin it. The profile's public user read was already signed on staging and is not marked.
**Prevention**: A read that continues an anonymous list is anonymous too: pass `anonymous: true`. A new public, cacheable `HttpClient` or `httpResource` read to `backendUrl` sets `context: new HttpContext().set(ANONYMOUS, true)`, or a signed-in viewer's request loses the SSR transfer cache. Never hand-attach `firebase-auth-key`. Keep the interceptor in `core/http`: `app.routes.spec.ts` forbids `core/auth` from `main`, and importing `AuthService` there would pull Firebase Auth (about 91 kB) into the initial bundle, which is why `AuthService` registers itself in the root `AUTH_SESSION` token. `graphqlResource(fn, { authenticated: true })` waits once for `auth.whenReady`, does not refetch on a sign-in or sign-out, and has no production consumer yet.

## [2026-10-22] ui/icon-button: a component that applies a class-merging directive through `hostDirectives` must expose `class` (F581)

**Problem**: `<button app-report-bug-button class="size-7">` would render both its own `size-7` and the directive's default `size-8`. Which one wins is then decided by stylesheet order, not by the consumer.
**Root Cause**: `HlmIconButton` merges a consumer class through `hlm()` (twMerge) from its `class` input. A host directive's inputs are not exposed on the component unless `hostDirectives` lists them, so the consumer's `class` never reached that input and the merge never ran.
**Fix**: `1279875`: `ReportBugButtonComponent` uses `hostDirectives: [{ directive: HlmIconButton, inputs: ["class"] }]`, and `report-bug-button.component.spec.ts` asserts that `class="size-7"` keeps `size-7`, drops `size-8` and keeps `rounded-full`.
**Prevention**: When a component wraps `HlmIconButton`, or any directive that merges a consumer `class` through `hlm()`, list `inputs: ["class"]` in `hostDirectives`. Give the wrapper a spec with a conflicting consumer class (`size-7` against the default `size-8`) and assert that the default is absent.

## [2026-10-22] ui/icon-button: a dev-mode accessible-name check in `ngOnInit` does not see a wrapper component's host bindings (F581)

**Problem**: `HlmIconButton` warns in dev mode when the button has neither `aria-label` nor `aria-labelledby`. Its first comment said that host bindings are applied before `ngOnInit`, so a bound name counts. A wrapper component that sets `aria-label` through a host binding would trigger a false warning.
**Root Cause**: The check runs in `ngOnInit`. At that point the element has its static attributes and the `[attr.*]` bindings of the template that declares it, but Angular applies the host bindings of a wrapper component after the preorder hooks.
**Fix**: `606126b` rewords the comment to say what the check sees. The check stays in `ngOnInit`, because no adopter names its button through a wrapper host binding, and `icon-button.spec.ts` covers the static, bound and `aria-labelledby` cases.
**Prevention**: A dev-mode check that reads attributes in `ngOnInit` must not claim to cover host bindings. Name a wrapped button with a static `host` attribute, as `ReportBugButtonComponent` does with `"aria-label": "Report a bug"`; if a wrapper ever needs a host binding, move the check to `ngAfterViewInit`.

## [2026-10-22] refactor/duplicates: a count of leftover copies from one grep missed three identical buttons in another folder (F581)

**Problem**: The first report of the icon-button package listed two remaining copies of the Close-button class string (`tracker-info-panel` and `media-viewer`). Review found three more identical Close buttons in `features/console/insiden`, one in `links.component.html` and two in `pending.component.html`.
**Root Cause**: The count came from a grep over the files the finding cites. The `Where` list of a finding is a sample, not an inventory.
**Fix**: `606126b` swaps the three console buttons, and `8fbd11f` corrects the remaining-copies list in `docs/COMPONENTS.md`.
**Prevention**: Before writing what a refactor left behind, grep the whole class string across `src/` (`grep -rn "<distinctive classes>" src/app`), including `.html` templates, and list every hit.

## [2026-10-22] forms/validateTree: an error with a `field:` key lands on the form root and never shows under its control (F271, F080)

**Problem**: In the spotting report form, the station and sanity-gate errors never appeared under their controls, and in the incident form the end-before-start error never appeared under End. Submit stayed blocked with no visible message at the field, because the errors sat on the form root.
**Root Cause**: A Signal Forms `validateTree` error targets a child field only through `fieldTree`. A `field:` key is silently ignored. In `@angular/forms` 22.2.3, `addDefaultField` runs `error.fieldTree ??= ...`, so the error falls back to the root. An untyped `const errors = []` evolving array hides the wrong key from `tsc`.
**Fix**: `ab86eaf`: the report form uses `fieldTree: fieldTreeOf(f.<field>)`, with `report-form.schema.spec.ts` asserting the messages per field. `f1b7876`: the incident form's end-before-start rule is `validate(f.endDatetime, ...)`, so the message shows under End. `11e100b` corrects the schema comment and `docs/components/insiden.md`, which first named the wrong cause.
**Prevention**: In a `validateTree`, type the array as `ValidationError.WithOptionalFieldTree[]` so a wrong key fails to compile, and take `fieldTreeOf` from the validator context (passing a `SchemaPath` straight to `fieldTree` is a TS2345 error). For a rule on one field, use `validate(path, ({ value, valueOf }) => ...)` and read siblings through `valueOf()`. A schema spec asserts the message on the field, not only that the tree is invalid.

## [2026-10-22] tracker/RtSource: `??` turned a deliberate null refresh interval into the 30 s default, and the countdown then divided by it (F279, F148)

**Problem**: Choosing 'Do not refresh' (`intervalMs: null`) still polled every 30 s. After that was fixed, any source on a null interval wrote `Infinity` into `secondsRemaining` and `NaN` into `percentRemaining`, and the info panel ring's `stroke-dashoffset` became `NaN`.
**Root Cause**: The constructor read `config.intervalMs ?? DEFAULT`, and `??` also replaces `null`, which is a real value here. Nothing exercised the null path until a spec drove `setRefreshInterval(null)`. `tick()` computed the seconds and percent remaining for a source with nothing scheduled.
**Fix**: `a8a04a2`: `=== undefined ? DEFAULT : value`. `e8ef8fe`: `tick()` reads 0 remaining when nothing is scheduled, with a spec case that fails without it ('expected Infinity to be +0'). `docs/components/tracker.md` says what a null interval means: one fetch, no timer, the countdown reads 0, and later sources inherit it.
**Prevention**: Use `=== undefined` for a default whenever `null` is a meaningful value. After a fix exposes the next layer of a path that never ran, spec the whole path (state, countdown, ring) and not only the first symptom. Still open: F148, `pause()` with an in-flight fetch re-arms the poll timer; an `it.fails` case in `gtfs-realtime.service.spec.ts` pins it and must flip to a plain `it` when it is fixed.

## [2026-10-22] core/graphql: `graphqlResource` waited 10 s before its first retry, not the documented 5 s (F203)

**Problem**: A failed read waited 10 s before its first retry, not the 5 s of the documented schedule (5, 10, 20, 40, 80, 160, 180 s).
**Root Cause**: `scheduleRetry` read the attempt counter after the effect had already incremented it, so the exponent was one too high.
**Fix**: `3cc94bb`: `2 ** (attempt() - 1)`. `graphql-resource-retry.spec.ts` pins the whole schedule, the countdown, the reset, the GraphQL-errors answer, destroy and the server platform (no timer, nothing re-sent, `hasError` false).
**Prevention**: Spec a backoff as a table of delays, not as 'it retries'. The first delay is the one that a counter that moves before it is read gets wrong.

## [2026-10-22] ci/smoke: a CI smoke run of `server.ts` files events in production Sentry (F560)

**Problem**: The `ssr-smoke` job boots the built SSR server in CI. Before the review fix, nothing stopped the smoke server from filing events in the production Sentry project.
**Root Cause**: `src/server.ts` calls `Sentry.init` with the production DSN, so any run of the built server reports to production Sentry unless the environment name and the ingest host are controlled.
**Fix**: `56a11e7`: the build bakes `ENVIRONMENT_NAME=ci`, the smoke step blackholes `o1331817.ingest.sentry.io` in `/etc/hosts`, and the server starts with `NODE_ENV=production` as on App Hosting. `44ef9c6`: the job fails if the mock GraphQL server on :4301 does not come up.
**Prevention**: Before a job boots `server.ts` or the built app, set `ENVIRONMENT_NAME` and block the Sentry ingest host. The production build bakes the live API URL, so a CI smoke test overrides `BACKEND_URL` and `BACKEND_GRAPHQL_URL` at build time. Port 4301 (mock) and 4000 (SSR) collide when two worktrees run the smoke at once. The check for `/%E0%A4%A` is a warning until F401 is fixed.

## [2026-10-22] profile/my-spottings: Delete toasted success without removing the row, and a visitor saw Delete on someone else's entry (F254)

**Problem**: After a successful delete the row stayed in the list. A visitor on another user's profile saw a Delete button on that user's recent entry (the server rejected it with `ok:false`). A failed first page read 'No spottings logged yet.' with no way to retry.
**Root Cause**: `deleteEvent` toasted on `ok:true` and never touched the list. `_canDelete` did not check `isOwnProfile()`. The load error only raised a toast, and the empty message did not know about it. The new specs found all three.
**Fix**: `42ea584`: the row is dropped on `ok:true`. `dc422cf`: `_canDelete` requires `isOwnProfile()`; a failed first page shows 'Couldn't load your spottings.' and a Retry button (`retry-spottings`, `_loadFailed`); deleting every loaded row while `_hasMore()` is true fetches the next page.
**Prevention**: A mutation handler updates the state the user sees as well as the toast. A permission shown as a button needs the same predicate the server uses. An empty state and a failed state are different states.

## [2026-10-22] tsconfig: excluding `server.ts` from the app config stops `ng build` type-checking it, and jszip puts Node globals back in browser code (F324)

**Problem**: `@types/node` was `^20` while the runtime and CI use Node 24, and `tsconfig.app.json` listed `node` in its `types`, so browser code could use Node globals unchecked.
**Root Cause**: The app build type-checks the server entry only because `src/**/*.ts` includes it. Moving `server.ts` out of `tsconfig.app.json` removes it from the `ng build` type check. Separately, jszip's typings reference the Node types, so a browser file that imports it sees Node globals whatever `types` says.
**Fix**: `c09f650`: `@types/node` is `^24`, `tsconfig.server.json` covers `src/server*.ts` with types `node`, and `node` is removed from the explicit `types` of `tsconfig.app.json`. The server files stay in the app config's `include`.
**Prevention**: Do not exclude the server files from `tsconfig.app.json` unless the build gets another step that type-checks them. A `types: []` does not make browser code Node-free while a dependency's typings reference Node. Not fixed: browser code can still use Node globals through the jszip import.

## [2026-10-22] core/upload: image compression hung, rejected or mislabelled several inputs, and the queue saved photos that were still compressing (F196)

**Problem**: A truncated JPEG left compression pending forever and Submit stuck. A null `canvas.toBlob` became a `File` containing the text 'null'. A PNG over the limit was rejected. The re-attached Exif kept its Orientation, so a viewer could rotate the photo a second time. The size search could return a step over the limit. A re-encoded PNG kept its old extension, although the backend names the stored file by extension. `addToQueue` saved a photo that was still compressing, so a resumed record would send the uncompressed original.
**Root Cause**: `getUint16` threw inside a `FileReader` `load` listener, which does not reject the surrounding promise. `retrieveExif` rejected anything that was not a JPEG and read no bounds. Nothing checked the `toBlob` result, and the queue saved every entry unconditionally.
**Fix**: `63ba5a7`: every marker is bounds-checked and the file is read with `blob.arrayBuffer()`; a null `toBlob` throws; a non-JPEG is re-encoded; Orientation is reset to 1; the search returns the last size that fit. `462699c`: a re-encoded non-JPEG is renamed `.jpg`, and the size limit is documented as excluding the Exif segment. `7b5e081`: `addToQueue` saves only `!toCompress || isCompressed`.
**Prevention**: A callback that parses bytes must be wrapped so a throw rejects the promise. Spec the service with crafted buffers (Exif in both byte orders, PNG, truncations, an empty file, a null `toBlob`). A record that a later session resumes must be in its final sendable state when it is saved. The picker keeps the owner's choice to upload the original (`c955733`). The search that re-decoded the file at every step (F197, F260) is replaced: `97eb1c4d` decodes once and caps the longest edge at 4096 px (see the 2026-11-14 `core/upload` entry).

## [2026-10-22] core/analytics: the first `page_view` was counted twice and carried the previous page's title (F069)

**Problem**: Every landing was counted twice in GA4, `page_title` was the previous page's, and `page_path` carried query strings and profile ids.
**Root Cause**: `getAnalytics()` leaves GA4's automatic `page_view` on, and the service also logged one on the first `NavigationEnd`. The router's title strategy sets `document.title` after `NavigationEnd` is emitted. The path was the raw URL.
**Fix**: `d62db3f`: `initializeAnalytics` with `send_page_view: false` behind `await isSupported()`, started from `afterNextRender`; one `page_view` a microtask after `NavigationEnd`, with `page_path` and `page_location` set to the route pattern. `df2ca27`: the spec walks the real route tree with a marker in every parameter and fails if it reaches `page_path`.
**Prevention**: Turn the SDK's automatic event off when you send your own. Read the title after the router has set it. A spec on the real route tree catches a new route that leaks its parameters.

## [2026-10-22] insiden/forms: a hand-rolled `isSubmitting` flag is cleared by the ignored second submit (F106)

**Problem**: A second Enter in a field during a request did not send a second mutation, but it re-enabled Submit in the middle of the first request.
**Root Cause**: Signal Forms' `submit()` ignores a re-entrant call, but the component's own `submit()` set `isSubmitting` before it and cleared it in a `finally`, so the second call's `finally` cleared the flag the first call still needed.
**Fix**: `4940e32`: `submit()` in both the incident form and the link form returns early while `isSubmitting()`, with a spec each.
**Prevention**: Guard with `if (this.isSubmitting()) return` before setting the flag. A flag cleared in `finally` belongs to the call that set it.

## [2026-10-22] ui/button: an `hlmBtn` without a `type` is a submit button inside a form (F461)

**Problem**: The sign-in buttons in the link form and the incident form and the retry button of the line-status banner fired their click handler and also submitted the surrounding form.
**Root Cause**: `HlmButton` did not set `type`, and a `<button>` inside a `<form>` defaults to `submit`.
**Fix**: `4c4296a`: `HlmButton` defaults a `<button>` to `type="button"` through `[attr.type]` (anchors get none). Only `link-submit-box` needs a submit, and it says `type="submit"`.
**Prevention**: A new `<button hlmBtn>` meant to submit a form says `type="submit"`. A spec that clicks an `hlmBtn` and expects an implicit submit would now fail.

## [2026-10-22] spotting/report-form: changing the line kept the old line's stations, so a stale id could be sent (F080)

**Problem**: After a line change the station selects showed blank, but the model still held the old line's `atStation`, `originStation` and `destinationStation`, and the schema only checked that they were non-empty, so the report validated and was sent against the wrong line.
**Root Cause**: The line-change effect cleared the vehicle and nothing else.
**Fix**: `e1ad59e`: the effect also clears the three station fields, with a component spec that changes the line after picking stations. The effect stays an effect on purpose, because it must also run for a seeded or restored line.
**Prevention**: A reset that follows a parent selection lists every dependent field. Validating station ids against `stationOptions()` would also catch it and is not done.

## [2026-10-22] spotting/photo-picker: preview object URLs were never revoked (F444)

**Problem**: Each picked photo kept its `blob:` preview URL for the life of the page, after the photo was removed, after Clear form, after a submit and after the sheet closed.
**Root Cause**: Nothing called `URL.revokeObjectURL` when a photo left `files()`, and the host's reset replaces the list without telling the picker.
**Fix**: `68dc654`: the picker revokes the URL of every photo that leaves `files()`, and a compressed entry keeps its URL. `de14fb2`: the shell spec drives the real close path.
**Prevention**: Revoke on every path out of the list, not in `ngOnDestroy` alone. Recorded shortcut: a photo still listed when the picker is destroyed keeps its URL, because `incident-card` re-creates the picker over the same list.

## [2026-10-22] tracker/html: hand-built popup markup and a highlighter that ran on escaped text (F432)

**Problem**: Two diverging `escapeHtml` helpers, and vehicle popups and marker icons assembled from template strings, with feed text inside. The info panel's JSON highlighter ran its regexes over text that had already been HTML-escaped.
**Root Cause**: Escaping was remembered per call site and not structural. Once quotes are escaped, a regex that looks for `"` finds none.
**Fix**: `928799e`: one `core/util/escape-html.util.ts`; the highlighter matches the raw JSON and escapes each piece; the popup uses `createElement` and `textContent` and the marker glyph `createElementNS`, so no `innerHTML` is left in either file.
**Prevention**: Build DOM from third-party text with `textContent`. Match first, escape each piece after. Not checked in a running browser: a repeated `setOptions({ html: HTMLElement })` on an already open popup.

## [2026-10-22] ci/scripts: `node --test scripts/` fails on Node 24, `import.meta.main` is not available, and the release name was short on one side (F447, F248)

**Problem**: `node --test scripts/` failed with `MODULE_NOT_FOUND`. A script that must act only when run directly could not use `import.meta.main`. The sourcemap upload released the 7-character git hash while every event carried the 40-character one, so Sentry's release page never lined up with the events.
**Root Cause**: Node 24 does not expand a directory for `--test`. `engines` is only `>=24`, so `import.meta.main` cannot be relied on. `scripts/sentry-sourcemaps.mjs` took a 7-character git hash, and `sentrySharedOptions` stamps the full `buildInfo.hash` on every event.
**Fix**: `540a6b2`: `npm run test:scripts` is `node --test "scripts/*.test.mjs"` (quoted glob). The direct-run guards compare `realpathSync(process.argv[1])` with `fileURLToPath(import.meta.url)` (`fa85f64`). `a1a48dd`: both sides use the full 40-character hash.
**Prevention**: Quote the glob. Never shorten the release on one side only. Still open: whether App Hosting builds get a `SENTRY_AUTH_TOKEN`, and a CI push build cannot match a deployed bundle byte for byte.

## [2026-10-22] testing/specs: five ways a spec passed or hung for the wrong reason

**Problem**: A boundary assertion at exactly 3 days on a faked `Date.now()` failed. Awaiting `fixture.whenStable()` after a `routerLink` click hung under fake timers. `panel()?.click()` passed when the panel was missing. A `vi.stubGlobal` left on the last line of a test leaked when the test failed before it. A helper that returned `toEqual([])` printed string arrays as `Array(n)`.
**Root Cause**: `vi.waitFor` advances a Date-faked clock by its polling interval. `whenStable()` waits for timers that fake timers never fire. Optional chaining turns a missing element into a no-op. Cleanup after the last assertion does not run on failure. Vitest summarises long arrays.
**Fix**: Test 2d23h59m instead of 3d. Use real timers for the navigation case. Assert existence first or throw. Put `vi.unstubAllGlobals()` in `afterEach`. Throw an `Error` that carries the messages, as `expectNoAxeViolations` does. `src/testing/axe.ts` also records that importing axe-core sets `window.axe` and adds one inert window message listener per worker, which `isolate: false` tolerates; verify claims about a library's globals against its source, not a hand-rolled probe.
**Prevention**: See the 2026-09-15 `testing` entry for the `--filter` and `--include` traps. `npx tsc --noEmit -p tsconfig.spec.json` type-checks all specs in about 20 s without the full `ng test` build. A `?raw` CSS import returns an empty string in the test builder, so `styles.css` tokens cannot be unit-tested.

## [2026-10-22] ui/css: Tailwind v4 sorts same-property utilities by name, and `--X-foreground` is text on a tint (F461, F582)

**Problem**: `hover:text-destructive` on a ghost `hlmBtn` lost to the variant's `hover:text-foreground` (the vote button, see the 2026-10-21 `insiden/vote-button` entry). `bg-success text-success-foreground` read as dark green on green, about 2:1.
**Root Cause**: Tailwind v4 orders utilities of one property alphabetically by candidate name, so `hover:text-destructive` sorts before `hover:text-foreground` and loses by stylesheet order. `--success-foreground` is the text colour on a `bg-success/15` tint, the opposite of `--primary-foreground` (text on a solid fill). A light `--warning` on a card is 2.14:1, a fill or dot colour only.
**Fix**: `9168ca7`: `HlmCard`, `HlmCardContent`, `HlmSkeleton` and `HlmTr` merge a consumer class through `hlm()`. `vote-button` passes its state colour through the `class` input (`text-success hover:text-success`). `a2e7610`: the tokens, with `badge.spec.ts` pinning the tints.
**Prevention**: Pass a consumer colour on `hlmBtn` through the `class` input (twMerge), not through `[class.x]`. Use `--X-foreground` only on a tint. Known live conflicts: `hlmTh` with `!text-end` in `incident-history`, and `hlmCardHeader` with `flex-row` on the about page; `hlmCardHeader`, `hlmCardTitle`, `hlmCardDescription`, `hlmCardFooter` and the other table parts still use static host classes.

## [2026-10-22] templates: an `svg[...]` component needs `svg:`-prefixed children, and a bare `ng-template let-x` is `any` under `strictTemplates` (F319, F541)

**Problem**: A component with an `svg[app-brand-logo]` selector drew nothing. A repeated `ng-template` lost the typing of its `let-line` variable once `strictTemplates` was on.
**Root Cause**: Children of an attribute-selector SVG component are created as HTML elements unless they carry the `svg:` prefix. A bare `ng-template let-x` has an implicit `any` context.
**Fix**: `8b4a33e`: the children use `svg:` and the spec asserts SVG-namespace paths. `a325c21`: a type-only `BoardRowTemplate` guard directive (`ngTemplateContextGuard`) restores the `LinePulse` typing.
**Prevention**: Keep the `svg:` prefix. Type a repeated `ng-template` with a context guard directive. A backtick inside an HTML comment in an inline template literal ends the literal; that trap is the 2026-09-30 `repo/ts` entry.

## [2026-10-22] e2e: six traps found while widening the suite (F445, F223, F270, F560)

**Problem**: `route.fetch` to the mock failed with `ECONNRESET`. `pkill -f <pattern>` killed the caller's own shell. The dev bundle's first render took over 10 s under load and a lazy chunk failed once with `ERR_NETWORK_CHANGED`. In the Bash sandbox a closed localhost port hangs and stalls Playwright's `webServer` probe. An e2e spec that pins the app's request variables (`LineStatusHistory`) failed late after F424 changed the request. The vote control did not roll back on `ok:false`.
**Root Cause**: A reused keep-alive socket can be reset. `pkill -f` matches its own command line. A loaded machine slows the first render, and a stale dev bundle runs the old app. The vote control rolls back only on a thrown GraphQL error.
**Fix**: `routeGraphQLToMock` retries a reset socket (`maxRetries` 2). Run servers from symlinks with other names, start them yourself and run Playwright with `CI` unset in the sandbox. Rebuild the dev bundle after every rebase before judging a failure. The failure stub is `graphqlError()`. Before this pass every e2e run also made real requests to ads, Firebase analytics and installations and the Sentry tunnel; the shared `test` fixture aborts non-localhost hosts now.
**Prevention**: Every e2e spec stubs every operation it triggers, because the fixture fails the test after it and names the missing ones. A spec that needs an external host registers its own `page.route`. The mock (4301) and static (4300) servers are still shared by every checkout; the helpers and the config read `MOCK_GRAPHQL_PORT` and `STATIC_PORT`.

## [2026-10-22] repo/worktrees: `git stash`, shared log names and a missing pre-commit hook in parallel worktrees

**Problem**: A `git stash pop` in a `wt/` worktree took a sibling's stash. Fixed log names (`gate2.log`, `t2.log`, `b2.log`) in the shared scratchpad were overwritten by a sibling's run and gave false results. In one worktree the lint-staged pre-commit hook did not run, so formatting landed in a separate commit. An unquoted `$(...)` list was not word-split in zsh.
**Root Cause**: `refs/stash` is shared by all worktrees of one repository. The scratchpad is shared by sibling agents. `core.hooksPath` is `.husky/_` and was not active in that worktree. zsh does not split an unquoted command substitution.
**Fix**: None in code.
**Prevention**: Never use `git stash` in a worktree; copy files to the scratchpad or use `git diff > patch`. Use a per-package log directory. Run `npx prettier --check` before committing. Recurred on 2026-11-13 (F120): `core.hooksPath` is the relative `.husky/_`, which is gitignored and absent in `wt/*` worktrees, so lint-staged (Prettier and ESLint) silently does not run; run both by hand. Two more zsh traps (F136): a loop variable named `path` overwrites `PATH`, and `echo ======` fails (`=` expansion). Pass file lists to eslint through `xargs`. Gate runs took 110 to 190 s per test run and 2 to 4 min per build under machine load, and staging moved up to five times during one integration.

## [2026-10-22] ui/sheet: a closed `HlmSheet` stays mounted, so its focus trap and its dialog role must follow its open state (F294)

**Problem**: Once the alert bell's pre-prompt had opened once, each pinned row kept a closed but mounted `HlmSheet` right after its bell. One Tab from the bell landed on a focus-trap anchor, which sent focus to the hidden Allow button. Tab and Shift+Tab then cycled Not now and Allow inside an invisible panel. Escape could not leave, because the sheet acts on Escape only while it is open. Enter on the hidden Allow started `subscribe()` and the browser's permission prompt. The panel also kept `role="dialog"` and `aria-modal="true"` in the accessibility tree, so a screen reader could treat the rest of the page as inert. The bell spec checked only that focus returned to the bell, so it passed.
**Root Cause**: `HlmSheet` had `cdkTrapFocus` always on. The CDK inserts its two anchors as siblings of the trapped element, so an inert or invisible panel does not take them out of the tab order. The closed bottom panel was only translated off screen, with no `inert`, no `invisible` and no `aria-hidden`. Every sheet had this fault. It showed here because a new trap appeared after the bell of every pinned row.
**Fix**: `10d0366`: the panel binds `[cdkTrapFocus]="open()"`, so the anchors lose their `tabindex` while the sheet is closed, and `[attr.inert]="open() ? null : ''"`. `b9de99b`: the bell's prompt carries `role="dialog"` and `aria-modal` only while it is open. Two specs fail on the old code and pass on the fix: `sheet.spec.ts` ("HlmSheet once closed": no anchor with a `tabindex` and an `inert` panel, both back on reopen) and a bell spec (after Not now: no element with `tabindex >= 0` in the sheet, the prompt inside `[inert]`, no `[aria-modal]` and no `[role=dialog]`).
**Prevention**: A mounted but closed overlay has to leave the tab order and the accessibility tree, not only the screen: tie the focus trap to the open state and mark the panel `inert`. An `inert` panel drops focus to `body`, and `cdkTrapFocus` restores focus only on destroy, so a host that keeps a closed sheet mounted returns focus to its opener itself on every close path (the bell does). Bind `role="dialog"` and `aria-modal` only while open. A spec that checks focus return does not prove the closed state: assert that nothing inside the closed sheet is tabbable. See also the other `ui/sheet` entries.

## [2026-10-22] push/worker: the FCM worker is a second service worker at its own scope, and ngsw must not prefetch it (F294)

**Problem**: Web push needs `firebase-messaging-sw.js`, a second service worker beside `ngsw-worker.js`. Added carelessly, it would be prefetched and cached by ngsw, served with the one-year `max-age`, or registered at `/`, where it competes with ngsw for the page. A worker also cannot import the app, so it has no access to the Firebase config in `environment.ts`.
**Root Cause**: Files in `public/` land in the build output root beside the hashed chunks, and the `app` group of `ngsw-config.json` matches `/*.js`. The file's name does not change between deploys. The Firebase SDK registers the worker itself, on the first `getToken()`, at its default scope `/firebase-cloud-messaging-push-scope`, which is not the site root.
**Fix**: `d26d23c`: `scripts/firebase-messaging-sw.mjs` generates `public/firebase-messaging-sw.js` on every `npm run generate`, through `scripts/generate-firebase-config.mjs`, with the Firebase web config as literals. The file is gitignored, like `favicon.svg`. It loads the compat SDK of the installed `firebase` version from `www.gstatic.com` with `importScripts`. `ngsw-config.json` excludes it from group `app` (`!/firebase-messaging-sw.js`), `staticCacheControl()` sends `no-cache` for it, and `ngsw-config.spec.ts`, `server-cache-control.spec.ts` and `firebase-messaging-sw.spec.ts` pin those rules. The worker controls no page, so it never meets `ngsw-worker.js`. `d3b8324`, `23c5e99`: while `FCM_VAPID_KEY` is empty, which is production today, no control loads the push service and nothing from `core/push/` is downloaded.
**Prevention**: Never register the FCM worker at `/` and never hand-edit the generated file. The gstatic URL carries the installed `firebase` version, so the worker follows a `firebase` update on the next `npm run generate`. Add every new non-hashed file in `public/` to `staticCacheControl()`, and every new script there to the ngsw exclusions. To turn alerts on, put the public key into `FCM_VAPID_KEY` in both `apphosting` files (`docs/COMPONENTS.md`, Installable app and service worker). Registration, delivery and the click-through have never been tried against a real key.

## [2026-10-22] push/links: a push link names the backend's origin, and a path that starts with `//` leaves the site (F294)

**Problem**: The backend writes `{FRONTEND_BASE_URL}/insiden/<date>` into a push link, and `FRONTEND_BASE_URL` defaults to the production origin. The first worker opened only links on its own origin. On the staging App Hosting site or a preview URL it closed the notification, stopped the SDK and opened nothing, and the in-page toast's Open link went to production. A tap could also fail to open the page on any origin: the worker read the link only from `fcmOptions.link`, but FCM can deliver it as `notification.click_action` in the payload, and a handler that finds no link hands the tap to the SDK, which focuses any open app tab without navigating.
**Root Cause**: The link is absolute and built by the backend, and its origin is deployment configuration. `new URL(pathname, origin)` with a pathname that starts with `//` is protocol-relative and resolves to another host, and the same string as an `<a href>` navigates off-site. The SDK itself reads `fcmOptions.link ?? notification.click_action`.
**Fix**: `8e440cd`: the worker's `notificationclick` and the toast's Open link both open the link's path, query and fragment on this origin. `linkOnOrigin(link, origin)` builds the URL with `pathname`, `search` and `hash` setters on `new URL(origin)`, so a `//host` path stays a path. `552ab9f`: the handler reads both fields. The specs cover a foreign-origin link, a `//host` path and a `click_action` link.
**Prevention**: Treat a link in a push payload like user input: move it onto this origin with URL setters, never with `new URL(path, origin)`. Read the link wherever the SDK reads it. The backend still has to send from an https `FRONTEND_BASE_URL` (`docs/COMPONENTS.md`).

## [2026-10-22] push/permission: `Notification.permission` changes behind the page's back, and the prompt needs the tap (F294)

**Problem**: The first service read the permission once, in its constructor. A rider who unblocked notifications in the site settings kept seeing "blocked" until a reload. A rider who reset a granted permission to "default" skipped the pre-prompt and `requestPermission()`, so `getToken` asked for the permission itself, after awaits and outside the tap's user activation. Firefox refuses that, and the rider got the "Couldn't turn on alerts" toast. Two related faults: the bell could offer "Sign in to get alerts" to a signed-in rider while Firebase was still restoring the session, and a Mac's Safari tab got the iOS Home Screen hint.
**Root Cause**: No event reports a permission change everywhere, and a long `await` chain loses the tap's user activation. `AuthService.isLoggedIn()` is false until Firebase restores the session. `navigator.standalone` is WebKit's property, not an iOS-only one, so `=== false` alone does not mean an iOS tab, and an iPad reports itself as a Mac.
**Fix**: `4dfe77d`: `PushService.syncPermission()` re-reads the permission. `subscribe()` calls it before it decides whether to ask, and the bell calls it on every tap before its inert check, so an unblocked site acts on the tap and a site reset to "ask" gets the pre-prompt, with `requestPermission()` inside the click. `441960b`: `injectPushService()` waits for `AuthService.whenReady`. `665b404`: the hint needs `navigator.standalone === false` and `navigator.maxTouchPoints > 0`.
**Prevention**: Read the permission again at each tap, and call `requestPermission()` before the first `await` of the handler. Anything that offers a sign-in, or decides signed in against signed out, waits for `auth.whenReady`. A Playwright check of the pre-prompt has to stub `Notification.permission` (`Object.defineProperty` on `Notification`) or grant the permission in the context, because headless Chromium reports `denied`. Known and unchanged: the profile card's "blocked" note shows the permission as the service last read it (at start-up and on each bell tap), so an unblock drops the note only after a reload or a bell tap. A `navigator.permissions` `change` listener would make it live.

## [2026-10-22] push/state: the stored alert state is copied into memory, and some changes leave a backend row behind (F294)

**Problem**: Account A signs out in one tab, which clears the stored alerts and unregisters the token. Account B signs in in another tab, where no `resume()` runs. That tab still showed A's lines as on, and a tap by B would have registered A's remaining lines under B's account. Three gaps remain. When `resume()` registers a replaced FCM token, it leaves the old token's backend row, as `subscribe()` already did. If another tab writes the alert state while this tab's `subscribe()` is in flight, the last register to land wins. When the account changes without a sign-out (a session expiry), the backend row keeps the first account until someone registers again.
**Root Cause**: `PushService` reads `localStorage` once into memory. A `storage` event never fires in the tab that wrote the key, and the page did not listen for it in the other tabs. `registerPushToken` replaces the whole line list, so the last register to land wins. The backend deletes a stale token row when FCM answers `UnregisteredError`, and the client cannot unregister another account's row.
**Fix**: `690524e`: the service listens for `storage` events on `rosak:push:v1` (or a cleared storage) and re-reads the state, bumping a counter so that an in-flight `resume()` answer cannot overwrite it, and it removes the listener with the `DestroyRef`. `ffcffc0`: when notifications are allowed and the backend still has lines, `resume()` asks the SDK for the current token and registers a replaced one quietly with the same lines, unless the rider changed alerts meanwhile, so alerts no longer stop silently after a token rotation. `d9aa3b2`: `forget()` awaits nothing (see the `offline/auth` entry). `67ceecc`: the board spec provides an empty `FCM_VAPID_KEY`.
**Prevention**: In-memory state copied from `localStorage` listens to `storage`. Do not describe the cross-tab race as closed. If FCM ever kept both tokens of a browser alive, that browser would get duplicate alerts until the backend deletes the old row. A spec that renders a pinned row creates the bell. The test build has an empty `FCM_VAPID_KEY`, so the bell loads nothing, but a developer who exports `FCM_VAPID_KEY` before `npm test` makes such a spec load the real `PushService` and `AuthService`. Provide `{ provide: FCM_VAPID_KEY, useValue: "" }` in every spec that renders a pinned row. `GraphQLClient.request` has a fixed parameter list: spreading a conditional array into it fails TypeScript, and a trailing explicit `undefined` breaks specs that compare `mock.calls` with `toEqual`, because the arrays differ in length. Pass a real options object (`register()` always passes `{ quiet }`). If `firebase/messaging` fails to load during `resume()`, the error can be reported twice, by `listen()` and by `resume()`.

## [2026-10-22] ui/info-popover: a `disabled` control never fires the click that opens its tooltip (F294)

**Problem**: The alert bell has four states in which it cannot work (not set up, blocked in the browser settings, an iOS tab, not supported), and each needs a tooltip that says why. A `disabled` button would never open it.
**Root Cause**: The `triggerTpl` wrapper of `InfoPopover` listens for the click on its trigger, and a `disabled` button swallows the click.
**Fix**: `32cbdae`: the bell uses `aria-disabled`, returns early from `onBell()` in the inert states and while busy, and styles itself with `aria-disabled:opacity-50`.
**Prevention**: A control whose tooltip explains why it is off uses `aria-disabled`, never `disabled`, and its handler guards itself. Known and unchanged: on touch the `triggerTpl` wrapper toggles on every tap, so a tap that acts (it opens the pre-prompt or switches the alert) also opens the tooltip, and while the request is busy its heading still names the state before the tap. The pin behaves the same way. `event.stopPropagation()` in `onBell` would also stop the document click that closes any other open popover, so `docs/components/home.md` documents the behaviour and leaves it as built.

## [2026-10-22] specs/router: a component that gains a `RouterLink` needs `provideRouter([])` in every spec that renders it (NG0201, F293)

**Problem**: Linking the station names made the specs of the incident card, the report station strip and spotting history fail with NG0201 `No provider found for ActivatedRoute`. Removing `provideRouter([])` from `line-status-reports.component.spec.ts` failed 9 of its 17 tests.
**Root Cause**: `RouterLink` injects `ActivatedRoute`, and a bare TestBed does not provide it.
**Fix**: `3f03951`, `d49cb05`, `2952de0`: those specs provide `provideRouter([])`, and each link spec asserts the `href` (`/station/<id>`).
**Prevention**: When a component gains a `RouterLink`, grep for every spec that renders it and add `provideRouter([])`. Assert the `href`, not a click. A null `[routerLink]` on an `<a>` removes its `href` and leaves a non-focusable label.

## [2026-10-22] station/links: the report strip groups by display name, and the backend keeps those names unique (F293)

**Problem**: The first build left a strip chip unlinked, with a null `routerLink` and so no `href`, when two station rows shared a display name. It came with a spec and two doc sentences about a case that the database forbids.
**Root Cause**: The strip tallies the loaded reports by `station.displayName`. Nothing in the frontend says that `operation.Station` has a unique constraint on `display_name` (`rosak_backend/operation/models.py`), so the author guarded against a collision that cannot happen.
**Fix**: `b3a8c56`: each strip entry keeps its one station id, typed `string`, and every chip links to `['/station', stationId]`. The shared-name branch, its spec and its doc sentences are gone, and `home.md` and `station.md` state the constraint.
**Prevention**: Before you write a branch, a spec and a doc sentence for an "ambiguous" case, read the model's constraints. The grouping is safe only because of that constraint: if the backend ever drops it, two stations would merge into one chip that links to one of them, and the strip must then group by id. Do not write that every station name links: the names inside a line card's report rows (`report-station`) are plain text, and the places that link are the incident cards, the strip, spotting history and the line page's assets tab (`/spotting/:lineId/details/assets`, not `/details`). A pending (`DRAFT`) incident shows its station badges on `/insiden`, but the station page lists `LIVE` incidents only, so such a badge opens a page that does not list it (`docs/components/insiden.md`).

## [2026-10-22] home/layout: a lazy block that reserves height only for its skeleton jumps on any shorter answer (F213)

**Problem**: The first typical-week strip reserved 256 px for its skeleton and nothing for its other states. A one-sentence answer ("No reports in the last 6 weeks"), the sparse sentence or the retry banner then dragged the reports list below it up under the rider's finger, by 236, 196 and 142 px at 390 px (measured in Chromium). The empty answer is a common one, because the backend answers `[]` for a line with no report in the window.
**Root Cause**: The repo's convention is that every state of a lazy block shares one reserved height (the hourly chart's `CHART_STATE_MIN_HEIGHT_CLASS`, `min-h-40`), and the strip applied it to the skeleton only. jsdom does no layout, so no unit spec could see the jump.
**Fix**: `4a123db`: the skeleton, the banner, both sentences and the table sit in one block (`data-testid="line-week-profile-body"`) with `min-h-64` (`WEEK_STATE_MIN_HEIGHT_CLASS`) and no fixed `h-*` class. The block is 256 px for each sentence and the banner, 266 px for the table at 390 px and 256 px at 1280 px. A unit spec pins that every state sits inside the block, and five e2e scenarios measure the section and the reports list from the skeleton to each answer.
**Prevention**: Put every state of a lazy block inside one container that carries the minimum height, and measure it in a real browser. An e2e height test has to measure an element that exists in both the old and the new implementation (here the whole section), or its mutation check fails for the wrong reason: the first version measured the new body test id, and every scenario timed out against the old component instead of failing on the height. Against the previous component, four of the five scenarios fail by -236, -196, -142 and -9 px. A line with no reports now shows a 256 px block with one sentence, under the chart's own 160 px empty state. That is the cost of no jump, and whether to keep it is the owner's call.

## [2026-10-22] home/typical week: put the strip in the expanded panel, read an all-zero answer as no data, and keep each sentence true alone (F213)

**Problem**: Five things went wrong or nearly did. (1) The package brief put the strip "in the line status sheet under today's history", but `line-status-sheet.component.ts` is the link-less report form, with no history and no `dayStartHour`. (2) `lineStatusWeekProfile` answers all 168 slots, with count 0 and no dominant status for the empty ones, for any line with at least one report in the window, and `[]` only for a line with none. A line with a few reports in six weeks therefore has a full answer and no hour that reaches the threshold of 3. (3) A cell's sentence, which is also its `aria-label` and the hover readout, said `Monday 01:00–02:00` for a report filed at 01:30 on Tuesday, because the service day starts at 03:00. (4) The readout sat above the table. At 390 px a mixed hour's sentence wrapped, pushed the table down 12 px and left a still pointer over the row above, so aiming at Thursday 04:00 read Wednesday. (5) The methodology copy said that one or two riders are not a pattern, but the backend counts reports, so one rider's three reports in the same weekday and hour clear the threshold.
**Root Cause**: (1) A package description is not the code. (2) The backend fills the grid, and the frontend has to read "no qualifying hour" out of it. (3) The caption that explains the service day is out of reach of a screen reader at the cell. (4) A readout above a wrapping table changes the table's position on hover. (5) `bucket_week_profile` tallies `LineStatusReport` rows with no per-user dedupe.
**Fix**: `848df82`: the strip sits in the expanded panel of the card and of the row, between today's hourly chart and the recent reports, takes `lineId` only, and puts the readout below the table. A unit spec pins the DOM order, and an e2e test measures the table's top (331 px, against 343 px with the readout above). `eff6129`, `848df82`: an all-zero list reads "No reports in the last 6 weeks", a list with reports but no hour at the threshold gets its own sparse sentence, and a cell under the threshold is the muted track, never a status. `419b4c5`: the hours before 03:00 read "night" (`Monday night 01:00–02:00`). `d8b6e6d`: the definition counts reports, "not faults and not different riders".
**Prevention**: Read the real component before you trust where a package description puts a feature. Treat an all-zero list as no data, and give "data but below the threshold" its own state. A sentence that doubles as an `aria-label` or a readout has to be true read alone. Say "reports" where the backend counts reports. Put a hover readout below the cells it describes. Known and unchanged: the hourly chart's readout sits above its bars, which is the same shape, but its targets are columns, so it cannot read the wrong bar, and it was not measured. "Night" assumes a service day that starts in the small hours, so reword it if `dayStartHour` ever passes about 06:00. The cells have no focus stop, so only a screen reader walking the table hears the numbers. The local seed data is all on one weekday (Thursday, 28 days ago), so a real-data screenshot shows one row: use the e2e mock for multi-day layouts.

## [2026-10-22] testing/isolate: a spec file leaks state into the next file in its worker (`isolate: false`)

**Problem**: A full `npm test` failed at random in files that pass alone, and a rerun passed. `rt-marker-layer.controller` and `tracker-map` failed at file level with `The "obj" argument must be an instance of Blob`. `gtfs-static` failed with `expected vi.fn() to be called at least once`. `line-overview` counted four toasts.
**Root Cause**: `@angular/build:unit-test` runs Vitest with `isolate: false`, so one worker runs many spec files on one jsdom window and one module cache, and a leak fails only for the files that meet in a worker. Vitest runs the previous run's failed files first, which is why a rerun passes. Three leaks were found. (1) `my-spottings.component.spec.ts` and `photo-picker.component.spec.ts` deleted `URL.createObjectURL`. The test DOM's `URL` has its own, which converts a jsdom Blob for Node. Without it, Node's inherited static rejects a jsdom Blob, `mapbox-gl` calls it at import and Node caches the failed import, so every later file that loads `@antv/l7` fails. (2) `vi.mock` registrations are per file but the module cache is not. A unit first loaded by another file keeps its real imports (`gtfs-static` kept the real Sentry), and a unit first loaded under a mock stays bound to it for the next file (`rt-marker-layer.controller` got the `tracker-map` L7 mock, and a real `AuthService` would be built on `about.page.spec`'s stubbed `firebase/app`). (3) `toastState` of `@spartan-ng/brain/sonner` is a process-wide singleton in `node_modules`, and `app.spec.ts` leaves three toasts behind.
**Fix**: `375bbae`: both specs spy and restore. `107594c`, `db5f799`: the five specs that `vi.mock` a shared module start with `vi.hoisted(() => vi.resetModules())` and end with `afterAll(() => vi.resetModules())`. `adb0196`, `290bf32`: `src/test-setup.ts` empties the toast list in a global `beforeEach`. `66fd878`: `src/test-hygiene.spec.ts` fails the suite for a `vi.mock` without the pair and for a `delete` or `Reflect.deleteProperty` on a member of `URL`, and checks its rules against 11 fixtures.
**Prevention**: Treat "passes alone, fails in the suite" as a leak and not as a flake. Restore what a spec changes: spy and restore, never `delete`. Give a spec that `vi.mock`s a shared module the reset pair, or stub a TestBed seam (`LOAD_FEEDBACK`, `UPLOAD_ERROR_REPORTER`) where the unit has one. Specs are not asked to empty the toast list, because ordinary app code writes to it. The guard reads source with regexes, so a leak written another way (an aliased `vi`, an `Object.defineProperty` that is never restored, `vi.doMock`) slips past. Chase those with a one-worker seeded shuffle: a throwaway `--runner-config` with `test: { maxWorkers: 1, fileParallelism: false }` and `sequence: { shuffle: { files: true }, seed: 11 }` runs the suite in about 90 to 110 s (recipe in `docs/COMPONENTS.md` -> Unit-test isolation). `ng test --isolate` removes the whole class but ran in 342 s against 111 s. `isolate: false` is now pinned in `angular.json` (`projects.web.architect.test.options`), so a future builder default change cannot flip it silently. Recurred on 2026-11-13 (F244): a server spec that renders with DOM emulation off writes into the shared jsdom document (`Meta.updateTag` leaves og tags that break `station.page.spec`'s "no og:title" expectation), so `renderOnServer` in `src/testing/server-render.ts` restores `document.head` and `body` itself, not each spec (`aeeb5195`). The same family inside one file (F218): a stub that records `removeEventListener` in a file-level list reset in `afterEach` receives the previous test's late fixture teardown, because TestBed destroys fixtures after the spec's `afterEach`; keep such lists in the stub's closure (`bc68ca72`).

## [2026-10-22] testing/globals: `matchMedia` and `indexedDB` stubs that some specs leave installed for the rest of the worker

**Problem**: A few specs install a global at module scope and never remove it, so every later file in the same worker sees it. `home.page.spec.ts` and `compact-nav.component.spec.ts` assign a permanent `window.matchMedia` stub when the test DOM has none. `image-upload.service.spec.ts` installs a global fake `indexedDB`. Four specs leave `rosak:preferences:v1` in `localStorage` with no victim found. A later file that assumes jsdom has no `matchMedia` (`info-popover.spec.ts` has a test for the absent case) can then run against the stub and no longer test the absent case.
**Root Cause**: With `isolate: false` a global assigned at module scope outlives its file. `src/test-setup.ts` does not install `matchMedia` on purpose: `info-popover.spec.ts` asserts the absent path, and half a dozen specs drive `matches` per test with their own `vi.stubGlobal`, which a global default would change silently.
**Fix**: Not fixed. The testflake package left them alone on purpose, and `test-hygiene.spec.ts` does not look for them.
**Prevention**: In a new spec use `vi.stubGlobal` with `vi.unstubAllGlobals()` in `afterEach`, never a bare assignment. Do not "fix" the fake `indexedDB` without running the `firebase/auth` specs, because other specs rely on it. A spec that needs `matchMedia` absent has to remove it itself.

## [2026-10-22] testing/timeouts: a first render takes up to 8 s on a busy machine, and `vi.waitFor` keeps its 1 s default

**Problem**: Correct tests timed out at random in a full run. A component's first render took 0.4 to 1.5 s alone and up to 8 s while other test runs shared the machine. A test's reported time includes its hooks, so a 7 s line can be a pass. After the limits were raised, a `vi.waitFor` that covers a slow first render can still fail after 1 s.
**Root Cause**: Vitest's defaults of 5 s a test and 10 s a hook sit inside the normal variation of one worker per core on a shared box. `vi.setConfig` has no `waitFor` option (TS2353), so the `vi.waitFor` default of 1 s cannot be raised globally, and `vi.waitFor` has about 165 call sites. A hook's timeout is read when the hook is registered, so a `beforeEach` registered above `vi.setConfig` kept the old 10 s limit.
**Fix**: `31693d4`: `src/test-setup.ts` sets 15 s and 30 s. `290bf32`: `vi.setConfig` runs above the global `beforeEach`. Recurred on 2026-11-13 (F245): the first `overrideComponent` compile in a worker loads the JIT compiler, and `compileComponents` took 9,970 ms alone on a busy machine, more while a gate shared the CPUs. So `tracker-shell.page.spec.ts`'s `beforeEach` failed once with "Hook timed out in 30000ms" (the same tree passed before and after), and `e335a06a` gives that hook 90 s.
**Prevention**: Pass `{ timeout }` to a `vi.waitFor` that waits for a slow first render. A spec whose `beforeEach` uses `overrideComponent` on a large component raises its own hook timeout, and the tests column of a verbose run shows the cold cost (later tests in that file take under 100 ms). Re-run a timeout on a quiet machine before you read it as a fault in the code. The raised limits make a test that really hangs fail three times later, so it shows up as a slow suite.

## [2026-10-22] specs: object mocks, exact-list pins and shared jsdom storage break when a feature adds a member

**Problem**: Adding `noticesFor`, `plannedWorksFor` and `requestPlannedWorksRead` to `HomeStore` broke six specs that mock the store by value (`TypeError` as soon as a row, card or board read the new member), and the `pro-dashboard` spec's `requestIncidentsRead` `calledTimes(1)` became 2 because the board and the widget both call it. A new methodology constant failed `methodology-render.util.spec.ts` until its key list was updated. `app.routes.spec.ts` pinned `HOME_ROUTES[0].providers` with `toEqual`. A spec that renders `ReportFormComponent` or `LineStatusSheetComponent` failed with `this.auth.user is not a function`. A saved draft or outbox entry leaked from one test into the next.
**Root Cause**: A by-value mock has exactly the members that its author listed. `methodology-render.util.spec.ts` pins the exact key list of `METHODOLOGY_CONSTANTS`. An `EnvironmentProviders` value such as `provideReportOutboxFlush()` is a new object on every call, so `toEqual` never matches. Both forms now call `auth.user()` on restore. jsdom keeps `sessionStorage` and `localStorage` across the tests of one spec file.
**Fix**: The specs were updated: `user: signal(...)` on the `AuthService` stubs of the report form, spotting shell and cold-open specs, a length check and the first three providers in `app.routes.spec.ts`, and both storages cleared in `afterEach` in the form specs.
**Prevention**: When a store gains a member, grep its specs for hand-made stand-ins and add the member everywhere at once. Add a new methodology constant to the key list in `methodology-render.util.spec.ts`. Clear `sessionStorage` and `localStorage` in `afterEach` in any spec that edits a form with a saved draft. Declare the arguments of a mock whose calls you inspect (`vi.fn(async (..._args: unknown[]) => x)`), because `vi.fn(async () => x)` infers no parameters and `mock.calls[0][1]` fails with TS2493 in the test build. Angular removes whitespace between sibling elements, so a chip's `textContent` has no spaces (`YoursRun 7`): assert on child elements and not on joined text.

## [2026-10-22] build/bundle: a route's `providers` are eager, a lazy empty-path route needs `pathMatch: "full"`, and the metafile overstates sizes (F120)

**Problem**: `app.routes.ts` listed `HomeStore`, `HomeViewModeService` and `LineStatusSheetService` as the `""` route's `providers`. Those imports put the home data layer, the methodology registry (21 kB) and Firebase Auth (through `AuthService`, 108 kB of metafile bytes) into `main` for every route, and the initial total was 997.74 kB against the 1,000 kB error budget. A lazy version of that route has its own trap: without `pathMatch: "full"` the router fetches the home chunk on every first navigation, for any URL.
**Root Cause**: `providers` in an eagerly loaded route table are static imports with their whole import chain. An empty path is a prefix of every URL, so a lazy `""` route with children is tried for each one.
**Fix**: `14e4f5c`: the page and its providers moved to `features/home/home.routes.ts`, loaded with `loadChildren` and `pathMatch: "full"`. The initial total fell to 841.90 kB and `main` from 393.21 kB to 237.37 kB. `26fe6bc`: `app.routes.spec.ts` walks the static imports from `main.ts` and fails when they reach `features/`, `shell/` or `core/{auth,graphql,preferences,methodology}/` (and later `core/offline/`). Removing `pathMatch` fails 7 of its 10 route tests.
**Prevention**: Put route-scoped providers on a lazy child route, never in `app.routes.ts`. A lazy `""` route needs `pathMatch: "full"`. The walk is a regex over source text: a plain import that is used only as a type counts as eager (write `import type`), and an import that is not relative is not followed. A spec that reads source files types `process.getBuiltinModule("node:fs")` by hand, because the spec type-check has no Node types. To measure, `npx ng build --stats-json` writes `dist/web/browser-stats.json` (not `dist/web/browser/stats.json`). Walk that esbuild metafile from `main-*.js` through its `import-statement` imports, and expect its `bytesInOutput` to overstate the emitted size by about a fifth, so quote the sizes the build prints. `dist/web/prerendered-routes.json` is empty because nothing is prerendered, so an SSR HTML comparison needs the built server running. A cold load of `/` now fetches 46 files for the same bytes (42 before). The next candidates (markdown, reCAPTCHA, Analytics, Sentry) are in `docs/COMPONENTS.md` -> Initial bundle. Markdown and reCAPTCHA left `main` on 2026-11-13 (F120, `42301496`, `d1e7b247`; see the 2026-11-14 entry on root providers) and Analytics followed on 2026-11-14 (F555, `4a38fc43`), so Sentry is next.

## [2026-10-22] core/graphql: the SSR transfer cache keys on method, URL and body, so a signed-in reader could get the anonymous answer (`isMine`, F292)

**Problem**: The "Yours" tag on the vehicle history never showed. The backend answers `isMine` only for a request that carries `firebase-auth-key`, and the first version sent no token, so every row read `isMine: false` for every viewer. The spec had mocked `GraphQLClient` and returned `isMine: true`, so it passed. Once the token was sent, a second hazard remained: Angular's SSR transfer cache could answer the signed-in request with the server's anonymous copy of the same query.
**Root Cause**: `EventScalar.is_mine` reads `info.context.user`, which comes only from the `firebase-auth-key` header. When this was found nothing added the header, so a bare `GraphQLClient.request` was anonymous; since F191 the auth interceptor adds it for a signed-in viewer (`79a5195`). The transfer cache keys on method, URL, body and params, never on headers, and skips only `authorization`, `proxy-authorization` and `cookie`. Until the app first stabilises, a token-bearing POST for the query that the server rendered hits the cache.
**Fix**: `68f0869`: the history sends a signed-in viewer's token, asks for the first page again (limit 20, offset 0) when `isLoggedIn()` changes, swaps it in where it stands and drops any answer that a newer request has replaced. `925f83e`: `GraphQLClient.request` set `transferCache: false` for any request that carried `firebase-auth-key`. Since F191 the interceptor sets it when it attaches the token (`79a5195`), and `GraphQLClient.request` no longer does.
**Prevention**: A viewer-dependent read goes through `GraphQLClient.request`, and the auth interceptor signs it (F191); never attach the header by hand. A spec that mocks `GraphQLClient` and returns the viewer-dependent field proves nothing, so the signed request is pinned in `auth.interceptor.spec.ts`. Ask anonymously at once and upgrade when `isLoggedIn()` flips. Do not gate the first request on `auth.whenReady` for a server-rendered list: hydration swaps the server rows for a skeleton until Firebase restores, and then pays a network call because the cache is already off. An `await` before `graphql.request` delays it by a microtask and breaks specs that count requests right after the render, so await only when there is a token to wait for. A stale-answer guard needs two tests (the old answer lands first, and it lands last) and a third for the loading flag. The opt-out is central, so it also covers `HomeStore.loadVoteOverlay`, which sends the token for the query that the server rendered. That is probably a latent race there, now closed, and it was not tested. The token path was never run against a real Firebase session. A signed-in hard load shows the list without tags until the session is restored, and a sign-in or sign-out restarts the list at page 1.

## [2026-10-22] home/incidents: the Pro widget's `OR: { ongoing: true }` read listed drafts on a public page (F077)

**Problem**: The Pro incidents widget listed drafts and reports pending approval to anonymous visitors. Sharing its read with the board's Notice chips would have put them on every rider's board.
**Root Cause**: The widget sent `filters: { OR: { ongoing: true } }`. `ongoing` only checks that the end time is null, and the root `calendarIncidents` field has no status gate, because the `/insiden` calendar needs the unapproved ones. The `insiden/export` entry below has the same cause.
**Fix**: `48474d0`: the shared ongoing read sends the literal `{ filters: { status: LIVE, activeNow: true }, order: { startDatetime: DESC } }`, and the planned-works read sends `{ status: LIVE, upcomingWithinDays: 7 }` (`4339386`). Both objects are frozen all the way down, because `Object.freeze` is shallow: freezing only the outer object left `filters.status` mutable. `home.queries.spec.ts` pins `LIVE` and the 7. The widget's set changed: `activeNow` is "started and not yet ended", so an incident with a future end time is in and one with no end time that has not started is out.
**Prevention**: Every rider-facing read of `calendarIncidents` sends `status: LIVE`. Keep the variables compile-time literals with no `new Date()`, so the server render and the hydrated page send the same object and TransferState is reused.

## [2026-10-22] home/board: a per-line signal must feed the quiet fold, and a pin does not move a broken line out of Needs attention (F077)

**Problem**: In the first build the Notice chip was invisible on every Normal line, which is the case F077 exists for. Separately, a pinned line that needs attention stayed a card with no Planned works chip.
**Root Cause**: The quiet fold ("N lines running normally") hides a line that is in service and has no attention state, no reports and no pin. `isQuietLine` decided from the line alone, so a chip on such a line went with it. A pin does not move a broken line out of Needs attention (attention wins), so "pinned lines" are in two places, My lines rows and Needs attention cards, and an opt-in keyed on `myLines()` alone missed the card.
**Fix**: `21d223f`: `isQuietLine` and `splitQuietLines` take `hasNotice`, and the board passes `store.noticesFor(id).length > 0`, so a Notice takes a Normal line out of the fold. `67c042e`: the card takes its pin state and draws Planned works, and the board's effect starts the planned read for a pinned row or a pinned card.
**Prevention**: A new per-line row signal feeds `isQuietLine`. Anything "for pinned lines" covers cards as well as rows. Known and unchanged: on a client-side first visit (no server answer in TransferState) a Normal line with a Notice starts folded and moves out when the read lands, if the lines answer first. Holding the decision until the read settles would make the All lines group wait on a supporting read, so it is documented in `docs/components/home.md` and not fixed.

## [2026-10-22] home/store: a chip that says "running now" must ride the beat, and a beat-refreshed read must keep its last good data (F077)

**Problem**: The first build never re-read the two incident lists, so a tab left open kept a Notice for an incident that had ended (and a Planned works chip for works already under way), beside line statuses redrawn every 30 seconds. Wiring the reads to the beat exposed the next trap: the rule "the failure flag wins over the payload" would blank every chip after one transient failed refresh.
**Root Cause**: An isolated lazy read that is left out of the beat goes stale without a sound, because `activeNow` and `upcomingWithinDays` are evaluated by the backend once, at request time. For a read that is refreshed, `graphqlResource().data()` already holds the last good answer, and the failure flag hides it.
**Fix**: `9518488`: `reloadFirstPages()` (the 30 s beat, the manual Refresh and `start()` re-entry) re-reads each list that a surface has asked for. `reloadAll()` stays out, because a submit, an edit or a report changes no approved incident. Neither read joins `isRefreshing` or `hasError`. A failed refresh keeps the last good chips, and a read that never answered draws nothing. Removing the reload failed 6 store specs.
**Prevention**: A chip that claims "now" rides the beat. For a refreshed read, keep the data and leave the hide decision to the surface that wants it. The Pro widget still hides on `incidentsFailed()`, so on a failed refresh it disappears, and its neighbours reflow, until the read's own retry (5 s, doubling) succeeds. A spec or e2e test that counts "exactly one request" becomes time-dependent once the page has a 30 s beat, because a slow machine lets a second read in: assert on every request's variables, or on "more than before" (`0a57ec4`). With `httpMock.verify()` in `afterEach`, one failing spec that leaves requests pending cascades into the next specs of its describe: removing one line failed 6 specs, only 2 of which test that line.

## [2026-10-22] home/SSR: the Notice chips cost one extra backend read per server render (F077)

**Problem**: The board's constructor issues the ongoing-incidents read, so every server render of `/` makes one more backend read. The planned-works read is client-only.
**Root Cause**: A chip that is in the server HTML needs its answer before the render finishes. A `graphqlResource` read started in a constructor is awaited by SSR, and its answer rides TransferState, so the hydrated page sends no second request. A chip that waits for the browser would draw after hydration, and a Normal line with a Notice would start folded and then move.
**Fix**: Kept on purpose, and `docs/components/home.md` states the cost. The alternative is to start the read in `afterNextRender`, which the owner has not chosen.
**Prevention**: Treat a new read in a page constructor as a backend cost per render and a wait for the server, and say so in the component doc. Playwright's request log does not show requests that TransferState served, so "the browser sent no ongoing read" is expected after SSR: confirm it with the `ng-state` JSON in the HTML. The 2026-10-19 `home/SSR` cold-start entry has not been re-measured since.

## [2026-10-22] a11y: `aria-label` on a link replaces its visible words, and `opacity` on badge text breaks contrast (F077)

**Problem**: The first Notice link was named `Notice: <title>` and pointed `aria-describedby` at the severity word, so the visible "Major" was not in its accessible name, and a voice-control user could not say "click Major" (WCAG 2.5.3, label in name). The Planned works link reordered its date the same way, and the "+N" link was named "2 more on the incident calendar". `opacity-80` on the severity word and the planned date measured 3.5:1 (red, light), 4.2:1 (amber, light) and 3.4:1 (red, dark) against 4.5:1 for 12 px text.
**Root Cause**: `aria-label` replaces a link's content as its name, so a visible word it drops or reorders is lost, and `aria-describedby` adds a description and not a name. The specs and the e2e test asserted the `aria-label`, so they passed with the defect present. An opacity class lowers the contrast of text inside a tinted badge.
**Fix**: `e84055f`: the links have no `aria-label` and no `aria-describedby`, so the visible words are the name: `Notice Major <title>` and `Planned works Sun 25 Oct <title>`. Chromium puts a space between a chip's flex items, which was checked with CDP `Accessibility.getFullAXTree`. The "+N" label starts with its "+N", and each strip's list is named `Incidents on <line display name>` through a required `lineName` input. `2473a6a`: no word on a chip is dimmed. A component spec checks that any `aria-label` in a strip contains the link's visible words and fails if an opacity class returns, and e2e asserts the names by role with `exact: true`.
**Prevention**: Name a link from its content. An `aria-label` that has to stay starts with the full visible text. Assert the accessible name and not the attribute. Never dim text inside a tinted badge. Recurred on the report station strip (F293): once each chip was a link, its name was the station and a bare count (`KLCC 3`), with no hint that the number counts reports. A visually hidden ` report` or ` reports` after the count (singular for 1) makes Chromium name it `KLCC 3 reports` (`01cde3a`, checked with CDP `Accessibility.getFullAXTree`), where an `aria-label` would have replaced the visible words. Chromium adds a space between flex items and around a `position: absolute` `sr-only` child, and the leading space inside the hidden word only keeps the spec's normalised `textContent` readable. Known and unchanged: the light-mode destructive badge text is 3.98:1 at full strength. That is a shared design-token variant, also used by `/insiden` and the Pro widget (F055).

## [2026-10-22] offline/outbox: delivery is at-least-once, and a status-0 failure also covers CORS (F211)

**Problem**: A queued line status report can reach the server twice. A report whose reply is lost, or arrives after the 15 s timeout although the server committed it, is classed as "did not get through", queued and sent again, and the board counts it twice. A status-0 `HttpErrorResponse` is also how a CORS misconfiguration arrives, so such a report is retried until its window expires.
**Root Cause**: `submitLineStatusReport` takes no client-supplied id, and an error says that no answer arrived, not that the server did nothing. `isRetryableSendFailure` (status 0, 502, 503, 504 and `auth/network-request-failed`) cannot tell a dead link from a lost reply or a CORS failure.
**Fix**: Partial. `0888e3e`: only failures that did not get through are kept, every other HTTP error stays on the sheet's inline error with the draft (or is dropped with a toast during a flush), and there is one entry per line, the latest winning. `d92d17f`: an entry expires against its line's own `statusWindowMinutes`. Removing the duplicates needs a client-supplied report id in the backend.
**Prevention**: Do not describe the outbox as exactly-once. A retrying mutation needs an idempotency key. The backend stamps a report on arrival and takes no client `occurredAt`, so the expiry bounds how stale a late report can be and does not prevent it, and the methodology copy says so. Never copy a backend window into a frontend literal: record the line's own window with the entry, and keep one fallback constant for a caller that did not know it.

## [2026-10-22] offline/auth: a `whenReady` that never resolved held the cross-tab lock, and the 15 s timeout does not bound the token refresh (F211)

**Problem**: A review found that on a lie-fi cold start (`navigator.onLine` true, a dead link) with an expired ID token, the outbox flush awaited `AuthService.whenReady` inside its busy flag and the cross-tab Web Lock, and `whenReady` could stay pending forever. That tab never flushed again, and every other tab's flush blocked on the held lock. Separately, a send can still take about 45 s.
**Root Cause**: The async `onAuthStateChanged` callback awaited the admin-claim read (`getIdTokenResult`) before `resolveReady()`, and that read rejects offline. The 15 s `timeout` is handed to `HttpClient`, so it bounds the request and not the token refresh before it. That refresh runs only when the cached ID token has expired and is bounded by Firebase Auth's own 30 s network timeout (5 s when `navigator.onLine` is false).
**Fix**: `7a2fe2b`: `AuthService.applyUser` reads the claim in try/catch/finally. On failure `isAdmin` is false (fail closed), the error goes to the `ErrorHandler`, and `resolveReady()` always runs. `6f8e348`: `flush()` awaits `whenReady` before it sets the busy flag or takes the lock. `4381e63`: `GraphQLClient.request` takes `{ timeout, quiet }` as a fourth argument, and `submitLineStatusReport` uses `LINE_STATUS_SUBMIT_TIMEOUT_MS` (15 000).
**Prevention**: Never put an await that can fail in front of `resolveReady()`. Take a lock only after every wait that can hang. With Angular 22.2's fetch backend a request timeout aborts with a `TimeoutError` that arrives as a status-0 `HttpErrorResponse`, so classify it by the status and not by its message. A background caller that adds its own toast passes `quiet: true` (`7d2ca7f`), because `GraphQLClient.request` toasts every `GraphQLRequestError` itself and one refusal would show two toasts. The end-to-end send time stays at about 45 s. Recurred in the push sign-out (F294): `AuthService.logout` awaited `PushService.forget()`, which awaited `authHeaders()`, so a dead link with an expired ID token could hold the sign-out for about 30 s (`d9aa3b2`). Nothing in a sign-out waits for a token: `forget()` clears the stored state at once, asks for the ID token while the account is still signed in and sends the unregister when the token arrives.

## [2026-10-22] offline/drafts: a saved draft belongs to the account that typed it, and the in-memory form still survives a sign-out in another tab (F211)

**Problem**: The first saved drafts were keyed by line (the status sheet) or by one slot (the spotting form), not by account, and nothing cleared them on sign-out. On a shared device, user A types notes, closes the sheet and signs out, and user B signs in in the same tab and gets A's notes back under "Draft restored.". A restored draft with photos also lost its photo count on the first edit, because the count came from `photos().length`, which is 0 after a restore.
**Root Cause**: The storage keys did not include the account, and `AuthService.logout()` knew nothing about drafts. The count was read from the live photo list and not from the restored one.
**Fix**: `f18b649`: both drafts live under the prefix `rosak:draft:`. `AuthService` calls `claimSessionDrafts(uid)` on every auth state change, which records the owner (`rosak:draft-owner`) and deletes every draft when a different account, or nobody, is signed in. A draft typed while signed out survives the sign-in popup. The owner key outlives an unloaded tab, so a sign-out in another tab still clears the drafts once this page restores its session. Until then `readSessionDraft()` hides another account's draft, and the sheet does not delete a draft that it did not show. `8a50b1c`: the saved count is the larger of the restored count and the photos on the form.
**Prevention**: Tie anything that a person typed to the account that typed it. An effect that saves form state is gated on a field that only the open-edge restore sets (`_draftBaseline`, `_draftLineId`), so its first run on the open tick cannot overwrite the saved draft before the restore reads it. Do not rely on effect creation order. `ReportFormComponent`'s line-change effect clears `vehicleId` whenever `lineId` differs from `_lastLineId`, so code that sets the model wholesale, such as a draft restore, sets `_lastLineId` first. Known and unchanged (it was so before this package): the in-memory form is not cleared on sign-out, so if the sheet is open with A's typing when A signs out in another tab, the form still shows it to whoever signs in next. Tabs do not sync their drafts or the outbox with each other.

## [2026-10-22] e2e/worktrees: the mock servers on ports 4300 and 4301 are shared by every worktree

**Problem**: A Playwright run in one worktree failed with `No stub configured for VehicleEvents` partway through, because a run in another worktree had called `/__reset` or `/__configure` on the same mock GraphQL server. Under WSL an e2e run can also fail with `net::ERR_NETWORK_CHANGED`: `main.js` fails to load and the page stays blank.
**Root Cause**: `playwright.config.ts` starts the static server on 4300 and the mock GraphQL server on 4301 with `reuseExistingServer: true`, so concurrent runs share one set of stubs.
**Fix**: `d5e0b04`: `e2e/helpers/mock-graphql.ts` honours `MOCK_GRAPHQL_PORT` and `playwright.config.ts` honours `STATIC_PORT` and `MOCK_GRAPHQL_PORT`, so a private run sets the variables and the servers and helpers follow (the spotting package, before that, ran on 4311 and 4310 with a copy of the config). The default ports are still shared by every checkout.
**Prevention**: Check that 4300 and 4301 are free before an e2e run, and leave no server running afterwards. Re-run once before you blame the code for `ERR_NETWORK_CHANGED`. The mock server, `playwright.config.ts` and `e2e/helpers/mock-graphql.ts` all read `MOCK_GRAPHQL_PORT` (the config also reads `STATIC_PORT`), so a private run sets both variables; two agents on the default 4300 and 4301 still collide. The stock config's `webServer` start costs about 4.5 minutes a run. Starting the mock (4301) and a static server (`STATIC_PORT=4390`) yourself first brought the whole suite to 50.5 s (26 passed). Kill only the processes whose `/proc/<pid>/cwd` is your worktree, because a `pkill` by pattern also hits other agents' servers. The local API's CORS allows only port 4200, so a static build on another port loads no data from it, and the dev build's Sentry tunnel points at production, so a scratch browser check aborts requests to hosts other than localhost.

## [2026-10-22] insiden/history: `calendarIncidentsBySeverityCount(groupBy: MONTH)` was a running total, not a per-month count (F213)

**Problem**: The audit points the "Last 12 months" chart at `calendarIncidentsBySeverityCount(groupBy: MONTH)`, but its rows were not monthly counts. On the local data (280 incidents) the window 2024-01 to 2024-12 returned MAJOR 1, 8, 12, 18, 26, 30 for months whose true counts are 1, 7, 4, 6, 8, 4. A 2023 to 2026 window reported 10 MAJOR for January 2024, when one incident started. Drafts and pending reports were counted too.
**Root Cause**: `get_calendar_incidents_by_severity_count` (`rosak_backend/incident/schema/resolvers.py`) filtered each bucket with `start year <= Y AND start month <= M`. It compared the month number across years, so the result was a running total that reset each January. It had no status filter and no docstring, and its tests covered one month of open incidents.
**Fix**: `dca6a37` first counted LIVE incidents by start month on the client, from `calendarIncidents` (`bucketIncidentsByMonth`). The backend then fixed the resolver (`rosak_backend` `9832a3d`): `MONTH` is one `GROUP BY` on the (year, month) of the start over LIVE incidents, with tests for a multi-month window across a year boundary. A bound inside a month gives that month a partial count (`rosak_backend` `1e72161`), so a client that wants whole months passes the first and last day of each month. `9e03de9` switched the page to the aggregate. It sends 1 January of the first month's year and 31 December of the last month's year (`historyDateBounds`), and the client counting path is gone: `bucketIncidentsByMonth`, the id de-duplication, the `LIVE` filter and the two year reads.
**Prevention**: Check any aggregate against a hand count of the raw rows before it goes in front of riders. A chart of plausible but wrong numbers is worse than no chart. The chart now depends on the fixed backend, so deploy the frontend after `rosak_backend` `9832a3d`. Before that commit the `MONTH` rows are per-January running totals that count every status, they would draw as ordinary bars, and nothing on the client can tell the two apart. Keep `startDate` and `endDate` as `Date!` in the document. The schema types them as nullable, but the resolver raises "start_date and end_date required" without both, so a nullable variable passes validation and fails only at runtime. Keep `groupBy: MONTH`. It defaults to `DAY`, which builds one SQL aggregate per day and fails for a window of 278 days or more, so dropping it passes validation and breaks the two-year window. `insiden-history.queries.spec.ts` pins both.

## [2026-10-22] insiden/export: `calendarIncidents` returns every status, so a file export must hold approved incidents only (F078)

**Problem**: The first "Export month" wrote every filtered incident that started in the month into a public CSV and `.ics` file. That included DRAFT, PENDING_APPROVAL and REJECTED reports, with REJECTED written as `STATUS:CANCELLED`. The button's count also disagreed with the 12-month chart, which counts LIVE incidents only.
**Root Cause**: The root `calendarIncidents` field has no status gate, so every reader gets unvetted reports, and the draft revisions of LIVE incidents as well. The page frames them as "Pending Approval", but that framing does not travel with a file. The field stays ungated on purpose, because the insiden calendar shows drafts.
**Fix**: `80cbea7`: `incidentsForMonthExport` keeps LIVE incidents that started in the shown month, so N, the file rows and the chart agree. `b8727a6` states the rule beside the button (`InfoPopover`, metric `incidents.month-export`). The backend now has an opt-in `status` input on `CalendarIncidentFilter` (`rosak_backend` `07c8289`). The export filters the incidents the page already holds with `isLiveIncidentStatus` and does not send the new input.
**Prevention**: A file leaves the page without its context, so export only what the page presents as approved. Keep an export's count equal to the matching chart figure. A new reader of `calendarIncidents` that is not the pending-aware calendar sends `status: LIVE` or filters with `isLiveIncidentStatus`.

## [2026-10-22] core/export: `toCsv` does not defuse spreadsheet formulas, and `buildIcs` refuses offset datetimes (F078)

**Problem**: A CSV cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return runs as a formula when a spreadsheet opens the file. Incident titles, details and station names are written by the community. Separately, a spec fixture that gives an incident time a trailing `Z` makes `buildIcs` throw.
**Root Cause**: `toCsv` quotes and serialises, and does nothing else. The first guard lived inside `incident-export.util.ts`, so the next feature to reuse `toCsv` for user text would have been injectable. `buildIcs` rejects any datetime with `Z` or an offset on purpose, because incident times are naive Kuala Lumpur wall time and a loud failure beats an event that moves by hours. Several older fixtures use `Z`.
**Fix**: `b9f8123` exports `neutralizeSpreadsheetFormula` from `core/export/csv.util.ts`. It is opt-in per cell, has its own spec and leaves negative numbers alone, and the file doc of `toCsv` says why `toCsv` cannot do it itself. `6de8ffb` writes the calendar with Kuala Lumpur `TZID` times.
**Prevention**: Pass every community-written cell through `neutralizeSpreadsheetFormula`, and never a number. The home Pro widget writes admin-managed names and numbers only, so it does not need it. The tracker info panel now exports through the shared `toCsv` and `downloadCsv` (F440), but its rows carry third-party feed text (label, vehicle id, trip id, stop id, stop name) that is not passed through `neutralizeSpreadsheetFormula`. Export specs use offset-free datetimes, like the real API.

## [2026-10-22] core/graphql: `isLoading` is first-fetch-only and `data()` is dropped when the request changes

**Problem**: On every month change `/insiden` emptied its line chips, and the count read "Showing 0 of 0" and was announced to screen readers. A review expected a skeleton swap. There was none, because `isLoading()` never turned true again.
**Root Cause**: `graphqlResource().isLoading` is true for the first fetch only. `data()` keeps the last good payload for the SAME request and drops it when the query or variables change (see the 2026-10-21 `core/graphql` entry). Anything derived from `data()` therefore blinks to empty while the next request is in flight. Chips, counts and "nothing in this window" messages are examples.
**Fix**: `60d31ac`: `lineOptions` is a `linkedSignal` that holds the previous chips while `isFetching()`. The counts and the unlisted-line note wait for `data() !== undefined`. The filter bar sits outside the loading branch.
**Prevention**: UI that must stay put across a request change holds the last value itself (`linkedSignal`) and reads `isFetching()` for "a request is in flight". A count or an empty message is gated on `data() !== undefined`, not on `!isLoading()`. Known and unchanged: the incident lists of `/insiden` still show their empty message while a new month loads.

## [2026-10-22] core/graphql: a new but equal request object re-reads

**Problem**: The "Last 12 months" history re-read on every month change, although its two year reads (before `9e03de9`) already covered every month of the window.
**Root Cause**: `httpResource`, and so `graphqlResource`, treats any new request object as a new request, even when its contents are equal. The request was derived from `monthKeys()`, which is a fresh array for each month.
**Fix**: `6cc2843`: a `yearSpan` computed with a custom `equal` (start year and end year) feeds the request, so only a change of the year pair re-reads. Paging inside the pair re-buckets what is loaded. `ee468be`: a window that sits in one year skips the second year alias (`$sameYear` and `@skip`), so one read answers it. Superseded by `9e03de9`: the history reads one aggregate for the whole window, so `yearSpan`, the two year reads and `$sameYear` are gone. A `dateBounds` computed with the same value-equality rule feeds the request, and only a change of the pair of calendar years re-reads. The lesson stands.
**Prevention**: Derive a resource request from a value-equal `computed` (pass `equal`), so only a real change re-reads. Watch the network panel while paging, not only the data.

## [2026-10-22] insiden/history chart: `role="img"` hid the focusable bars, and a height floor and a rounded axis label misread the data (F213)

**Problem**: The first chart put its bars inside `role="img"`, and their readout worked by mouse or tap only, so a keyboard user could not reach the numbers. A 6% minimum bar height drew a single incident taller than its axis value. The middle gridline was labelled with the rounded-up half, for example 2 when the busiest month had 3.
**Root Cause**: `role="img"` makes its descendants presentational, so focusable children inside it are not exposed. The bars were `aria-hidden` divs with no `tabindex`. The floor and the rounding were presentation choices that changed what the chart says.
**Fix**: `5ae999d`: the plot is `role="group"` named by the summary sentence, and every bar is a `<button>` named by its title that drives the readout on focus, hover and tap. The geometry is exact (a bar is its total over the busiest month), each segment has a CSS `min-h-[2px]`, and the middle label appears only when the busiest count is even.
**Prevention**: A chart with interactive parts is a `role="group"` of named controls with a text or table alternative, never a `role="img"`. Keep the geometry equal to the data, and widen a sliver in the view. Label a gridline only with a value it marks.

## [2026-10-22] a11y: a live region created together with its text is not announced

**Problem**: A review found that the filter count on `/insiden` was created in the same render as its text, so a screen reader would not announce it. The same hazard applied to the Fill from link summary, which had no live region, and to the Telegram link code.
**Root Cause**: A screen reader announces changes inside a live region it already knows. A `role="status"` or `aria-live` element inserted into the DOM already holding its text is not reliably announced. A live region's `aria-label` is not read on update either.
**Fix**: `60d31ac`: the filter count sits in an always-present `aria-live` span. `19b1ac5`: an always-present `sr-only` `role="status"` line states the chips and the unmatched names. `9f83fff`, `52b7a0f`: the link code region stays mounted, and a visually hidden copy with spaced digits is the only thing it announces.
**Prevention**: Render the status element on first paint and change only its text. Keep a ticking countdown outside it, or it re-announces every second. Put the words in the content of the region, not in its label.

## [2026-10-22] a11y: removing or disabling the focused control drops focus to `body`

**Problem**: "Clear filters" on `/insiden`, dismissing an extraction chip and a Request code button that disables itself each dropped keyboard focus to `body`. The gallery viewer's Previous and Next would have done the same at either end, and `body` is outside the `cdkTrapFocus`, so focus would have left the dialog.
**Root Cause**: A focused element that is removed (`@if`) or given the `disabled` attribute loses focus, and the browser falls back to `body`.
**Fix**: `60d31ac`: "Clear filters" hands focus to "My lines" before it removes itself. `19b1ac5`: dismissing a chip moves focus to the Affected heading (`tabindex="-1"`). `f0c562c`: focus moves to Copy when the link code arrives, but only if it is still on the Request button or `body`. `280e620`: Previous and Next use `aria-disabled` and a guarded click handler, never `disabled`.
**Prevention**: Move focus to a successor before a control removes or disables itself. Use `aria-disabled` where focus must stay inside a trap. Not yet done: after a failed Request code, focus is not returned to the button.

## [2026-10-22] pwa/ngsw: `ng build` overwrites the ngsw `index`, so a custom offline page cannot be the navigation fallback (F210, F295)

**Problem**: The first service worker config used `navigationUrls: []`, so ngsw never treated a request as a navigation. Every offline full load then went through the worker's `safeFetch` and got a synthetic empty 504, which is a blank page. The installed app (`display: standalone`) opens white in a tunnel, with no browser chrome and no reload control, which is worse than the browser's own offline page. A review proposed a static `/offline.html` as the fix, and it cannot work.
**Root Cause**: The application builder sets ngsw's `index` to the index HTML output name on every build (`config.index = indexHtml` in `@angular/build`'s service-worker step), and that name is `/index.csr.html` for an SSR build. A custom offline page cannot be the `index` without a custom worker. The Angular worker also answers every in-scope request, so one it cannot serve offline resolves with an empty 504 and does not reject.
**Fix**: `3add1d8`: `ngsw-config.json` drops `navigationUrls: []`, keeps `navigationRequestStrategy: "freshness"`, sets `index` to `/index.csr.html` and prefetches it in group `app`. An online navigation goes to the network first, so SSR answers it and no SSR HTML is cached. A navigation that fails offline gets the cached CSR shell, which boots the app with the offline strip (the path that `RenderMode.Client` routes already take). `ngsw-config.spec.ts` pins the navigation patterns and that the index is the only cached HTML file.
**Prevention**: Do not plan on a static offline page. ngsw never caches a POST (a `dataGroup` treats any other method as a mutation, evicts the URL and goes to the network), and every app read is a POST, so last-known board data needs GraphQL over GET or an app-level cache of the last payload. `provideServiceWorker({ enabled: false })` only stops new registrations. To retire an installed worker, make `ngsw.json` answer 404, or serve the emitted `safety-worker.js` as `ngsw-worker.js`. `/about`, `/tracker`, `/profile`, `/gdpr` and `/console` are `RenderMode.Client`, so to see an SSR response in a browser use `/` or `/insiden` (`ng-server-context="ssr"`).

## [2026-10-22] core/version: a failed chunk and the update button blamed a deploy offline, and `navigator.onLine` is true on a dead link (F295)

**Problem**: Offline, a failed lazy chunk raised the "Update available" prompt and blamed a deploy. Tapping the update button then deleted every Cache Storage entry, the new precache included, and reloaded into a blank page. On a link with no data where `navigator.onLine` stays true (common in tunnels), a failed chunk still blamed a deploy.
**Root Cause**: `NewVersionService` took any failed chunk for a deploy, and `reloadForNewVersion()` had no offline guard. `navigator.onLine === false` is reliable, but `true` only says a network interface exists. Chromium's offline emulation, as Playwright's `context.setOffline` uses it, leaves `navigator.onLine` true in a document loaded while offline, where a real device starts at false.
**Fix**: `5738111`, `7d6ad87`: offline, a failed chunk toasts "You're offline / This page needs a connection." and the update button toasts "Reconnect to load the new version." and returns before it touches Cache Storage. `checkOnce()` no longer polls `/version.json` offline. When `navigator.onLine` is true, a failed chunk first asks `/version.json` (`no-store`, `ngsw-bypass`, 5 s timeout). Only a different build lights the update button, the same build says "This page couldn't load", and a failed probe says "You're offline".
**Prevention**: Never infer a deploy from a chunk failure alone, and gate anything destructive (cache wipes, reloads) on `OnlineService.isOnline()`. To test the offline strip in Chromium, re-send CDP `Network.emulateNetworkConditions { offline: true }` on the page, because the emulation alone leaves `navigator.onLine` true. Known and unchanged: on a lie-fi link the toast says "You're offline" while the strip stays hidden.

## [2026-10-22] server: non-hashed static files shared the one-year `max-age` (F210)

**Problem**: `express.static` served everything under `browser/` with `max-age=1y`. That included `ngsw-worker.js`, `ngsw.json`, `safety-worker.js`, the web app manifest and the icons, whose names survive a deploy. A browser or the CDN could keep a stale manifest, icon or worker list for a year.
**Root Cause**: One cache policy covered the whole folder, which is safe only while every file name carries a content hash. Worker updates were saved by three other mechanisms: browsers bypass the HTTP cache for a worker script, ngsw cache-busts `ngsw.json`, and App Hosting purges its CDN on rollout.
**Fix**: `2dd0c2a`: `staticCacheControl()` (`src/server-cache-control.ts`, wired as `setHeaders` in `src/server.ts`) sends `Cache-Control: no-cache` for the worker files, `ngsw.json`, `manifest.webmanifest`, `icons/*`, `index.csr.html` and `version.json`. Hashed chunks keep their year. The spec matches whole paths only.
**Prevention**: Add every new non-hashed file in `public/` to `staticCacheControl()` and its spec.

## [2026-10-22] tooling/worktrees: a worktree that symlinks `node_modules` breaks when a merged package adds a dependency

**Problem**: After the platform package merged `@angular/service-worker`, `npm test` and `ng build` failed with TS2307 in every worktree whose `node_modules` is a symlink to the main checkout, staging included. The profile package's combined production build could not be run for that reason.
**Root Cause**: The symlink shares one install, and merging a branch that changes `package.json` installs nothing there. Running `npm install` inside such a worktree replaces the symlink with a full install of about 763 MB and still leaves the shared tree without the package. Worktrees also share one `.angular/cache` through the symlink, so the test runner's banner can print another worktree's root.
**Fix**: Not a code fix. Run `npm install` once in the main checkout after a package that changes `package.json` is merged, then run the suite and the build on the merged branch. Until then, `npm test -- --no-watch --exclude src/app/ngsw-config.spec.ts --exclude src/app/app.spec.ts` runs the rest. The main checkout has been installed since (`@angular/service-worker` 22.2.3), and the production build of staging at `f162b7e` then passed.
**Prevention**: A package that adds a dependency says so in its handoff, and the install happens before anything else is verified. A rebase onto packages merged after your last verification needs a fresh run of the tests and the build on the merged commit. Check the file count of a test run against your own tree.

## [2026-10-22] profile/fleet: `favouriteVehicles(count)` is a silent cap, and a count beyond the default is private to the owner (F209)

**Problem**: The Fleet progress card needs every vehicle the owner has spotted. `favouriteVehicles(count: N)` returns at most N and says nothing when it cuts, so any fixed N is a silent cap. Spotted counts and unspotted lists go wrong once the fleet outgrows it. Asking for a large count on the public query would also expose the whole set of vehicles a user spotted, even with `spottingDataPublic` off. And the 406-vehicle local spotter paid about 1.3 s (about 0.1 s without it) inside the one blocking profile query.
**Root Cause**: `UserScalar.favourite_vehicles` slices the grouped list at `count` without a signal and never reads `spottingDataPublic`. `Vehicle.lines` resolves once per vehicle inside it, which is an N+1.
**Fix**: `07f3977`, `5d303af`: the count is the named constant `FLEET_FAVOURITES_COUNT` (1000, above the roughly 600 vehicles in the system), and a list that reaches it is reported to the `ErrorHandler`. Only the own-profile card asks for it, in its own request after the first paint (skeleton, and a retry banner for that card only). `GET_USER_DATA_QUERY` keeps the default count for the favourite-train card. `e0f97b2`: a spec fails if the public query ever gains an argument.
**Prevention**: Treat any fixed count passed to a backend list as a cap, keep it above the real size and check for hitting it. Never request more than the default `favouriteVehicles` count on a public query. A card below the fold does not ride in the blocking page query. The lasting fix is a backend prefetch of `Vehicle.lines`, or a per-line spotted count. `GET_FLEET_PROGRESS_QUERY` is hand-formatted, because Prettier does not format an embedded GraphQL template that has a `${}` inside a selection or argument.

## [2026-10-22] profile/export: offset paging skips a row when the list changes mid-export, and the events query fails above about 1664 rows (F327)

**Problem**: A whole-history export pages by offset. A spotting deleted while the export runs shifts every later page up by one, so a row is skipped and the file looks complete. A heavy spotter has tens of thousands of rows, so that window is long. A 5000-row page also failed outright.
**Root Cause**: An offset page is stable only while the list does not change. The backend events query fails above about 1664 rows per page, with the Postgres error "target lists can have at most 1664 entries".
**Fix**: `6ed1ff3`: delete and export exclude each other, so a removed row cannot shift later pages. `2defcf9`: the export reads 200-row pages and drops rows repeated across pages. A delete from another tab in the middle of an export can still skip a row, and there is no abort button.
**Prevention**: Keep client page sizes in the low hundreds. Closing the remaining gap needs a stable cursor (for example `created < last created`) from the backend.

## [2026-10-22] gallery/feed: the `medias` order had no tie-break, so paging repeated and skipped rows

**Problem**: Page 2 of the gallery feed could start with the last photo of page 1. The grid showed a duplicate tile and Next in the viewer landed on the open photo again. A row could also be skipped: on the dev data a walk of 24 rows at a time fetched 2,439 rows of which 2,438 were distinct. Row order also differed between queries with different limits.
**Root Cause**: `MediaOrder` offered `created` and `modified` only, and the resolver added no tie-break, so rows that tied came back in no fixed order. The positional `arrayconnection:N` cursors then paged unreliably.
**Fix**: `562785f` (frontend): `loadMore()` appends only photos that `edges()` does not hold and pages on from the last row the backend sent (its own `endCursor`), so the grid, the year groups and the viewer see each photo once. The backend fix followed (`rosak_backend` `7a02ef4`): the primary key is the last sort key of every `medias` order, and a feed with no order is sorted by it. `loadMore()` keeps its de-duplication as a guard.
**Prevention**: Do not assume distinct neighbours when you step through or page a feed. Any de-duplication needs its own `endCursor`, because asking again after the last kept edge brings back a page of repeats for good. A row the backend skips cannot be recovered on the client.

## [2026-10-22] gallery/viewer: `touch-pan-y` blocks panning a pinch-zoomed photo

**Problem**: A spotter who pinch-zooms a photo to read a vehicle number could not pan it, and a one-finger sideways drag flipped to the next photo.
**Root Cause**: `touch-pan-y` on the photo area switches off the browser's sideways panning, so a one-finger sideways drag on a zoomed page can only be read as a swipe. `touch-action` is fixed when a touch starts, so it cannot be changed from `pointerdown`.
**Fix**: `326c7d4`: the viewer follows `visualViewport` (the `resize` event, read once on open, `ZOOMED_SCALE` 1.01). While zoomed, no swipe starts and the photo area adds `touch-pan-x`.
**Prevention**: A swipe handler on a pinch-zoomable surface stands down while `visualViewport.scale > 1`, and the `touch-action` switches from a `visualViewport` resize event. Use a coarse primary pointer, `(pointer: coarse)`, as the "touch device" test, because a touch laptop reports its trackpad as fine (`26dcb5c`). jsdom has no `matchMedia` or `visualViewport`, so specs stub them. A browser check emulates zoom with CDP `Emulation.setPageScaleFactor`.

## [2026-10-22] gallery/viewer: a new header control must stop the click, a load-more effect must not read its own signals, and focus starts on the first tabbable

**Problem**: Clicking Close emitted `close` twice. A header control that does not stop the click closes the viewer. An effect that calls `loadMore()` and reads `isLoading()` or the edges array retries forever after a failed or empty page. With several tabbables, `cdkTrapFocus` starts on the first one in DOM order, so Share ahead of Close would have taken the initial focus.
**Root Cause**: The host of `MediaViewerComponent` has `(click)="close.emit()"`, so a control outside the inner `stopPropagation` wrapper closes the viewer. An effect that reads the signals its own request changes re-runs when the request settles. `cdkTrapFocus` puts initial focus on the first tabbable in DOM order.
**Fix**: `dee273d`: Close stops the click like Share does. `280e620`: the prefetch effect is keyed on a derived boolean and is browser-only, so a failed page is retried on the next open and not in a loop. `907501c`: `cdkFocusInitial` keeps focus starting on Close.
**Prevention**: Every control outside the inner wrapper stops propagation itself. An effect that starts a fetch reads a boolean derived from what it needs, never the fetch's own loading, error or result signals, and the next user action retries. Mark the intended first control with `cdkFocusInitial`.

## [2026-10-22] insiden/extraction: mapping a model's words onto form values (the GREEN default, loose names, prototype keys) (F549)

**Problem**: Three hazards sat in the Fill from link mapping. First, the chronology indicator select has no empty option and `emptyChronology` defaults to GREEN, which means "resolved" everywhere else. A deliberate GREEN on a blank row is therefore indistinguishable from the default. Second, exact name matching missed most real phrasings: "Kelana Jaya Line" against "LRT Kelana Jaya Line", "Bukit Nanas Station" against "Bukit Nanas". A looser match could tag the wrong line on a public incident, which is worse than a missing one. Third, looking a model-supplied string up in a `Record` or an object literal returns prototype members for `constructor` or `toString`.
**Root Cause**: A default value that is also a real value; names that differ by operator and kind words; plain objects that inherit from `Object.prototype`.
**Fix**: `8759fb1`: a mapped colour is RED, BLUE or GRAY, never GREEN. `8bc1d00`: "still empty" means a blank row on the default colour, so only such a row takes the proposed indicator. `de86c4d`: names match exactly first, then despite a leading LRT, MRT, BRT, KTM or KTMB or a trailing "line" or "station". A looser name that two options share matches neither. That was checked against the 16 lines and 226 stations the local API serves, and no two collide. The vocabulary tables (`INDICATOR_BY_KIND`, `SEVERITY_BY_WORD`) are `Map`s.
**Prevention**: Define "empty" explicitly when a field's default is also a valid value. Check a looser matching key for collisions against the real reference data, and treat a shared key as ambiguous. Use a `Map` for any lookup keyed by model output.

## [2026-10-22] insiden/incident-form: `incidentFormSchema` and `applyExtractionToChronology` are shared with the console review panel

**Problem**: A rule added to `incidentFormSchema` blocks `submit()` in the console pending panel with an inline message, while that panel's Save button stays enabled. Changing `applyExtractionToChronology` changes the admin flow as well.
**Root Cause**: The panel (`console/insiden/pending/pending.component.ts`) shares the schema and calls `applyExtractionToChronology`. Its `isIncidentFormSaveable` mirror knows only the required rules.
**Fix**: Partial. `95fbc33` added `maxLength(title, 64)` and did not touch the panel, so a title over 64 characters there blocks `submit()` while Save stays enabled. That gap is open: the title rule needs adding to `isIncidentFormSaveable`. New public-form behaviour lives in new functions beside `applyExtractionToChronology` (`planFormFill`, `extractionWindow`, `proposeIndicator`), and the panel still says "Extract" and applies only the datetime and content.
**Prevention**: A rule added to the shared schema needs the same rule in `isIncidentFormSaveable`. Put new behaviour beside a shared helper, not in it. Keep pure extraction logic in `functions/src/utils/` with a spec, because `functions/src/api.ts` initialises `firebase-admin` at import time and nothing defined in it can be unit tested.

## [2026-10-22] text: cutting a string at N UTF-16 units can leave a lone surrogate (F549)

**Problem**: An extracted incident title cut at 64 characters could end with half an emoji, a lone high surrogate, which breaks the UTF-8 encode on the server. The cut could also leave a dangling separator.
**Root Cause**: `String.prototype.slice` counts UTF-16 code units, so a hard cut can fall between the two halves of a surrogate pair. The model's title was also put in the form untruncated, because the prompt only asked for 60 characters and neither the response schema nor the form had a length rule.
**Fix**: `95fbc33`: `clampTitle()` cuts at a word boundary with no ellipsis, and strips a lone high surrogate and a dangling separator. `INCIDENT_TITLE_MAX_LENGTH` is 64, the `CalendarIncident.title` column (the GraphQL input has no length check), and `incidentFormSchema` has `maxLength(title, 64)` with the message "Keep the title to 64 characters or fewer".
**Prevention**: Strip a lone high surrogate after any hard cut of user or model text. Angular's `maxLength` validator counts UTF-16 units and the backend counts code points, which is conservative and safe.

## [2026-10-22] specs: `PLATFORM_ID = "server"` does not stop `afterNextRender`, and `whenStable()` does not wait for mocked promises

**Problem**: A spec that set `PLATFORM_ID` to `"server"` to prove "no request on the server" still ran `afterNextRender` callbacks. `await fixture.whenStable()` returned before a component's mocked `GraphQLClient` promise chain had resolved. It also never resolved while an `httpResource` request stayed unanswered, so the test hung until the 5 s timeout.
**Root Cause**: Angular decides whether `afterNextRender` runs from the compile-time `ngServerMode` global, not from the token. `whenStable()` waits for Angular-tracked tasks only. A mocked promise is not tracked, and a pending `httpResource` request is.
**Fix**: The profile and extraction specs flush a mocked read with `await new Promise((r) => setTimeout(r, 0))` or `vi.waitFor`. They flush a pending resource request before `whenStable()`. To simulate a failed first reference read, they use a fresh fixture whose first read fails, because `graphqlResource` keeps the last good payload when a later request fails.
**Prevention**: Do not try to unit test "nothing runs on the server" through the `PLATFORM_ID` token. Guard the code with `isPlatformBrowser` and test the browser path. Wait for a mocked read with a macrotask flush or `vi.waitFor`, not with `whenStable()`.

## [2026-10-22] specs: a clock-relative rule turns a fixed-date fixture into a time bomb (F549)

**Problem**: Fill from link accepts an extracted time only inside a window that runs from the form's Start date, or from 31 days ago while Start is empty, to one day ahead. A spec that uses a literal date passes today and fails once the window moves past it.
**Root Cause**: A rule measured from `Date.now()` ages every literal date in its fixtures into the refused range.
**Fix**: `fe8db5e`: the component and util specs build their times from `Date.now()` or from a Start date, and never from a literal date.
**Prevention**: Build a fixture time relative to the same clock the rule reads, or freeze that clock. Never write a literal date into the spec of a clock-relative rule.

## [2026-10-22] e2e: the auth override fakes `AuthService` only, and the incident flow takes the first `<select>` on `/insiden`

**Problem**: Under `loginAs`, `ProfilePage.isOwnProfile` is never true, and `IncidentAiService` reads the Firebase `currentUser` itself. Neither the own-profile branch nor Fill from link can be driven from Playwright. Separately, a page-level native `<select>` on `/insiden` becomes the first `select` in the DOM and breaks the incident e2e flow.
**Root Cause**: `__e2eAuthOverride__` sets `isLoggedIn` and `isAdmin` but never `auth.user()`, and it does not fake `getAuth().currentUser`. The incident flow picks the report form's severity with `page.locator("select").first()`.
**Fix**: The `/insiden` filter bar uses chips instead of a `<select>` (`d376289`). The own-profile branch and Fill from link are covered by unit specs only. Update 2026-10-22: the auth half is superseded for e2e. `loginAs` seeds a real persisted Firebase session (`a1e329b`), so `ProfilePage.isOwnProfile` and the redirect guard work and `/profile` is covered (`31422ba`), and `IncidentAiService` sees a real `currentUser`, so Fill from link can be driven from Playwright (no e2e spec yet). The `__e2eAuthOverride__` branch in `auth.service.ts` is still used by `e2e/dom-visual-checks.mjs`, `e2e/capture-visual-evidence.mjs` and two unit specs. The `<select>` half of the entry is unchanged.
**Prevention**: Driving the own-profile branch or any `currentUser` reader from e2e needs a real session (`loginAs` seeds one), not the `__e2eAuthOverride__`. Do not add a native `<select>` to `/insiden` outside the report form. A combobox, as `docs/components/insiden.md` suggests for the open station filter, is not a `<select>`.

## [2026-10-22] methodology: `lastReviewed` is compared with the runner's local date

**Problem**: `methodology.content.spec` fails with "lastReviewed is in the future" on a UTC CI run when a section is stamped with the Kuala Lumpur date before 08:00 local time.
**Root Cause**: The spec compares `lastReviewed` with the runner's local date, and at UTC+8 the local date is a day ahead of UTC from 00:00 to 08:00.
**Fix**: Resolved on 2026-10-24. The drift check compares `lastReviewed` with `klDateKey()`, the Kuala Lumpur day, so the runner's zone no longer matters (`95552517`). `todayIso()` is replaced by `isFutureDated()`, and the review-stale flag counts Kuala Lumpur days too and flips at 00:00 MYT (`4004e7b5`). The UTC stamp on the Fleet progress entry (`REVIEWED_AT_FLEET_PROGRESS` 2026-10-21) stays as it is, and it passes the check.
**Prevention**: Stamp the Kuala Lumpur date when you bump a section's `lastReviewed`, the frame the spec and `isReviewStale` count in. A UTC stamp still passes, but it lags a day between 00:00 and 08:00 MYT.

## [2026-10-22] ui/layout: a host that renders nothing still takes a flex slot, and two `gap-*` utilities on one element fight

**Problem**: The Fleet progress card renders nothing for a rider with no spotted vehicle, but it still left a double gap in the profile's `gap-6` column. Separately, a `gap-4` template class beside `hlmCardContent`'s `gap-3` host class left the winner to stylesheet order.
**Root Cause**: A component's host element is a flex child even when its template is empty. Two utilities that set the same property on one element are not merged across a directive's host class and a template class.
**Fix**: `1038cf0`: the host is `display: contents` (`host: { class: "contents" }`). `0e510dc` dropped the conflicting gap class.
**Prevention**: Give a component that may render nothing `host: { class: "contents" }` when it sits in a gapped flex column. Never put two utilities that set the same property on one element.

## [2026-10-21] build/deps: Angular 22.2 counts eager shared chunks as initial — 984 kB against the 1 MB budget (F015/F072)

**Problem**: Updating the Angular family to 22.2.3 for the SSR advisories (F015) pushed the production build past the 1 MB initial error budget (about 1.15 MB raw). Before the update the budget reported 388 kB while the real eager JS was about 1.05 MB (F072).
**Root Cause**: `@angular/build` 22.2 counts eagerly loaded shared chunks as initial; older versions left them out, so the budget measured only the entry chunk.
**Fix**: `698b61a` (lockfile only; all 12 `@angular/*` packages at 22.2.3, `angular.json` untouched). The build now passes at 984.76 kB raw (257 kB transfer) only because Session Replay and the feedback widget left the first load (F002). The 500 kB warning budget fires on every build; it is a warning, not an error.
**Prevention**: About 15 kB of headroom remained after the fix pass. On 2026-10-22 the service worker took the initial total to 993.98 kB (about 6 kB of headroom, Angular counting 1 kB as 1000 bytes). Staging measured 994.97 kB before the insiden package, and its two eager incident `MetricDoc`s add about 2.5 kB raw. A build of staging at `f162b7e`, with all six packages of that day merged, gave 997.49 kB (the build table reads 997.74 kB), so about 2.5 kB of headroom was left. Moving the front page's store and providers into its lazy route (`14e4f5c`) then cut the total to 841.65 kB by the budget calculation (the table reads 841.90 kB), and the methodology registry became a lazy shared chunk with it. The packages merged after it added 0.14 kB (`styles` 100.88 to 101.01 kB, `main` unchanged at 237.37 kB), so the table reads 842.04 kB at `0a57ec4`. The wave 2 packages (the station page, the line alerts and the typical week) then added 1.63 kB, so the table reads 843.67 kB at `28bc9b2`, the final gate of the feature pass. `docs/COMPONENTS.md` -> Initial bundle lists what is still eager. Read `npm run build`'s initial total after any dependency bump or eager import, and move heavy code behind `loadComponent`, `@defer` or a dynamic `import()` instead of raising the budget. Treat the 500 kB warning as the known baseline: a jump in its figure is the signal. The performance pass of 2026-11-13 and 2026-11-14 took the total to 679.82 kB | 184.91 kB at `96a1baa2`: the tracker package moved the map stylesheet out of `styles` (97.02 kB to 82.08 kB, `3fae4314`), F120 took 99.45 kB out of `main` (`42301496`, `d1e7b247`), F555 moved the Firebase Analytics SDK out (-47.41 kB, `4a38fc43`), and the nav lost its resize logic (about -2.25 kB, `f80bf26e`).

## [2026-10-21] repo/ts: TypeScript 6 defaults to `strict` — `AGENTS.md` said it was off (F073)

**Problem**: `AGENTS.md`, several older MISTAKES entries and component docs said `strict` / `strictNullChecks` were OFF and told agents to guard "because the compiler will not". The app already compiles with `--strict` and zero errors.
**Root Cause**: `tsconfig.json` sets no `strict` key, and TypeScript 6 (`~6.0.2`, in use since the Angular 22 rewrite) turns `strict` on by default. The claim assumed the old "unset means off" default and was never checked.
**Fix**: `AGENTS.md` "Typing & error handling" says what is enforced; the false premises in the entries and docs are rewritten. Check used: a 3-line file with `const a: string = null`, an untyped parameter and `o.p.length` on an optional property fails `tsc` under the repo's compiler options (TS2322, TS7006, TS18048) and passes with `"strict": false`.
**Prevention**: Prove a compiler-strictness claim with a throwaway `tsc` run before writing it into guidance. Keep guarding optional data explicitly anyway: GraphQL response types are hand-written mirrors of untyped query strings, so strict mode checks the mirror, not what the server sends.

## [2026-10-21] insiden/vote-button: `hlmBtn` without `HlmButton` imported attaches nothing (F011)

**Problem**: The vote arrows, the most repeated tap target in insiden, rendered as unstyled 16 px controls: no padding, height, hover state or focus ring.
**Root Cause**: The template used the `hlmBtn` attribute but the component's `imports` never listed `HlmButton`. Angular does not report an attribute that matches no directive, so it compiled and rendered. After the fix, the `ghost` variant's `hover:text-foreground` ties `text-green-600` / `text-red-600` on specificity and wins by stylesheet order, so a voted arrow lost its colour under the pointer.
**Fix**: `365fa34` imports `HlmButton` and the spec asserts `data-slot="button"` on both buttons; `2a944d1` binds `hover:text-green-600` / `hover:text-red-600` beside the voted colour. Those bindings are replaced by the class-input merge: the voted colour is `text-success hover:text-success` and `text-destructive hover:text-destructive` in the `class` input (`a2e7610`, `9168ca7`).
**Prevention**: When a template gains `hlmBtn`, `hlmBadge`, `hlmCard` or any other `ui/` directive, import it in that component and assert its `data-slot` in a spec. A state colour beside a variant that sets `hover:*` colours needs the matching `hover:*` utility.

## [2026-10-21] time: naive Kuala Lumpur strings read through UTC, and `DatePipe` re-parses a date-only key (F007/F010)

**Problem**: Between 00:00 and 08:00 MYT `/insiden` opened on yesterday, the calendar ringed yesterday and its Today button went there, link day headers differed between the UTC SSR server and a Malaysian browser, and older headers were a further day early. The first fix also turned a non-ISO timestamp ("Sep 28, 2026 15:46") into the key "Sep 28, 20", which made the header's `DatePipe` throw. The same idiom recurred on the spotting pages: the report form opened on yesterday from midnight to 08:00 MYT (F081), and the grid, heatmap and vehicle page took "today" from UTC (F436), and the fleet trend's range did the same.
**Root Cause**: Backend datetimes are naive Kuala Lumpur wall times (`USE_TZ = False`), but the code (a) took "today" from `dateKeyOf(new Date())`, the UTC day; (b) parsed a naive string with `new Date()` and read it with UTC getters, which moves the day by the process zone; (c) gave `DatePipe` the date-only key `YYYY-MM-DD` with a `"UTC"` zone, but a date-only string parses as LOCAL midnight, so UTC+8 shifted it back a day; CI runs in UTC, where (b) and (c) are invisible. The idiom behind (a) is `new Date().toISOString().slice(0, 10)`. The rewrite checkpoint `16895291` (2026-08-10) put it in the spotting report form's default and in the line-details and trend code, and `29d26cfe` carried it to the repo root. The owner's Angular 18 form had sent the browser-local date instead, shifting by `getTimezoneOffset()` before `toISOString()` (`8948a906`, 2022-08-08). The first fix then sliced the first ten characters of any string `Date.parse` accepts, hence the "Sep 28, 20" key.
**Fix**: `e8a89df`, `11fc8d6`. `klDateKey()` (`core/time/kl-date.ts`, fixed UTC+8) is "today"; `linkDateKey` slices only `YYYY-MM-DDT` strings without an offset and shifts offset-bearing instants by +8 h; the header renders `key + "T00:00:00Z"` with `"UTC"`. The F007 specs run under both `TZ=UTC` and `TZ=Asia/Kuala_Lumpur` (`6a2ed7b`, `159da4a`): a KL-only run passes a mutant that parses in the process zone. Recurrence fixed on 2026-10-24: the report form's default and its re-stamp on open (`b2ff1e10`, `a365c4e8`), the vehicle page count (`2a9212c4`), the line grid's today and window (`86793441`, `603745c7`), the heatmap's today ring and year (`805acfb3`) and the fleet trend's range (`c4f3d169`) all read `klDateKey()`.
**Prevention**: Never derive a Malaysian calendar day from `new Date()` UTC fields or from `toISOString().slice(0, 10)`: call `klDateKey()`. Grep for both idioms before you call a day key done. Treat backend datetimes as wall-clock strings (slice them; see the 2026-09-30 `toISOString()` entry) and give `DatePipe` a full instant, never a date-only key. A zone-sensitive spec must run in the UTC server zone and the Malaysian one. Recurred on the station page (F293): an incident row piped its naive start through `DatePipe`, which parses and formats in the machine's zone and throws `InvalidPipeArgument` on a string it cannot parse. `incidentDayLabel(start, pattern)` reads the day from the string and writes it with `formatDate` in `UTC` (`847e90c`). Its second parameter defaults to `EEE d MMM` for the board, and a start it cannot read prints no day.

## [2026-10-21] core/graphql: `httpResource().value()` throws in the error state, so every `data()` reader threw on a failed poll (F033)

**Problem**: Each failed poll threw from every `data()` / `errors()` reader (a Sentry `ResourceValueError` per poll), and the home board fell back to its empty state during an outage (it emptied after about 60 s of HTTP 500 in a browser run). On the gallery, a failed year-count request made `data()` throw inside the template and the viewer block after it stopped updating.
**Root Cause**: `httpResource().value()` throws while the request is in its error state and is `undefined` while a retry is in flight. `data()` and `errors()` were plain `computed`s over it, with no `hasValue()` guard and no memory of the last answer.
**Fix**: `b10af41`. `data()` and `errors()` read `hasValue()` first and are total; `data()` keeps the last good payload through a failed or retrying refresh of the SAME request (a `linkedSignal` keyed on query + variables) and drops it when the request changes. `219c3e2`: `HomeStore.isStale` lets the retry banner say the old board is still showing, and `lastWeekCount` follows `data()`.
**Prevention**: Never read `value()` of a resource that can fail inside a bare `computed`: read `hasValue()` first. Keep stale data only for the same request key, never under another request's variables. A widget that must hide on failure checks the failure flag, not `data()`, which stays populated. Recurred on 2026-11-13 (F315): the footer's backend build line read `value()` of a `/version/` `httpResource`. `d0ed733f` reads it only in the browser and through a `hasValue()` computed, because Angular 22's `value()` throws `ResourceValueError` in the error state, and a spec pins no throw on a 503.

## [2026-10-21] ui/sheet: projected forms are created while the sheet is closed — defer them, and mind the cold-open gaps (F035/F017)

**Problem**: Closed sheets mounted on Home, `/insiden`, every line's Situasi tab and `/spotting` ran their forms' fleet-wide reference reads during SSR and put the answers in TransferState: 127 KB of the 141 KB state on `/`, 64 KB of 83 KB on `/spotting/3`, with the HTML waiting for them. After deferring the forms, a cold first open threw NG0950 from a date input's listener, focus landed on the footer's Clear form button, and a Submit before the reference read landed filed the link with no default line or category.
**Root Cause**: `HlmSheet` draws its panel only after the first open, but content projected into it is instantiated by the HOST regardless. Under `@defer`, a cold-open form is created from the chunk's promise, outside change detection, and bound a tick later, so a date input's validity listener can read `FormField.state` before its input is set. The sheet's focus trap also captures focus before the form exists.
**Fix**: `355b460`, `3b5fdd6`: each form sits in `@defer (when <sheet>.isOpen(); prefetch on idle)`, which never renders on the server. `419e47f` nests the form in `@if (true)` so it is created and bound in the block's own refresh (the incident form owns its sheet, whose body stays detached until bound, so it needs no wrapper). `546a123`: a lazily created form focuses its first control in `afterNextRender`. `626766d`: link Submit waits on `LinkFormComponent.isReferenceLoading`. `/` fell from 141,220 to 13,914 B of ng-state, `/spotting/3` from 83,029 to 19,342 B.
**Prevention**: Put every sheet-hosted form behind `@defer`. Reach it from the footer with a STRING-locator `viewChild<Form>("ref")` (`viewChild(FormClass)` references the class as a value, keeps the import static and leaves the form's chunk in the host), read it null-safely, and keep Submit disabled until it exists. A seed a sheet service sets before the form exists (`ReportSheetService.lineId`; `LinkSheetService` prefill, context, editTarget) must be dropped by `setOpen(false)`, or a form created after an abandoned open picks it up. In specs, `await compileComponents()` for any template with `@defer`, and poll for the form's read before awaiting stability. Compare the SSR `ng-state` size before and after adding a sheet.

## [2026-10-21] build/sentry: barrel re-exports defeat lazy chunks — `scripts/check-sentry-lazy.mjs` guards the split (F002)

**Problem**: Session Replay (about 155 KB) and the feedback widget (about 60 KB) shipped in the first load of every route, although `main.ts` registered replay "after bootstrap" and the widget was opened on demand. 216,859 B of their code was reachable from `main`.
**Root Cause**: Deferring the CALL does not defer the DOWNLOAD. A static `Sentry.replayIntegration()` / `getFeedback()` links the package into `main`, and `@sentry/browser`'s barrel statically links `@sentry/replay` and `@sentry/feedback`, so even a dynamic `import()` of a local re-export does not split under esbuild (a module goes whole into every chunk that can reach it).
**Fix**: `e580375`, `722455b`. `core/sentry/replay-integration.ts` and `feedback-integration.ts` import `"@sentry/replay?lazy"` / `"@sentry/feedback?lazy"` (private copies only the lazy chunk reaches; types in `lazy-modules.d.ts`), loaded by a dynamic `import()`: `main.ts` at idle, `FeedbackService` on the first "Report a bug". Bytes reachable from `main`: 216,859 → 397. `scripts/check-sentry-lazy.mjs` runs at the end of `npm run generate` (so `prestart`, `prebuild`, `pretest`, `pree2e` and CI) and fails when any file but the lazy-only wrappers names replay/feedback code or statically imports a wrapper (`866ba81`, `a1bfcc9`). It matches `Sentry.<name>` and named imports from `@sentry/*`, not bare names, which would false-positive on `main.ts`'s own `replayIntegration` binding.
**Prevention**: Never reference `Sentry.replayIntegration`, `feedbackIntegration`, `getReplay` or `getFeedback` outside those files, and re-check the bytes reachable from `main` after a Sentry upgrade. The guard is a regexp, so an aliased namespace import slips past it: upgrade to a bundle-composition check if that ever happens. A spec that `vi.mock`s a package is reliable only with the `vi.hoisted` and `afterAll` `vi.resetModules()` pair (see the 2026-10-22 `testing/isolate` entry). Where there is a seam, inject the loader through DI (`LOAD_FEEDBACK`) instead, and stub `AuthService` in specs that render the nav.

## [2026-10-21] core/version: the stale-chunk listener treated any failed `.js` as a deploy (F022)

**Problem**: A blocked third-party script such as `adsbygoogle.js` (ad blocker, tracking protection) set `hasNewVersion`, showed the update toast and lit the nav button, and a reload could not clear it.
**Root Cause**: The global `error` listener in `NewVersionService` took any failed `<script>` whose URL ended in `.js` for a chunk 404 from a new deploy.
**Fix**: `dbc2b92`: a failed script whose origin differs from `location.origin` returns early, since only same-origin chunks can 404 after a deploy. First spec for `NewVersionService`: a blocked cross-origin script does not prompt, a failed same-origin chunk still does.
**Prevention**: A resource-failure heuristic must test who owns the resource, not only its extension. An unconditional "reload to fix" prompt needs a spec for the negative case.

## [2026-10-21] spotting: raising a toast inside an `effect()` loops forever and freezes the tab

**Problem**: Opening a link to an unknown vehicle or an unknown line froze the tab with an endless stream of "not found" toasts (reproduced in Chromium and as a spec worker that spun forever).
**Root Cause**: The not-found effect called `toast.error()` and `router.navigate()` while tracked. `ToastState.create()` (`@spartan-ng/brain/sonner`) reads the shared toast list and then rewrites it, so the effect re-ran on its own write and raised another toast each time.
**Fix**: `8f5340e` (vehicle page) and `99da3ea` (line overview): both side effects run in `untracked()`, so the effect depends only on the not-found state. `1186e1e`: the line-overview spec keeps the real `ToastService`, lets one toast through and throws on the next, because a lost `untracked` wrap hangs the runner before any test timeout can fire. A non-numeric `:vehicleId` is now "not found" with no request (`1fca374`): the backend answers it with a GraphQL error that read as a failed load.
**Prevention**: Never call `toast.*` or `router.navigate` inside an `effect()` outside `untracked()`. To tell "in flight" from "answered empty" for a resource keyed on a route param, test `data()` (cleared as soon as the variables change), not `isLoading()` (pristine-fetch-only); the vehicle page's `_isNotFound` is the example.

## [2026-10-21] upload: photos left the device with their Exif GPS (F044)

**Problem**: Photos under 9 MB were sent as the original `File` with every Exif tag, and the compression path re-inserted the original APP1 segment, GPS included. "Submit anonymously" changed nothing. Comments said the server strips the non-JPEG formats; it strips JPEG only (`rosak_backend` `common/exif.py`).
**Root Cause**: No privacy step between the picker and the POST, and a comment believed instead of read.
**Fix**: `4e8adbe`, `46ade1f`, `05b9cc3`: `stripGps` removes Exif GPS from JPEG, TIFF and PNG without re-encoding, and `ImageUploadService.triggerUpload` runs every file through `withoutGps()` right before the `FormData` is built (untouched, compressed and IndexedDB-resumed uploads alike). The cleaned file replaces the queued one (`gpsChecked`, `757276e`); an unreadable file is re-queued, never sent raw (`b91a4ff`). The picker briefly checked magic bytes and refused HEIC (`c6ba2f0`); the owner then chose to accept every image, so the check is gone and unstrippable formats upload as they are. Not cleaned: XMP GPS in TIFF/PNG, PNG "Raw profile type exif" chunks, ExtendedXMP and data after EOI; the IndexedDB copy and preview URL keep the GPS on the device.
**Prevention**: Every image send goes through `ImageUploadService.triggerUpload`; never add a second `FormData`, `fetch` or `uploadBytes` image path. HEIC, WebP and other formats `stripGps` cannot clean are uploaded as they are, GPS included, by the owner's choice (the picker accepts every image). Say "Exif GPS", not "GPS", in comments.

## [2026-10-21] ui/combobox: no ARIA, and Escape on an open dropdown closed the enclosing sheet (F030)

**Problem**: To assistive tech the combobox was a plain text input (no roles, no expanded or active-descendant state, the highlighted row never scrolled into view), and Escape on its open dropdown also closed the spotting report sheet and wiped the draft.
**Root Cause**: The component had no ARIA, and `HlmSheet` listens for Escape on `document` while the combobox's handler never stopped the event.
**Fix**: `67c61c1`: the input is `role="combobox"` with `aria-expanded`, `aria-controls` and `aria-activedescendant`; the list is `role="listbox"` of `role="option"` rows with per-instance ids; a polite `role="status"` line gives the result count. `_onEscape()` stops propagation only while the list is open. The audit's template `a && (b, c)` fails with "Parser Error: Missing closing parentheses" (Angular templates reject the comma operator), so the handler is a method.
**Prevention**: An overlay that handles Escape consumes it only when it has something to close. Put a multi-statement template handler in a method.

## [2026-10-21] gallery: zoneless timing, UTC year parse, nullable uploader and the transfer cache (F049 follow-ups)

**Problem**: (a) A year jump to a year not yet loaded never scrolled; once fixed, a jump that outlived the page threw NG0911 from `afterNextRender` on the destroyed view. (b) West of Greenwich, 1 January landed in the previous year's section. (c) A photo on an anonymous spotting has `uploader: null`, which the frontend dereferenced. (d) A failed `media(id)` on the server redirected `/gallery/:id` to `/gallery` and lost a valid link, and the docs said the browser retries after any failure. (e) The share-tag spec passed while the page deleted `index.html`'s static `og:image:alt`.
**Root Cause**: (a) `queueMicrotask` runs before zoneless change detection renders the section. (b) `new Date("YYYY-MM-DD").getFullYear()` parses as UTC and reads back local. (c) `MediaNode.uploader` was typed non-null. (d) A thrown request was handled like a null answer. Angular's HTTP transfer cache stores every `HttpResponse`, including a 200 carrying GraphQL `errors`, and replays it, so only a 5xx or timeout is asked again; `GraphQLClient` toasts and reports to Sentry in the browser only. (e) The spec wiped the head instead of seeding it like `index.html`.
**Fix**: `612ce27` and `035b43f` (scroll in `afterNextRender`, skipped when `DestroyRef.destroyed`); `6296bb7` (year from the string); `060049f` (nullable uploader, label "Photo, {date}"); `ca90ca7`, `98725bd`, `94cd95a`, `03c0601` (only a null `media` means not found; on the server a thrown request renders the gallery without the viewer, does not navigate and goes to `ErrorHandler`); `940e33a` (restore the default `og:image:alt`, spec seeds the head).
**Prevention**: In a zoneless app, wait for a render with `afterNextRender` (check `DestroyRef.destroyed` when the wait can outlive the view), not a microtask. Parse `YYYY-MM-DD` as a string. A type that mirrors a backend field must follow its nullability. A server-side failure a page handles itself must reach `ErrorHandler`. Seed the `<head>` in a spec like `index.html` does.

## [2026-10-21] tracker: leaving `/tracker` leaked a WebGL context and a 60 Hz animation loop per visit (F020)

**Problem**: Each `/tracker` visit kept a Mapbox map, WebGL contexts and the render loop alive, and `ngOnDestroy` forced the document `overflow` to `auto`, fighting `HlmSheet`'s lock of the same property.
**Root Cause**: The L7 `Scene` was never destroyed. After `scene.destroy()`, the Mapbox context is lost but L7's own renderer never calls `WEBGL_lose_context`, and the animated rail `LineLayer`'s `requestAnimationFrame` loop is not stopped by `destroy()`.
**Fix**: `f49cc17` (destroy the scene, restore the `overflow` saved in `init()`), `7fb51ac` (read the renderer canvas before `destroy()` and lose its context afterwards: 5 round trips left 2 live contexts on `/tracker` and 0 elsewhere, was +1 per cycle), `42a7898` (`scene.stopAnimate()` right before `destroy()`).
**Prevention**: "`scene.destroy()` fixes the leak" was only half true. Verify teardown at runtime (count live contexts across round trips), and restore a global style to the value saved on entry, never a constant.

## [2026-10-20] spotting: Most Recently Spotted ties broken arbitrarily

**Problem**: The "Most Recently Spotted" card on the line overview showed vehicle 110 on MRT Kajang Line though vehicle 151 was spotted later. Seven vehicles tied on 2026-10-18 and the card kept whichever came first in the list.
**Root Cause**: `Vehicle.lastSpottingDate` is date-only (`Event.spotting_date` is a `DateField`), so same-day sightings are indistinguishable. The comparator `a > b ? -1 : 1` never returned `0`, so ties fell to list position.
**Fix**: `9d853b0`. The sort uses `lastSpottingDate`, then the new `lastSpottedAt` (backend `Vehicle.lastSpottedAt`, queried as `VehicleRow.lastSpottedAt`); the comparator returns `0` only when both keys are equal. Covered by `line-status-board.component.spec.ts`.
**Prevention**: A sort comparator must return `0` on ties, not `±1`. When the display key is date-only, add a finer secondary key such as a timestamp, and test with several rows sharing the primary key.

## [2026-10-20] about/editor: a nested `@for` reuses the INNER `$index`, so an edit lands on the wrong person

**Problem**: In the admin editor, editing or removing one person's social changed a different person's social, or was lost. The nested socials `@for` passed its own `$index` (the social's position) to `updateSocial` / `removeSocial` as the person index.
**Root Cause**: Inside the inner `@for`, `$index` is the nearest loop's index; the outer personnel index was never captured. Invisible for the first person (both are `0`).
**Fix**: `8269470`. The outer loop aliases `let personIndex = $index`; social handlers take `personIndex` plus the social's own index. Two specs (a second person's social edited and removed) failed before the fix.
**Prevention**: When a nested `@for` body needs the outer index, alias it on the outer loop (`let personIndex = $index`). Test an item that is not first; index `0` hides a swapped index.

## [2026-10-20] about: legacy Firestore rows broke the admin save, and a stale comment named the wrong sort order

**Problem**: Two save bugs on legacy `public/about` rows. A personnel social without `name` made `sanitizeDraft` throw on `.trim()` of undefined (a "Save failed" toast). A personnel row without `display` was hidden on the public page, but the first admin save made it visible. Separately, the `filterAndSortProjects` comment said newest-first while code and spec sorted oldest-first.
**Root Cause**: `draftFromDoc` copied legacy rows without defaulting fields the editor now requires. `sanitizeDraft` defaulted a missing `display` to `true`, the opposite of the public read (hidden). The comment was not updated when the sort changed.
**Fix**: `e8075ac`. `draftFromDoc` defaults `name` and social `name`/`link` and keeps a missing `display` as hidden; the stale sort comment and a dangling comment reference in `about.page.ts` are corrected.
**Prevention**: Normalize legacy rows once, in `draftFromDoc`; the save path trusts the draft. A default must match the public read's default. When a comment states an order, check it against the comparator and spec whenever you touch that code.

## [2026-10-19] home/SSR: staging `/` cold start takes ~17s TTFB — partly fixed, still open

**Problem**: The first staging response after an idle period takes ~17s to first byte; server-timing shows ~7s in the SSR render. The staging response had no `content-encoding` and no `cache-control` before the change.
**Root Cause**: Not fully confirmed. Observed: `apphosting.yaml` ran `runConfig.concurrency: 80` with `minInstances: 0`, so one instance queued requests behind a slow render and cold starts paid the whole boot.
**Fix**: _Partial._ `concurrency` 80→20 in `apphosting.yaml`; `src/server-cache-control.ts` sets `public, s-maxage=20, stale-while-revalidate=60` on `GET /` 200 responses only (wired in `src/server.ts`). `minInstances` is still 0, so cold starts remain. 2026-10-21: `/` no longer runs or waits on the closed sheets' reference reads during SSR (F035, `355b460`: HTML 236,470 to 109,088 B); the cold start was not re-measured. 2026-11-14: HTML and JavaScript are compressed (F122, `206a309f`) and more routes have an edge policy (F123, `9fd5ecf1`; see the 2026-11-14 SSR server entry). The cold start was not re-measured.
**Prevention**: Read server-timing per phase before changing concurrency. Cache a route only if its server render is the same for every visitor: `ssrCacheControl()` reads a path-to-policy table now, and authenticated routes (all `RenderMode.Client`) never get a row. Treat `minInstances` as a cost trade-off, not a code change. F405 keeps it open: Cloud Run metrics are unreachable until the owner runs `gcloud auth login` (`gcloud run services describe` fails with `invalid_grant`).

## [2026-10-08] app-nav: `router.url.split("/")[1]` keeps the query string

**Problem**: The collapsed module-menu trigger showed "Menu" instead of "Home" on `/?view=pro` (and on any route opened with a query, e.g. `?sort=name`).
**Root Cause**: `AppNavComponent` took the active segment from `router.url.split("/")[1]`, which returns `"?view=pro"` on `/?view=pro`; `moduleLabelFor` matches no `NAV_LINKS` path and falls through to the generic "Menu".
**Fix**: Pure `routeSegmentOf(url)` in `app-nav.util.ts` strips query and fragment first (`url.split(/[?#]/)[0].split("/")[1] ?? ""`) and feeds both the `toSignal` `initialValue` and its `NavigationEnd` projection. Pinned in `app-nav.util.spec.ts`.
**Prevention**: Never take a route segment straight off `router.url`; use `routeSegmentOf()` (or `router.parseUrl` / `route.firstChild.snapshot.paramMap`). When a label silently becomes the generic fallback, suspect a segment that never matched, not a missing nav link.

## [2026-10-08] app-nav-icon-tray: NG0911 on teardown during auth init

**Problem**: Navigating away before Firebase auth finished initialising threw `RuntimeError: NG0911: View has already been destroyed.` from `app-nav-icon-tray.component.ts`'s `this.destroyRef.onDestroy(...)` (Sentry-captured; reachable on slow auth, e.g. mobile).
**Root Cause**: `<app-nav>` and the tray are recreated on every top-level navigation while `auth.whenReady` resolves asynchronously. If the user left first, the view was already destroyed when the `whenReady.then` callback ran, and `DestroyRef.onDestroy` on a destroyed view throws.
**Fix**: The `whenReady.then` early return also checks `this.destroyRef.destroyed` (`if (hasShownAvatarHintThisPageLoad || this.destroyRef.destroyed) return;`). The module-level one-shot flag is deliberately NOT consumed (a destroyed tray never showed the hint), so the next page's tray may show it once. Pinned by `app-nav-icon-tray.component.spec.ts` (red: NG0911 unhandled rejection + the 2500ms hint timer armed).
**Prevention**: Any async callback that registers `DestroyRef.onDestroy` after an `await`/`.then` must check `destroyRef.destroyed` first. Guard before consuming one-shot module/global state so a cancelled run does not burn the "already shown" flag.

## [2026-10-07] features/home: wrapping a control in an `InfoPopover` / `StatusInfoChip` host relocates it in the DOM — re-scope ancestor queries

**Problem**: Wrapping `line-card-pin` / `line-row-pin` in `app-info-popover`, and `line-row-vehicles` in `app-status-info-chip`, inserted a host element between each node and its former parent. Specs asserting the action cluster via `pin.parentElement`, or counting `[data-testid]` under that parent, hit the wrong node; and `root.querySelector('[data-testid="line-row-meta"] app-info-popover')` (written when the report tally was the strip's only popover) silently matched the vehicle chip's host instead.
**Root Cause**: Both wrappers project (or stamp via `triggerTpl`) content inside a component host (`<app-info-popover>` is `relative inline-flex`) and inject their own trigger markup (a `<button>` in default/projected mode and for the chip; an `inline-flex` `<span>` in the pin's `triggerTpl` mode). A wrapped element's `parentElement` / `closest(...)` graph changes, and ancestor-scoped queries can match the wrapper's host instead of the consumer's element.
**Fix**: Specs re-scoped in `line-pulse-card.component.spec.ts` and `line-pulse-row.component.spec.ts`: cluster order/parent checks use `pin.closest("app-info-popover")`; the report popover is reached from `line-row-reports`' own `closest("app-info-popover")`. No template or logic change; runtime behavior was always correct.
**Prevention**: Before wrapping a `data-testid` element in a host component, grep specs for that testid's `.parentElement`, `closest(...)` and ancestor-scoped `querySelector`. Query from the target's own `closest(...)` chain, not a shared ancestor, and assert "no popover here" against the specific element, not the whole strip.

## [2026-10-07] ui/info-popover: `ng-content` inside an `ng-template` stamped by `ngTemplateOutlet` renders EMPTY under `ngSkipHydration`, and the unit suite stays green

**Problem**: The intermediate `bareTrigger` implementation (an `ng-template` wrapping `<ng-content/>`, stamped by `ngTemplateOutlet`) passed the whole unit suite, including bare-mode specs, but the live DOM showed `<span class="inline-flex"></span>` with zero pins, on both hydration re-render and client navigation. Server HTML was correct and default-branch projections rendered fine.
**Root Cause**: Projection inside an embedded view stamped under an `ngSkipHydration` component is unreliable at runtime: it re-renders without materialising the projected nodes. Unit tests and SSR never exercise that path.
**Fix**: Replaced with the `triggerTpl` input, a plain `ngTemplateOutlet` stamping consumer markup with no projection (one raw `ng-content` remains only in the default button branch). Update 2026-11-14: `InfoPopover` no longer sets `ngSkipHydration` (F580, `b4a60b22`), and its panel extras are an `extraTpl` `TemplateRef` input, so the projection-under-skip case no longer applies to it.
**Prevention**: For an opt-in alternate trigger shape, pass a `TemplateRef` input rather than moving `ng-content` into an `ng-template`. Confirm any `InfoPopover` structural change against the running dev server; unit tests did not catch this.

## [2026-10-07] ui/info-popover: a panel on a right-edge trigger overflowed the viewport, invisibly

**Problem**: A left-anchored (`align="start"`) panel opened from a trigger near the right of a full-width surface (compact board rows' pins and status chips, Pro header chips) extended past the viewport's right edge. `html, body` carry `overflow-x: clip`, so the overhang was silently cut and the reader saw a panel missing its right-hand words. Different from the 2026-10-05 entry (an ancestor's `overflow-hidden` cutting a descendant): here the viewport edge cuts a panel that legitimately lives outside it, and no ancestor fix can reach it.
**Root Cause**: `InfoPopover` positioned its panel with a static anchor only (`left-0`, `right-0`, or `left-1/2 -translate-x-1/2` from `align`) and never measured the viewport. `min-w-56` (224px) made it worst where wide chips sit nearest the edge; `max-w-[calc(100vw-2rem)]` caps size, never position.
**Fix**: The panel is measured once per open (a `viewChild` panel + browser-only `effect`, no scroll/resize listeners) and nudged back inside an 8px margin. `_shiftStyles()` writes the correction as a margin on the side the alignment owns (`margin-right` for `align="end"`, else `margin-left`) so it composes with `-translate-x-1/2`; both edges are clamped together. When the panel would overhang the bottom and a flipped copy fits above, `_flipAbove()` renders `bottom-full mb-1.5` instead of `top-full mt-1.5`. The effect deliberately does not read `_shiftPx` / `_flipAbove` back (it would re-measure the corrected rect, compute zero and ping-pong).
**Prevention**: The clamp lives in `InfoPopover`, so every consumer gets it; do not hand-roll per-feature positioning. jsdom has no layout; the regression net is e2e `VISITOR: clamps a right-edge popover into the viewport` (`e2e/home.spec.ts`): assert the clamp-relevance predicate first (the trigger is close enough that an unclamped panel would overflow), then that the opened panel's box is inside. Without the predicate a green test may measure a trigger that never needed the clamp.

## [2026-10-07] Angular templates: `[class.mt-1.5]` silently binds class "mt-1"; `[style]` map keys ignore a ".px" suffix

**Problem**: Two binding spellings compile, type-check and render but apply the wrong thing, with no error: (1) `[class.mt-1.5]="x"` produced class `mt-1` (fractional part dropped); (2) a style-map key `"margin-left.px"` left the `style` attribute `null`.
**Root Cause**: Angular's class-binding name grammar stops at the first dot, so `[class.mt-1.5]` is class `mt-1`. Map-form `[style]` keys are CSS property names verbatim, with no unit inference, so `"margin-left.px"` names no property; only the single-property `[style.margin-left.px]="n"` form honours the suffix as the unit.
**Fix**: The panel's classes are one computed `[class]` string (`_panelClasses()` = align classes + `top-full mt-1.5` / `bottom-full mb-1.5`), where `mt-1.5` survives as a value token; the correction is a style map with the unit in the value, `{ "margin-left": "-184px" }`.
**Prevention**: Never put a fractional or unit suffix in a binding name; compute one `[class]` / `[style]` string in TS for spacing/geometry that must survive verbatim, with units in style-map values. Both fail silently, so a unit test must read the rendered `classList` / `style` attribute, not the component's inputs (`info-popover.spec.ts` does).

## [2026-10-06] spotting: the month label's right-edge clamp had no month floor, so it pinned and was clipped instead of pushed away

**Problem**: In the line-details vehicle-spotting grid header, the sticky month label was asymmetric while scrolling horizontally. At the left boundary it pinned, then was pushed away by the month's trailing edge (correct). At the right boundary (entering from the right while scrolling forward, or exiting back through it) it pinned to the viewport edge and was progressively clipped by its own `<th>`; entering from the right was revealed rather than sliding in.
**Root Cause**: `VehicleSpottingGridComponent.monthLabelShift` hand-rolls `position: sticky; left; right` (the header table is translated, not scrolled). The lower clamp was month-bounded (`Math.max(monthStartPx, viewLeft)`) but the upper (`Math.min(monthEndPx, viewRight) - labelSpace`) was not; within one label-width of the month's leading edge the final `Math.min` won, placing the label left of its own month box, where `<th class="overflow-hidden">` ate it.
**Fix**: Floor the upper clamp at `monthStartPx` (`Math.max(min(monthEndPx, viewRight) - labelSpace, monthStartPx)`) so both clamps are month-bounded. Geometry specs pin both directions, both viewport pins, centered rest and a full-range sweep.
**Prevention**: When one clamp is bounded by a containing box, bound the opposite clamp by the same box's other edge: an over-constrained `min(max(...))` silently prefers the last clamp applied, so a missing floor shows as "pinned then clipped", not an error. If anything clips the element (`overflow-hidden`), assert the box invariant across the whole input range, not two example scroll positions.

## [2026-10-05] ui/info-popover: a panel is clipped by an ancestor's `overflow-hidden` AND painted under the chrome by a stale z-index — two independent bugs

**Problem**: Every `InfoPopover` on `/` (hero headline, stat tiles, sparkline caption, row history strip, heat grid, card status chips) opened cut off at its card's edge, and the refresh control's tooltip painted under the sticky nav. Neither is a bug in the popover's own markup.
**Root Cause**: (1) Clipping: the panel is `position: absolute`, a child of whatever projects the trigger; the hero card, `LinePulseCardComponent` and `LinePulseRowComponent` carried `overflow-hidden` (for rounded corners), a hard clip on an absolutely-positioned descendant. No `z-index` fixes it, and the panel's own spec cannot see a parent's clip. (2) Stacking: the panel was `z-20` while `app-nav.component.ts` puts the nav at `z-[45]` and the home sticky mobile action bar at `z-30`; the nav's own comment already documented the ladder (`z-[45]` below the overlay layer `z-50`).
**Fix**: (1) Removed `overflow-hidden` from the three containers and compensated the decoration: hero countdown track `rounded-t-2xl`, colour ribbon `rounded-b-2xl` (each keeps its own `overflow-hidden`, which clips only its own fill), line cards' leading colour rails `rounded-l-xl` / `rounded-l-lg`. (2) Panel `z-20` → `z-50`; refresh control's tooltip `z-10` → `z-50`. `pro-report-ranking`'s progress track and the lanes' `overflow-x-auto` still clip on purpose (no popover inside).
**Prevention**: Before adding `overflow-hidden` to a container, ask whether anything inside is absolutely positioned for a reason (popover, dropdown, menu, tooltip); if so drop the clip or move the panel out (`<dialog>`, portal, body-level host). Never trade a clipped tooltip for rounded corners: give the decorative child its own `rounded-*`. z ladder: mobile bar `z-30` < nav `z-[45]` < overlay `z-50`; anything that must float above page chrome (every popover panel, every sheet) belongs at `z-50`, pinned by a spec asserting the class. Neither failure is assertable from the component under test and jsdom has no layout: read a clipped panel as "shorter than its text should need", not a z-index failure, and do a browser pass.

## [2026-10-05] core/styles: component `@keyframes` are RENAMED by emulated encapsulation — a class-referenced animation must be a global `@theme` token

**Problem**: The home refresh control's "Updating" spinner gained a 500ms draw-in entrance and rendered as a finished circle from the first frame. The spec was green, class strings correct, build clean; in the browser `animation-name` resolved to a name no `@keyframes` rule exists for, so strokes sat at the default `stroke-dashoffset: 0`.
**Root Cause**: Angular's emulated view encapsulation rewrites `@keyframes` declared in a component's `styles`: `@keyframes home-refresh-spinner-draw-ring` became `@keyframes _ngcontent-ng-cXXXX_home-refresh-spinner-draw-ring`, while the Tailwind utility (arbitrary `[animation:…]` or generated `animate-*`) emits `animation-name: home-refresh-spinner-draw-ring` from the global sheet. An unmatched `animation-name` is not an error in any tool. Only a name referenced inside the same component's `styles` string survives.
**Fix**: Global `@theme` tokens in `src/styles.css`: `--animate-spinner-draw-ring: spinner-draw-ring 500ms ease-out both` and `--animate-spinner-draw-arc`, each with its `@keyframes` nested in the same `@theme` block, applied as `animate-spinner-draw-ring` / `animate-spinner-draw-arc` (same pattern as `--animate-icon-glow`, `--animate-breathe`, `--animate-nav-reveal`, `--animate-wordmark-wipe`, `--animate-nav-progress-sweep`, `--animate-tick-up`). The component's `styles` went back to `[":host { display: inline-block; }"]`.
**Prevention**: Any `@keyframes` referenced by a class (arbitrary `[animation:…]` or `animate-*`) must be declared in the global `@theme` in `src/styles.css` with its `--animate-<name>` token, never in a component's `styles`. jsdom computes no styles, so a spec can only assert the class name, which was correct while the animation silently was not: verify a new keyframe animation by reading the computed `animation-name` in a real browser, or by grepping the built CSS for the un-prefixed name.

## [2026-10-03] core/preferences: a storage-backed signal service has TWO races with hydration — one throws NG0500, the other silently destroys the stored state

**Problem**: `PreferencesService` copied the `ThemeService` shape (signals + a `localStorage` read in the constructor). In an SSR app that fails two ways: (1) the client's first paint already had the rider's pinned lines while the server HTML could not, so hydration threw `NG0500` for any rider who had ever pinned something (never for a fresh rider); (2) the persist `effect` ran before the read landed and wrote the empty defaults over the stored payload, silently.
**Root Cause**: The constructor read is synchronous and unconditional, so it runs on the server; an `effect`'s first run is initial scheduling, not a "change", so gating on a signal change does not stop it. `ThemeService` reads storage in its constructor too and has the same exposure, but its stored value is one enum, so a mismatch is a wrong theme for one frame rather than a throw.
**Fix**: The service constructs on the defaults and hydrates in `afterNextRender` (never runs on the server); the persist effect is gated on a private `_hydrated()` flag set at the end of that pass. Stored fields are validated independently (corrupt JSON, non-object payload, unknown enum, wrong-typed id each fall back alone), since a half-recognisable payload is the common case after a shape change.
**Prevention**: In an SSR app treat a service constructor as server-capable and the first effect run as pre-hydration: read in `afterNextRender` / `afterRenderEffect` and gate every write on "have I read yet". Spec it with `{ provide: PLATFORM_ID, useValue: "server" }` plus `vi.spyOn(Storage.prototype, "getItem"/"setItem")` asserting NEITHER is called; a jsdom TestBed runs as a browser and catches neither failure. Same family: a reactive `router.navigate()` during SSR hangs the render, so guard that call site with the browser check too.

## [2026-10-03] testing: one unflushed HttpTestingController request fails 84 tests in 8 unrelated files

**Problem**: After adding specs for the home report chooser the suite went from 114 files / 1455 tests green to 8 files / 84 failing, including four files the change never touched (`line-pulse-card`, `status-info-chip`, `insiden/link-form`, `spotting/report-form`), most with `Cannot configure the test module when the test module has already been instantiated`.
**Root Cause**: One new spec opened the line-status sheet signed out on a known line, firing its lazy `STATION_LINES_QUERY`; the request was never flushed, so `httpMock.verify()` threw in `afterEach`. A throwing `afterEach` runs before TestBed's reset, leaving the module instantiated, so every later file's `configureTestingModule` refused and the real one-line failure was hidden.
**Fix**: The spec flushes the request (helper `openSheetLoggedOut()` for every logged-out case; the close-then-reopen spec no longer reopens, since reopening re-issues the read). Recurred on 2026-11-14 in `gallery.page.spec.ts`, where one open request gave 62 failures with either `afterEach` order: `e17c8be6` restores the stubs first and resets TestBed in a `finally` around `verify()`, so one unflushed request fails one spec (checked by mutation).
**Prevention**: In a top-level `afterEach`, restore the stubs first, call `verify()` in a `try`, and call `TestBed.resetTestingModule()` in the `finally`. `httpMock.verify()` is a cross-file assertion in this runner. Any spec that makes a lazy resource go live (opening a sheet with a known line/id) must flush it, even if irrelevant to its assertions. When a suite fails in files the change did not touch, read the FIRST failure in file order, not the last; a `TestBed.inject()` before `configureTestingModule()` throws the same misleading message.

## [2026-10-03] core/graphql: a `graphqlResource` is NOT lazy until first read — it evaluates its request immediately

**Problem**: The network board's two service-day history reads were added to `HomeStore` behind the documented lazy-resource precedent (`graphqlResource(() => { if (!gate()) return undefined; … })`, "lazy until first read, read it in the constructor"). Both still fired as soon as the lines read landed, in every store instance and every store spec, whether or not a widget that renders them was mounted.
**Root Cause**: `graphqlResource()` installs `effect(() => { raw.isLoading(); rawHasError(); data(); … })` at call time (`core/graphql/graphql-client.ts`), subscribing to the underlying `httpResource` immediately, so the request function is evaluated (and re-evaluated when its signals change) from the call. "Lazy until first read" holds only for a resource whose request function depends on nothing that changes; a `lines()`-style gate still fires when its dependency resolves.
**Fix**: Explicit opt-in from the rendering surface: `HomeStore.requestHistoryReads()`, called from each history widget's constructor. The store holds two gates, the opt-in AND the data it needs (`lines().length > 0`); feed store specs are untouched by the extra queries and Rider view (no heat grid) never asks.
**Prevention**: "Lazy resource" here means gated on a signal the DISPLAY sets, not read by nobody until a projection is read. When adding a store-owned read, decide which component's lifetime owns it and gate on that component's existence; then check whether any store spec that constructs the store must now flush a request it does not care about.

## [2026-10-03] testing: `httpMock.match()` dequeues, so an "is it pending?" probe eats the request

**Problem**: Store specs asserted `expect(httpMock.match(() => true)).toHaveLength(1)` then `expectOne(...)` on the same request, which threw "Expected one matching request … found none"; others failed in `afterEach` with "Expected no open requests".
**Root Cause**: `HttpClientTestingBackend.match()` REMOVES what it matches, exactly like `expectOne`; it is not a read-only probe despite its name.
**Fix**: Specs assert existence with `expectOne` and keep the returned request.
**Prevention**: Use `match()` only to consume everything still open (e.g. a final "nothing is pending" check). When a variables change re-issues a request, capture BOTH resources' requests before flushing either: `expectOne` twice for the same predicate fails on the second call.

## [2026-10-03] ui/theme: LIGHT `--brand` fails WCAG AA as text and as a fill — open (design decision)

**Problem**: The Phase-5B contrast audit was clean on every dark surface (`--brand` on card 7.56:1, `--brand-foreground` on brand 8.23:1, post-submit highlight ring 8.48:1, feed tabs 6.98:1), but on the light theme `--brand: #ee7104` (`oklch(0.68 0.17 46)`) on `--card` (`oklch(1 0 0)`) is 3.0:1. It is used as `text-brand` (hero "Live map" CTA, row "Open original" link: 2.66:1 at mobile text size) and as a fill behind white `--primary-foreground` text ("Report status", "Refresh", brand chips, `app-info-popover` triggers: 3.0:1). AA needs 4.5:1 for normal text, 3:1 for large text (>= 24px, or >= 18.66px bold).
**Root Cause**: The accent was picked for hue and never measured; lightness 0.68 reads as a large accent but has no headroom for body text or white-on-fill. Dark theme swaps `--brand` for a lighter orange (`#f79331`, 0.77), the correct move on a dark surface.
**Fix**: _Not fixed._ Darkening `--brand` for light mode changes every brand surface app-wide (buttons, chips, links, console): a design call, not Phase-5B polish. Recorded so nobody re-runs the audit believing it passed. Still open 2026-10-21 (`src/styles.css` light `--brand: #ee7104`).
**Prevention**: When an accent becomes a text colour or button fill, measure contrast per theme and per role. Prefer a two-token pattern (a text-safe accent for small text, a fill with a dark-enough foreground) over one `--brand` doing all three jobs.

## [2026-10-03] ui/directive: a bare attribute matching a directive input binds the EMPTY STRING — selector and input cannot share a name

**Problem**: The tick-up directive is `selector: "[hlmTickUp]"` with input `hlmTickUp: number`. `<span hlmTickUp [hlmTickUp]="value()">` fails to compile: `Type 'string' is not assignable to type 'number'`. `[hlmTickUp]="value()"` alone works.
**Root Cause**: A bare attribute is static; Angular hands the directive `""`, not a `number`. It is also redundant (the bound `[hlmTickUp]` already satisfies the selector). `HlmButton` never hit this because its `selector: "button[hlmBtn], a[hlmBtn]"` matches an attribute that is not a declared input, so the bare form is inert.
**Fix**: Templates use `[hlmTickUp]="…"` alone.
**Prevention**: When a directive selector and an input share a name, write the binding once (`[x]="v"`), never the bare attribute plus the binding. Numeric/boolean inputs named like their selector are the case that breaks; a selector prefix (`hlmBtn`) keeps the others safe.

## [2026-10-02] build: a Tailwind arbitrary variant starting with `@` cannot compile in an Angular template — and the dev server serves a STALE bundle meanwhile

**Problem**: `[@media(max-height:640px)]:static` on the 404 footer wrapper failed the build with `TS1005: ',' expected` / `TS1135: Argument expression expected` and no line pointing at the class. The dev server did not reload or log an HMR update, so two rounds of browser measurements "verified" a class that was never in the DOM (`document.querySelector(...).className` lacked it, the only real clue).
**Root Cause**: Angular parses the attribute and reads `@media(...)` as a control-flow block (`@if`/`@for`/`@switch`). Escaping it as `&#64;` makes Angular decode an entity, but Tailwind's scanner then sees the entity, not the variant, and emits no rule. No spelling satisfies both tools.
**Fix**: The rule moved to the component's `styles` array; emulated encapsulation's attribute selector (specificity 0-2-0 vs 0-1-0, not source order) is what lets it beat the `fixed`/`pb-28` utilities it overrides.
**Prevention**: Never put `@`-leading syntax in a template attribute. For a height-based media query use a component `styles` block or `src/styles.css` (Tailwind has no height variant; `max-[600px]:` is width). When the dev server seems to ignore a template edit, check the class is actually on the element; if missing, restart and clear `.angular/cache` before trusting measurements.

## [2026-10-02] ui/ad-slot: `InfoPopover` tracks hover on its HOST, so a stretched flex child makes the WHOLE ROW a hover hotspot

**Problem**: On every ad unit, hovering anywhere across the "Advertisement" caption row opened the disclosure panel, not just the caption, and the "i" glyph sat left of the wording with no padding, so the real trigger was a ~90px sliver of 10px uppercase text.
**Root Cause**: `InfoPopover` binds `(mouseenter)`/`(mouseleave)` on the host by design (the panel is an absolutely-positioned descendant, so host tracking keeps it open while the cursor crosses onto it). The ad slot put the host in a `flex flex-col` wrapper with only `justify-center`; a flex item defaults to `align-self: stretch`, so the host went full width.
**Fix**: The host is `self-center`. Added shared `InfoPopover` inputs: `iconPosition: "start" | "end"` (default `"start"`; `"end"` moves the node in real DOM order) and `triggerClasses` (merged after the trigger button's base classes so `cursor-help` / focus ring / `rounded-full` survive). The ad slot passes `px-2 py-0.5 transition-colors hover:bg-muted/60`.
**Prevention**: When a component tracks hover on its host, audit the host's BOX, not just the visible trigger: as a flex/grid child check `align-self`, and check the panel's own gap (`mt-1.5` needs the host to overlap it). Extend the shared primitive with a documented input rather than hand-rolling a second glyph/pill in the consumer. jsdom cannot see this; check hover-area changes with real pointer moves on the dev server.

## [2026-10-02] console/insiden: `[title]="… ?? null"` renders the literal string "null"

**Problem**: Every enabled Move up / Move down button on `/console/links` showed a tooltip reading `null`. The title should be absent when the button works, so only correctly working controls were affected, and the spec suite asserted only the disabled copy.
**Root Cause**: `[title]` is a property binding and the DOM `title` is a `DOMString`, so `null` becomes `"null"`. Only `[attr.title]` (`setAttribute`/`removeAttribute`) removes the attribute on `null`. It compiles cleanly: `?? null` in a property binding type-checks.
**Fix**: `dcde12a`. Both move buttons bind `[attr.title]="moveBlockedReason(link, 'up') ?? null"`; `moveBlockedReason` still returns `string | null` (the null is the honest "this works"). The sibling `[attr.title]` on `nest-under` keeps a non-null fallback string because that button is drawn only when its precondition holds. Follow-up `2f5bd09`: the verbs are icon-only and bind `reason ?? help` (both non-null), but `attr.title` is kept because `moveBlockedReason` may be widened.
**Prevention**: Any optional DOM attribute (`title`, `aria-label`, `alt`, `data-*`) binds as `[attr.*]`, never `[prop]`; reserve property binding for properties where `null` has meaning (an `@Input()`, `disabled`). A tooltip reading as a word ("null"/"undefined") almost always means a property binding where an attribute binding was needed.

## [2026-10-02] console/profile links: a targeted nest was gated on the UNTARGETED verb's minimum

**Problem**: "Nest under…" was disabled for a one-link selection, so an admin could not nest a single link under another (how a conversation gains its first child). Move up/down were also disabled because the queue defaults to Status Pending and `queueIsComplete` refuses any filtered queue by design.
**Root Cause**: `groupSocialMediaLinks` is one mutation with two modes, and the frontend reused `canGroup` (>= 2 distinct ids) for `canNestUnder` / `_nestReason`. The 2-id minimum is true only of the no-target mode (a lone link elects itself root). With a `parentId`, one id is a real re-parent: backend `_normalize_ids` refuses only the empty list and its own tests nest single ids. The reorder gate is a signal written from the applied filter snapshot, and the "clear the filters" copy described an action the UI did not offer (`Reset` restores the Pending default).
**Fix**: `84b9202`. `canNest` (>= 1 distinct id) in `link-thread-selection.util.ts`, used by both surfaces; toolbar hint split into zero-tick and one-tick copy; the reorder hint gained `reorder-show-all` (`showAllLinks()`), which clears every filter including Status and reloads via the same `applyQueueFilters(completed)` writer `resetFilters()` uses. Follow-up `dcde12a`: Move up/down are not drawn until `queueIsComplete()` and Nest under… not until the first tick (gates unchanged, so a programmatic caller is still refused); "Show all links" is never disabled.
**Prevention**: When one mutation has modes, derive each mode's precondition from THAT mode's server contract, not another mode's helper. When a precondition is a state the UI cannot reach from the default view, give the gate a named action, not prose: a disabled button's reason must describe something the admin can do.

## [2026-10-01] graphql: omitted vs explicit `null` differ per SDL — and a test in front of a resolver guard proves nothing until you delete the guard

**Problem**: Three arguments behave three different ways when omitted or `null`. An earlier version of this note wrongly called `reorderSocialMediaLinks.parentId` "required" and said omission is rejected by validation before the resolver.

| argument                                 | SDL                | omitting the key                           | explicit `null`                |
| ---------------------------------------- | ------------------ | ------------------------------------------ | ------------------------------ |
| `reorderSocialMediaLinks.parentId`       | `ID`               | legal; the **resolver's guard** refuses it | **MEANINGFUL** — reorder roots |
| `groupSocialMediaLinks.parentId`         | `ID = null`        | legal; "start a new conversation"          | same as omitting               |
| `publicSocialMediaLinks.collapseThreads` | `Boolean! = false` | legal; means `false`                       | **HARD ERROR** — non-null      |

**Root Cause**: In GraphQL "required" IS "non-null"; "required, nullable, no default" is not expressible. `parentId: ID` is nullable and defaultless, so plain OPTIONAL: graphql-core's `is_required_argument` is `is_non_null_type(arg.type) and arg.default_value is Undefined`, so `ProvidedRequiredArgumentsRule` never fires. Verified on graphql-core 3.2.6 against the emitted schema (`rosak_backend/rosak/tests/snapshots/schema.graphql`): key omitted, key omitted from a declared nullable variable, and explicit `null` all pass `validate()` and enter the resolver, where `strawberry.Maybe` supplies `UNSET` and the deliberate guard in `incident/schema/mutations/interactions.py` raises the `GraphQLError`. Only a client-declared `$parentId: ID!` left unprovided stops earlier (variable coercion: `Variable '$parentId' of required type 'ID!' was not provided`). `collapseThreads` is refused by the type system itself: `Expected value of type 'Boolean!', found null.`
**Fix**: None needed; this is the design. Tightening `parentId` to `ID!` would turn the meaningful `null` ("reorder the ROOTS") into a hard error, so the resolver guard distinguishes omitted from null (docstring in `interactions.py`; pinned by `rosak_backend/tests/incident/test_social_link_threads.py`, which sends the argument absent from the selection). Both clients keep their types (`boolean | undefined`, `string | null | undefined`, `parentId: string | null` with no `| undefined`), so an omitted key is a compile error rather than a runtime `GraphQLError`.
**Prevention**: Read null semantics from the SDL, not from "optional" intuition. To mean the default, omit `collapseThreads` entirely (never send `null`). A test in front of a resolver guard proves the guard is on the path only if you DELETE the guard and watch it go red; a test that stays green is passing on another layer's error. A guard that a test appears to cover but does not is worse than none: the next agent reads the test as permission to delete it.

## [2026-10-01] core/polling: re-applying the CURRENT `intervalMs()` re-applies a pause — a disarmed timer needs a real `resume()`

**Problem**: Leaving the home page (`/` → about) and returning permanently deleted the refresh control (no spinner, no "Refreshing in Xs") for the session; only a manual click worked. A first landing on `/` was fine, so it read as a rendering bug.
**Root Cause**: A route-scoped provider does NOT die with the component that injects it: the router retains the `""` route's injector while `HomePage` is recreated, so the same `HomeStore` survived. `HomePage.ngOnDestroy` → `store.stop()` → `polling.setIntervalMs(null)` paused the 30s beat; the next constructor's `store.start()` re-applied the pause via `setIntervalMs(this.intervalMs())`. The countdown branch is `@if (store.polling.intervalMs() !== null)`, so paused renders as nothing, with no error. `null` is overloaded ("never" and "not me, right now"), so the round trip is indistinguishable from an intentional never.
**Fix**: `7221ff6`. `PollingSource` tracks `lastEnabledIntervalMs` (last non-null cadence, default 30s) and gains `resume()`, the only exit from the paused `null`; it re-arms at the last cadence and is safe on a running beat (restarts the countdown, no duplicate timers). `HomeStore.start()` returns early on the server and, when `polling.intervalMs() === null` (retained-store re-entry), calls `resume()` and `reloadFirstPages()`; on first mount it is a no-op (`PollingSource` schedules itself in its constructor). `stop()` is unchanged. Pinned by `polling-source.spec.ts`, `home.store.spec.ts`, `home-refresh-control.component.spec.ts`.
**Prevention**: A timer that can be disarmed needs a real resume verb; never round-trip the paused value through the setter. Never assume a route-scoped service dies with the component that injects it: the router keeps the route injector across visits, so constructor-setup / `ngOnDestroy`-teardown pairs are asymmetric. What destroy disarms, the next create-side call must re-arm (and re-validate what it assumed about a new reader). Test the cycle: `stop()` then `start()` on ONE instance; a "restart" spec that builds a fresh component each time passes against the broken code.

## [2026-10-01] insiden/vote-button: a `linkedSignal` display re-seeds from EVERY input, including the host's echo of your own value

**Problem**: Clicking upvote lit the arrow, then the score and breakdown snapped back to their pre-click numbers (home feed, /insiden, situasi tab; all three vote targets).
**Root Cause**: Two causes compounding. (1) Every vote mutation returned `{ ok }`, so the client had to project the new score, racing its own echo and other voters. (2) The display was a `linkedSignal`, which re-seeds when ANY dependency changes; hosts mirror the just-told value back as their `userVote` overlay, changing an input whose siblings (`netScore`/`upvotes`/`downvotes`) still carried pre-vote numbers, so the control discarded its projection. `linkedSignal` suits "server refetched, re-seed", not "I optimistically updated and the host will echo the value".
**Fix**: The backend's nine vote mutations return `VoteMutationPayload` (`ok` kept, plus `userVote`/`voteScore`/`upvotes`/`downvotes`; `rosak_backend` 2026-10-01). The display is three layers `optimistic` → `confirmed` → `hostState`, a `computed`; `confirmed` is honoured only while `voteStatsKey(hostState())` matches the counters it was computed against, and that key excludes `userVote`.
**Prevention**: When a control is fed BOTH a value it just emitted and the statistics that value implied, key its staleness test on the statistics and exclude the echoed value. A mutation that changes a displayed aggregate should return the new value, not `ok`. `home.queries.spec.ts` parses all nine documents' selection sets: a document narrowed back to `{ ok }` compiles, and every fixture mocks the response rather than reading it.

## [2026-10-01] insiden/link-thread: `reorderSocialMediaLinks` is a permutation write — send the stored order, the complete set, and never a guessed position

**Problem**: Backend `incident/services/social_link_threads.py::_reorder_sync` renumbers the ids it is sent to `10, 20, 30, …` in arrival order, appends siblings it was not told about, rejects an id that is not a child of the named parent (membership validated, absence tolerated), writes verbatim and reports OK. Three client failures share that root (the server cannot notice a wrong or short list):

- Wrong order: payloads built from the row array's order (`occurredAt DESC, id DESC`) while the backend assembles a conversation oldest-first, so the first "Move up" reversed it and the round trip changed nothing visible (`/console/links` and My Submitted Links).
- Partial set: sending 3 of a run's 7 rows (console: a filtered page; My Links: a cursor page boundary) pushes the 4 unseen rows to the end and reports success; the stored order now silently and permanently disagrees with the admin's.
- Missing `position`: `?? 0` floats the row to the head (positions are gap-spaced `10, 20, …`; `0` is only the model default for a row written outside `save()`), and the next reorder writes the guess as the sequence. An ungrouped root's "position" can also tie with a real one.

**Root Cause**: Nothing marks the field that defines the permutation's domain order, so the nearest array is the wrong order; "send the whole set" reads like a precondition while the server's tolerance looks like success; `position` is a required `number` on the console row type but optional on `PublicSocialMediaLink`, and a `?? 0` coalesce satisfies the compiler, so nothing reports that it can be missing.
**Fix**: Both surfaces sort each sibling run by the stored order (`compareStoredSequence`: `position` ASC then `id` ASC, mirroring backend `(position, pk)` in `incident/schema/loaders.py::batch_load_sublink_subtrees` so `"10"` does not sort before `"9"`) before computing both the payload and the move-button state, from one array. They refuse to reorder until the set is provably complete: console via `queueIsComplete`, a signal (not a `computed` over the filter dials, which would re-enable the action while a filtered page is still on screen) written by `fetchLinks` from the applied-filter snapshot, where complete means no search/category/line/vehicle/station/date window AND Status on All (the queue defaults to Pending, which already hides rows); My Links via `!_hasMore` plus a page-level sentence (`data-testid="thread-sequence-notice"`). Both refuse when any sibling's `position` is not a number (`runOrderIsKnown` / `_runOrderIsKnown`, a `typeof` check since a stale cache can omit the key) with a direction-agnostic message ("…the sequence they are in is unknown and reordering it would write a guess"). Comparators keep a `typeof` coercion only to stay antisymmetric (no `NaN`); no decision is taken on that result. Disabled buttons state their reason.
**Prevention**: For a permutation / "send the whole set" API, identify the field that defines domain order, sort by it with an explicit tie-break (a stable sort is just arrival order), and derive payload, move index and "already first/last" from one array. Check whether the server validates completeness or merely tolerates absence; toleration is silent data loss, so completeness must be a provable client precondition derived from the applied snapshot that produced the rows, with a human-readable reason ("clear the filters" is something the admin can do; a reasonless disabled button is a bug report). Never coalesce a rank to `0` in a comparator whose output goes to a server: a synthesised order is a write.

## [2026-10-01] testing: a spec factory that spreads `Partial<T>` cannot produce a row satisfying a fully-required `T`

**Problem**: `position` could not be promoted to a required `number` on `SocialMediaLinkRow` while spec factories omitted it. The idiomatic `function makeLink(overrides: Partial<SocialMediaLinkRow> = {}): SocialMediaLinkRow { return { …, ...overrides }; }` widens every property through the `Partial<T>` spread to `T[k] | undefined`, a type error against the required return type. The tempting fix (make the field optional on the row type) lies to the production compiler: the console document really selects it.
**Root Cause**: A `Partial<T>` spread is a widening operation dressed as narrowing; every required key must be named in the literal before the spread. The trap surfaces only when the production type tightens, so a factory written while everything was optional looks permanently fine.
**Fix**: `makeLink` names `position` (and the other hierarchy fields) explicitly. For a row that genuinely arrived without `position`, `links.component.spec.ts` and `my-links.component.spec.ts` use a `withoutStoredOrder` helper that deletes the key from a real row and casts, with a comment saying why.
**Prevention**: Name every required key in the factory literal from the start; the compile error when a field is promoted is the reminder, not an obstacle. To build a deliberately malformed row, delete the key; never widen the shared factory.

## [2026-10-01] ui/checkbox: a row click handler plus a checkbox in that row needs `stopPropagation`, and the checkbox must be driven by `(click)`, not `(checkedChange)`

**Problem**: Two console tables make the whole row a hit target and also hold a real checkbox (`/console/spotting` selects rows, `/console/links` opens the detail sheet). (1) The toggle silently undoes itself: the checkbox handler writes the signal synchronously, the click bubbles to the row, which recomputes `targetState = !checkedIds().has(id)` against the updated signal and flips it back. (2) Shift-click range select is impossible with `(checkedChange)`, which carries only the new boolean; only a native `click` carries `event.shiftKey`.
**Root Cause**: Angular event bindings are synchronous and `stopPropagation()` is not automatic. The single-row case still works when the two handlers compute state from different sources, so the bug shows only as "a row click right after a checkbox click cancels out".
**Fix**: In `console.page.html` the checkbox binds `(click)="onRowCheckboxClick(event.id, $event)"`, which calls `event.stopPropagation()` first, then the same private `applyRowToggle(id, shiftKey)` the row's `(click)` uses, computing target state from the row, never from the box's emitted value. Spartan does not stop propagation, and the keyboard Space/Enter click carries the same modifiers, so Shift+Space range-selects. Pinned by `console.page.spec.ts` (3 tests fail without `stopPropagation()`).
**Prevention**: For a click-the-row table with a control in the row: the control's `(click)` stops propagation first, both paths go through one state-computing method, and never derive new state from different sources. Drive `(click)`, not `(checkedChange)`, once modifiers matter. Sibling pattern: `console/insiden/links/links.component.html`, which describes the same trap inline for the sheet.

## [2026-10-01] core/graphql: `isLoading` is PRISTINE-ONLY — a refresh that completes cannot be observed through it

**Problem**: The home page's transient "Updated" confirmation never appeared, and could have appeared on a FAILED refresh. It was armed by a click through a plain `_refreshPending` boolean and settled on `HomeStore.isLoading()` going false, but `graphqlResource.isLoading` is `raw.isLoading() && !hasEverLoaded() && !hasError()`, true only for the first fetch. A boolean is not a signal (arming re-ran nothing), the effect never read `hasError`, and the button's `aria-label` still said "Refresh line statuses now" after the beat was scoped to the whole page.
**Root Cause**: The narrowing that makes `isLoading` right for a skeleton gate (no re-flash on retry) removed the only observable in-flight signal, with nothing at the call site saying so; the underlying `httpResource` flag was reachable but not exposed.
**Fix**: `graphqlResource()` gained an additive `isFetching: computed(() => raw.isLoading())` (true for the pristine fetch, `reload()` and automatic retry; `isLoading` untouched as the skeleton gate). `HomeStore.isRefreshing` ORs it across the three page resources; `HomeRefreshControlComponent` arms `_refreshPending` on a click (a signal), latches `_refreshStarted` when `isRefreshing` goes true, and confirms only on settle with `!store.hasError()`, so an automatic poll tick or a click whose request never went out cannot confirm. Pinned by `graphql-client.spec.ts` and `home-refresh-control.component.spec.ts`.
**Prevention**: To react to a refresh COMPLETING ("Updated", a manual-reload spinner, an idle-vs-busy badge), key on `isFetching` (or a store projection), never `isLoading` or a plain boolean, and make the trigger a signal so the effect re-runs. `isLoading` answers "has this ever loaded?", `isFetching` "is a request on the wire right now?".

## [2026-10-01] ui/animation: an inline `animation` SHORTHAND resets `animation-direction` — the class beside it is dead markup

**Problem**: The home refresh control's "Updating" spinner rendered clockwise; the intent was a slow 3s counter-clockwise spin.
**Root Cause**: `style="animation: spin 3s linear infinite"` is the shorthand, so it resets every sub-property it does not name (direction back to `normal`); being inline it also outranks the `[animation-direction:reverse]` utility, so the computed value was `"3s normal spin"`. jsdom computes no styles, so no spec, snapshot or class assertion can catch it; it was found by reading `getComputedStyle` in a real browser.
**Fix**: `86cae7e`. Direction goes inside the shorthand: `style="animation: spin 3s linear infinite reverse"` (computed `"3s reverse spin"`). The spec pins `reverse` inside the inline style string (a class-only assertion passes against the broken version).
**Prevention**: Never split one animation's direction/fill/iteration/timing between an inline shorthand and a class; put everything in the shorthand, or use longhands after it. Still carrying the class-only pattern, deliberately unchanged (check what each is meant to do before touching): `spotting/line-details/insiden-section/insiden-section.component.ts`, `spotting/line-details/situasi-section/situasi-section.component.ts`, and both spinners in `tracker/status-card/layer-checklist.component.ts`. `home/refresh-control/home-refresh-control.component.ts` no longer uses it (direction is inside the `[animation:…_reverse]` shorthand); `tracker/map/tracker-map-skeleton.component.ts` uses `animation-delay` longhands and is not affected.

## [2026-09-30] repo/ts: a backtick inside a comment inside a template literal breaks the whole program

**Problem**: A backtick in an `<!-- … -->` comment inside a component's `template:` literal terminated the literal. `npx prettier --check .` reported `SyntaxError: ',' expected` at a column inside the comment, and vitest failed repo-wide with a parse error on an unrelated spec file (a parallel task concluded "someone else broke the build"). Recurrences, same misattribution: 2026-09-30, a `#` comment in `INSIDEN_INCIDENTS_QUERY` (`features/insiden/data/insiden.queries.ts`) wrote `` `created` `` and `` `occurredAt ?? created` ``; 2026-10-01, `#` comments in `SOCIAL_MEDIA_LINKS_QUERY` (`features/console/insiden/data/insiden-console.queries.ts`), `PUBLIC_SOCIAL_MEDIA_LINKS_QUERY` (`features/insiden/data/social-links.queries.ts`) and `FEED_QUERY` (`features/home/data/home.queries.ts`); quoted identifiers there now use double quotes.
**Root Cause**: A backtick terminates a template literal wherever it appears; neither an HTML comment nor a GraphQL `#` comment escapes it. The reported file/column is where the parser gave up, not where the mistake is; for a `#` comment the parser complains about the following selection line, several lines below.
**Fix**: Use single/double quotes inside any comment that lives in a template literal (component `template:` / `styles:` strings and every hand-written GraphQL document in `*.queries.ts`).
**Prevention**: Never put a backtick in a comment inside a template literal. When a repo-wide parse error names a file you have not touched, check the most recently modified files first. Run `npx prettier --check .` right after adding a comment to a template literal or GraphQL document; it catches this in seconds. A `templateUrl` component (e.g. `links.component.html`) has no literal to terminate, so backticks are fine in its HTML comments.

## [2026-09-30] docs: a parallel docs task can assert the opposite of a component fix that lands mid-wave

**Problem**: A docs task and a component task ran concurrently on the `app-link-thread` wrapper. The docs task read the component before the `threadLabel` fix landed, concluded the wrapper did not use the shared pluralisation helper, and rewrote four documentation sites to say so as deliberate design, with reasoning ("each site keeps counting what it is about") that would have convinced the next agent to preserve the bug. A stale `threadLabel` docstring ("the console chip and the card badge must not…") denied a consumer that existed.
**Root Cause**: A docs task writes a point-in-time conclusion in the imperative register ("X is deliberately not Y"), indistinguishable from an architectural decision, so it is defended rather than re-checked. No gate compares prose to code, and the render is unaffected.
**Fix**: Restored the true claim at all four sites and the docstring, keeping the part that was right (callers differ in their gate: a table row can render `""`, the wrapper's minimum is 2; not in the string). A docstring that enumerates consumers now says to re-derive the list from the code.
**Prevention**: Do not run a docs task concurrently with a task changing the code it describes; sequence them, or re-read the file just before writing. Treat "deliberately NOT shared/reused" as a claim to verify: a duplicated `${n} links` template is a defect, never a design. Guard: `grep -rn "<helperName>" src` and count the call sites.

## [2026-09-30] insiden/link-thread: `isThreadRoot` is structural (`parentId == null`) and `threadLabel` takes a conversation SIZE — two counts, one question

**Problem**: Gating the thread affordance on backend `isThreadRoot` sprouts an "N links" badge on every row in the app (every unthreaded link is a one-member thread, hence already a root; under the tree the definition moved from `thread == null` to `parentId == null`, the trap unchanged). Second half: `link-thread-selection.util.ts::threadLabel` takes a conversation SIZE (the node plus its publicly visible descendants, `sublinkCount + 1`) and returns `""` for `<= 1`, so passing a raw descendant count silently deletes the chip on a root with exactly ONE sublink (`1` → `""`) while leaves (`0` → `""`) stay correct, which hides the bug. Three call sites each rediscovered it: `app-link-card`'s `conversationLabel`, the console Thread cell + `confirmThreadCoupling`, My Links' `_conversationLabel`.
**Root Cause**: A root is "nothing points at this link", a structural property, not the feature question "this link has links below it"; its default and its interesting case are the same value. `threadLabel`'s empty branch means "nothing to show", so it is a gate as much as a formatter, and a caller's unit is not the helper's unit unless stated.
**Fix**: The only correct gate is `sublinkCount > 0` (`app-link-card`'s `hasSublinks` computed, which gates on its `sublinkCount` INPUT, not `link.sublinkCount`, so a flat host that never binds the input cannot draw a chip; the console cell and `confirmThreadCoupling`; My Links' badge). Every `threadLabel` caller passes `sublinkCount + 1`, stated in its docstring. Under the tree a node's count covers its own descendants at any depth, so size a conversation from the ROOT's count and never sum the column (it double-counts by the depth).
**Prevention**: Before trusting a backend boolean as a feature predicate, ask what it returns for the most common row; if `true`, it is not a gate. Put a helper's unit in its name, docstring and parameter type (a caller who must remember `+ 1` will forget, and the failure is a missing chip, not an error). Do not tighten the `""` branch (`1` → `"1 link"`): a chip would sprout on every ordinary row.

## [2026-09-30] console/insiden: queue date args renamed `createdAfter`/`createdBefore` → `occurredAfter`/`occurredBefore` with NO alias

**Problem**: A compatibility alias was considered and rejected: the queue orders `-occurredAt, -id`, so an alias would keep the filter answering "was this reported in this range?" while the rows answer "did this happen in this range", quietly wrong for every back-dated report.
**Root Cause**: None; a recorded scope decision so it is not later "helpfully" reversed. It generalises: a stale client should fail loudly, not filter the wrong column.
**Fix**: `SocialMediaLinksQueryVars` and the console document (`insiden-console.queries.ts`; `links/links-queue.ts::fetchLinks`) use only the new names; the filter is relabelled "Occurred between". A stale `createdAfter` fails GraphQL validation ("Unknown argument"), the intended loud failure.
**Prevention**: Do not reintroduce the old names as a shim. If a temporarily broken client is genuinely required, use a versioned endpoint or an explicit deprecation window, not a silent alias on a filter whose sort column is also changing.

## [2026-09-30] insiden/link-thread: `GenericMutationReturn.id` is an `Int`, not an `ID`

**Problem**: `groupSocialMediaLinks` returns the new thread root's `id` as GraphQL `Int` (`common.schema.scalars.GenericMutationReturn.id: int | None`) while every other id on `SocialMediaLinkScalar` is an `ID` string. `String(result.id)` round-trips, so the mismatch shows only when the value is fed into an `ID`-typed field (a `linkIds` array, a cursor, a `parentId`).
**Root Cause**: The response types are hand-written mirrors of an untyped query string, so nothing checks a declared `string` id against the `Int` the server sends.
**Fix**: `GroupSocialMediaLinksData.id` is typed `number | null` with the reason inline. All call sites (console triage table, My Submitted Links, both nesting paths) deliberately ignore the returned value and reload the flat list, because `parentId` / `sublinkCount` / `position` are server-computed and the mutation returns only `ok` and that id. `reorderSocialMediaLinks` returns no id for the same reason.
**Prevention**: When reading a mutation's return payload, check the BACKEND scalar's GraphQL type, not the feature's convention. Any id in this app is a string unless a shared `GenericMutationReturn`-style scalar says otherwise.

## [2026-09-30] insiden/link-occurred-at: a naive wall-time datetime must never round-trip through `toISOString()`

**Problem**: A link's `occurredAt` is naive local wall time, so `new Date(iso).toISOString()`, `.getTime()` arithmetic, or `Date.parse` plus a UTC formatter shifts it by 8 hours (`Asia/Kuala_Lumpur`, UTC+8, no DST). Until `76537a91` (2026-10-24) the console date-RANGE filter also used `.toISOString()` on the same column, which made the rule look optional.
**Root Cause**: The backend runs `USE_TZ = False` with `TIME_ZONE = Asia/Kuala_Lumpur`, so every `DateTimeField` is naive and Strawberry serialises it with no offset (often with microseconds). Until `76537a91` the range filter started from an aware `new Date("<date>T00:00:00")` resolved in the viewer's zone and converted back by the server; the link form has only a wall-time string to preserve.
**Fix**: `features/insiden/data/link-occurred-at.util.ts` formats by hand: `isoToOccurredAtInput` parses with `new Date(iso)` and reads the local getters (an offset-free ISO parses as local, so wall time passes through; a real offset is rendered in the viewer's zone); `occurredAtInputToIso` emits the typed wall time as `YYYY-MM-DDTHH:mm:ss` with no offset or `Z`. `console/insiden/data/date-range.util.ts` now sends naive Kuala Lumpur day bounds (`76537a91`), so no console filter converts a wall time through UTC. Recurred on 2026-10-24: the incident form (Start, End and each chronology time) and the console pending save read a `datetime-local` value in the browser's zone and sent it as a UTC instant (`new Date(field).toISOString()`), so the backend stored a time shifted by the editor's zone offset (F357). `f853bb67` and `a58e18af` send the naive string through `occurredAtInputToIso` instead.
**Prevention**: The rule is not "never `toISOString`" but "never on a naive wall-time field". Before reformatting a backend timestamp, check whether the string carries an offset; if not, use `Date` only to read the viewer's own clock, never to write an instant; preserve the string.

## [2026-09-30] home/store: the authenticated vote-overlay read must be the SAME read as the feed it mirrors (window, collapse, depth)

**Problem**: `loadVoteOverlay()` re-reads the feed to fill the id-keyed vote overlay (`graphqlResource()` sends no auth token, so the rendered `userVote` is always `0`). If that read differs from what the page renders, a rendered id has no overlay entry, `LinkThreadComponent.voteFor` answers the anonymous `link.userVote ?? 0`, and a rider's own upvote renders un-pressed with no error and no failed request. Three drifts shipped: (1) window: the today read omitted `currentServiceDayOnly: true`, so it fetched the newest 8 rows overall while the page renders the newest 8 within the current service day; (2) shape: `collapseThreads` changes the connection's shape, not just its content. An uncollapsed read returns the newest `first` FLAT rows (`r1, c1, g1, r2, …`), a top-N window over rows the collapsed render never shows, dropping exactly the descendants a rider voted on; an uncollapsed page 2 after a collapsed page 1 also re-lists every root and renders members as loose rows; (3) depth: a walk that stopped at the roots plus one level (the read collapses, so `edges` holds only roots) left every deeper node reading `0`.
**Root Cause**: The overlay read was written as a separate query instead of a copy of the resource's; each axis looks like a self-contained decision, and nothing type-checks the agreement (`FeedQueryVars` is a bag of optional flags). An earlier note argued the overlay should NOT collapse "because it hides member votes"; wrong, since the walk finds them. The invariant is that the overlay's id set equals the RENDERED id set, and the render is roots with whole trees nested. Client-side grouping of a flat page is unsound (under `-occurredAt, -id` an admin can nest a 09:00 post under an 11:00 one, possibly across pages), so collapsing is the backend's decision.
**Fix**: `home.store.ts` folds `HOME_FEED_COLLAPSE_VARS = { collapseThreads: true }` into all SIX home reads (`feedResource`, `lastWeekResource`, `loadMore()`, `loadMoreLastWeek()`, and both authenticated reads in `loadVoteOverlay()`); `currentServiceDayOnly: true` was added to the today overlay read, and the last-week overlay read was verified to match `lastWeekResource` on `lastWeekOnly`, `alignPageToDay` and `first`. The overlay loop recurses through `sublinks` at every depth (`recordSubtreeVotes`; the field was `threadLinks` before the tree). The invariant is written on `loadVoteOverlay()`: same query, same variables, the auth header the only addition, walk every level. `home.store.spec.ts` captures both resource requests' variables and compares them structurally to the overlay reads' (any added/removed key is red) and pins "the overlay reads MUST collapse". Every other surface (`/insiden`, situasi, per-incident cards, My Links) omits the key entirely (an explicit `null` is fatal on a `Boolean!` argument; see the 2026-10-01 null-semantics entry).
**Prevention**: When a read exists only to fill a cache/overlay keyed by what another read renders, copy the rendered read's variables verbatim and assert equality structurally (`expect(overlayVars).toEqual(resourceVars)`), not by restating the expected object (restating let the window drift). For any new read of a connection whose arguments can change its shape, enumerate EVERY read (first page, every continuation, every auxiliary read) and every depth, and test the rendered set: a read is wrong whenever an id the page draws can be missing from it, because an absent id looks like a genuine zero. A wider read is harmless; a different one is not. Do not fix a shape mismatch by changing the window, or a window mismatch by uncollapsing. Do not mirror the server's `MAX_THREAD_DEPTH` on the client; it silently loses a level when the cap moves.

## [2026-09-26] incident/schema: `SocialMediaLinkInput` is replace-not-patch — omitting a field in the write OR in the read document is silent data loss

**Problem**: (a) The console links queue's **Approve** must flip a row to `LIVE` and nothing else, but sending `{ status: "LIVE" }` blanks the title and strips every category, line, vehicle and station tag. (b) 2026-10-01: saving the shared edit sheet on a front-page link silently deleted its `vehicles`, `stations` and `categories`, with nothing visibly different on the feed (it never rendered the tags). `FEED_QUERY` did not select the three relations, so the sheet hydrated from a link carrying no tag data and the save path sent the complete set with `[]` for each. It went live when the same wave made conversation sublinks editable from the front page (a sublink is the row most likely to carry a vehicle tag).
**Root Cause**: `update_social_media_link` assigns `title = write.title or ""` and `.set()`s the four id lists to whatever arrives (empty when omitted); only `status` / `description` / `incidentId` are genuinely `strawberry.Maybe` omit-means-unchanged, but the `?:` type mirror made the rest look like patches. For (b): a query document is a hand-written string no compiler checks against the type it populates, and that type describes a RESPONSE, so "the row type has `vehicles`" and "the server was asked for `vehicles`" are unrelated claims; the relations were optional on the feed row type, which is no contract (`?? []` compiled); a comment saying a missing list hydrates as `?? []` ("exactly what a link with no tags looks like") was true of the render and misleading about the write; a hand-written fixture can invent any field, so every spec passed.
**Fix**: (a) `approveLink()` re-sends the row's current `url`, `title` and all four id lists next to `status: "LIVE"`; the `UpdateSocialMediaLinkVars.input` doc comment states full-replace semantics; a spec pins the full approve payload. (b) The three relations are selected at the root node and at every nested `sublinks` level, each with the minimal identifying pair (`vehicles { id identificationNo }`, `stations { id displayName }`, `categories { id name }`; the whole `Vehicle` scalar on every row of every page is a real fan-out cost) and now REQUIRED on `FeedLink`. `SUBMIT_FEED_LINK_MUTATION` is the one deliberate exception: it selects `link { id }` only and its payload is typed `Pick<FeedLink, "id">`, because the submit box reads just that id and the page reloads the feed through `reloadAll()`, so no edit sheet ever receives that row. The payload type is hand-written, so the document, not the schema, decides the shape; the earlier argument that its payload type IS `FeedLink` and so must mirror the five-level tree (9.2 kB of query text on every submit) did not hold (F350, `db7b3b44`). `home.queries.spec.ts` strips `#` comments, brace-matches the selection set and asserts each relation is present with exactly its identifying pair at every level; the level count is the literal `EXPECTED_LINK_LEVELS`, not counted off the document, so shortening the chain is red (before this, deleting `sublinkCount` from one level compiled, passed the suite and rendered a 3-level conversation as 2).
**Prevention**: Before sending a partial update through any `*Input`, read the SERVICE, not just the GraphQL input, to see which fields it assigns unconditionally or `.set()`s; only fields it treats as optional are omit-means-unchanged. Same for `CalendarIncidentInput`'s chronology/asset lists. If an editor round-trips a row, every relation the input `.set()`s must be selected at every editable level; a type is a claim about a response, never a request, and an optional response key is not a contract. Substring tests are useless here (the document explains itself in `#` prose naming the fields); a test in front of a contract counts only if you delete the contract and watch it go red. **Tri-state (2026-09-30, `occurredAt`)**: `SocialMediaLinkInput.occurredAt` is `Maybe[datetime | None]`: key omitted → untouched; datetime → set; explicit `null` → reset the row to `link.created`. An editor that round-trips the row must re-send it verbatim: one `?? null` in `linkStatusInput` (the builder behind the console's Approve/Hide) would rewrite every clicked row's event time and re-sort the public feed, since every ordering keys on `occurredAt`. For a tri-state input "absent" is never a safe substitute for "unknown"; an editor that owns a visible control must send the key even when the control is empty.

## [2026-09-25] spotting/route-persistence: default route reuse destroyed retained page state

**Problem**: Navigating `/spotting/:lineId` → `…/details` or `…/vehicle/:vehicleId` and back re-showed skeletons, refetched everything and lost window scroll; `scrollPositionRestoration` alone could not restore a page that no longer existed (in-app "← Back" links don't fire `popstate`).
**Root Cause**: The three spotting page routes used Angular's default `RouteReuseStrategy`, so cross-page navigation destroyed the component, its resources and its DOM.
**Fix**: Opt-in `ReusableRouteStrategy` (`core/routing/reusable-route.strategy.ts`) via `data: { reuse: true }` on the three routes, a browser-only `RouteScrollMemoryService`, and `revalidateOnReturn(<route pattern>, () => resource.reload())` hooks backed by shared spotting route predicates; retained resources refresh silently.
**Prevention**: Keep `data: { reuse: true }` on the three routes and register a `revalidateOnReturn` hook for every new data section; verify the keep-alive flow including an in-app back while a refresh is pending.

## [2026-09-25] spotting/vehicle-spotting-grid: a pinned overlay is a second copy — derive both from one class source

**Problem**: The mobile current-type label renders twice (in-flow TYPE row + pinned overlay `grid-mobile-pinned-label`); their hand-maintained class lists drifted, so the label visibly jumped when it pinned (font, colour, borders; pinned totals used `border-t` vs the in-flow `border-b`).
**Root Cause**: Two template copies each carried their own duplicated class list.
**Fix**: Both read one class-producing method (`mobileTypeLabelClass()`), pinned totals use `border-b`, and a spec asserts class parity between the copies.
**Prevention**: When one visual element exists as an in-flow row AND a pinned/mirrored copy, both must read one shared class method or constant, never a pasted second class list, and a spec must assert parity so drift fails loudly.

## [2026-09-24] spotting/vehicle-spotting-grid: mobile stacked layout — axis-relative classes, sticky mechanics, scroll-fitted e2e

**Problem**: The mobile (`<768px`) stacked grid hit four traps: the horizontal date scroller collapsed instead of scrolling; the sticky-left name cell didn't pin; the pinned overlay was inert; the mobile e2e pin assertion could never engage.
**Root Cause**:

- `items-start` is axis-relative: harmless in the desktop `flex-row`, but under `flex-col` it sizes the `overflow-x-auto` body to content width.
- `position: sticky; left: 0` on a `colspan` `<td>` is not honoured reliably across browsers.
- A sticky element sticks to its nearest scrolling ancestor; the `overflow-x-auto` body is one (CSS promotes the other axis too) and never scrolls vertically, so a sticky descendant never engages.
- The e2e stub fleet (3 vehicles) made the page barely taller than the 844px viewport, so `scrollBy` clamped and the grid never reached the sticky boundary.

**Fix**: Bound the alignment (`[class.items-start]="!isNarrow()"`); pinned an inner `<div class="sticky left-0 w-fit">` inside the `<td>`; rendered the overlay as a page-sticky sibling of the scroller (`height: 0`); enlarged the stub to 2 types × 8 vehicles (~1150px).
**Prevention**: When a flex container flips direction, bind alignment utilities, never leave them static. Never put `position: sticky` on a spanning cell or inside any `overflow` ancestor. For sticky e2e, size stub data taller than the viewport and assert `window.scrollY > 0` before asserting the pin.

## [2026-09-24] spotting/line-overview: the roster's table↔cards switch must clear the table's min-content width

**Problem**: At ~626–742px the fleet roster stayed a squeezed, overflowing desktop table; cards only engaged below ~640px.
**Root Cause**: The 7-column roster table cannot shrink below ~654px, but the switch sat at `sm` (640px), so "desktop" guaranteed less width than the table needs.
**Fix**: Raised the `vehicle-list` switch to `md` (768px): toggle, table wrapper and card list are all keyed to `md:`; cards render below 768px and the 654px table fits at 768px.
**Prevention**: Pin a data-dense table's mobile-switch breakpoint at or above its measured min-content width; probe `getBoundingClientRect().width` just ABOVE the chosen breakpoint, where the worst overflow lives, not at deep desktop widths.

## [2026-09-24] SSR/hydration: two ways a server render breaks the client's first render

**Problem**: (a) `GET /` returned HTTP 200 with a 22-byte `Internal server error.` body while `/methodology` was fine, nothing logged; (b) the spotting details grid threw NG0500/NG0502.
**Root Cause**:

- (a) `StatusInfoChipComponent` projected `<div popoverExtra>` into `InfoPopover`'s `<ng-content select="[popoverExtra]" />` inside `@if (_open())`; the slot never exists on the server, so hydration annotation threw `NG0502` mid-stream, and `@angular/ssr`'s bare stream catch wrote a 22-byte fallback after the status line was already sent.
- (b) `REQUESTS_CONTRIBUTE_TO_STABILITY` defaults `true`, so the server awaited the grid's `httpResource`/`graphqlResource` POST and rendered the desktop branch with real data; the client's viewport-conditional `@if` wanted the mobile branch.

**Fix**: `ngSkipHydration: ""` on the `InfoPopover` host (covers every `[popoverExtra]` consumer, `f0954ac`) and on `VehicleSpottingGridComponent`; a `renderApplication` server spec reproduces (a) without the fix. Superseded 2026-11-14: (a) `InfoPopover` takes an `extraTpl` `TemplateRef` input instead of the projected slot and no longer skips hydration (F580, `b4a60b22`), and its `renderApplication` spec asserts that the host carries `ngh` and no `ngskiphydration`. (b) `VehicleSpottingGridComponent` no longer sets `ngSkipHydration` (F051 and F241, `ea687f1d`): its body renders only after a flag set in `afterNextRender`, so the server and the hydration render both produce a skeleton sized to the grid, and `vehicle-spotting-grid.server.spec.ts` pins the skeleton-only server HTML.
**Prevention**: Never project content into a conditionally rendered slot; if you must, cover it with a server-render spec (a jsdom `TestBed` spec cannot catch it). Before you reach for `ngSkipHydration`, gate the viewport-dependent part on an `afterNextRender`-set signal, or start the `matchMedia` signal at the server's value and read the viewport in `afterNextRender` (`VehicleListComponent`, F218), so both renders agree and the server ships no markup the client throws away. A viewport-dependent `@if` pair starts at `null` and builds both branches until `afterNextRender` has measured (`injectIsDesktopLayout()`, F273). `ngSkipHydration` is the last resort and needs a comment naming the reason. A 22-byte 200 means the `@angular/ssr` stream catch fired; instrument the stream, nothing reaches the console.

## [2026-09-23] ui/combobox: text and value are two states — clear must clear, Enter must commit only a deliberate choice

**Problem**: Emptying a `HlmCombobox` appeared to do nothing (old label snapped back on blur, model kept the old id), and after the first fix, clearing then pressing Enter still committed the previously highlighted item.
**Root Cause**:

- Typed text and committed value were decoupled: `_onInput` set only `search`, and the blur/`effect` resync re-derived the text from `value` + `items()`, resurrecting the label while `value` (and the `[formField]` model) kept the old selection.
- Clearing left the panel OPEN over the unfiltered list with `_highlightIndex` still on the last item, so `_selectHighlighted()` committed a real (wrong) row on Enter.

**Fix**: `_onInput` clears `value` to the `emptyValue` input (default `undefined`; string-typed Signal Forms fields pass `""`); `_syncSearchToValue` short-circuits on `undefined` (`1f37d7d`); `_selectHighlighted()` returns early unless `_hasMovedHighlight()` or the query is non-empty (`22add7c`); the three station placeholders lost `disabled`.
**Prevention**: In a text/value control, clearing the text must clear the value, and blur-time resync must treat "nothing selected" as a distinct state. Test the commit gesture that follows the clear (Enter), not just clear+blur; a fix is not verified until the failing gesture is reproduced in a spec.

## [2026-09-23] spotting/report-form: a reactive resource's requestFn must read projected primitives, not the whole model

**Problem**: Every write to the report model re-issued the station lookup: one Notes keystroke sent one `StationLinesByLine` POST (10 characters → 10 identical queries).
**Root Cause**: `stationLinesResource`'s requestFn read `this.model()` (the whole form signal) and `graphqlResource` tracks every signal read inside its requestFn, so any model write re-ran the fetch though only `lineId`/`type` feed the request.
**Fix**: `6bbb2a0`. The requestFn reads two `computed`s of primitives, `_stationLineId` and `_stationType`, so only a line/type change re-runs it; a spec asserts an unrelated `notes` write triggers no station POST.
**Prevention**: A reactive resource's requestFn reads only the primitive fields its request depends on, projected through `computed`s. jsdom/vitest flush resources synchronously and cannot show the refetch-storm window: assert the projection, then reproduce in a browser.

## [2026-09-22] insiden/link-card: interactive controls must stay outside the navigational `<a>` — use a stretched link

**Problem**: The shared `app-link-card` row is one large external-link anchor carrying a vote control and an edit pencil; controls inside the `<a>` navigate on click (and interactives nested in an anchor are invalid HTML). It recurred (to 2026-10-01): the conversation affordance ("N links" + chevron) was asked to move into the first link's card, and its obvious home, the chip row beside the Pending/Official chips, sits inside the anchor, so the expand control would send the rider to the link. The first fix put the toggle in the rail and called that deliberate, which hid the real cost: the whole body had to be inside the anchor for the chips to be clickable, which forced the compromise.
**Root Cause**: When the whole row is the tap target it is natural to drop controls into the body. "Inside the card" and "inside the anchor" are different regions that share a boundary; only the latter is illegal for controls, and a design thumbnail does not show it.
**Fix**: Controls are siblings of the anchor. `46b0319`: the anchor wrapped only the non-interactive body; the vote button, edit pencil and conversation toggle lived in `link-meta-rail` (pinned by `link-thread.component.spec.ts`: `closest("a") === null` and `closest('[data-testid="link-meta-rail"]') !== null`). Later (2026-10-01), a stretched link: the anchor is an `absolute inset-0 z-0` overlay across the left column, the body and chip row are `pointer-events-none relative z-10` layers above it, and toggles re-enable hit-testing with `pointer-events-auto`, so the chip row is a sibling and the "N links" chip sits beside the Official / line-code chips. Costs, documented in the component header: an element under the overlay cannot have a hover tooltip (chip `title` explanations became `sr-only` text) and the title is no longer mouse-selectable.
**Prevention**: On a card whose row is a link, keep interactive children as siblings of the anchor and assert it in the spec; never nest a control in the anchor to widen its tap target. Read the component's own header constraints before choosing a slot (this card's already said "interactive controls as siblings, never children"). When a rule says "X must be outside Y", check whether restructuring Y is cheaper than relocating X. When introducing a click-through overlay, audit descendants for `title` tooltips and text selection and move the information into the accessibility tree.

## [2026-09-22] ui/forms: native HTML constraint validation silently cancels `submit` (`type="url"`, signal-forms `required`)

**Problem**: Two forms whose handler never ran, with no error, rejected promise or console message. (a) Pasting a schemeless link (`example.com/story`) into the home feed submit box did nothing (`type="url"`). (b) 2026-10-01: clicking "Submit Link" on an empty URL field showed the browser's validation bubble and `submit()` never ran, which made "reveal the 'Enter a URL' note on submit" impossible as specified.
**Root Cause**: Constraint validation runs before the `submit` event; a form with an invalid control fires `invalid` on it and dispatches no `submit`. (a) `type="url"` rejects the schemeless value (and is browser/locale-dependent). (b) The signal-forms `FormField` directive mirrors the schema's `required(...)` onto the DOM as native `required=""`. Verified (jsdom too, so it reproduces in a unit test; only the bubble is browser-only): `form.checkValidity() === false`, 0 `submit` events from a submit-button `.click()`, 1 once `required` is cleared.
**Fix**: (a) `dcf9885`: the input is `type="text"` + `inputmode="url"`; pure `feed-url.util.ts::normalizeFeedUrl()` scheme-qualifies at submit (`https://` when none, `//host` handled, `http(s)://` untouched, other schemes left alone). (b) `403bd1e`: `novalidate` on the `<form>`, so the submit-gated inline note owns the message (a local `submitAttempted` signal instead of `touched()`, which `FormField` sets on blur), plus an optional `errorVisible` input on `HlmInput` for the border/`aria-invalid`.
**Prevention**: Capture URLs as text and normalize in a tested pure util. Every signal-forms `<form>` with a manual `(submit)` handler needs `novalidate` (or the `FormRoot` directive). Still missing (same latent short-circuit, left alone on purpose): `insiden/link-form/link-form.component.ts`, `insiden/incident-form/incident-form.component.html`, `console/insiden/pending/pending.component.html` (its panel edit binds `incidentFormSchema`, so `title`/`brief`/`startDatetime`/`severity` are natively `required`). Verified NOT affected: `spotting/report-form` renders no `<form>` (its host sheet footer calls `reportFormRef.submit()`), and `console/insiden/links/links.component.html` and `home/line-status/line-status-sheet.component.ts` use plain `[value]`/`(input)` forms, not `FormField`. Signature: a form works from the keyboard (Enter calls the handler directly) but not from the button; suspect the form, not the handler.

## [2026-09-22] graphql: `graphqlResource()` is anonymous-only — per-user fields need an authenticated read

**Problem**: The home feed showed `userVote: 0` on SSR and first paint even for logged-in voters, so the vote control rendered "no vote".
**Root Cause**: `graphqlResource()` builds its own `httpResource` POST and sends no auth header, so the backend resolves an anonymous caller and every per-user field (`userVote`, `myVote`, …) returns the anonymous default.
**Fix**: `HomeStore` reads the feed anonymously, then, after `auth.whenReady` and when logged in, issues one authenticated `GraphQLClient.request(FEED_QUERY, vars)` and overlays non-zero `userVote` values via a signal; `setUserVote()` keeps the overlay in sync. The call used to pass `{ "firebase-auth-key": idToken }` by hand; since F191 the auth interceptor signs it (`79a5195`), and the overlay keeps an `idToken` gate (no token, no read).
**Prevention**: Treat `graphqlResource()` as anonymous unless it is called with `{ authenticated: true }` (F191; no production consumer yet). Any per-user field needs a separate authenticated read after `auth.whenReady`, overlaid on the resource data, with the overlay documented at the call site so nobody "fixes" it by trusting the resource. The overlay read must match the rendered read (see 2026-09-30 `home/store`).

## [2026-09-22] home: the 30s poll beat must never call `reloadAll()`

**Problem**: Pointing the front page's `PollingSource` at `reloadAll()` silently discarded the user's "Load More" feed pages every 30 seconds.
**Root Cause**: One method served two intents: `reloadAll()` is the submit/edit refresh (drops `appendedEdges`); the poll beat is a passive refresh.
**Fix**: `ae667fb`. The beat has its own method (originally a lines-only `reloadLines()`; now `reloadFirstPages()`: re-reads page one of all three resources, leaves every appended-page signal alone, bumps `linesRefreshTick`). The tick travels page → list → card → the open accordion's chart/reports, each reloading its own resource while expanded. The overlap is absorbed by the `dedupeEdges` merge, but a row deleted server-side lingers in an appended page until `reloadAll()`. `home.store.spec.ts` pins both paths.
**Prevention**: Give a periodic refresh its own method; never point a timer at the broad reset used by explicit user actions. Use `reloadAll()` only when the whole dataset is invalid (submit / edit / report / retry).

## [2026-09-22] home: `status` (approval) and `completed` (admin handled) are independent axes

**Problem**: Approved links rendered the "Pending" pill: every seeded card, plus four approved links under the situasi tab's "Pending (4)".
**Root Cause**: The pill rendered on `!completed` and the list split on `completed`, but `SocialMediaLink.status` (`LIVE`/`PENDING_APPROVAL`) is the approval axis while `completed` is the console's separate "mark handled" flag (`seed_demo_data.py` writes `status=LIVE`, never `completed`); `FEED_QUERY` did not even select `status`.
**Fix**: `fb136df`. The pill renders only for `status === "PENDING_APPROVAL"`, the list partitions approved = `status !== "PENDING_APPROVAL"`, and `FEED_QUERY` / `FeedLink` / `LinkCardItem` carry `status`; specs pin the independence.
**Prevention**: When two fields describe different lifecycle axes, name at the field declaration which axis drives which UI, and assert the independence in the spec: a "pending" affordance belongs to the approval enum, never to an admin's handled flag.

## [2026-09-22] home/line-status-chart: `line-status-bar` stays on the hour container, never on a segment

**Problem**: After each hour's bar split into per-status segments, moving or duplicating `data-testid="line-status-bar"` onto segments would make specs/e2e count one bar per segment and silently break every hour-count assertion.
**Root Cause**: The test id names the HOUR, but the DOM became a container plus N visual segments: the semantic unit and the visual pieces diverged.
**Fix**: `476683d`. The id stays on the hour container only; segments carry no test id (the spec selects `:scope > div`).
**Prevention**: Keep a test hook on the semantic unit, not the visual pieces; when a component's DOM is subdivided, re-confirm each `data-testid` still resolves to the node specs/e2e assume.

## [2026-09-22] mutations: check the payload's `ok` before any success side effect

**Problem**: A line-status report the backend rejected (`submitLineStatusReport.ok: false`, no top-level GraphQL error) still toasted success and closed the sheet.
**Root Cause**: Business-level rejections are a normal GraphQL response, not a thrown error, so `catch` never saw them and any returned payload was treated as success.
**Fix**: `9c1acf8`. The handler branches on `payload.ok` before toast/close/emit; a false `ok` sets the inline error (`[data-testid="line-status-submit-error"]`) and returns, mirroring the `GraphQLRequestError` path.
**Prevention**: For any mutation whose payload carries an `ok` flag, check it before success side effects: a returned payload is not evidence of success, only `ok: true` is.

## [2026-09-22] repo/prettier: `.gitignore` is the ignore list, and `@for` blocks cannot hold comments

**Problem**: (a) Playwright artifacts (`test-results/`, `playwright-report/`, `blob-report/`) broke `npx prettier --check .`; (b) an HTML comment inside an `@for` block made `prettier --write` fail with `SyntaxError: ',' expected.` and drop the whole file from the formatting gate.
**Root Cause**: (a) Prettier's `--ignore-path` defaults to `[.gitignore, .prettierignore]` (verified against Prettier 3.9.6), so it does read `.gitignore`; the artifacts simply weren't listed. (b) Prettier's Angular-HTML parser rejects comments inside control-flow block content (Angular's compiler is more permissive).
**Fix**: `6157823`. Artifact dirs added to `.gitignore`; the comment's rationale moved into the owning function's TS docstring.
**Prevention**: Keep generated tool output gitignored (that one file is also Prettier's default ignore list, so no `.prettierignore` entry is needed). Keep template comments outside `@if`/`@for`/`@switch`: a syntax error on a template line usually means one is inside a block.

## [2026-09-22] build: serialize builds and tests — they write the one repo-root `dist/`

**Problem**: Two concurrent `npm run build` runs produced a broken/partial build instead of two complete ones.
**Root Cause**: Angular writes browser + server bundles and the SSR entry to one `dist/`; there is no per-invocation output directory, so simultaneous runs race on the same files.
**Fix**: Serialize invocations: one at a time, or `flock dist/.build.lock npm run build` so a second run waits.
**Prevention**: Never run `npm run build` (or the suite) concurrently in the same checkout; when agents share a workspace, use the `flock` lock or separate git worktrees.

## [2026-09-16] ui/card + ui/info-popover: never put a competing utility on a component/directive HOST — wrap it

**Problem**: Consumer classes on a component/directive host were dead code. (a) `LinkCardComponent`'s `hlmCard class="gap-3 p-4"` always rendered `gap-4 p-5`. (b) 2026-10-06: `class="hidden sm:inline"` on `<app-info-popover>` did not hide it at 390px, and the spec asserting `hidden` on the host passed anyway (jsdom computes no styles). (c) 2026-10-06, spotting: the line-details activity-bar back chevron carried a static `inline-flex` next to a bound `[class.hidden]` on the same element, so it rendered before its handoff.
**Root Cause**: Host-own and consumer classes land on one element, and equal-specificity utilities resolve by stylesheet order, not by how specific the variant looks. (a) The `[hlmCard]` host-class rules in `ui/card/card.ts` win (`hlm()` cannot merge host-class rules). (b) `InfoPopover`'s host class `relative inline-flex` emits `.inline-flex` AFTER `.hidden` in the compiled CSS. (c) Same tie, same winner (`.inline-flex` after `.hidden`).
**Fix**: (a) The compact link card dropped `hlmCard` and carries explicit classes (hlmCard's tokens minus its spacing) with a comment. (b) `e92016c`: the popover is wrapped in a plain `<span class="hidden sm:inline" data-testid="line-row-reports-wrap">`; the spec asserts the wrapper holds both tokens AND that neither the projected span nor the popover host carries `hidden`. (c) First bound the display class as a pair (`[class.hidden]` + `[class.inline-flex]`, never both); the final polish removed the display toggle: a bound `w-0`/`w-7` pair + `-mr-2` collapses the footprint and animates open on the handoff (`opacity`/`translate`/width via `transition-all`), `inert` + `aria-hidden` while hidden; e2e pins `opacity: 0`/`width: 0px`/`inert` pre-handoff and `opacity: 1`/`width: 28px`/no-`inert` after. Update 2026-10-22, (a): `hlmCard`, `hlmCardContent`, `hlmSkeleton` and `hlmTr` merge a consumer `class` through `hlm()` since `9168ca7`, so (a)'s cause is gone for them, and the `LinkCard` workaround (explicit classes, no `hlmCard`) is untouched. `hlmCardHeader`, `hlmCardTitle`, `hlmCardDescription`, `hlmCardFooter` and the other table parts still use static host classes and lose a conflicting consumer class by stylesheet order. Known live conflicts: `hlmTh` with `!text-end` (`incident-history.component.ts`, about line 267) and `hlmCardHeader` with `flex-row` (`about.page.html`, about line 125).
**Prevention**: Never put a `display` utility (`hidden`, `block`, `flex`, `inline*`) or a spacing override on a component/directive host to gate or tune it; check the host's own classes first (`grep -rn "class=\"" <ui component>`), then wrap it in a plain element or parameterize the directive. Never let a static display utility and a bound one coexist on one element: bind both as a pair, or remove the toggle. Grep for other `hlmCard class="gap-` / `class="p-` before "tightening" a layout the same way. Confirm responsive hiding in a real browser; jsdom never resolves the tie.

## [2026-09-15] testing: Angular unit-test builder & Vitest traps

**Problem**: Several ways a test run lied: selection flags that ran nothing (a typo is a silently green zero-test run), `isolate: false` cross-file leaks, module-mock identity that never matched, strict-null spec errors, specs hitting the real GraphQL backend, bare `vitest`, and unmatched `routerLink`s.
**Root Cause**:

- `ng test`'s first positional arg is the project, not a file. `--filter` is a case-sensitive regex against the TEST NAME (the `describe`/`it` string), not a path, and the runner does not treat an empty match as an error: `--filter "network-board"` (2026-10-06; the `line-pulse-card` case hit the same one commit earlier) matched 0 tests, skipped every file and exited 0. `--filter` is a regex over describe and test names and never over file names or paths, so an alternation of describe names selects several specs: `--filter 'HlmIconButton|ReportBugButton'` selects the icon-button and report-bug specs by their describe names (2026-10-22).
- `@angular/build:unit-test` is pinned to `isolate: false` in `angular.json` (`65b00e1`): files in a worker share jsdom globals AND the module cache, so leaks made specs pass alone and fail in the suite. An earlier file can also bind the real module into a cached service, so a `vi.mock` module binding is reliable only when the spec resets the module cache around it (see the 2026-10-22 `testing/isolate` entry).
- Specs are type-checked under `strict` (TypeScript 6's default; `tsconfig.json` sets no `strict` key), so a typed `querySelector<T>(…)` deref fails (`TS18047`). A filtered `--include` run also builds only the included files with no node types, so a spec using the bare `process` global fails to compile there (`TS2591`; `link-occurred-at.util.spec.ts`), while the full suite is fine. It recurred on 2026-10-22: `--include src/app/features/insiden/data` failed with "Cannot find name 'process'" in `link-occurred-at.util.spec.ts`, while `--include src/app/features/console --include src/app/features/insiden/incident-form` compiled and ran. Use the full suite, or `npx tsc --noEmit -p tsconfig.spec.json`, to type-check specs.
- A component using `graphqlResource()` leaves the real `httpResource` POSTing to `localhost:8000` unless the spec provides `provideHttpClientTesting()` and flushes the request (CI `ECONNREFUSED`, hung `whenStable()`).
- Bare `npx vitest run <file>` does not init the TestBed (`Need to call TestBed.initTestEnvironment()`) and has no globals (`describe is not defined`); only `ng test` does.
- A spec that CLICKS a real `routerLink` with no matching route rejects the navigation, and Vitest reports an unhandled rejection that fails the whole run even though the assertions passed. A plain `<a href>` only logs "navigation not implemented" in jsdom.

**Fix**:

- Scope one spec with `--include <path>`; filter on the describe/test name (`--filter "NetworkBoardComponent"` ran 32 tests) and grep the spec's `describe(...)` for the string instead of guessing from the filename (`line-pulse-card.component.spec.ts` describes `LinePulseCardComponent`).
- Use `vi.stubGlobal` + `vi.unstubAllGlobals()` for globals and restore mutated module/registry state in `finally` (`vi.resetModules()`); verify with `--isolate` when chasing order-dependence. Prefer a TestBed DI seam to `vi.mock` where the unit has one (`UPLOAD_ERROR_REPORTER` and `LOAD_FEEDBACK` are the reference fixes). A spec that still `vi.mock`s a shared module resets the module cache around it, as `gtfs-static.service.spec.ts` now does (2026-10-22). Stub `AuthService` in nav specs, as `compact-nav.component.spec.ts` does.
- Keep the `nativeElement.querySelector(…) as HTMLElement` idiom, or null-guard.
- Provide `provideHttpClientTesting()` and flush the reference POST; never instantiate services that import `firebase/*` in specs, stub them.
- Bare `vitest run` is still the fast path for a spec with no TestBed (a pure function/util), but it skips the unit-test build's spec type-check, so run the real gate before trusting it.
- Give the router a matching route (`provideRouter([{ path: "spotting/:lineId/vehicle/:vehicleId", children: [] }])`); for a plain anchor, suppress the log with a `preventDefault()` listener on it (this does not affect the propagation a `stopPropagation` assertion depends on).

**Prevention**: Use `--include` for files and a correctly-cased anchored regex for `--filter`; treat a 0-test filtered run as a FAILURE (check the reported test count before reading anything else) and re-run unfiltered (`npm test -- --no-watch`) before trusting a green result; the full suite's file/test count is the only reliable regression signal. Treat "passes alone, fails in suite" as module-cache contamination, not a flake; write specs hermetic.

## [2026-09-15] CI/deploy: keep installs hermetic and workflows validator-safe

**Problem**: The `Deploy Functions` job died at `npm ci` (lockfile drift, Node 18 EOL) and `firebase deploy --only functions` would have found no codebase; separately, a job-level `if:` on `secrets` made GitHub fail the run at startup (0s, no jobs).
**Root Cause**: `functions/package-lock.json` was never regenerated after a dependency bump (`@types/express` tree unsatisfied), `engines.node` stayed on EOL 18, and the App Hosting rewrite dropped the old hosting config without adding a `functions` codebase. GitHub's validator rejects `secrets` in job-level `if:`.
**Fix**: Regenerated the lockfile, bumped `engines` + workflow to Node 20, added `functions: { source: functions }` to `firebase.json`; exposed secret presence as job `env` (`HAS_WIF_SECRETS`) and gated only the auth/deploy steps on it.
**Prevention**: Run `npm ci` in `functions/` after any dependency change; keep `engines` and the workflow's `node-version` in sync; any `firebase deploy --only <target>` needs that target in `firebase.json`. Never use `secrets` in job-level `if:`: use the env + step gate and run `actionlint .github/workflows/`.

---

## Fixed

Historical fixes with no live action; kept so the ground isn't re-covered. Full detail in git.

- **2026-08-24** — `console`: `adminOnlyGuard` was a `return true` stub; now awaits `auth.whenReady` and redirects non-admins (`29b5d6d`; `AGENTS.md` warns not to re-fix).
- **2026-08-24** — `gdpr`/`about`: Firestore read failures rendered identically to an empty document; added `isError`/`hasError` + a retry action (`ba95758`).
- **2026-08-24** — `console`/`profile`: the duplicated bulk-action pattern was extracted to `useBulkActions` (`873202f`, inferred).
- **2026-09-22** — `AGENTS.md`: it documented a `postGraphQL()` helper that never existed; it now names `inject(GraphQLClient).request(query, variables, headers)` for writes.
- **2026-10-03** — `ui/sheet`: a sheet that opened another sheet had to be mounted first, or the page scrolled behind it, because each sheet's scroll-lock effect ran in creation order. `ScrollLock` ref-counts its holders (`08be18e`), so mount order no longer matters, and `sheet-scroll-lock.spec.ts` covers both handover orders. Left to clean up: the template-order comment in `home.page.ts` (about line 474), the class doc of `ReportChooserComponent` in `features/home/report/report-chooser.component.ts` (about line 111) and the `home.page.spec.ts` assertion 'hosts the report chooser BEFORE every other sheet' (about lines 898 to 910) now only document a former invariant; a later pass can delete the spec and reword the comments.
- **2026-10-03** — `ui/shell`: the sheet scrim did not dim the sticky nav (nav `z-[45]` above the `z-40` backdrop of every `HlmSheet`). `08be18e` moved the backdrop in `ui/sheet/sheet.ts` to `z-[48]`, above the nav and under the `z-50` panel, checked in Chromium with `elementsFromPoint`. Rule: when a QA finding is "something on screen looks wrong", check whether it reproduces outside the feature that surfaced it; anything that does belongs to `ui/` or `shell/` (grep `app-nav.component.ts` and `ui/sheet/sheet.ts`, not `features/home/`).
- **2026-10-20** — `about`: after the accessibility pass turned section titles into `h2`s they kept the `h1`'s `text-2xl font-bold`, so `/about` had no visible hierarchy (`e235183`: section `h2` `text-lg font-semibold`, page `h1` `text-2xl font-bold`, intro `text-base max-w-prose`). Rule: when you change a heading's tag, re-size it to the app convention (`h1` `text-2xl font-bold`, section `h2` `text-lg font-semibold`, `text-base` inside a card) and compare with other pages.

---

## Cross-Component Opportunities

> Four shared capabilities are repeatedly needed (non-AI 1–3; AI 4). Build each utility **once**,
> then apply it to every listed feature. Numbering follows `docs/COMPONENTS.md` (non-AI items 1–3;
> item 4 here is the AI-gateway item of its AI list; its non-AI bulk-actions item 4 is tracked there
> only). Dates are catalogue dates (2026-08-13 per-feature audits; 2026-08-24 fixes), compiled from
> `docs/COMPONENTS.md` and `docs/components/*.md`. The helpers for 1–3 now exist (status as of
> 2026-10-22); the per-feature bullets list only the features that have not adopted them.

### 1. Shared URL / query-param sync — `core/url-state/query-param.util.ts` — 6 features not yet adopted

The helper exists (`readEnumQueryParam`, `readTextQueryParam`, `queryParamForWrite`, `writeQueryParams`: pure read helpers, one browser-gated merge/replace write; a default is never written to the URL). It is adopted by `home` (`?view=`/`?sort=`/`?line=`/`?q=`: `home-view-mode.service.ts`, `pro-dashboard.component.ts`, `network-board.component.ts`) and `insiden` (`?lines=`/`?severity=`/`?mine=`: `incident-filter.util.ts`, `insiden.page.ts`). Spotting's `line-overview.page.ts` writes `sort`/`dir` through `writeQueryParams`/`queryParamForWrite` and keeps its own `isSortColumn` read guard (`line-details.page.ts` still reads query params directly). There is no signal-binding wrapper (`syncSignalWithQueryParam` does not exist). Elsewhere only path params are bound.

- **console** — shareable/saved moderation filter views (e.g. "unread depot spottings with notes"); `ConsolePage` does not inject `ActivatedRoute`; filter state lives only in local signals.
- **gdpr** — deep-link to an individual checklist item; `group.title`/`child.title` are used as `@for` track keys but not rendered as element `id`s.
- **about** — anchors for the three content sections (projects, personnel, tech stack); `AboutPage` takes no route params.
- **spotting** — `VehicleSpottingGridComponent`'s `statusFilter`/`months` (owned by `line-details.page.ts`) are plain local signals; `months` is a computed date range, not a flat enum, so it needs custom encoding (e.g. ISO month key).
- **insiden** — `detailsExpanded`/`photosExpanded` in `IncidentCardComponent` are local signals; day selection and the line, severity and "My lines" filters already round-trip (`/insiden/:dateKey`, `?lines=`, `?severity=`, `?mine=`).
- **tracker** — shareable map view: `LayerSelectionService`'s applied (layer) signals plus viewport (center, zoom) are not synced.

**Prevention**: handle encoding/decoding, default omission, browser-only writes, SSR safety; make query-param sync a required acceptance criterion for any new filterable view.

### 2. Shared client-side export utility — `core/export/csv.util.ts` — 2 features not yet adopted

`toCsv` (pure; always emits a header row, even for zero rows; it does not defuse spreadsheet formulas, so community text goes through `neutralizeSpreadsheetFormula`), `downloadCsv`, `downloadText` and `downloadIcs` (browser-gated), `json.util.ts` (`downloadJson`) and `ics.util.ts` (`buildIcs`) exist. Their consumers are home's Pro lines widget (`home/pro/pro-lines-widget.component.ts`, CSV), profile's spotting history (CSV and JSON, paged from the API), insiden ("Add to calendar" and "Export month") and the tracker info panel (CSV). The tracker info panel exports through `downloadCsv(…, toCsv(…))` (`tracker/info-panel/tracker-info-panel.component.ts`, F440); its third-party feed text is not yet passed through `neutralizeSpreadsheetFormula`. No zip helper exists. Data is already resident client-side in the remaining cases, so no backend or query change is needed.

- **console** — export the filtered moderation queue (`events: Signal<ConsoleEvent[]>`).
- **gallery** — bulk download of a year's photos as a zip; evaluate client-side fetch-and-zip vs. a backend batch-export endpoint by expected volume.

**Prevention**: reuse `core/export` instead of a private per-feature helper and point `downloadJson` at `downloadText`; add export as a standard capability for any data-table / media-grid; add "Add to calendar" for date-based lists.

### 3. Shared persistence — `core/preferences/preferences.service.ts` — 2 features not yet adopted

`PreferencesService` exists (localStorage key `rosak:preferences:v1`; typed fields: pinned lines, view mode, recent/last-reported lines, Pro table layout/sort; hydrated in `afterNextRender`, see the 2026-10-03 entry). Home is its only writer (insiden's "My lines" filter reads the pinned lines), and it is a typed home-shaped payload, not a generic `get`/`set`/`watch` API (`UserPreferenceService` does not exist). The report drafts (home's line-status sheet per line, spotting's report form in one slot) live in `sessionStorage`, and the status-report outbox (`core/offline/`) and this browser's line alerts (`core/push/`) live in `localStorage`, all through `core/util/web-storage.util.ts`. The only other persistence is the upload queue's upload-specific IndexedDB.

- **tracker** — save/favorite layer presets; the `LayerSelectionService` draft/applied/undo signal triplet is the seam (otherwise state resets to `layer-config.ts` defaults on reload).
- **profile** — store settings for the proposed settings sub-page.

**Prevention**: extend `PreferencesService` (validate each stored field independently) rather than adding another storage wrapper, and keep its SSR rules (read in `afterNextRender`, gate writes on hydration); optional Firestore sync is still unbuilt.

### 4. Shared AI / LLM gateway — `AiGatewayService` (`core/ai`) — 9 features

Every feature doc independently proposes an LLM-/embedding-based feature (captioning, summarization, anomaly detection, NL query parsing, conversational form-fill), but there is no AI infrastructure — no `core/ai` service, no LLM API client, no embeddings store (still true 2026-10-21).
**Prevention**: establish a provider-agnostic gateway (auth, rate-limiting, caching, streaming) before any AI feature; all features inject the same gateway — no bespoke integrations.

---

## Prevention Checklist for Future Work

- [ ] **Security** — never leave guards in pass-through state; track as a blocking issue.
- [ ] **Error handling** — every async subscription needs an error signal + error UI + retry.
- [ ] **Code review** — check for duplicate patterns across features; extract to `core` on the second occurrence.
- [ ] **Documentation** — update component docs when fixing systemic issues so future audits don't re-discover.
