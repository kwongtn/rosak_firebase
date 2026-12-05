/**
 * Rider notes on the unit page's timeline (product spec 7.6, 7.7, 8.4, 9.2; owner: no note text
 * while `assetRules.notesEnabled` is false). Other riders' text: shown as plain text only.
 */
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import {
  faultAsset,
  noteEntry,
  timelineIssue,
  unitPageStatus,
} from "../../../../testing/fault-fixtures";
import {
  RULES,
  createUnitPage,
  issuePage,
  textOf,
  unitBoardData,
  unitPageData,
  type UnitPageHarness,
} from "../../../../testing/fault-harness";
import { mytInstant } from "../../../../testing/naive-myt";
import { AUTH_SESSION } from "../../../core/http/auth.interceptor";
import { notesDisclaimer } from "../../../core/methodology/notes-disclaimer.util";
import type {
  FaultRules,
  TimelineEntry,
  TimelineIssue,
  UnitPageStatus,
} from "../data/fault.queries";

const NOW = mytInstant("2026-12-04", "12:10:00");
const ON: FaultRules = { ...RULES, notesEnabled: true };
const LIFT = faultAsset({ id: "42", shortDescription: "KJ: Ticket level to platform 2" });

/** The mock-up's open issue with these claims on it. */
const issueWith = (entries: TimelineEntry[], over: Partial<TimelineIssue> = {}) =>
  timelineIssue({ entries, oldest: entries.slice(0, 1).map(({ id }) => ({ id })), ...over });

const broken = (issue: ReturnType<typeof timelineIssue>): UnitPageStatus =>
  unitPageStatus({
    asset: LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [issue],
    viewerCanSayWorks: true,
  });

let h: UnitPageHarness;
let rules: FaultRules;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  rules = ON;
});

afterEach(() => {
  h?.http.verify();
  vi.useRealTimers();
});

async function open(
  issue: ReturnType<typeof timelineIssue>,
  history: TimelineIssue[] = [issue],
): Promise<void> {
  h = await createUnitPage();
  await h.settle();
  h.expectOp("UnitPage").flush({ data: unitPageData() });
  await h.settle();
  await board(issue, history);
}

/** Answers the board read (the first, or a re-read). */
async function board(
  issue: ReturnType<typeof timelineIssue>,
  history: TimelineIssue[] = [issue],
): Promise<void> {
  h.expectOp("UnitBoard").flush({
    data: unitBoardData([broken(issue)], history, { assetRules: rules }),
  });
  await h.settle();
}

const rows = (): HTMLElement[] => [
  ...h
    .byTestId("unit-what-happened")!
    .querySelectorAll<HTMLElement>('[data-testid="timeline-row"]'),
];

/** The notes of each phase, as "claim: text". */
const notesByRow = (): string[][] =>
  rows().map((row) =>
    [...row.querySelectorAll('[data-testid="timeline-note"]')].map((note) =>
      [
        textOf(note.querySelector('[data-testid="note-claim"]')),
        textOf(note.querySelector('[data-testid="note-text"]')),
      ].join(" "),
    ),
  );

