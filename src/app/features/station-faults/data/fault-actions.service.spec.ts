import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import {
  EnvironmentInjector,
  ErrorHandler,
  PLATFORM_ID,
  createEnvironmentInjector,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { faultAsset, timelineIssue, unitPageStatus } from "../../../../testing/fault-fixtures";
import {
  RULES,
  STATION,
  board,
  fakeAuth,
  result,
  unitBoardData,
} from "../../../../testing/fault-harness";
import { AuthService } from "../../../core/auth/auth.service";
import { FaultActionsService } from "./fault-actions.service";
import { draftKey } from "./note-drafts";
import { PENDING_SEND_KEY } from "./pending-send.util";

/**
 * One service per page: what a page that opens while a send is still on its way (History tapped
 * right after a vote, or Back) says about that send.
 */

const UNIT = unitPageStatus({
  asset: faultAsset({ id: "42" }),
  code: "BROKEN_CONFIRMED",
  openIssues: [timelineIssue()],
});
const COUNTED = { reportAssetProblem: result({ assetId: "42", joinedExisting: true }) };

const errors = vi.fn();
let http: HttpTestingController;
let auth: ReturnType<typeof fakeAuth>;

beforeEach(() => {
  localStorage.clear();
  errors.mockClear();
  auth = fakeAuth();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: auth },
      { provide: PLATFORM_ID, useValue: "browser" },
      { provide: ErrorHandler, useValue: { handleError: errors } },
    ],
  });
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
  http.verify();
  expect(errors).not.toHaveBeenCalled();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  }
}

/** The one pending request for an operation. */
const op = (name: string) =>
  http.expectOne(
    (r) => new RegExp(`(query|mutation) ${name}\\b`).test((r.body as { query: string }).query),
    name,
  );

/** The station page's service, or with `assetId` the unit page's, its board answered. */
async function page(assetId?: string, answerBoard = true) {
  const injector = createEnvironmentInjector(
    [FaultActionsService],
    TestBed.inject(EnvironmentInjector),
  );
  const actions = injector.get(FaultActionsService);
  actions.bind(signal(STATION), assetId ? signal(assetId) : undefined);
  await settle();
  const read = () =>
    assetId
      ? op("UnitBoard").flush({ data: unitBoardData([UNIT]) })
      : op("StationBoard").flush({ data: board([UNIT]) });
  if (answerBoard) {
    read();
    await settle();
  }
  return { actions, read, leave: () => injector.destroy() };
}

describe("FaultActionsService: a send still on its way when another page opens", () => {
  it.each([
    ["History from the station page", undefined, "42"],
    ["Back to the station page", "42", undefined],
  ])("shows it as sending, then its answer, and reads again (%s)", async (_, from, to) => {
    const first = await page(from);
    const sending = first.actions.send(first.actions.brokenDraft(UNIT));
    await settle();
    const write = op("ReportAssetProblem");
    first.leave();

    const next = await page(to);
    expect(next.actions.rowState("42")).toEqual({ kind: "sending", action: "BROKEN" });

    write.flush({ data: COUNTED });
    await settle();
    expect(next.actions.rowState("42")).toEqual({
      kind: "message",
      text: "Sent. Your report is counted.",
    });
    // The new page read its board before the answer: it may not hold the vote.
    next.read();
    await settle();
    expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
    // The page that was left gets nothing to act on.
    await expect(sending).resolves.toBeNull();
    next.leave();
  });

  it("says 'Not sent' there once the send fails, and reads again", async () => {
    const station = await page();
    void station.actions.send(station.actions.brokenDraft(UNIT));
    await settle();
    const write = op("ReportAssetProblem");
    station.leave();

    const unitPage = await page("42");
    expect(unitPage.actions.rowState("42")?.kind).toBe("sending");

    write.error(new ProgressEvent("error"));
    await settle();
    expect(unitPage.actions.rowState("42")?.kind).toBe("not-sent");
    expect(localStorage.getItem(PENDING_SEND_KEY)).toContain("42");
    unitPage.read();
    await settle();
    unitPage.leave();
  });
});

