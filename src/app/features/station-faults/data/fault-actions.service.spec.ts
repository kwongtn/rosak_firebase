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
import { STATION, board, fakeAuth, result, unitBoardData } from "../../../../testing/fault-harness";
import { AuthService } from "../../../core/auth/auth.service";
import { FaultActionsService } from "./fault-actions.service";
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