describe("rider notes on the timeline", () => {
  const entries = [
    noteEntry({ id: "r:1", at: "2026-12-02T08:10:00", note: "The door does not close." }),
    noteEntry({ id: "v:2", at: "2026-12-02T09:10:00", noteState: "NONE", note: null }),
    noteEntry({
      id: "r:3",
      at: "2026-12-03T17:50:00",
      kind: "WORKS",
      byModerator: true,
      note: "Checked this morning.",
    }),
  ];

  it("puts each note under its phase, with who claimed what and how long ago", async () => {
    await open(issueWith(entries));
    expect(notesByRow()).toEqual([
      ["A rider says it's broken, 2 days ago: The door does not close."],
      [],
      ["A moderator says it works, 18 h ago: Checked this morning."],
      [],
    ]);
  });

  it("says above the first note that riders write them, with the disclaimer behind the ⓘ", async () => {
    await open(issueWith(entries));
    const heading = h.byTestId("notes-heading")!;
    expect(textOf(heading.querySelector("h3"))).toBe("Notes are written by riders");
    const info = heading.querySelector("button")!;
    expect(info.getAttribute("aria-label")).toBe("About rider notes");
    expect(textOf(heading)).toContain(notesDisclaimer(""));
    // Above the list, so above every note.
    expect(
      heading.compareDocumentPosition(h.byTestId("timeline")!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await h.click(info);
    expect(textOf(h.byTestId("notes-disclaimer"))).toContain(notesDisclaimer(""));
    await expectNoAxeViolations(h.fixture);
  });

  it("shows 'Note hidden' and 'Note removed' in place, and never a hidden note's text", async () => {
    await open(
      issueWith([
        // A moderator is sent the text of a hidden note.
        noteEntry({ id: "r:1", noteState: "HIDDEN", note: "Someone's name" }),
        noteEntry({ id: "r:2", at: "2026-12-02T09:00:00", noteState: "REMOVED", note: null }),
      ]),
    );
    expect(notesByRow()[0]).toEqual(["A rider says it's broken, 2 days ago: Note hidden"]);
    expect(notesByRow()[1]).toEqual(["A rider says it's broken, 2 days ago: Note removed"]);
    expect(h.root().textContent).not.toContain("Someone's name");
  });

  it("shows a note as plain text only: no markup, no links", async () => {
    const note = '<img src=x onerror="alert(1)"> see https://example.com/x now';
    await open(issueWith([noteEntry({ note })]));
    const text = h.byTestId("note-text")!;
    expect(textOf(text)).toBe(note);
    expect(text.querySelector("*")).toBeNull();
    expect(h.byTestId("unit-what-happened")!.querySelector("a, img")).toBeNull();
    // Long words wrap.
    expect(text.className).toContain("[overflow-wrap:anywhere]");
  });

  it("shows no heading when nobody wrote a note", async () => {
    await open(issueWith([noteEntry({ noteState: "NONE", note: null })]));
    expect(h.byTestId("notes-heading")).toBeNull();
    expect(h.byTestId("timeline-notes")).toBeNull();
  });

  it("shows nothing of notes while ASSET_NOTES is off", async () => {
    rules = { ...ON, notesEnabled: false };
    await open(issueWith(entries, { oldest: [{ id: "r:0" }] }));
    expect(h.byTestId("notes-heading")).toBeNull();
    expect(h.byTestId("timeline-notes")).toBeNull();
    expect(h.byTestId("notes-older")).toBeNull();
    expect(h.byTestId("unit-what-happened")!.textContent).not.toContain("door");
  });

  it("says when older entries are not shown", async () => {
    await open(issueWith([noteEntry()], { oldest: [{ id: "r:0" }] }));
    expect(textOf(h.byTestId("notes-older"))).toBe(
      "Notes from older reports and votes are not shown.",
    );
  });

  it("shows an earlier issue's notes in its own list", async () => {
    const open1 = issueWith([]);
    const earlier = issueWith([noteEntry({ id: "r:9", note: "Fixed, I think." })], {
      id: "i0",
      state: "RESOLVED",
      resolution: "RIDERS",
      closedAt: "2026-12-04T08:00:00",
    });
    await open(open1, [open1, earlier]);
    expect(textOf(h.allByTestId("earlier-issue")[0])).toContain("Fixed, I think.");
  });

  // A note can be one only its writer or a moderator may read (a step-free "works" while the
  // issue is open): after an account switch nothing of notes shows until the re-read lands.
  it("shows no note of the previous account until the board is read again", async () => {
    await open(issueWith([noteEntry({ isMine: true, kind: "WORKS", note: "Mine only" })]));
    expect(h.byTestId("note-text")).not.toBeNull();

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    expect(h.byTestId("note-text")).toBeNull();
    expect(h.byTestId("notes-heading")).toBeNull();

    await board(issueWith([noteEntry({ noteState: "HIDDEN", note: null })]));
    expect(textOf(h.byTestId("note-text"))).toBe("Note hidden");
  });

  it("shows public notes again once the board is re-read, even when nothing differs", async () => {
    const issue = issueWith([noteEntry()]);
    await open(issue);
    h.auth.user.set({ uid: "u2" });
    await h.settle();
    await board(issue);
    expect(textOf(h.byTestId("note-text"))).toBe("The door does not close.");
  });

  /** An earlier issue of this rider's, read with Show older issues. */
  const older = issueWith([noteEntry({ id: "r:old", isMine: true, note: "Old note" })], {
    id: "i0",
    state: "RESOLVED",
    resolution: "RIDERS",
    openedAt: "2026-11-01T08:00:00",
    closedAt: "2026-11-02T08:00:00",
  });

  /** An open issue, one earlier one and more to read. */
  const firstPage = () => {
    const open1 = issueWith([]);
    const i2 = issueWith([], {
      id: "i2",
      state: "RESOLVED",
      openedAt: "2026-11-29T08:00:00",
      closedAt: "2026-11-30T08:00:00",
    });
    return unitBoardData([broken(open1)], [open1, i2], { assetRules: rules, hasNextPage: true });
  };

  async function openWithMore(): Promise<void> {
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: firstPage() });
    await h.settle();
  }

  it.each([
    ["with the viewer's token", () => Promise.resolve("tok"), "tok"],
    ["unsigned when no token can be got", () => Promise.reject(new Error("refresh failed")), null],
  ])("reads older issues %s: their notes have viewer fields", async (_, idToken, sent) => {
    await openWithMore();
    TestBed.inject(AUTH_SESSION).set({ isLoggedIn: h.auth.isLoggedIn, idToken });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await h.click(h.byTestId("earlier-issues-more"));
    const read = h.expectOp("UnitIssues");
    expect(read.request.headers.get("firebase-auth-key")).toBe(sent);
    read.flush({ data: { assetIssues: issuePage([older], false) } });
    await h.settle();
    expect(textOf(h.byTestId("earlier-issues"))).toContain("Old note");
    vi.mocked(console.error).mockRestore();
  });

  it("drops the older issues one account read when it changes", async () => {
    await openWithMore();
    await h.click(h.byTestId("earlier-issues-more"));
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage([older], false) } });
    await h.settle();
    expect(textOf(h.byTestId("unit-page"))).toContain("Old note");

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: firstPage() });
    await h.settle();
    expect(textOf(h.byTestId("unit-page"))).not.toContain("Old note");
    expect(h.byTestId("earlier-issues-more")).not.toBeNull();
  });

  it("ignores an older page still on its way when the account changes", async () => {
    await openWithMore();
    await h.click(h.byTestId("earlier-issues-more"));
    const forU1 = h.expectOp("UnitIssues");
    h.auth.user.set({ uid: "u2" });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: firstPage() });
    forU1.flush({ data: { assetIssues: issuePage([older], false) } });
    await h.settle();
    expect(textOf(h.byTestId("unit-page"))).not.toContain("Old note");
    expect(textOf(h.byTestId("earlier-issues-more"))).toBe("Show older issues");
  });
});
