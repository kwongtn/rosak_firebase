# Monthly Summary — 2026-12

## Overview

- Station equipment fault tracking, phase 0 (the web side): line status reports send `Station` ids, saved drafts and outbox entries holding the old ids are discarded, a unit with no official id no longer breaks the station page, a photo held for review says so, and the verification panel asks for a private chat.
- Accessibility foundations for the same screens: the shared sheet is a modal dialog with one Close button and returns focus, destructive tint text and field borders meet AA, focus rings draw at full strength, fields use 16px text, a 44px button size and a 24px info target.
- Phase 0 review fixes: refused photos (the upload view's 404, nginx 413) leave the upload queue with a toast instead of retrying forever; no "all photos uploaded" after a held or refused photo; the line status outbox moved to `rosak:report-outbox:v2` so an old build's tab cannot strip its station version; the verification-code hint is read with Copy.
- Sheet layout fixes from the visual check: the line status sheet scrolls so every field is reachable on a phone, incident Start and End stack on narrow screens, and the line alert prompt and tracker panel buttons line up.
- Station equipment fault tracking, phase 1a (station page): lifts and escalators from rider reports with votes, the report sheet, adding a unit, the operator contacts and "Trapped in a lift?". The line page's assets tab no longer shows a status.
- Station page review fixes: kept "Not sent" taps always stay visible, the trapped link survives a failed load, "Still broken?" from the backend's quiet days, a re-read after sign-in-then-send, no leftover rights from the previous viewer, a client key fallback for old in-app browsers, and the plate-number box.
- Unit page (`/station/:id/unit/:assetId`): server-rendered identity, state and votes from the browser, a timeline of the issue's phases, earlier issues 20 at a time, and **History** on every station row.
- Unit page review fixes: Trapped in a lift? stays when a page cannot load, a send still on its way no longer says "Not sent", focus stays on the unit when a control goes, and older issues, kept sends and class words behave on both lift pages.
- Lift and escalator methodology, browser checks and layout (phase 1a): `/methodology` lists every rule with the backend's numbers, fault screens hold at 200% text and 320 px, the sheet respects reduced motion, Playwright covers the rider flows, and no test browser can reach the internet.
- Station equipment, last fixes before release: old reports say so, answers stay in view, a unit found gone is said, "Yes, it works" is never under the thumb, focus clears the sticky nav, an account switch clears answers, and small layout and console fixes.
- Dependency update: Angular 22.3, Sentry 11 (set to collect no more than before), Vitest 5, other majors and minors, functions on Node 22 (they could not load before), CI actions.
- Development builds send nothing to Sentry. Dropdowns show the value they hold, and an edit keeps a row's other categories. Station pages show nothing about equipment while `ASSET_FAULTS` is off.
- Rough edges before public launch: lift states show when no token can be got, state badges wrap between words, a failed sign-in is said plainly, long unit names wrap on the Assets tab.
- Station finder at `/station`: lifts and escalators with problems across the network and recent fixes, linked from a front page card while `ASSET_FAULTS` is on.
- Finder review fixes: how to find each unit, an off page when the board says off, an announced read result and kept focus; older issues and sign-in error handling fixed.
- Rider notes and flags (phase 1b): write a note with a report or after a vote, read notes on the unit timeline, flag or remove one. All of it is hidden while `ASSET_NOTES` is off.
- Moderator screens (phase 1b): To review on `/station`, and Confirm, Fixed checked, Dismiss, Verify, merge, and hide or keep a note on the unit page.
- Review fixes: a moderator's checked fix cannot close an issue they were not asked about, and a note typed for moderators is never sent where riders would read it.
- OpenStreetMap credit and open-data download (phase 1c): "© OpenStreetMap contributors" under every list or page that shows a unit from OpenStreetMap, a link to the equipment list beside its licence on `/station` and `/methodology` while `ASSET_FAULTS` is on, and credits for the tracker's map and for the data.gov.my stops and vehicles it draws.

## Highlights

[05.md](05.md), [06.md](06.md)