describe("FaultActionsService: the account changes while a send is out", () => {
  // Spec 9.3: only the account that tapped sees (or sends) it.
  it.each([
    ["another account", { uid: "u2" }],
    ["signed out", null],
  ])("shows no 'Not sent' or Retry to the next viewer (%s)", async (_, next) => {
    const station = await page();
    void station.actions.send(station.actions.brokenDraft(UNIT));
    await settle();
    const write = op("ReportAssetProblem");

    auth.isLoggedIn.set(next !== null);
    auth.user.set(next);
    await settle();
    station.read();
    await settle();
    write.error(new ProgressEvent("error"));
    await settle();

    expect(station.actions.rowState("42")).toBeNull();
    // Still kept, for its owner.
    expect(localStorage.getItem(PENDING_SEND_KEY)).toContain('"u1"');
    station.leave();
  });

  it("leaves the next viewer's own send alone when the earlier one fails late", async () => {
    const station = await page();
    void station.actions.send(station.actions.brokenDraft(UNIT));
    await settle();
    const theirs = op("ReportAssetProblem");

    auth.user.set({ uid: "u2" });
    await settle();
    station.read();
    await settle();
    void station.actions.send(station.actions.brokenDraft(UNIT));
    await settle();
    const mine = op("ReportAssetProblem");
    theirs.error(new ProgressEvent("error"));
    await settle();

    expect(station.actions.rowState("42")).toEqual({ kind: "sending", action: "BROKEN" });
    mine.flush({ data: COUNTED });
    await settle();
    station.read();
    await settle();
    station.leave();
  });

  it("gives no result to a caller once the account changed while the board was re-read", async () => {
    const station = await page();
    const sending = station.actions.send(station.actions.brokenDraft(UNIT));
    await settle();
    op("ReportAssetProblem").flush({ data: COUNTED });
    await settle();
    // Worded, and now reading the board again: the account change replaces that read.
    expect(op("StationBoard").cancelled).toBe(false);
    auth.user.set({ uid: "u2" });
    await settle();
    station.read();
    await settle();

    await expect(sending).resolves.toBeNull();
    expect(station.actions.rowState("42")).toBeNull();
    station.leave();
  });

  it("shows nothing to the next viewer when the account changes while a repeat is re-read", async () => {
    const station = await page();
    void station.actions.send(station.actions.brokenDraft(UNIT));
    await settle();
    op("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: "ALREADY_SENT", entryId: null }) },
    });
    await settle();
    // The read a repeat waits for, before it is worded: the account change replaces it.
    expect(op("StationBoard").cancelled).toBe(false);

    auth.user.set({ uid: "u2" });
    await settle();
    station.read();
    await settle();

    expect(station.actions.rowState("42")).toBeNull();
    station.leave();
  });
});

/** A lift with no open issue, where the report form and the team-mark box take a note. */
const QUIET = unitPageStatus({ asset: faultAsset({ id: "42" }) });
const MINE = { id: "r:mine", kind: "BROKEN" as const, at: "2026-12-04T11:00:00" };
/** The same lift once the rider's report is the open issue's latest claim: a note can be added. */
const CAN_ADD = unitPageStatus({
  ...UNIT,
  myLastEntry: { ...MINE, viewerCanAddNote: true },
  openIssues: [
    timelineIssue({ mySide: "BROKEN", myLastEntry: { ...MINE, viewerCanAddNote: true } }),
  ],
});

describe("FaultActionsService: notes", () => {
  /** The station page's service, its board answered with `unit`. */
  async function station(unit = QUIET, rules = RULES) {
    const injector = createEnvironmentInjector(
      [FaultActionsService],
      TestBed.inject(EnvironmentInjector),
    );
    const actions = injector.get(FaultActionsService);
    actions.bind(signal(STATION));
    await settle();
    const read = (next = unit, over = rules) =>
      op("StationBoard").flush({ data: board([next], { assetRules: over }) });
    read();
    await settle();
    return { actions, read, leave: () => injector.destroy() };
  }

  const input = (name: string) => op(name).request.body as { variables: { input: unknown } };

  it("sends a note with the report or the vote only when there is one", async () => {
    const { actions, leave } = await station();
    expect(actions.brokenDraft(QUIET, { note: "Doors stuck" }).input).toMatchObject({
      note: "Doors stuck",
    });
    expect(actions.worksDraft(QUIET, "Checked it").input).toMatchObject({ note: "Checked it" });
    expect(Object.keys(actions.brokenDraft(QUIET).input)).not.toContain("note");
    expect(Object.keys(actions.worksDraft(QUIET).input)).not.toContain("note");
    leave();
  });

  it("clears the box a saved note was typed in", async () => {
    const { actions, read, leave } = await station();
    const key = draftKey("report", "42");
    actions.drafts.type(key, "Doors stuck");
    void actions.send(actions.brokenDraft(QUIET, { note: "Doors stuck" }));
    await settle();
    op("ReportAssetProblem").flush({ data: { reportAssetProblem: result({ assetId: "42" }) } });
    await settle();
    read();
    await settle();
    expect(actions.drafts.text(key)).toBe("");
    leave();
  });

  it.each(["NOTE_REJECTED", "NOTE_HELD", "LIMIT_REACHED"] as const)(
    "keeps the note of a refused report (%s), also in the box it came from",
    async (error) => {
      const { actions, read, leave } = await station();
      const key = draftKey("report", "42");
      void actions.send(actions.brokenDraft(QUIET, { note: "Doors stuck" }));
      await settle();
      op("ReportAssetProblem").flush({
        data: { reportAssetProblem: result({ outcome: null, error, entryId: null }) },
      });
      await settle();
      read();
      await settle();
      expect(actions.drafts.text(key)).toBe("Doors stuck");
      expect(actions.drafts.isUnsaved(key)).toBe(true);
      expect(actions.rowState("42")).toMatchObject({ kind: "message", error });
      leave();
    },
  );

  it("keeps a team note in the works box when it is refused", async () => {
    const { actions, read, leave } = await station();
    void actions.send(actions.worksDraft(QUIET, "Checked it"));
    await settle();
    op("ReportAssetWorking").flush({
      data: { reportAssetWorking: result({ outcome: null, error: "NOTE_HELD", entryId: null }) },
    });
    await settle();
    read();
    await settle();
    expect(actions.drafts.text(draftKey("team", "42"))).toBe("Checked it");
    leave();
  });

  it("reads the rules again before wording a refused note: notes may now be off", async () => {
    const { actions, read, leave } = await station(QUIET, { ...RULES, notesEnabled: true });
    void actions.send(actions.brokenDraft(QUIET, { note: "Doors stuck" }));
    await settle();
    op("ReportAssetProblem").flush({
      data: {
        reportAssetProblem: result({ outcome: null, error: "NOTE_REJECTED", entryId: null }),
      },
    });
    await settle();
    expect(actions.rowState("42")).toEqual({ kind: "sending", action: "BROKEN" });
    read(QUIET, { ...RULES, notesEnabled: false });
    await settle();
    expect(actions.rowState("42")).toMatchObject({
      text: "Notes are switched off. Send again without one.",
    });
    leave();
  });

  // The server ignored the report as a repeat, so it saved no note: it is offered for the claim.
  it("offers the note of a report the server ignored as a repeat for that claim", async () => {
    const { actions, read, leave } = await station();
    void actions.send(actions.brokenDraft(QUIET, { note: "Doors stuck" }));
    await settle();
    op("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: "ALREADY_SENT", entryId: null }) },
    });
    await settle();
    read(CAN_ADD);
    await settle();
    expect(actions.drafts.text(draftKey("add", "42"))).toBe("Doors stuck");
    expect(actions.drafts.isUnsaved(draftKey("add", "42"))).toBe(true);
    expect(actions.drafts.text(draftKey("report", "42"))).toBe("");
    leave();
  });

  it("keeps the note on the device with a send that got no answer, and Retry sends it", async () => {
    const { actions, leave } = await station();
    void actions.send(actions.brokenDraft(QUIET, { note: "Doors stuck" }));
    await settle();
    op("ReportAssetProblem").error(new ProgressEvent("error"));
    await settle();
    expect(localStorage.getItem(PENDING_SEND_KEY)).toContain("Doors stuck");
    const state = actions.rowState("42");
    if (state?.kind !== "not-sent") throw new Error("not kept");
    void actions.retry(state.pending);
    await settle();
    expect(input("ReportAssetProblem").variables.input).toMatchObject({ note: "Doors stuck" });
    leave();
  });

  it("adds a note to a claim with a fresh key, and the same key again after no answer", async () => {
    const { actions, read, leave } = await station(CAN_ADD);
    const sent = (call: ReturnType<typeof op>) =>
      (call.request.body as { variables: { entryId: string; note: string; clientKey: string } })
        .variables;

    void actions.addNote("42", "r:mine", "Doors stuck", false);
    await settle();
    expect(actions.rowState("42")).toEqual({ kind: "sending", action: "NOTE" });
    const first = op("AddMyAssetNote");
    expect(sent(first)).toMatchObject({ entryId: "r:mine", note: "Doors stuck" });
    first.error(new ProgressEvent("error"));
    await settle();
    expect(actions.rowState("42")).toEqual({
      kind: "message",
      text: "Not sent. Check your connection and send the note again.",
    });
    expect(actions.drafts.text(draftKey("add", "42"))).toBe("Doors stuck");

    // A note that did land the first time is not doubled: the same send keeps its key.
    void actions.addNote("42", "r:mine", "Doors stuck", false);
    await settle();
    const again = op("AddMyAssetNote");
    expect(sent(again).clientKey).toBe(sent(first).clientKey);
    again.error(new ProgressEvent("error"));
    await settle();
    // Other words are another send.
    void actions.addNote("42", "r:mine", "Doors still stuck", false);
    await settle();
    const changed = op("AddMyAssetNote");
    expect(sent(changed).clientKey).not.toBe(sent(first).clientKey);
    changed.flush({ data: { addMyAssetNote: result() } });
    await settle();
    read();
    await settle();
    leave();
  });

  it.each([
    ["RECORDED", "Your note is added."],
    ["SENT_TO_MODERATORS", "Your note is sent to the moderators."],
  ] as const)("words an added note (%s) and clears its box", async (outcome, text) => {
    const { actions, read, leave } = await station(CAN_ADD);
    const key = draftKey("add", "42");
    actions.drafts.type(key, "Doors stuck");
    const done = actions.addNote("42", "r:mine", "Doors stuck", false);
    await settle();
    op("AddMyAssetNote").flush({ data: { addMyAssetNote: result({ outcome }) } });
    await settle();
    expect(actions.rowState("42")).toEqual({ kind: "message", text });
    read();
    await settle();
    await expect(done).resolves.toBe(true);
    expect(actions.drafts.text(key)).toBe("");
    leave();
  });

  it.each([
    ["ALREADY_SENT", null, "That report already has a note."],
    [null, "NOTE_HELD", "A note of yours was hidden, so you cannot add one for now."],
    [null, "CHANGED", "This changed. Check again."],
  ] as const)(
    "keeps the text of a note the server did not take (%s %s)",
    async (outcome, error, text) => {
      const { actions, read, leave } = await station(CAN_ADD);
      const done = actions.addNote("42", "r:mine", "Doors stuck", false);
      await settle();
      op("AddMyAssetNote").flush({
        data: { addMyAssetNote: result({ outcome, error, entryId: null }) },
      });
      await settle();
      read();
      await settle();
      expect(actions.rowState("42")).toMatchObject({ text });
      await expect(done).resolves.toBe(false);
      expect(actions.drafts.text(draftKey("add", "42"))).toBe("Doors stuck");
      leave();
    },
  );

  it("keeps no note or draft for the next account", async () => {
    const { actions, read, leave } = await station(CAN_ADD);
    actions.drafts.type(draftKey("report", "42"), "mine");
    void actions.addNote("42", "r:mine", "also mine", false);
    await settle();
    const write = op("AddMyAssetNote");

    auth.user.set({ uid: "u2" });
    await settle();
    // The stale board is shown without the first account's claim to add a note to.
    expect(actions.unit("42")?.myLastEntry).toBeNull();
    expect(actions.unit("42")?.openIssues[0].myLastEntry).toBeNull();
    read();
    await settle();
    write.flush({ data: { addMyAssetNote: result({ outcome: null, error: "NOTE_HELD" }) } });
    await settle();

    expect(actions.drafts.text(draftKey("report", "42"))).toBe("");
    expect(actions.drafts.text(draftKey("add", "42"))).toBe("");
    expect(actions.rowState("42")).toBeNull();
    leave();
  });
});
